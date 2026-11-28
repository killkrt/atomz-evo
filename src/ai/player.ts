/**
 * The AI player (development plan, M6): it simulates each legal choice with the
 * engine and plays the one after which the network rates its winning chance
 * highest. A choice that leaves a spell waiting for its target is rated like any
 * other position, with the waiting spell among the inputs.
 *
 * The AI has no dice: equal ratings are broken by a hash of the match seed and
 * the turn, so its choice is a function of the position and its weights.
 */

import {
  applyMove,
  cloneMatch,
  copyMatchInto,
  legalMoves,
  type MatchState,
  NO_PLAYER,
} from '../engine/index.ts';
import { Encoder } from './encode.ts';
import { Net, type NetShape, type Vec } from './net.ts';

/**
 * The network's logit for `player` in `s`, or ±Infinity when the position is
 * decided: a won match, or a player out of it.
 */
export function rateFor(net: Net, enc: Encoder, s: MatchState, player: number): number {
  if (s.winner !== NO_PLAYER) return s.winner === player ? Infinity : -Infinity;
  if (s.eliminated[player]) return -Infinity;
  return net.forward(enc.encode(s, player));
}

/** Mixes the match seed and the turn into a tie-break number. */
export function tieHash(seed: number, turn: number): number {
  let h = Math.imul((seed >>> 0) ^ 0x2c1b3c6d, 0x9e3779b1) ^ Math.imul(turn + 1, 0x85ebca77);
  h ^= h >>> 15;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 12;
  return h >>> 0;
}

/** Rates every legal choice; reusable buffers for one thread. */
export class Rater {
  readonly net: Net;
  readonly enc = new Encoder();
  cells = new Int32Array(0);
  logits = new Float64Array(0);
  private copy: MatchState | null = null;

  constructor(net: Net) {
    this.net = net;
  }

  /** Fills `cells` and `logits` with the legal choices and their ratings; returns how many. */
  rate(s: MatchState): number {
    const n = s.board.cellCount;
    if (this.cells.length < n) {
      this.cells = new Int32Array(n);
      this.logits = new Float64Array(n);
    }
    const k = legalMoves(s, this.cells);
    const me = s.current;
    let copy = this.copy;
    if (
      !copy ||
      copy.board !== s.board ||
      copy.rules !== s.rules ||
      copy.playerCount !== s.playerCount
    ) {
      copy = cloneMatch(s);
      this.copy = copy;
    }
    // The first open position is evaluated in full; the others differ from it
    // in a few cells and are evaluated incrementally, to the same numbers.
    let haveRef = false;
    for (let i = 0; i < k; i++) {
      copyMatchInto(copy, s);
      applyMove(copy, this.cells[i] as number, null);
      if (copy.winner !== NO_PLAYER || copy.eliminated[me]) {
        this.logits[i] = rateFor(this.net, this.enc, copy, me);
        continue;
      }
      const input = this.enc.encode(copy, me);
      if (haveRef) this.logits[i] = this.net.forwardDelta(input);
      else {
        this.logits[i] = this.net.setReference(input);
        haveRef = true;
      }
    }
    return k;
  }

  /** The best-rated choice, ties broken by `tieHash(seed, turn)`. */
  best(s: MatchState, seed: number): number {
    const k = this.rate(s);
    if (k === 0) throw new Error('No legal move');
    return pickBest(
      this.cells,
      this.logits,
      k,
      tieHash(seed, s.turn * 2 + (s.pending >= 0 ? 1 : 0)),
    );
  }
}

/** Index-free choice of the highest logit among the first `k`; ties take the `hash % ties`-th. */
export function pickBest(cells: Int32Array, logits: Float64Array, k: number, hash: number): number {
  let best = -Infinity;
  let ties = 0;
  for (let i = 0; i < k; i++) {
    const v = logits[i] as number;
    if (v > best) {
      best = v;
      ties = 1;
    } else if (v === best) ties++;
  }
  let pick = hash % ties;
  for (let i = 0; i < k; i++) {
    if (logits[i] !== best) continue;
    if (pick-- === 0) return cells[i] as number;
  }
  return cells[0] as number;
}

/** An AI seat: plays with fixed weights, the best-rated choice every time. */
export class AiPlayer {
  private readonly rater: Rater;
  private readonly seed: number;

  constructor(shape: NetShape, params: Vec, matchSeed: number) {
    this.rater = new Rater(new Net(shape, params));
    this.seed = matchSeed;
  }

  choose(s: MatchState): number {
    return this.rater.best(s, this.seed);
  }
}
