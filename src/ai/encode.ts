/**
 * How the AI sees a position (development plan, M6): every input is expressed
 * relative to one player, the one whose winning chance is asked, so that one
 * network rates the position for any seat.
 *
 * The AI sees nothing a player could not: a spell that appeared at the end of
 * the turn being simulated is left out (`hiddenSpell`).
 */

import { type Board, type MatchState, NEVER_BURSTS, NO_PLAYER, NO_SPELL } from '../engine/index.ts';
import type { GraphInput, NetShape } from './net.ts';

/** Inputs per cell. */
export const CELL_FEATURES = 18;
/** Inputs for the whole position. */
export const GLOBAL_FEATURES = 19;

/** Network shapes of format 1. */
export function netShape(hidden: number, rounds: number, readout: number): NetShape {
  return { features: CELL_FEATURES, globals: GLOBAL_FEATURES, hidden, rounds, readout };
}

interface Topology {
  readonly inStart: Int32Array;
  readonly inn: Int32Array;
}

const topologies = new WeakMap<Board, Topology>();

/** The inlets of every cell: the cells that list it among their outlets. */
export function topologyOf(board: Board): Topology {
  let t = topologies.get(board);
  if (t) return t;
  const n = board.cellCount;
  const counts = new Int32Array(n + 1);
  for (let j = 0; j < board.outlets.length; j++) {
    const t2 = (board.outlets[j] as number) + 1;
    counts[t2] = (counts[t2] as number) + 1;
  }
  const inStart = new Int32Array(n + 1);
  for (let c = 0; c < n; c++) inStart[c + 1] = (inStart[c] as number) + (counts[c + 1] as number);
  const fill = inStart.slice(0, n);
  const inn = new Int32Array(board.outlets.length);
  for (let c = 0; c < n; c++) {
    for (let j = board.outletStart[c] as number; j < (board.outletStart[c + 1] as number); j++) {
      const t2 = board.outlets[j] as number;
      inn[fill[t2] as number] = c;
      fill[t2] = (fill[t2] as number) + 1;
    }
  }
  t = { inStart, inn };
  topologies.set(board, t);
  return t;
}

/**
 * A spell the player could not have seen yet: the one that appeared when the
 * turn being simulated closed. After a closed turn `s.turn` has moved on, so it
 * carries the new turn number; while a spell waits for its target the turn is
 * still open and nothing new has appeared.
 */
export function hiddenSpell(s: MatchState, cell: number): boolean {
  return s.pending === NO_SPELL && s.turn > 0 && (s.spellTurn[cell] as number) === s.turn;
}

/** A reusable input buffer for one board size. */
export class Encoder {
  private x = new Float64Array(0);
  private readonly g = new Float64Array(GLOBAL_FEATURES);
  private board: Board | null = null;
  private input: { -readonly [K in keyof GraphInput]: GraphInput[K] } | null = null;

  /** The inputs of `s` relative to `player`. The buffer is reused by the next call. */
  encode(s: MatchState, player: number): GraphInput {
    const board = s.board;
    const n = board.cellCount;
    if (this.board !== board) {
      if (this.x.length < n * CELL_FEATURES) this.x = new Float64Array(n * CELL_FEATURES);
      const topo = topologyOf(board);
      this.board = board;
      this.input = {
        n,
        x: this.x,
        alive: s.alive,
        outStart: board.outletStart,
        out: board.outlets,
        inStart: topo.inStart,
        inn: topo.inn,
        g: this.g,
      };
    }
    const input = this.input as { -readonly [K in keyof GraphInput]: GraphInput[K] };
    input.alive = s.alive;
    fillInputs(s, player, this.x, this.g);
    return input;
  }
}

/** Writes the cell inputs (`n × CELL_FEATURES`) and the global inputs of `s` for `player`. */
export function fillInputs(s: MatchState, player: number, x: Float64Array, g: Float64Array): void {
  const { board, owner, count, alive, capacity, limit, spell } = s;
  const n = board.cellCount;
  const mover = s.winner === NO_PLAYER ? s.current : NO_PLAYER;
  let minH = Infinity;
  let maxH = -Infinity;
  for (let c = 0; c < n; c++) {
    if (!alive[c]) continue;
    const h = board.height[c] as number;
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const span = maxH > minH ? maxH - minH : 1;
  let aliveCells = 0;
  let myCells = 0;
  let visibleSpells = 0;
  const cellsOf = cellScratch(s.playerCount);
  cellsOf.fill(0);
  for (let c = 0; c < n; c++) {
    const b = c * CELL_FEATURES;
    for (let f = 0; f < CELL_FEATURES; f++) x[b + f] = 0;
    if (!alive[c]) continue;
    aliveCells++;
    const cap = capacity[c] as number;
    const lim = limit[c] as number;
    const k = count[c] as number;
    const o = owner[c] as number;
    x[b] = 1;
    x[b + 1] = cap / 4;
    x[b + 2] = cap === 0 ? 1 : 0;
    x[b + 3] = ((board.height[c] as number) - minH) / span;
    const sp = spell[c] as number;
    if (sp !== NO_SPELL && !hiddenSpell(s, c)) {
      x[b + 4 + sp] = 1;
      visibleSpells++;
    }
    if (o === NO_PLAYER) continue;
    cellsOf[o] = (cellsOf[o] as number) + 1;
    const need = lim === NEVER_BURSTS ? 99 : lim + 1 - k;
    const at = o === player ? 8 : 12;
    if (o === player) myCells++;
    x[b + at] = 1;
    x[b + at + 1] = k / 4;
    x[b + at + 2] = need === 1 ? 1 : 0;
    x[b + at + 3] = need === 2 ? 1 : 0;
    if (o !== player && o === mover) {
      x[b + 16] = 1;
      x[b + 17] = need === 1 ? 1 : 0;
    }
  }

  let total = 0;
  let enemyPawns = 0;
  let enemyCells = 0;
  let enemyPoints = 0;
  let inMatch = 0;
  let unplayed = 0;
  for (let q = 0; q < s.playerCount; q++) {
    total += s.pawns[q] as number;
    if (s.eliminated[q]) continue;
    inMatch++;
    if (q === player) continue;
    if (!s.played[q]) unplayed++;
    enemyPawns = Math.max(enemyPawns, s.pawns[q] as number);
    enemyCells = Math.max(enemyCells, cellsOf[q] as number);
    enemyPoints = Math.max(enemyPoints, s.captured[q] as number);
  }
  const points = s.rules.mode === 'points';
  g.fill(0);
  g[0] = 1;
  g[1] = mover === player ? 1 : 0;
  if (s.pending !== NO_SPELL) {
    // Remove, Pulverize and Convert are spells 1 to 3.
    g[1 + s.pending] = 1;
  }
  g[5] = inMatch / 6;
  g[6] = inMatch === 2 ? 1 : 0;
  g[7] = total > 0 ? (s.pawns[player] as number) / total : 0;
  g[8] = total > 0 ? enemyPawns / total : 0;
  g[9] = aliveCells > 0 ? myCells / aliveCells : 0;
  g[10] = aliveCells > 0 ? enemyCells / aliveCells : 0;
  g[11] = s.played[player] ? 1 : 0;
  g[12] = unplayed / 5;
  g[13] = aliveCells / 100;
  g[14] = Math.min(1, s.turn / 300);
  g[15] = points ? 1 : 0;
  g[16] = points ? Math.min(1, (s.captured[player] as number) / s.target) : 0;
  g[17] = points ? Math.min(1, enemyPoints / s.target) : 0;
  g[18] = visibleSpells / 3;
}

let cellsBuf = new Int32Array(6);
function cellScratch(players: number): Int32Array {
  if (cellsBuf.length < players) cellsBuf = new Int32Array(players);
  return cellsBuf;
}
