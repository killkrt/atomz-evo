/**
 * Match state and the core rules (concept §3): placement, bursts resolved in
 * waves, capture, elimination and victory.
 *
 * The state is mutable and held in flat typed arrays for speed; `applyMove`
 * changes it in place. Use `cloneMatch` to keep a copy.
 */

import type { Board } from './board.ts';
import type { MatchEvent } from './events.ts';
import { seedState } from './rng.ts';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const NO_PLAYER = -1;

export interface MatchState {
  readonly board: Board;
  readonly playerCount: number;
  /** Owner of each cell, or -1 when empty. */
  readonly owner: Int8Array;
  /** Pawns on each cell. */
  readonly count: Int32Array;
  /** Pawns each player has on the map. */
  readonly pawns: Int32Array;
  /** 1 once the player has played their first turn. */
  readonly played: Uint8Array;
  /** 1 once the player is out of the match. */
  readonly eliminated: Uint8Array;
  /** Player whose turn it is. */
  current: number;
  /** Moves played so far. */
  turn: number;
  /** Winner, or -1 while the match is running. */
  winner: number;
  /** Seeded generator state. */
  rng: number;
}

export function createMatch(board: Board, playerCount: number, seed: number): MatchState {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(`A match needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  if (board.cellCount < playerCount) {
    throw new Error('The board has fewer cells than players');
  }
  return {
    board,
    playerCount,
    owner: new Int8Array(board.cellCount).fill(NO_PLAYER),
    count: new Int32Array(board.cellCount),
    pawns: new Int32Array(playerCount),
    played: new Uint8Array(playerCount),
    eliminated: new Uint8Array(playerCount),
    current: 0,
    turn: 0,
    winner: NO_PLAYER,
    rng: seedState(seed),
  };
}

export function cloneMatch(s: MatchState): MatchState {
  return {
    board: s.board,
    playerCount: s.playerCount,
    owner: s.owner.slice(),
    count: s.count.slice(),
    pawns: s.pawns.slice(),
    played: s.played.slice(),
    eliminated: s.eliminated.slice(),
    current: s.current,
    turn: s.turn,
    winner: s.winner,
    rng: s.rng,
  };
}

export function isOver(s: MatchState): boolean {
  return s.winner !== NO_PLAYER;
}

export function isLegal(s: MatchState, cell: number): boolean {
  if (s.winner !== NO_PLAYER) return false;
  if (!Number.isInteger(cell) || cell < 0 || cell >= s.board.cellCount) return false;
  const o = s.owner[cell] as number;
  return o === NO_PLAYER || o === s.current;
}

/** Writes the legal cells into `out` and returns how many there are. */
export function legalMoves(s: MatchState, out: Int32Array): number {
  if (s.winner !== NO_PLAYER) return 0;
  const { owner } = s;
  const me = s.current;
  let n = 0;
  for (let c = 0; c < owner.length; c++) {
    const o = owner[c] as number;
    if (o === NO_PLAYER || o === me) out[n++] = c;
  }
  return n;
}

/** Players still in the match, in turn order. */
export function playersIn(s: MatchState): number[] {
  const list: number[] = [];
  for (let p = 0; p < s.playerCount; p++) if (!s.eliminated[p]) list.push(p);
  return list;
}

/** Per-board scratch buffers, so that a move allocates nothing when events are off. */
interface Scratch {
  frontier: Int32Array;
  next: Int32Array;
  keys: Int32Array;
  stamp: Int32Array;
  stampValue: number;
  /** Positions seen during the current chain: hash → packed copies with that hash. */
  seen: Map<number, Int32Array[]>;
}

const scratchByBoard = new WeakMap<Board, Scratch>();

function scratchFor(board: Board): Scratch {
  let s = scratchByBoard.get(board);
  if (!s) {
    const n = board.cellCount;
    s = {
      frontier: new Int32Array(n),
      next: new Int32Array(n),
      keys: new Int32Array(n),
      stamp: new Int32Array(n),
      stampValue: 0,
      seen: new Map(),
    };
    scratchByBoard.set(board, s);
  }
  return s;
}

/** Two independent 32-bit mixes of one cell's contents, for the position hash. */
function mixA(cell: number, owner: number, count: number): number {
  let h =
    Math.imul(cell + 1, 0x9e3779b1) ^
    Math.imul(owner + 2, 0x85ebca77) ^
    Math.imul(count + 1, 0xc2b2ae3d);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

function mixB(cell: number, owner: number, count: number): number {
  let h =
    Math.imul(cell + 7, 0x27d4eb2f) ^
    Math.imul(owner + 3, 0x165667b1) ^
    Math.imul(count + 5, 0xd3a2646c);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Plays one pawn for the current player on `cell` and resolves the chain
 * reaction. Pushes events into `events` unless it is null. Returns the number
 * of waves. Throws on an illegal move.
 */
export function applyMove(s: MatchState, cell: number, events: MatchEvent[] | null): number {
  if (!isLegal(s, cell)) throw new Error(`Illegal move ${cell} for player ${s.current}`);
  const { owner, count, pawns } = s;
  const { capacity } = s.board;
  const me = s.current;
  const n = s.playerCount;

  owner[cell] = me;
  count[cell] = (count[cell] as number) + 1;
  pawns[me] = (pawns[me] as number) + 1;
  s.played[me] = 1;
  events?.push({ type: 'placed', cell, player: me, count: count[cell] as number });

  let waves = 0;
  const cap0 = capacity[cell] as number;
  if (cap0 > 0 && (count[cell] as number) > cap0) {
    waves = resolveChain(s, cell, events);
  }

  s.turn++;
  if (s.winner === NO_PLAYER) {
    let p = me;
    for (let i = 0; i < n; i++) {
      p = (p + 1) % n;
      if (!s.eliminated[p]) break;
    }
    s.current = p;
    events?.push({ type: 'turn', player: p, turn: s.turn });
  }
  return waves;
}

function resolveChain(s: MatchState, start: number, events: MatchEvent[] | null): number {
  const { board, owner, count, pawns, played, eliminated } = s;
  const { capacity, outletStart, outlets, cellCount } = board;
  const me = s.current;
  const n = s.playerCount;
  const sc = scratchFor(board);
  const { frontier, next, keys, stamp } = sc;

  // Position hash, kept up to date incrementally, to detect an endless chain.
  let ha = 0;
  let hb = 0;
  for (let c = 0; c < cellCount; c++) {
    const o = owner[c] as number;
    const k = count[c] as number;
    ha = (ha + mixA(c, o, k)) >>> 0;
    hb = (hb + mixB(c, o, k)) >>> 0;
  }
  const seen = sc.seen;
  seen.clear();
  seen.set(ha * 2097152 + (hb >>> 11), [packPosition(owner, count)]);

  frontier[0] = start;
  let size = 1;
  let wave = 0;

  while (size > 0) {
    wave++;
    // Resolution order: by owner in turn order from the active player, then by cell.
    if (size > 1) {
      for (let i = 0; i < size; i++) {
        const c = frontier[i] as number;
        const rel = ((owner[c] as number) - me + n) % n;
        keys[i] = rel * cellCount + c;
      }
      const sorted = keys.subarray(0, size).sort();
      for (let i = 0; i < size; i++) frontier[i] = (sorted[i] as number) % cellCount;
    }
    if (events)
      events.push({ type: 'wave', index: wave, cells: Array.from(frontier.subarray(0, size)) });

    sc.stampValue++;
    const mark = sc.stampValue;
    let nextSize = 0;

    for (let i = 0; i < size; i++) {
      const b = frontier[i] as number;
      const o = owner[b] as number;
      const cap = capacity[b] as number;
      const before = count[b] as number;
      // A cell captured earlier in this same wave may no longer be overloaded.
      if (before <= cap) continue;
      count[b] = before - cap;
      ha = (ha - mixA(b, o, before) + mixA(b, o, before - cap)) >>> 0;
      hb = (hb - mixB(b, o, before) + mixB(b, o, before - cap)) >>> 0;
      const from = outletStart[b] as number;
      const to = outletStart[b + 1] as number;
      if (events) {
        events.push({
          type: 'burst',
          wave,
          cell: b,
          player: o,
          targets: Array.from(outlets.subarray(from, to)),
          remaining: before - cap,
        });
      }
      if (stamp[b] !== mark) {
        stamp[b] = mark;
        next[nextSize++] = b;
      }
      for (let j = from; j < to; j++) {
        const t = outlets[j] as number;
        const prev = owner[t] as number;
        const k = count[t] as number;
        ha = (ha - mixA(t, prev, k) + mixA(t, o, k + 1)) >>> 0;
        hb = (hb - mixB(t, prev, k) + mixB(t, o, k + 1)) >>> 0;
        if (prev !== o) {
          if (prev !== NO_PLAYER) pawns[prev] = (pawns[prev] as number) - k;
          pawns[o] = (pawns[o] as number) + k;
          owner[t] = o;
          events?.push({ type: 'captured', wave, cell: t, from: prev, to: o, pawns: k });
        }
        count[t] = k + 1;
        events?.push({ type: 'transferred', wave, from: b, to: t, player: o, count: k + 1 });
        if (stamp[t] !== mark) {
          stamp[t] = mark;
          next[nextSize++] = t;
        }
      }
    }

    // Elimination: a player who has played and has no pawns left is out.
    let alive = 0;
    let last = NO_PLAYER;
    for (let p = 0; p < n; p++) {
      if (eliminated[p]) continue;
      if (played[p] && pawns[p] === 0) {
        eliminated[p] = 1;
        events?.push({ type: 'eliminated', player: p, wave });
        continue;
      }
      alive++;
      last = p;
    }
    if (alive === 1) {
      // Only one player left: the chain stops at once and the match is won.
      s.winner = last;
      events?.push({ type: 'won', player: last });
      return wave;
    }

    // Next wave: every touched cell that is over capacity.
    size = 0;
    for (let i = 0; i < nextSize; i++) {
      const c = next[i] as number;
      const cap = capacity[c] as number;
      if (cap > 0 && (count[c] as number) > cap) frontier[size++] = c;
    }
    if (size === 0) break;

    const key = ha * 2097152 + (hb >>> 11);
    const packed = packPosition(owner, count);
    const same = seen.get(key);
    if (same?.some((p) => samePosition(p, packed))) {
      cutEndlessChain(s, wave, events);
      break;
    }
    if (same) same.push(packed);
    else seen.set(key, [packed]);
  }
  return wave;
}

/** One number per cell: its count and owner. Owners are -1..5, so 3 bits hold them. */
function packPosition(owner: Int8Array, count: Int32Array): Int32Array {
  const out = new Int32Array(count.length);
  for (let c = 0; c < count.length; c++)
    out[c] = (count[c] as number) * 8 + (owner[c] as number) + 1;
  return out;
}

function samePosition(a: Int32Array, b: Int32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The chain has returned to a position it was already in, so it would repeat
 * forever. Each overloaded cell drops back to its capacity; the excess pawns
 * are removed from the map.
 */
function cutEndlessChain(s: MatchState, wave: number, events: MatchEvent[] | null): void {
  const { board, owner, count, pawns } = s;
  const { capacity, cellCount } = board;
  const cut: { cell: number; removed: number }[] = [];
  for (let c = 0; c < cellCount; c++) {
    const cap = capacity[c] as number;
    const k = count[c] as number;
    if (cap > 0 && k > cap) {
      const o = owner[c] as number;
      count[c] = cap;
      pawns[o] = (pawns[o] as number) - (k - cap);
      cut.push({ cell: c, removed: k - cap });
    }
  }
  events?.push({ type: 'chainCut', wave, cells: cut });
}

export interface PositionSpec {
  readonly playerCount: number;
  /** Occupied cells; every other cell is empty. */
  readonly cells: ReadonlyArray<{
    readonly cell: number;
    readonly owner: number;
    readonly count: number;
  }>;
  readonly current?: number;
  /** Players who have played their first turn. Defaults to every player. */
  readonly played?: readonly number[];
  readonly turn?: number;
  readonly seed?: number;
}

/**
 * Builds an arbitrary position, for tests, tools and the debug interface.
 * Players who have played and own no pawns are marked eliminated.
 */
export function createPosition(board: Board, spec: PositionSpec): MatchState {
  const s = createMatch(board, spec.playerCount, spec.seed ?? 1);
  for (const { cell, owner, count } of spec.cells) {
    if (cell < 0 || cell >= board.cellCount) throw new Error(`No cell ${cell}`);
    if (owner < 0 || owner >= spec.playerCount) throw new Error(`No player ${owner}`);
    if (!Number.isInteger(count) || count < 1) throw new Error(`Invalid count ${count}`);
    s.owner[cell] = owner;
    s.count[cell] = count;
    s.pawns[owner] = (s.pawns[owner] as number) + count;
  }
  const played = spec.played ?? Array.from({ length: spec.playerCount }, (_, p) => p);
  for (const p of played) s.played[p] = 1;
  let alive = 0;
  let last = NO_PLAYER;
  for (let p = 0; p < spec.playerCount; p++) {
    if (s.played[p] && s.pawns[p] === 0) s.eliminated[p] = 1;
    else {
      alive++;
      last = p;
    }
  }
  if (alive === 1) s.winner = last;
  s.current = spec.current ?? 0;
  if (s.eliminated[s.current]) throw new Error('The current player is eliminated');
  s.turn = spec.turn ?? 0;
  return s;
}
