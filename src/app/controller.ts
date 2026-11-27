/**
 * The match controller owns the engine state, feeds the events of each move
 * to the renderer and accepts the next move only once the animation is over.
 */

import {
  applyMove,
  type Board,
  createMatch,
  createPosition,
  isLegal,
  type MatchEvent,
  type MatchState,
  type PositionSpec,
} from '../engine/index.ts';
import { boardFromMap, findMap, type MapDefinition, testMaps } from '../maps/index.ts';
import type { GreyboxRenderer } from '../render/greybox.ts';
import { emptyView } from '../render/viewModel.ts';
import { type MatchSetup, useHud } from './store.ts';
import { strings } from './strings.ts';

export class MatchController {
  private renderer: GreyboxRenderer | null = null;
  private state: MatchState | null = null;
  private board: Board | null = null;
  private map: MapDefinition | null = null;
  private busy = false;
  private lastEvents: MatchEvent[] = [];

  attach(renderer: GreyboxRenderer): void {
    this.renderer = renderer;
    if (this.board && this.state) renderer.setBoard(this.board, viewOf(this.state));
  }

  detach(): void {
    this.renderer = null;
  }

  get match(): MatchState | null {
    return this.state;
  }

  get events(): readonly MatchEvent[] {
    return this.lastEvents;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /** Shows a map with no match running, behind the setup panel. */
  preview(mapId: string): void {
    const map = findMap(mapId) ?? (testMaps[0] as MapDefinition);
    this.map = map;
    this.board = boardFromMap(map);
    this.state = null;
    this.busy = false;
    this.renderer?.setBoard(this.board, emptyView(this.board.cellCount));
  }

  start(setup: MatchSetup, seed = randomSeed()): void {
    const map = findMap(setup.mapId);
    if (!map) throw new Error(`Unknown map ${setup.mapId}`);
    const players = Math.min(map.maxPlayers, Math.max(map.minPlayers, setup.players));
    if (this.map !== map || !this.board) {
      this.map = map;
      this.board = boardFromMap(map);
    }
    this.state = createMatch(this.board, players, seed);
    this.busy = false;
    this.lastEvents = [];
    this.renderer?.setBoard(this.board, emptyView(this.board.cellCount));
    this.notify(null);
    useHud.setState({ phase: 'playing', setup: { mapId: map.id, players } });
    this.publish();
  }

  /** Ends the match in progress and returns to the setup panel. */
  toSetup(): void {
    const { setup } = useHud.getState();
    this.preview(setup.mapId);
    this.notify(null);
    useHud.setState({ phase: 'setup', busy: false, chain: false });
  }

  restart(): void {
    const { setup } = useHud.getState();
    this.start(setup);
  }

  /** Loads an arbitrary position (debug interface). */
  load(mapId: string, spec: PositionSpec): void {
    const map = findMap(mapId);
    if (!map) throw new Error(`Unknown map ${mapId}`);
    this.map = map;
    this.board = boardFromMap(map);
    this.state = createPosition(this.board, spec);
    this.busy = false;
    this.lastEvents = [];
    this.renderer?.setBoard(this.board, viewOf(this.state));
    useHud.setState({
      phase: this.state.winner >= 0 ? 'over' : 'playing',
      setup: { mapId, players: spec.playerCount },
    });
    this.publish();
  }

  isPlayable(cell: number): boolean {
    return !this.busy && this.state !== null && isLegal(this.state, cell);
  }

  /** A player chose a cell. Ignored while animating; illegal cells flash. */
  async play(cell: number): Promise<boolean> {
    const s = this.state;
    if (!s || this.busy) return false;
    if (!isLegal(s, cell)) {
      this.renderer?.flashCell(cell);
      return false;
    }
    const events: MatchEvent[] = [];
    applyMove(s, cell, events);
    this.lastEvents = events;
    this.busy = true;
    useHud.setState({ busy: true, chain: events.some((e) => e.type === 'wave') });
    await this.renderer?.play(events);
    // The state may have been replaced while animating (restart).
    if (this.state !== s) return true;
    this.busy = false;
    this.publish();
    let lost = 0;
    for (const e of events) if (e.type === 'chainCut') for (const c of e.cells) lost += c.removed;
    this.notify(lost > 0 ? strings.chainCut(lost) : null);
    return true;
  }

  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  private notify(text: string | null): void {
    clearTimeout(this.noticeTimer);
    useHud.setState({ notice: text });
    if (text) this.noticeTimer = setTimeout(() => useHud.setState({ notice: null }), 4000);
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
    });
  }
}

function viewOf(s: MatchState) {
  return { owner: s.owner.slice(), count: s.count.slice() };
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export const controller = new MatchController();
