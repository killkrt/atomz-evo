/**
 * Match state and rules (concept §3 and §4): placement, bursts resolved in
 * waves, capture, elimination and victory, spells and their targets.
 *
 * The state is mutable and held in flat typed arrays for speed; `applyMove`
 * changes it in place. Use `cloneMatch` or `copyMatchInto` to keep a copy.
 *
 * A turn is one placement. When the pawn lands on a spell that needs a target,
 * the turn stays open (`pending`) until the same player chooses the target with
 * a second `applyMove`; `legalMoves` then lists the possible targets.
 */

import type { Board } from './board.ts';
import type { MatchEvent, WinReason } from './events.ts';
import { nextInt, seedState } from './rng.ts';
import {
  type BurstThreshold,
  CONVERT,
  defaultRules,
  type MatchRules,
  NO_SPELL,
  needsTarget,
  PULVERIZE,
  REMOVE,
  SKIP,
  SPELLS,
  type SpellKind,
  validateRules,
} from './rules.ts';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const NO_PLAYER = -1;
/** The limit of a cell without outlets: it never bursts. */
export const NEVER_BURSTS = 0x3fffffff;
/** Values of `winReason`. */
export const WON_LAST = 1;
export const WON_ON_POINTS = 2;

/**
 * The points target of a board: the total capacity of its cells (concept §3.6).
 * At least 1, so that a board without a single outlet is not won before it starts.
 */
export function pointsTarget(board: Board): number {
  let t = 0;
  for (const c of board.capacity) t += c;
  return Math.max(1, t);
}

/** How the match was won, by name, or null while it runs. */
export function winReason(s: MatchState): WinReason | null {
  return s.winReason === WON_LAST ? 'last' : s.winReason === WON_ON_POINTS ? 'points' : null;
}

export interface MatchState {
  readonly board: Board;
  readonly rules: MatchRules;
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
  /** 1 while the cell is on the map, 0 once it has been pulverized. */
  readonly alive: Uint8Array;
  /** Outlets each cell has now: a pulverized cell is no longer anyone's outlet. */
  readonly capacity: Int32Array;
  /** Most pawns a cell holds at rest; it bursts as soon as it holds more. */
  readonly limit: Int32Array;
  /** Spell on each cell (index into SPELLS), or -1. */
  readonly spell: Int8Array;
  /** Turn on which each spell appeared. */
  readonly spellTurn: Int32Array;
  /**
   * Enemy pawns each player has captured (concept §3.6 and §3.7): the pawns already
   * on an opponent's cell that a burst of theirs took, and the pawns they converted.
   * Never decreases. In the points mode these are the points.
   */
  readonly captured: Int32Array;
  /** Points that win a points-mode match: the island's total capacity at the start. */
  readonly target: number;
  /** Player whose turn it is. */
  current: number;
  /** Turns played so far. */
  turn: number;
  /** Winner, or -1 while the match is running. */
  winner: number;
  /** How the match was won: 0 while it runs, then WON_LAST or WON_ON_POINTS. */
  winReason: number;
  /** Spell waiting for the current player to choose its target, or -1. */
  pending: number;
  /** Spells on the map now. */
  spellsOnMap: number;
  /** Turns until the next spell is due. */
  spellCountdown: number;
  /** Seeded generator state: spell spawns and timed-out turns draw from it. */
  rng: number;
}

/** Most pawns a cell with this many outlets holds at rest under a burst threshold. */
export function limitFor(capacity: number, threshold: BurstThreshold): number {
  if (capacity <= 0) return NEVER_BURSTS;
  return threshold === 'at' ? capacity - 1 : capacity;
}

export function createMatch(
  board: Board,
  playerCount: number,
  seed: number,
  rules: MatchRules = defaultRules,
): MatchState {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(`A match needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  if (board.cellCount < playerCount) {
    throw new Error('The board has fewer cells than players');
  }
  validateRules(rules);
  const n = board.cellCount;
  const capacity = board.capacity.slice();
  const limit = new Int32Array(n);
  for (let c = 0; c < n; c++) limit[c] = limitFor(capacity[c] as number, rules.threshold);
  const s: MatchState = {
    board,
    rules,
    playerCount,
    owner: new Int8Array(n).fill(NO_PLAYER),
    count: new Int32Array(n),
    pawns: new Int32Array(playerCount),
    played: new Uint8Array(playerCount),
    eliminated: new Uint8Array(playerCount),
    alive: new Uint8Array(n).fill(1),
    capacity,
    limit,
    spell: new Int8Array(n).fill(NO_SPELL),
    spellTurn: new Int32Array(n),
    captured: new Int32Array(playerCount),
    target: pointsTarget(board),
    current: 0,
    turn: 0,
    winner: NO_PLAYER,
    winReason: 0,
    pending: NO_SPELL,
    spellsOnMap: 0,
    spellCountdown: 0,
    rng: seedState(seed),
  };
  if (rules.spellInterval > 0) s.spellCountdown = drawInterval(s);
  return s;
}

export function cloneMatch(s: MatchState): MatchState {
  return {
    board: s.board,
    rules: s.rules,
    playerCount: s.playerCount,
    owner: s.owner.slice(),
    count: s.count.slice(),
    pawns: s.pawns.slice(),
    played: s.played.slice(),
    eliminated: s.eliminated.slice(),
    alive: s.alive.slice(),
    capacity: s.capacity.slice(),
    limit: s.limit.slice(),
    spell: s.spell.slice(),
    spellTurn: s.spellTurn.slice(),
    captured: s.captured.slice(),
    target: s.target,
    current: s.current,
    turn: s.turn,
    winner: s.winner,
    winReason: s.winReason,
    pending: s.pending,
    spellsOnMap: s.spellsOnMap,
    spellCountdown: s.spellCountdown,
    rng: s.rng,
  };
}

/** Copies `src` into `dst` without allocating. Both must share board, rules and player count. */
export function copyMatchInto(dst: MatchState, src: MatchState): void {
  if (dst.board !== src.board || dst.playerCount !== src.playerCount || dst.rules !== src.rules) {
    throw new Error('copyMatchInto needs two states of the same match');
  }
  dst.owner.set(src.owner);
  dst.count.set(src.count);
  dst.pawns.set(src.pawns);
  dst.played.set(src.played);
  dst.eliminated.set(src.eliminated);
  dst.alive.set(src.alive);
  dst.capacity.set(src.capacity);
  dst.limit.set(src.limit);
  dst.spell.set(src.spell);
  dst.spellTurn.set(src.spellTurn);
  dst.captured.set(src.captured);
  dst.current = src.current;
  dst.turn = src.turn;
  dst.winner = src.winner;
  dst.winReason = src.winReason;
  dst.pending = src.pending;
  dst.spellsOnMap = src.spellsOnMap;
  dst.spellCountdown = src.spellCountdown;
  dst.rng = src.rng;
}

export function isOver(s: MatchState): boolean {
  return s.winner !== NO_PLAYER;
}

/** Whether `cell` is a possible target of `spell` for the current player. */
function isTarget(s: MatchState, spell: number, cell: number): boolean {
  if (!s.alive[cell]) return false;
  switch (spell) {
    case REMOVE:
      return (s.count[cell] as number) > 0;
    case CONVERT: {
      const o = s.owner[cell] as number;
      return o !== NO_PLAYER && o !== s.current;
    }
    case PULVERIZE:
      return true;
    default:
      return false;
  }
}

export function isLegal(s: MatchState, cell: number): boolean {
  if (s.winner !== NO_PLAYER) return false;
  if (!Number.isInteger(cell) || cell < 0 || cell >= s.board.cellCount) return false;
  if (s.pending !== NO_SPELL) return isTarget(s, s.pending, cell);
  if (!s.alive[cell]) return false;
  const o = s.owner[cell] as number;
  return o === NO_PLAYER || o === s.current;
}

/**
 * Writes the legal choices into `out` and returns how many there are: cells to
 * place on, or the possible targets while a spell waits for one.
 */
export function legalMoves(s: MatchState, out: Int32Array): number {
  if (s.winner !== NO_PLAYER) return 0;
  const n = s.board.cellCount;
  let k = 0;
  if (s.pending !== NO_SPELL) {
    for (let c = 0; c < n; c++) if (isTarget(s, s.pending, c)) out[k++] = c;
    return k;
  }
  const { owner, alive } = s;
  const me = s.current;
  for (let c = 0; c < n; c++) {
    if (!alive[c]) continue;
    const o = owner[c] as number;
    if (o === NO_PLAYER || o === me) out[k++] = c;
  }
  return k;
}

function hasPlacement(s: MatchState, player: number): boolean {
  const { owner, alive } = s;
  for (let c = 0; c < owner.length; c++) {
    if (!alive[c]) continue;
    const o = owner[c] as number;
    if (o === NO_PLAYER || o === player) return true;
  }
  return false;
}

/** Players still in the match, in turn order. */
export function playersIn(s: MatchState): number[] {
  const list: number[] = [];
  for (let p = 0; p < s.playerCount; p++) if (!s.eliminated[p]) list.push(p);
  return list;
}

/** The spell waiting for a target, by name, or null. */
export function pendingSpell(s: MatchState): SpellKind | null {
  return s.pending === NO_SPELL ? null : (SPELLS[s.pending] as SpellKind);
}

/** Per-board scratch buffers, so that a move allocates nothing when events are off. */
interface Scratch {
  frontier: Int32Array;
  next: Int32Array;
  keys: Int32Array;
  stamp: Int32Array;
  moves: Int32Array;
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
      moves: new Int32Array(n),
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
 * Plays one choice for the current player and resolves everything it sets off:
 * a placement and its chain reaction, or the target of a spell waiting for one.
 * Pushes events into `events` unless it is null. Returns the number of waves.
 * Throws on an illegal choice.
 */
export function applyMove(s: MatchState, cell: number, events: MatchEvent[] | null): number {
  if (!isLegal(s, cell)) throw new Error(`Illegal move ${cell} for player ${s.current}`);
  if (s.pending !== NO_SPELL) return applyTarget(s, cell, events);
  const { owner, count, pawns } = s;
  const me = s.current;

  owner[cell] = me;
  count[cell] = (count[cell] as number) + 1;
  pawns[me] = (pawns[me] as number) + 1;
  s.played[me] = 1;
  events?.push({ type: 'placed', cell, player: me, count: count[cell] as number });

  const spell = s.spell[cell] as number;
  if (spell !== NO_SPELL) {
    s.spell[cell] = NO_SPELL;
    s.spellsOnMap--;
    events?.push({ type: 'spellActivated', cell, spell: SPELLS[spell] as SpellKind, player: me });
  }

  let waves = 0;
  if ((count[cell] as number) > (s.limit[cell] as number)) {
    scratchFor(s.board).frontier[0] = cell;
    waves = resolveChain(s, 1, events);
  }
  if (s.winner === NO_PLAYER && needsTarget(spell)) {
    const kind = SPELLS[spell] as SpellKind;
    // A player whose own move left them without pawns (a cut chain under the `at`
    // threshold) is out of the match and cannot aim: the spell is lost.
    if (!s.eliminated[me] && hasTarget(s, spell)) {
      s.pending = spell;
      if (events) {
        const buf = scratchFor(s.board).moves;
        const k = legalMoves(s, buf);
        events.push({
          type: 'targetRequested',
          player: me,
          spell: kind,
          targets: Array.from(buf.subarray(0, k)),
        });
      }
      return waves;
    }
    events?.push({ type: 'spellFizzled', player: me, spell: kind });
  }
  finishTurn(s, spell === SKIP, events);
  return waves;
}

/**
 * The turn timer ran out: plays a random legal choice for the current player,
 * drawn from the match's own generator. Returns the cell that was played.
 */
export function applyTimeout(s: MatchState, events: MatchEvent[] | null): number {
  if (s.winner !== NO_PLAYER) throw new Error('The match is over');
  const buf = scratchFor(s.board).moves;
  const n = legalMoves(s, buf);
  if (n === 0) throw new Error('No legal move');
  const cell = buf[nextInt(s, n)] as number;
  events?.push({ type: 'timedOut', player: s.current });
  applyMove(s, cell, events);
  return cell;
}

function hasTarget(s: MatchState, spell: number): boolean {
  for (let c = 0; c < s.board.cellCount; c++) if (isTarget(s, spell, c)) return true;
  return false;
}

function applyTarget(s: MatchState, cell: number, events: MatchEvent[] | null): number {
  const spell = s.pending;
  s.pending = NO_SPELL;
  const { owner, count, pawns } = s;
  const me = s.current;
  events?.push({ type: 'targetChosen', player: me, spell: SPELLS[spell] as SpellKind, cell });
  let size = 0;
  if (spell === REMOVE) {
    const o = owner[cell] as number;
    const k = (count[cell] as number) - 1;
    count[cell] = k;
    pawns[o] = (pawns[o] as number) - 1;
    if (k === 0) owner[cell] = NO_PLAYER;
    events?.push({ type: 'pawnRemoved', cell, player: o, count: k });
  } else if (spell === CONVERT) {
    const o = owner[cell] as number;
    const k = count[cell] as number;
    owner[cell] = me;
    pawns[o] = (pawns[o] as number) - k;
    pawns[me] = (pawns[me] as number) + k;
    s.captured[me] = (s.captured[me] as number) + k;
    events?.push({ type: 'converted', cell, from: o, to: me, pawns: k });
  } else {
    size = pulverize(s, cell, events);
  }
  let waves = 0;
  if (!checkEliminations(s, 0, events) && !checkTarget(s, events) && size > 0)
    waves = resolveChain(s, size, events);
  finishTurn(s, false, events);
  return waves;
}

/**
 * Removes a cell from the map for good. Every cell that had it as an outlet
 * loses one point of capacity. Fills the scratch frontier with the cells now
 * over their limit and returns how many there are.
 */
function pulverize(s: MatchState, cell: number, events: MatchEvent[] | null): number {
  const { board, owner, count, pawns, capacity, limit, alive } = s;
  const o = owner[cell] as number;
  const k = count[cell] as number;
  if (o !== NO_PLAYER) pawns[o] = (pawns[o] as number) - k;
  owner[cell] = NO_PLAYER;
  count[cell] = 0;
  alive[cell] = 0;
  const lost = s.spell[cell] as number;
  if (lost !== NO_SPELL) {
    s.spell[cell] = NO_SPELL;
    s.spellsOnMap--;
    events?.push({
      type: 'spellLost',
      cell,
      spell: SPELLS[lost] as SpellKind,
      reason: 'destroyed',
    });
  }
  const frontier = scratchFor(board).frontier;
  let size = 0;
  const changed: { cell: number; capacity: number }[] = [];
  const x = board.x[cell] as number;
  const z = board.z[cell] as number;
  const h = board.height[cell] as number;
  // Fixed order (-z, +x, +z, -x), as everywhere in the engine.
  for (const [dx, dz] of NEIGHBOURS) {
    const nx = x + dx;
    const nz = z + dz;
    if (nx < 0 || nz < 0 || nx >= board.width || nz >= board.depth) continue;
    const c = board.gridIndex[nz * board.width + nx] as number;
    if (c < 0 || !alive[c] || (board.height[c] as number) < h) continue;
    const cap = (capacity[c] as number) - 1;
    capacity[c] = cap;
    limit[c] = limitFor(cap, s.rules.threshold);
    changed.push({ cell: c, capacity: cap });
    if ((count[c] as number) > (limit[c] as number)) frontier[size++] = c;
  }
  events?.push({ type: 'pulverized', cell, owner: o, pawns: k, capacity: changed });
  return size;
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Eliminates every player who has played and has no pawns left. Returns true
 * when only one player is left, after recording the win.
 */
function checkEliminations(s: MatchState, wave: number, events: MatchEvent[] | null): boolean {
  const { pawns, played, eliminated } = s;
  let alive = 0;
  let last = NO_PLAYER;
  for (let p = 0; p < s.playerCount; p++) {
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
    win(s, last, WON_LAST, events);
    return true;
  }
  return false;
}

function win(s: MatchState, player: number, reason: number, events: MatchEvent[] | null): void {
  s.winner = player;
  s.winReason = reason;
  s.pending = NO_SPELL;
  events?.push({
    type: 'won',
    player,
    reason: reason === WON_ON_POINTS ? 'points' : 'last',
    points: Array.from(s.captured),
  });
}

/**
 * Points mode: ends the match when a player still in it has reached the target.
 * When several have, the one with more points wins; on a tie, the first of them
 * in turn order from the active player. Returns true when the match is won.
 */
function checkTarget(s: MatchState, events: MatchEvent[] | null): boolean {
  if (s.rules.mode !== 'points') return false;
  const { captured, eliminated, target } = s;
  const n = s.playerCount;
  let best = NO_PLAYER;
  for (let i = 0; i < n; i++) {
    const p = (s.current + i) % n;
    if (eliminated[p] || (captured[p] as number) < target) continue;
    if (best === NO_PLAYER || (captured[p] as number) > (captured[best] as number)) best = p;
  }
  if (best === NO_PLAYER) return false;
  win(s, best, WON_ON_POINTS, events);
  return true;
}

/** Closes the turn: spells expire and appear, and the next player who can play is up. */
function finishTurn(s: MatchState, skip: boolean, events: MatchEvent[] | null): void {
  s.turn++;
  if (s.winner !== NO_PLAYER) return;
  const { rules } = s;
  if (rules.spellInterval > 0) {
    if (rules.spellLifetime > 0 && s.spellsOnMap > 0) expireSpells(s, events);
    s.spellCountdown--;
    if (s.spellCountdown <= 0) {
      spawnSpell(s, events);
      s.spellCountdown = drawInterval(s);
    }
  }
  const n = s.playerCount;
  let p = s.current;
  let skips = skip ? 1 : 0;
  // At most two rounds: someone always has a cell to play (a player in the match owns one).
  for (let guard = 0; guard < 2 * n; guard++) {
    p = (p + 1) % n;
    if (s.eliminated[p]) continue;
    if (skips > 0) {
      skips--;
      events?.push({ type: 'turnSkipped', player: p, reason: 'spell' });
      continue;
    }
    if (!hasPlacement(s, p)) {
      events?.push({ type: 'turnSkipped', player: p, reason: 'noMove' });
      continue;
    }
    break;
  }
  s.current = p;
  events?.push({ type: 'turn', player: p, turn: s.turn });
}

/** Mean number of turns between two spells at a given turn. */
export function meanSpellGap(rules: MatchRules, turn: number): number {
  const { spellInterval, spellRamp } = rules;
  if (spellRamp <= 0) return spellInterval;
  return Math.max(1, spellInterval * 0.5 ** (turn / spellRamp));
}

function drawInterval(s: MatchState): number {
  const mean = meanSpellGap(s.rules, s.turn);
  const lo = Math.max(1, Math.round(mean * 0.5));
  const hi = Math.max(lo, Math.round(mean * 1.5));
  return lo + nextInt(s, hi - lo + 1);
}

function expireSpells(s: MatchState, events: MatchEvent[] | null): void {
  const { spell, spellTurn } = s;
  const life = s.rules.spellLifetime;
  for (let c = 0; c < spell.length; c++) {
    const k = spell[c] as number;
    if (k === NO_SPELL || s.turn - (spellTurn[c] as number) < life) continue;
    spell[c] = NO_SPELL;
    s.spellsOnMap--;
    events?.push({ type: 'spellLost', cell: c, spell: SPELLS[k] as SpellKind, reason: 'expired' });
  }
}

function spawnSpell(s: MatchState, events: MatchEvent[] | null): void {
  if (s.spellsOnMap >= s.rules.maxSpells) return;
  const { spell, alive } = s;
  let free = 0;
  for (let c = 0; c < spell.length; c++) if (alive[c] && spell[c] === NO_SPELL) free++;
  if (free === 0) return;
  let pick = nextInt(s, free);
  let cell = -1;
  for (let c = 0; c < spell.length; c++) {
    if (!alive[c] || spell[c] !== NO_SPELL) continue;
    if (pick-- === 0) {
      cell = c;
      break;
    }
  }
  let inMatch = 0;
  for (let p = 0; p < s.playerCount; p++) if (!s.eliminated[p]) inMatch++;
  const withSkip = s.rules.skipWithTwo || inMatch > 2;
  const kind = withSkip ? nextInt(s, SPELLS.length) : 1 + nextInt(s, SPELLS.length - 1);
  spell[cell] = kind;
  s.spellTurn[cell] = s.turn;
  s.spellsOnMap++;
  events?.push({ type: 'spellSpawned', cell, spell: SPELLS[kind] as SpellKind });
}

/** Resolves a chain reaction from the `size` cells in the scratch frontier. */
function resolveChain(s: MatchState, initial: number, events: MatchEvent[] | null): number {
  const { board, owner, count, pawns, capacity, limit, alive, captured } = s;
  const { outletStart, outlets, cellCount } = board;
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

  let size = initial;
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
      const before = count[b] as number;
      // A cell captured earlier in this same wave may no longer be overloaded.
      if (before <= (limit[b] as number)) continue;
      const left = before - (capacity[b] as number);
      const ownerAfter = left > 0 ? o : NO_PLAYER;
      count[b] = left;
      owner[b] = ownerAfter;
      ha = (ha - mixA(b, o, before) + mixA(b, ownerAfter, left)) >>> 0;
      hb = (hb - mixB(b, o, before) + mixB(b, ownerAfter, left)) >>> 0;
      const from = outletStart[b] as number;
      const to = outletStart[b + 1] as number;
      if (events) {
        const targets: number[] = [];
        for (let j = from; j < to; j++)
          if (alive[outlets[j] as number]) targets.push(outlets[j] as number);
        events.push({ type: 'burst', wave, cell: b, player: o, targets, remaining: left });
      }
      if (stamp[b] !== mark) {
        stamp[b] = mark;
        next[nextSize++] = b;
      }
      for (let j = from; j < to; j++) {
        const t = outlets[j] as number;
        if (!alive[t]) continue;
        const prev = owner[t] as number;
        const k = count[t] as number;
        ha = (ha - mixA(t, prev, k) + mixA(t, o, k + 1)) >>> 0;
        hb = (hb - mixB(t, prev, k) + mixB(t, o, k + 1)) >>> 0;
        if (prev !== o) {
          if (prev !== NO_PLAYER) {
            pawns[prev] = (pawns[prev] as number) - k;
            captured[o] = (captured[o] as number) + k;
          }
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

    // Only one player left, or a player at the points target: the chain stops and the match is won.
    if (checkEliminations(s, wave, events) || checkTarget(s, events)) return wave;

    // Next wave: every touched cell that is over its limit.
    size = 0;
    for (let i = 0; i < nextSize; i++) {
      const c = next[i] as number;
      if ((count[c] as number) > (limit[c] as number)) frontier[size++] = c;
    }
    if (size === 0) break;

    const key = ha * 2097152 + (hb >>> 11);
    const packed = packPosition(owner, count);
    const same = seen.get(key);
    if (same?.some((p) => samePosition(p, packed))) {
      cutEndlessChain(s, wave, events);
      checkEliminations(s, wave, events);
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
 * forever. Each overloaded cell drops back to the most it can hold at rest;
 * the excess pawns are removed from the map.
 */
function cutEndlessChain(s: MatchState, wave: number, events: MatchEvent[] | null): void {
  const { owner, count, pawns, limit } = s;
  const cut: { cell: number; removed: number }[] = [];
  for (let c = 0; c < count.length; c++) {
    const lim = limit[c] as number;
    const k = count[c] as number;
    if (k > lim) {
      const o = owner[c] as number;
      count[c] = lim;
      if (lim === 0) owner[c] = NO_PLAYER;
      pawns[o] = (pawns[o] as number) - (k - lim);
      cut.push({ cell: c, removed: k - lim });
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
  readonly rules?: MatchRules;
  /** Spells on the map. */
  readonly spells?: ReadonlyArray<{ readonly cell: number; readonly spell: SpellKind }>;
  /** Cells already pulverized. */
  readonly removed?: readonly number[];
  /** A spell the current player has claimed and must now aim. */
  readonly pending?: SpellKind;
  /** Enemy pawns each player has captured so far (the points). */
  readonly captured?: readonly number[];
}

/**
 * Builds an arbitrary position, for tests, tools and the debug interface.
 * Players who have played and own no pawns are marked eliminated.
 */
export function createPosition(board: Board, spec: PositionSpec): MatchState {
  const rules = spec.rules ?? defaultRules;
  const s = createMatch(board, spec.playerCount, spec.seed ?? 1, rules);
  for (const cell of spec.removed ?? []) {
    if (cell < 0 || cell >= board.cellCount || !s.alive[cell]) throw new Error(`No cell ${cell}`);
    s.alive[cell] = 0;
  }
  // Capacities follow the cells that are gone.
  for (let c = 0; c < board.cellCount; c++) {
    let cap = 0;
    for (let j = board.outletStart[c] as number; j < (board.outletStart[c + 1] as number); j++)
      if (s.alive[board.outlets[j] as number]) cap++;
    s.capacity[c] = cap;
    s.limit[c] = limitFor(cap, rules.threshold);
  }
  for (const { cell, owner, count } of spec.cells) {
    if (cell < 0 || cell >= board.cellCount || !s.alive[cell]) throw new Error(`No cell ${cell}`);
    if (owner < 0 || owner >= spec.playerCount) throw new Error(`No player ${owner}`);
    if (!Number.isInteger(count) || count < 1) throw new Error(`Invalid count ${count}`);
    s.owner[cell] = owner;
    s.count[cell] = count;
    s.pawns[owner] = (s.pawns[owner] as number) + count;
  }
  for (const { cell, spell } of spec.spells ?? []) {
    const k = SPELLS.indexOf(spell);
    if (k < 0 || !s.alive[cell] || s.spell[cell] !== NO_SPELL)
      throw new Error(`Bad spell ${spell}`);
    s.spell[cell] = k;
    s.spellsOnMap++;
  }
  for (const [p, k] of (spec.captured ?? []).entries()) {
    if (p >= spec.playerCount || !Number.isInteger(k) || k < 0) throw new Error(`Bad points ${k}`);
    s.captured[p] = k;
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
  if (alive === 1) {
    s.winner = last;
    s.winReason = WON_LAST;
  }
  s.current = spec.current ?? 0;
  if (s.eliminated[s.current]) throw new Error('The current player is eliminated');
  s.turn = spec.turn ?? 0;
  if (rules.spellInterval > 0) s.spellCountdown = drawInterval(s);
  if (spec.pending) {
    const k = SPELLS.indexOf(spec.pending);
    if (!needsTarget(k)) throw new Error(`${spec.pending} takes no target`);
    s.pending = k;
  }
  return s;
}
