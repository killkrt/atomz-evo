/**
 * The match controller owns the engine state, feeds the events of each move
 * to the renderer and accepts the next move only once the animation is over.
 * It also plays the bot seats and runs the turn timer.
 */

import { type Bot, type BotKind, botSeed, createBot } from '../bots/index.ts';
import {
  applyMove,
  applyTimeout,
  createMatch,
  createPosition,
  defaultRules,
  isLegal,
  legalMoves,
  type MatchEvent,
  type MatchRules,
  type MatchState,
  type PositionSpec,
  pendingSpell,
} from '../engine/index.ts';
import {
  curatedIslands,
  findMap,
  generateIsland,
  type Island,
  loadIsland,
  type MapDefinition,
} from '../maps/index.ts';
import type { GreyboxRenderer } from '../render/greybox.ts';
import { emptyView, viewOfState } from '../render/viewModel.ts';
import {
  type MatchSetup,
  RANDOM_CHOICE,
  type SeatKind,
  type SpellSetting,
  useHud,
} from './store.ts';
import { strings } from './strings.ts';

/** Mean turns between two spells for each setting of the match setup. */
export const SPELL_INTERVALS: Readonly<Record<SpellSetting, number>> = {
  off: 0,
  rare: 16,
  normal: 8,
  frequent: 4,
};

/** Bots wait this long before playing (at animation speed 1), so humans can follow. */
const BOT_DELAY_MS = 650;

/** Rounds a spell stays, and turns after which spells come twice as often, with `expire` pacing. */
export const EXPIRE_ROUNDS = 3;
export const RAMP_TURNS = 60;

export function rulesFor(setup: MatchSetup): MatchRules {
  const rules: MatchRules = {
    ...defaultRules,
    threshold: setup.threshold,
    spellInterval: SPELL_INTERVALS[setup.spells],
  };
  if (setup.pacing === 'stay') return rules;
  return { ...rules, spellLifetime: EXPIRE_ROUNDS * setup.seats.length, spellRamp: RAMP_TURNS };
}

/** The island a setup plays on. */
export function mapFor(setup: MatchSetup): MapDefinition {
  if (setup.mapId === RANDOM_CHOICE) return generateIsland(setup.islandSeed, setup.seats.length);
  return findMap(setup.mapId) ?? (curatedIslands[0] as MapDefinition);
}

export class MatchController {
  private renderer: GreyboxRenderer | null = null;
  private state: MatchState | null = null;
  private island: Island | null = null;
  private seats: readonly SeatKind[] = [];
  private bots: (Bot | null)[] = [];
  private busy = false;
  private lastEvents: MatchEvent[] = [];
  private botTimer: ReturnType<typeof setTimeout> | undefined;
  private turnTimer: ReturnType<typeof setTimeout> | undefined;
  private timerSeconds = 0;
  private speed = 1;
  /** Debug overrides: bot delay and turn timer length, in ms. */
  botDelayMs = BOT_DELAY_MS;
  timerMsOverride: number | null = null;
  /** Debug: the seed of the next match started without one. */
  nextSeed: number | null = null;

  attach(renderer: GreyboxRenderer): void {
    this.renderer = renderer;
    this.show();
  }

  detach(): void {
    this.renderer = null;
  }

  get match(): MatchState | null {
    return this.state;
  }

  get currentIsland(): Island | null {
    return this.island;
  }

  get events(): readonly MatchEvent[] {
    return this.lastEvents;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  get seatKinds(): readonly SeatKind[] {
    return this.seats;
  }

  setSpeed(speed: number): void {
    this.speed = Math.max(0, speed);
    this.renderer?.setSpeed(speed);
  }

  /** Shows the island of a setup with no match running, behind the setup panel. */
  preview(setup: MatchSetup): void {
    this.stopTimers();
    const map = mapFor(setup);
    this.island = loadIsland(map);
    this.state = null;
    this.busy = false;
    this.renderer?.setIsland(this.island, emptyView(this.island.board.capacity), setup.threshold);
    useHud.setState({ islandName: map.name });
  }

  start(setup: MatchSetup, seed?: number): void {
    this.stopTimers();
    if (seed === undefined) {
      seed = this.nextSeed ?? randomSeed();
      this.nextSeed = null;
    }
    const map = mapFor(setup);
    const players = setup.seats.length;
    if (players < map.minPlayers || players > map.maxPlayers) {
      throw new Error(`${map.name} is for ${map.minPlayers} to ${map.maxPlayers} players`);
    }
    this.island = loadIsland(map);
    this.state = createMatch(this.island.board, players, seed, rulesFor(setup));
    this.seats = [...setup.seats];
    this.bots = this.seats.map((k, seat) =>
      k === 'human' ? null : createBot(k as BotKind, botSeed(seed, seat)),
    );
    this.timerSeconds = setup.timer;
    this.busy = false;
    this.lastEvents = [];
    this.show();
    this.notify(null);
    useHud.setState({ phase: 'playing', setup, seats: this.seats, islandName: map.name });
    this.publish();
    this.next();
  }

  /** Ends the match in progress and returns to the setup panel. */
  toSetup(): void {
    const { setup } = useHud.getState();
    this.preview(setup);
    this.notify(null);
    useHud.setState({ phase: 'setup', busy: false, chain: false, thinking: false, deadline: null });
  }

  /** A new match with the same setup, on the same island. */
  restart(): void {
    this.start(useHud.getState().setup);
  }

  /** Loads an arbitrary position (debug interface). Every seat is human unless given. */
  load(mapId: string, spec: PositionSpec, seats?: readonly SeatKind[]): void {
    this.stopTimers();
    const map = findMap(mapId);
    if (!map) throw new Error(`Unknown map ${mapId}`);
    this.island = loadIsland(map);
    this.state = createPosition(this.island.board, { rules: defaultRules, ...spec });
    this.seats = seats ?? new Array<SeatKind>(spec.playerCount).fill('human');
    this.bots = this.seats.map((k, seat) =>
      k === 'human' ? null : createBot(k as BotKind, botSeed(spec.seed ?? 1, seat)),
    );
    this.timerSeconds = 0;
    this.busy = false;
    this.lastEvents = [];
    this.show();
    useHud.setState({ seats: this.seats, islandName: map.name });
    this.publish();
    this.next();
  }

  /** Whether a human may play this cell now. */
  isPlayable(cell: number): boolean {
    const s = this.state;
    return !this.busy && s !== null && this.seats[s.current] === 'human' && isLegal(s, cell);
  }

  /** A human chose a cell. Ignored while animating or on a bot's turn; illegal cells flash. */
  async play(cell: number): Promise<boolean> {
    const s = this.state;
    if (!s || this.busy || this.seats[s.current] !== 'human') return false;
    if (!isLegal(s, cell)) {
      this.renderer?.flashCell(cell);
      return false;
    }
    await this.commit((events) => applyMove(s, cell, events));
    return true;
  }

  /** Plays one choice for whoever is to play (debug interface: bypasses seat kinds). */
  async force(cell: number): Promise<boolean> {
    const s = this.state;
    if (!s || this.busy || !isLegal(s, cell)) return false;
    await this.commit((events) => applyMove(s, cell, events));
    return true;
  }

  private async commit(apply: (events: MatchEvent[]) => void): Promise<void> {
    const s = this.state;
    if (!s) return;
    this.stopTimers();
    const events: MatchEvent[] = [];
    apply(events);
    this.lastEvents = events;
    this.busy = true;
    useHud.setState({
      busy: true,
      thinking: false,
      deadline: null,
      chain: events.some((e) => e.type === 'wave'),
      pending: null,
    });
    await this.renderer?.play(events);
    // The state may have been replaced while animating (restart, new match).
    if (this.state !== s) return;
    this.busy = false;
    this.publish();
    this.notify(noticeFor(events));
    this.next();
  }

  /** Starts what comes next: a bot's move, or the turn timer of a human. */
  private next(): void {
    const s = this.state;
    if (!s || s.winner >= 0 || this.busy) return;
    const bot = this.bots[s.current];
    if (bot) {
      useHud.setState({ thinking: true });
      const delay = this.speed === 0 ? 0 : this.botDelayMs / this.speed;
      this.botTimer = setTimeout(() => {
        if (this.state !== s || this.busy) return;
        const cell = bot.choose(s);
        void this.commit((events) => applyMove(s, cell, events));
      }, delay);
      return;
    }
    const ms = this.timerMsOverride ?? this.timerSeconds * 1000;
    if (ms > 0) {
      useHud.setState({ deadline: performance.now() + ms });
      this.turnTimer = setTimeout(() => {
        if (this.state !== s || this.busy) return;
        void this.commit((events) => applyTimeout(s, events));
      }, ms);
    }
  }

  private stopTimers(): void {
    clearTimeout(this.botTimer);
    clearTimeout(this.turnTimer);
    this.botTimer = undefined;
    this.turnTimer = undefined;
  }

  /** Shows the current position at once. */
  private show(): void {
    const r = this.renderer;
    const island = this.island;
    if (!r || !island) return;
    const s = this.state;
    if (!s) {
      r.setIsland(island, emptyView(island.board.capacity), useHud.getState().setup.threshold);
      return;
    }
    let targets: number[] | null = null;
    if (s.pending >= 0) {
      const buf = new Int32Array(island.board.cellCount);
      targets = Array.from(buf.subarray(0, legalMoves(s, buf)));
    }
    r.setIsland(island, viewOfState(s), s.rules.threshold, targets);
  }

  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  private notify(text: string | null): void {
    clearTimeout(this.noticeTimer);
    useHud.setState({ notice: text });
    if (text) this.noticeTimer = setTimeout(() => useHud.setState({ notice: null }), 4500);
  }

  private publish(): void {
    const s = this.state;
    if (!s) return;
    useHud.setState({
      phase: s.winner >= 0 ? 'over' : 'playing',
      current: s.current,
      eliminated: Array.from(s.eliminated, (e) => e === 1),
      winner: s.winner,
      turn: s.turn,
      busy: this.busy,
      chain: false,
      thinking: false,
      pending: pendingSpell(s),
      deadline: null,
    });
  }
}

/** The one-line notice that sums up what a move did, if anything deserves one. */
export function noticeFor(events: readonly MatchEvent[]): string | null {
  const parts: string[] = [];
  let lost = 0;
  for (const e of events) {
    if (e.type === 'timedOut') parts.push(strings.timedOut(strings.playerName(e.player)));
    else if (e.type === 'spellActivated' && e.spell === 'skip')
      parts.push(strings.spellClaimed(strings.playerName(e.player), e.spell));
    else if (e.type === 'targetChosen')
      parts.push(strings.spellClaimed(strings.playerName(e.player), e.spell));
    else if (e.type === 'spellFizzled') parts.push(strings.spellFizzled(e.spell));
    else if (e.type === 'turnSkipped')
      parts.push(
        e.reason === 'spell'
          ? strings.turnSkippedSpell(strings.playerName(e.player))
          : strings.turnSkippedNoMove(strings.playerName(e.player)),
      );
    else if (e.type === 'chainCut') for (const c of e.cells) lost += c.removed;
  }
  if (lost > 0) parts.push(strings.chainCut(lost));
  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : null;
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export const controller = new MatchController();
