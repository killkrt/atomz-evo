/**
 * The match controller owns the engine state, feeds the events of each move
 * to the renderer and accepts the next move only once the animation is over.
 * It also plays the bot seats, runs the turn timer, pauses, autosaves and
 * resumes, and moves the interface between its screens.
 */

import { type Bot, type BotKind, botSeed, createBot } from '../bots/index.ts';
import {
  applyMove,
  applyTimeout,
  cloneMatch,
  createMatch,
  createPosition,
  defaultRules,
  gameRules,
  isLegal,
  legalMoves,
  type MatchEvent,
  type MatchRules,
  type MatchState,
  type PositionSpec,
  pendingSpell,
  SPELLS,
  type SpellKind,
  winReason,
} from '../engine/index.ts';
import {
  curatedIslands,
  findMap,
  generateIsland,
  type Island,
  isRegularMapId,
  loadIsland,
  type MapDefinition,
} from '../maps/index.ts';
import type { Aim, BoardRenderer } from '../render/renderer.ts';
import { TRANSITION_LOOKS } from '../render/transition.ts';
import { emptyView, viewOfState } from '../render/viewModel.ts';
import {
  clearSavedMatch,
  loadSavedMatch,
  type SavedMatch,
  saveMatch,
  summaryOf,
  TIMED_OUT,
} from './autosave.ts';
import { MatchRecord } from './record.ts';
import {
  type MatchSetup,
  RANDOM_CHOICE,
  type SeatKind,
  type SpellOnMap,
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
/** Turns of bot play in the position shown behind the title screen. */
const TITLE_DEMO_TURNS = 26;
/**
 * The title reel: each island is on show this long (ms) while bots play on it,
 * one move this long (ms, at animation speed 1) after the last one is shown.
 * Later scenes start further into a match, where chains run longer.
 */
const REEL_SCENE_MS = 11_000;
const REEL_MOVE_MS = 1_100;
const REEL_TURNS = [38, 30, 46, 34, 52, 42];
/** How far the view turns from one scene of the reel to the next, in radians. */
const REEL_YAW_STEP = 1.9;

export function rulesFor(setup: MatchSetup): MatchRules {
  return gameRules(setup.seats.length, {
    spellInterval: SPELL_INTERVALS[setup.spells],
    mode: setup.mode,
  });
}

const randomIslands = new Map<string, MapDefinition>();

/** The island a setup plays on. Random islands are drawn once per seed and player count. */
export function mapFor(setup: MatchSetup): MapDefinition {
  if (setup.mapId === RANDOM_CHOICE) {
    const key = `${setup.islandSeed}/${setup.seats.length}`;
    let map = randomIslands.get(key);
    if (!map) {
      map = generateIsland(setup.islandSeed, setup.seats.length);
      if (randomIslands.size > 32) randomIslands.clear();
      randomIslands.set(key, map);
    }
    return map;
  }
  return findMap(setup.mapId) ?? (curatedIslands[0] as MapDefinition);
}

/** Whether an island takes this many players. */
export function fits(mapId: string, players: number): boolean {
  if (mapId === RANDOM_CHOICE) return true;
  const m = isRegularMapId(mapId) ? findMap(mapId) : curatedIslands.find((i) => i.id === mapId);
  return m !== undefined && players >= m.minPlayers && players <= m.maxPlayers;
}

export class MatchController {
  private renderer: BoardRenderer | null = null;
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
  private record: MatchRecord | null = null;
  /** The match as it is autosaved: its setup, seed and choices so far. Null for loaded positions. */
  private saved: { setup: MatchSetup; seed: number; moves: number[] } | null = null;
  private paused = false;
  /** The match report is open during a match: bots and the turn timer wait for it. */
  private held = false;
  /** Time left on the turn timer when the match was paused, in ms. */
  private pausedTimerMs: number | null = null;
  private handoverKey = 0;
  private noticeKey = 0;
  /** Debug overrides: bot delay and turn timer length, in ms. */
  botDelayMs = BOT_DELAY_MS;
  timerMsOverride: number | null = null;
  /** Debug: the seed of the next match started without one. */
  nextSeed: number | null = null;
  /** The lesson: which cells the learner may play now (null lets every legal cell through). */
  restrict: ((cell: number) => boolean) | null = null;
  /** The lesson: called once the animation of a move is over. */
  onMoveShown: ((events: readonly MatchEvent[]) => void) | null = null;
  /** Called after every autosave (tests wait on it). */
  onSaved: (() => void) | null = null;
  /** The title reel: false holds the scene on show, with no moves and no changes (debug). */
  reelOn = true;
  /** Counts the reels started, so one left behind stops. */
  private reel = 0;
  private reelScene = 0;
  private reelBots: Bot[] = [];

  attach(renderer: BoardRenderer): void {
    this.renderer = renderer;
    renderer.setAttract(useHud.getState().screen !== 'match', false);
    this.show(false);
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

  get isPaused(): boolean {
    return this.paused;
  }

  /** The record of the match on show, for the match report; null outside a match. */
  get matchRecord(): MatchRecord | null {
    return this.record;
  }

  /** The island of the match on show (the report draws its map). */
  get board(): Island | null {
    return this.state ? this.island : null;
  }

  /** The choices of the match so far, as autosaved (tests). */
  get moves(): readonly number[] {
    return this.saved?.moves ?? [];
  }

  /** Speeds up the rest of the move being shown. */
  fastForward(): void {
    this.renderer?.fastForward();
  }

  /** Marks cells on the board for the learner to play (the lesson). */
  hint(cells: readonly number[] | null): void {
    this.renderer?.setHints(cells);
  }

  /** Eases the camera back to its default view. */
  resetView(): void {
    this.renderer?.resetCamera(true);
  }

  setSpeed(speed: number): void {
    this.speed = Math.max(0, speed);
    this.renderer?.setSpeed(speed);
  }

  // ------------------------------------------------------------ screens

  /**
   * The title screen: a reel of moments of play. Bots play on the island of
   * the current setup, turning slowly; every few seconds a scene change takes
   * the view to another island, further into another match.
   */
  showTitle(): void {
    this.leaveMatch();
    this.renderer?.setAttract(true);
    this.reelScene = 0;
    this.showScene(0, true);
    useHud.setState({ screen: 'title' });
    void this.refreshSaved();
    const token = ++this.reel;
    void this.runReel(token);
  }

  /** The scene of the title reel on show (debug, tests). */
  get titleScene(): number {
    return this.reelScene;
  }

  /** Changes the title reel to its next scene now; resolves when the change is over. */
  nextTitleScene(): Promise<void> {
    if (useHud.getState().screen !== 'title') return Promise.resolve();
    return this.changeScene(this.reel);
  }

  /** Puts a scene of the title reel on show: an island, a position on it and the bots playing it. */
  private showScene(index: number, keepCamera: boolean): void {
    const { setup } = useHud.getState();
    const first = mapFor(setup);
    const others = curatedIslands.filter((m) => m.id !== first.id);
    const map = index === 0 || others.length === 0 ? first : others[(index - 1) % others.length];
    if (!map) return;
    this.island = loadIsland(map);
    const turns =
      index === 0 ? TITLE_DEMO_TURNS : (REEL_TURNS[index % REEL_TURNS.length] as number);
    const demo = demoPosition(this.island, setup, turns, 7 + index);
    this.state = demo.state;
    this.reelBots = demo.bots;
    this.show(keepCamera);
    const r = this.renderer;
    if (r && index > 0) r.setCamera({ yaw: r.getCamera().yaw + index * REEL_YAW_STEP });
    useHud.setState({ islandName: map.name });
  }

  private changeScene(token: number): Promise<void> {
    const r = this.renderer;
    if (!r) return Promise.resolve();
    const index = this.reelScene + 1;
    const look = TRANSITION_LOOKS[(index - 1) % TRANSITION_LOOKS.length] ?? 'film';
    return r.transition(look, () => {
      if (token !== this.reel) return;
      this.reelScene = index;
      this.showScene(index, false);
    });
  }

  /** The title reel: bots play a move now and then, and the scene changes every few seconds. */
  private async runReel(token: number): Promise<void> {
    const live = () => token === this.reel && useHud.getState().screen === 'title';
    let shownAt = performance.now();
    let over = false;
    while (live()) {
      await new Promise((r) => setTimeout(r, REEL_MOVE_MS / Math.max(this.speed, 0.25)));
      if (!live()) return;
      const r = this.renderer;
      const s = this.state;
      if (!this.reelOn || document.hidden || !r || !s) {
        shownAt = performance.now();
        continue;
      }
      if (over || performance.now() - shownAt > REEL_SCENE_MS) {
        await this.changeScene(token);
        shownAt = performance.now();
        over = false;
        continue;
      }
      const bot = this.reelBots[s.current];
      if (!bot || s.winner >= 0) {
        over = true;
        continue;
      }
      const cell = bot.choose(s);
      // The reel never shows a match being won: the next scene comes instead.
      const probe = cloneMatch(s);
      applyMove(probe, cell, null);
      if (probe.winner >= 0) {
        over = true;
        continue;
      }
      const events: MatchEvent[] = [];
      applyMove(s, cell, events);
      await r.play(events);
    }
  }

  /** The match setup, with its island shown empty behind it. */
  showSetup(): void {
    this.leaveMatch();
    useHud.setState({ screen: 'setup' });
    this.preview(useHud.getState().setup);
  }

  /** The map browser, which shows each island it is asked to as it is browsed. */
  showMaps(): void {
    this.leaveMatch();
    useHud.setState({ screen: 'maps' });
    this.preview(useHud.getState().setup);
  }

  /** Shows the island of a setup with no match running, behind a menu. */
  preview(setup: MatchSetup): void {
    this.stopTimers();
    const map = mapFor(setup);
    if (this.state === null && this.island?.map.id === map.id) return;
    this.island = loadIsland(map);
    this.state = null;
    this.busy = false;
    this.renderer?.setAttract(true);
    this.show(true);
    useHud.setState({ islandName: map.name });
  }

  /** Leaves the match on show without ending it: it stays saved and can be resumed. */
  private leaveMatch(): void {
    // The title reel stops; a scene change under way clears off whatever comes next.
    this.reel++;
    this.renderer?.cancelTransition();
    this.stopTimers();
    this.setPaused(false);
    this.held = false;
    this.pausedTimerMs = null;
    this.restrict = null;
    this.onMoveShown = null;
    this.record = null;
    this.saved = null;
    this.busy = false;
    this.notify(null);
    useHud.setState({
      phase: 'playing',
      busy: false,
      chain: false,
      thinking: false,
      deadline: null,
      pending: null,
      handover: null,
      paused: false,
      reportOpen: false,
    });
  }

  // ------------------------------------------------------------ matches

  start(setup: MatchSetup, seed?: number): void {
    if (seed === undefined) {
      seed = this.nextSeed ?? randomSeed();
      this.nextSeed = null;
    }
    const map = mapFor(setup);
    const players = setup.seats.length;
    if (players < map.minPlayers || players > map.maxPlayers) {
      throw new Error(`${map.name} is for ${map.minPlayers} to ${map.maxPlayers} players`);
    }
    this.leaveMatch();
    const sameIsland = this.island?.map.id === map.id;
    this.island = sameIsland && this.island ? this.island : loadIsland(map);
    this.begin(setup, seed);
    useHud.setState({ setup });
    this.show(true);
    this.renderer?.setAttract(false);
    this.publish();
    this.autosave();
    this.next();
  }

  /** Creates the match of a setup, its bots and its record, without showing it. */
  private begin(setup: MatchSetup, seed: number): void {
    const island = this.island as Island;
    const players = setup.seats.length;
    this.state = createMatch(island.board, players, seed, rulesFor(setup));
    this.seats = [...setup.seats];
    this.bots = this.seats.map((k, seat) =>
      k === 'human' ? null : createBot(k as BotKind, botSeed(seed, seat)),
    );
    this.timerSeconds = setup.timer;
    this.busy = false;
    this.lastEvents = [];
    this.record = new MatchRecord(players, island.board.cellCount, this.state);
    this.saved = { setup, seed, moves: [] };
    useHud.setState({
      screen: 'match',
      seats: this.seats,
      islandName: island.map.name,
      timerSeconds: setup.timer,
    });
  }

  /** Resumes the saved match, if there is one. Returns whether it did. */
  async resume(): Promise<boolean> {
    const save = await loadSavedMatch();
    if (!save) return false;
    return this.resumeFrom(save);
  }

  /** Replays a saved match to where it was left, then carries on from there. */
  resumeFrom(save: SavedMatch): boolean {
    const map = mapFor(save.setup);
    this.leaveMatch();
    this.island = loadIsland(map);
    this.begin(save.setup, save.seed);
    const s = this.state as MatchState;
    try {
      for (const move of save.moves) {
        const bot = this.bots[s.current];
        // A bot's own dice move on as they did in the match, so it goes on to play the same.
        if (bot && move !== TIMED_OUT) bot.choose(s);
        const events: MatchEvent[] = [];
        if (move === TIMED_OUT) applyTimeout(s, events);
        else applyMove(s, move, events);
        this.record?.apply(events, s.turn, s);
        this.saved?.moves.push(move);
        if (s.winner >= 0) break;
      }
    } catch {
      // A save that no longer replays (an island that changed): it is dropped.
      void clearSavedMatch();
      useHud.setState({ saved: null });
      this.showTitle();
      return false;
    }
    useHud.setState({ setup: save.setup });
    this.show(true);
    this.renderer?.setAttract(false);
    this.publish();
    this.next();
    return true;
  }

  /** Back to the title screen. A match in progress stays saved. */
  quit(): void {
    this.showTitle();
  }

  /** A new match with the same setup, on the same island. */
  restart(): void {
    this.start(useHud.getState().setup);
  }

  /** Loads an arbitrary position (debug interface, lesson). Every seat is human unless given. */
  load(mapId: string, spec: PositionSpec, seats?: readonly SeatKind[]): void {
    const map = findMap(mapId);
    if (!map) throw new Error(`Unknown map ${mapId}`);
    const lesson = this.restrict !== null || this.onMoveShown !== null;
    const { restrict, onMoveShown } = this;
    this.leaveMatch();
    this.restrict = restrict;
    this.onMoveShown = onMoveShown;
    const sameIsland = this.island?.map.id === map.id;
    this.island = sameIsland && this.island ? this.island : loadIsland(map);
    const s = createPosition(this.island.board, { rules: defaultRules, ...spec });
    this.state = s;
    this.seats = seats ?? new Array<SeatKind>(spec.playerCount).fill('human');
    this.bots = this.seats.map((k, seat) =>
      k === 'human' ? null : createBot(k as BotKind, botSeed(spec.seed ?? 1, seat)),
    );
    this.timerSeconds = 0;
    this.lastEvents = [];
    this.record = new MatchRecord(spec.playerCount, this.island.board.cellCount, s);
    useHud.setState({
      screen: lesson ? 'lesson' : 'match',
      seats: this.seats,
      islandName: map.name,
      timerSeconds: 0,
    });
    // Positions are shown at once, in the default view, so tests can click straight away;
    // the lesson eases in from the menu like a match.
    this.renderer?.setAttract(false, lesson);
    this.show(lesson);
    this.publish();
    this.next();
  }

  /** Whether a human may play this cell now. */
  isPlayable(cell: number): boolean {
    const s = this.state;
    return (
      !this.busy &&
      !this.paused &&
      !this.held &&
      s !== null &&
      useHud.getState().screen !== 'title' &&
      this.seats[s.current] === 'human' &&
      isLegal(s, cell) &&
      (this.restrict?.(cell) ?? true)
    );
  }

  /** A human chose a cell. Ignored while animating or on a bot's turn; illegal cells flash. */
  async play(cell: number): Promise<boolean> {
    const s = this.state;
    if (!s || this.busy || this.paused || this.held || this.seats[s.current] !== 'human')
      return false;
    if (useHud.getState().screen === 'title') return false;
    if (!isLegal(s, cell) || !(this.restrict?.(cell) ?? true)) {
      this.renderer?.flashCell(cell);
      return false;
    }
    await this.commit(cell, (events) => applyMove(s, cell, events));
    return true;
  }

  /** Plays one choice for whoever is to play (debug interface: bypasses seat kinds). */
  async force(cell: number): Promise<boolean> {
    const s = this.state;
    if (!s || this.busy || !isLegal(s, cell)) return false;
    await this.commit(cell, (events) => applyMove(s, cell, events));
    return true;
  }

  private async commit(move: number, apply: (events: MatchEvent[]) => void): Promise<void> {
    const s = this.state;
    if (!s) return;
    this.stopTimers();
    const mover = s.current;
    const events: MatchEvent[] = [];
    apply(events);
    this.lastEvents = events;
    this.record?.apply(events, s.turn, s);
    this.saved?.moves.push(move);
    this.busy = true;
    useHud.setState({
      busy: true,
      thinking: false,
      deadline: null,
      chain: events.some((e) => e.type === 'wave'),
      pending: null,
      handover: null,
    });
    await this.renderer?.play(events);
    // The state may have been replaced while animating (restart, new match).
    if (this.state !== s) return;
    this.busy = false;
    this.publish(mover);
    this.notify(noticeFor(events));
    this.autosave();
    this.onMoveShown?.(events);
    if (this.state === s) this.next();
  }

  /** Starts what comes next: a bot's move, or the turn timer of a human. */
  private next(timerMs?: number): void {
    const s = this.state;
    if (!s || s.winner >= 0 || this.busy || this.paused || this.held) return;
    if (useHud.getState().screen === 'title') return;
    const bot = this.bots[s.current];
    if (bot) {
      useHud.setState({ thinking: true });
      const delay = this.speed === 0 ? 0 : this.botDelayMs / this.speed;
      this.botTimer = setTimeout(() => {
        if (this.state !== s || this.busy || this.paused || this.held) return;
        const cell = bot.choose(s);
        void this.commit(cell, (events) => applyMove(s, cell, events));
      }, delay);
      return;
    }
    const ms = timerMs ?? this.timerMsOverride ?? this.timerSeconds * 1000;
    if (ms > 0) {
      useHud.setState({ deadline: performance.now() + ms });
      this.turnTimer = setTimeout(() => {
        if (this.state !== s || this.busy || this.paused || this.held) return;
        void this.commit(TIMED_OUT, (events) => applyTimeout(s, events));
      }, ms);
    }
  }

  private stopTimers(): void {
    clearTimeout(this.botTimer);
    clearTimeout(this.turnTimer);
    this.botTimer = undefined;
    this.turnTimer = undefined;
  }

  // -------------------------------------------------------------- pause

  /** Pauses the match: the timers stop and the animation waits. */
  pause(): void {
    const s = this.state;
    if (this.paused || !s || s.winner >= 0) return;
    const { deadline } = useHud.getState();
    this.pausedTimerMs = deadline !== null ? Math.max(0, deadline - performance.now()) : null;
    this.stopTimers();
    this.setPaused(true);
    useHud.setState({ paused: true, deadline: null, thinking: false });
  }

  /** Carries on where the pause left off: the turn timer keeps the time it had left. */
  unpause(): void {
    if (!this.paused) return;
    this.setPaused(false);
    useHud.setState({ paused: false });
    const left = this.pausedTimerMs;
    this.pausedTimerMs = null;
    // A timer that was about to run out still leaves a moment to see the board again.
    this.next(left === null ? undefined : Math.max(left, 600));
  }

  // -------------------------------------------------------------- report

  /**
   * Opens the match report. During a match the bots and the turn timer wait
   * (the timer keeps the time it had left), while the board behind it keeps
   * moving: a move being shown plays out.
   */
  openReport(): void {
    const s = this.state;
    if (!s || useHud.getState().reportOpen) return;
    if (s.winner < 0 && !this.paused && !this.held) {
      const { deadline } = useHud.getState();
      this.pausedTimerMs = deadline !== null ? Math.max(0, deadline - performance.now()) : null;
      this.stopTimers();
      this.held = true;
      useHud.setState({ deadline: null, thinking: false });
    }
    useHud.setState({ reportOpen: true });
  }

  /** Closes the match report; the match carries on where it waited. */
  closeReport(): void {
    if (!useHud.getState().reportOpen) return;
    useHud.setState({ reportOpen: false });
    if (!this.held) return;
    this.held = false;
    const left = this.pausedTimerMs;
    this.pausedTimerMs = null;
    this.next(left === null ? undefined : Math.max(left, 600));
  }

  private setPaused(on: boolean): void {
    this.paused = on;
    this.renderer?.setPaused(on);
  }

  // ------------------------------------------------------------ autosave

  private autosave(): void {
    const s = this.state;
    const saved = this.saved;
    if (!s || !saved || !this.island) return;
    if (s.winner >= 0) {
      void clearSavedMatch().then(() => this.onSaved?.());
      useHud.setState({ saved: null });
      return;
    }
    const match: SavedMatch = {
      version: 1,
      setup: saved.setup,
      seed: saved.seed,
      moves: [...saved.moves],
      islandName: this.island.map.name,
      turn: s.turn,
      savedAt: Date.now(),
    };
    useHud.setState({ saved: summaryOf(match) });
    void saveMatch(match).then(() => this.onSaved?.());
  }

  /** Reads what the title screen can offer to resume. */
  async refreshSaved(): Promise<void> {
    const save = await loadSavedMatch();
    useHud.setState({ saved: save ? summaryOf(save) : null });
  }

  // ------------------------------------------------------------- display

  /** Shows the current position at once; `keepCamera` keeps the view where it is. */
  private show(keepCamera: boolean): void {
    const r = this.renderer;
    const island = this.island;
    if (!r || !island) return;
    const s = this.state;
    if (!s) {
      r.setIsland(island, emptyView(island.board.capacity), 'over', null, keepCamera);
      return;
    }
    let aim: Aim | null = null;
    const spell = pendingSpell(s);
    if (spell) {
      const buf = new Int32Array(island.board.cellCount);
      const targets = Array.from(buf.subarray(0, legalMoves(s, buf)));
      aim = { spell, player: s.current, targets };
    }
    r.setIsland(island, viewOfState(s), s.rules.threshold, aim, keepCamera);
  }

  private notify(text: string | null): void {
    useHud.setState({ notice: text ? { text, key: ++this.noticeKey } : null });
  }

  /** Hands the state of the match to the interface. `mover` is who just played. */
  private publish(mover = -1): void {
    const s = this.state;
    if (!s) return;
    const record = this.record;
    const humans = this.seats.filter((k) => k === 'human').length;
    const handover =
      mover >= 0 &&
      s.winner < 0 &&
      s.pending < 0 &&
      humans >= 2 &&
      mover !== s.current &&
      this.seats[mover] === 'human' &&
      this.seats[s.current] === 'human'
        ? { player: s.current, key: ++this.handoverKey }
        : null;
    useHud.setState({
      phase: s.winner >= 0 ? 'over' : 'playing',
      mode: s.rules.mode,
      current: s.current,
      eliminated: Array.from(s.eliminated, (e) => e === 1),
      outOnTurn: record ? [...record.outOnTurn] : [],
      winner: s.winner,
      winReason: winReason(s),
      turn: s.turn,
      busy: this.busy,
      chain: false,
      thinking: false,
      pending: pendingSpell(s),
      deadline: null,
      points: Array.from(s.captured),
      target: s.target,
      history: record ? record.history.map((h) => [...h]) : [],
      pawns: Array.from(s.pawns),
      claims: record ? [...record.claims] : [],
      spells: spellsOf(s),
      handover,
      recordVersion: useHud.getState().recordVersion + 1,
    });
  }
}

/** The spells on the map, with the turns each has left. */
function spellsOf(s: MatchState): SpellOnMap[] {
  const out: SpellOnMap[] = [];
  const life = s.rules.spellLifetime;
  for (let c = 0; c < s.board.cellCount; c++) {
    const k = s.spell[c] as number;
    if (k < 0) continue;
    out.push({
      cell: c,
      spell: SPELLS[k] as SpellKind,
      turnsLeft: life > 0 ? Math.max(0, life - (s.turn - (s.spellTurn[c] as number))) : null,
    });
  }
  return out;
}

/**
 * A position behind the title screen: greedy bots have played `turns` turns,
 * so the island already glows with orbs. Seeded, so it is the same every time.
 * The bots come with it, to play on from there.
 */
function demoPosition(
  island: Island,
  setup: MatchSetup,
  turns: number,
  seed: number,
): { state: MatchState; bots: Bot[] } {
  const players = Math.min(3, island.map.maxPlayers);
  const rules = gameRules(players, { spellInterval: SPELL_INTERVALS[setup.spells] });
  const s = createMatch(island.board, players, seed, rules);
  const bots = Array.from({ length: players }, (_, seat) =>
    createBot('greedy', botSeed(seed, seat)),
  );
  const copy = createMatch(island.board, players, seed, rules);
  // Never left with a spell waiting for its target: the world would show muted.
  while ((s.turn < turns || s.pending >= 0) && s.winner < 0) {
    const cell = (bots[s.current] as Bot).choose(s);
    applyMove(copy, cell, null);
    if (copy.winner >= 0) break;
    applyMove(s, cell, null);
  }
  return { state: s, bots };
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
    else if (e.type === 'eliminated') parts.push(strings.playerOut(strings.playerName(e.player)));
  }
  if (lost > 0) parts.push(strings.chainCut(lost));
  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : null;
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export const controller = new MatchController();
