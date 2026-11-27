/**
 * Reference bots (development plan, M2): opponents until the learning AI
 * arrives, and benchmarks for it afterwards.
 *
 * A bot draws its random choices from a generator of its own, seeded from the
 * match seed and its seat. It never draws from the match state's generator, so
 * a match is replayed from its seed and moves alone, without the bots.
 */

import {
  applyMove,
  cloneMatch,
  copyMatchInto,
  legalMoves,
  type MatchState,
  NO_SPELL,
  nextInt,
  type RandomSource,
  seedState,
} from '../engine/index.ts';

export const BOT_KINDS = ['random', 'greedy'] as const;
export type BotKind = (typeof BOT_KINDS)[number];

export interface Bot {
  readonly kind: BotKind;
  /** The cell to play now: a placement, or the target of a spell waiting for one. */
  choose(s: MatchState): number;
}

export function botSeed(matchSeed: number, seat: number): number {
  return (Math.imul(matchSeed >>> 0, 0x9e3779b1) ^ Math.imul(seat + 1, 0x85ebca77)) >>> 0;
}

export function createBot(kind: BotKind, seed: number): Bot {
  return kind === 'random' ? new RandomBot(seed) : new GreedyBot(seed);
}

/** Plays a legal choice drawn uniformly. */
class RandomBot implements Bot {
  readonly kind = 'random' as const;
  private readonly random: RandomSource;
  private buf = new Int32Array(0);

  constructor(seed: number) {
    this.random = { rng: seedState(seed) };
  }

  choose(s: MatchState): number {
    if (this.buf.length < s.board.cellCount) this.buf = new Int32Array(s.board.cellCount);
    const n = legalMoves(s, this.buf);
    if (n === 0) throw new Error('No legal move');
    return this.buf[nextInt(this.random, n)] as number;
  }
}

/**
 * Looks one choice ahead: plays the choice after which it has the most pawns
 * compared with its opponents. A placement that claims a spell is rated with
 * the best target that follows it. Ties are broken at random.
 */
class GreedyBot implements Bot {
  readonly kind = 'greedy' as const;
  private readonly random: RandomSource;
  private scratch: MatchState[] = [];
  private buffers: Int32Array[] = [];

  constructor(seed: number) {
    this.random = { rng: seedState(seed) };
  }

  choose(s: MatchState): number {
    return this.best(s, 0).cell;
  }

  private copyAt(depth: number, s: MatchState): MatchState {
    let c = this.scratch[depth];
    if (!c || c.board !== s.board || c.rules !== s.rules || c.playerCount !== s.playerCount) {
      c = cloneMatch(s);
      this.scratch[depth] = c;
    } else copyMatchInto(c, s);
    return c;
  }

  private best(s: MatchState, depth: number): { cell: number; score: number } {
    const me = s.current;
    let buf = this.buffers[depth];
    if (!buf || buf.length < s.board.cellCount) {
      buf = new Int32Array(s.board.cellCount);
      this.buffers[depth] = buf;
    }
    const n = legalMoves(s, buf);
    if (n === 0) throw new Error('No legal move');
    let bestScore = -Infinity;
    let bestCell = buf[0] as number;
    let ties = 0;
    for (let i = 0; i < n; i++) {
      const cell = buf[i] as number;
      const copy = this.copyAt(depth, s);
      applyMove(copy, cell, null);
      let score: number;
      if (copy.pending !== NO_SPELL && copy.current === me && depth < 1) {
        score = this.best(copy, depth + 1).score;
      } else score = rate(copy, me);
      if (score > bestScore) {
        bestScore = score;
        bestCell = cell;
        ties = 1;
      } else if (score === bestScore) {
        // Reservoir choice among equal scores, so ties are broken uniformly.
        ties++;
        if (nextInt(this.random, ties) === 0) bestCell = cell;
      }
    }
    return { cell: bestCell, score: bestScore };
  }
}

/** Own pawns minus every opponent's, plus one when it is this player's turn again. */
function rate(s: MatchState, me: number): number {
  if (s.winner === me) return 1e9;
  if (s.eliminated[me]) return -1e9;
  let score = s.pawns[me] as number;
  for (let p = 0; p < s.playerCount; p++) if (p !== me) score -= s.pawns[p] as number;
  if (s.current === me && s.winner < 0) score += 1;
  return score;
}
