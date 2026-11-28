/**
 * Self-play and TD(λ) (development plan, M6): one AI plays every seat of a
 * match, exploring now and then, and the match is turned into one gradient.
 *
 * At every position of the match (each one read after a choice has been fully
 * resolved) the value of every player still in is moved towards its λ-return.
 * The match ends at 1 for the winner and 0 for the others; a match that reaches
 * the turn limit ends as a draw, worth `drawValue` to every player still in.
 * The loss is the cross-entropy between the value and its target, so the
 * gradient on the logit is `value − target`.
 */

import type { Board } from '../engine/index.ts';
import {
  applyMove,
  cloneMatch,
  createMatch,
  type MatchRules,
  type MatchState,
  NO_PLAYER,
  nextRandom,
  type RandomSource,
  seedState,
} from '../engine/index.ts';
import { Encoder } from './encode.ts';
import { type Net, sigmoid } from './net.ts';
import { pickBest, type Rater, tieHash } from './player.ts';

export interface LearnSettings {
  /** λ of the λ-return. */
  readonly lambda: number;
  /** Chance of a uniformly random choice in self-play. */
  readonly epsilon: number;
  /** Worth of a draw at the turn limit, for every player still in. */
  readonly drawValue: number;
  /** Turns per cell after which a training match is a draw. */
  readonly turnsPerCell: number;
  /** Fewest turns before a training match can be called a draw. */
  readonly minTurns: number;
}

export interface SelfPlayResult {
  readonly turns: number;
  /** Winner, or -1 for a draw at the turn limit. */
  readonly winner: number;
  /** Positions × players that took part in the gradient. */
  readonly samples: number;
  /** Sum of the cross-entropy losses of those samples. */
  readonly loss: number;
  /** The choices played, for watching the match again. */
  readonly moves: Int32Array;
}

/** The turn limit of a training match on a board. */
export function trainingTurnLimit(board: Board, settings: LearnSettings): number {
  return Math.max(settings.minTurns, Math.round(settings.turnsPerCell * board.cellCount));
}

/** Plays one self-play match and adds its gradient (of the summed loss) to `grad`. */
export function selfPlay(
  rater: Rater,
  board: Board,
  players: number,
  rules: MatchRules,
  seed: number,
  settings: LearnSettings,
  grad: Float64Array | null,
): SelfPlayResult {
  const s = createMatch(board, players, seed, rules);
  const explore: RandomSource = { rng: seedState(seed ^ 0x6a09e667) };
  const limit = trainingTurnLimit(board, settings);
  const positions: MatchState[] = [];
  const moves: number[] = [];
  while (s.winner === NO_PLAYER && s.turn < limit) {
    const k = rater.rate(s);
    let cell: number;
    if (settings.epsilon > 0 && nextRandom(explore) < settings.epsilon) {
      cell = rater.cells[Math.floor(nextRandom(explore) * k)] as number;
    } else {
      cell = pickBest(
        rater.cells,
        rater.logits,
        k,
        tieHash(seed, s.turn * 2 + (s.pending >= 0 ? 1 : 0)),
      );
    }
    applyMove(s, cell, null);
    moves.push(cell);
    positions.push(cloneMatch(s));
  }
  let samples = 0;
  let loss = 0;
  if (grad) {
    const r = learnFromMatch(rater.net, rater.enc, positions, settings, grad);
    samples = r.samples;
    loss = r.loss;
  }
  return { turns: s.turn, winner: s.winner, samples, loss, moves: Int32Array.from(moves) };
}

/** The exact value of a decided position for `player`, or NaN when it is open. */
function exactValue(s: MatchState, player: number): number {
  if (s.winner !== NO_PLAYER) return s.winner === player ? 1 : 0;
  if (s.eliminated[player]) return 0;
  return Number.NaN;
}

/**
 * Adds the TD(λ) gradient of a played match to `grad`. `positions` are the
 * states after each choice; the last one ends the match (won or at the turn limit).
 */
export function learnFromMatch(
  net: Net,
  enc: Encoder,
  positions: readonly MatchState[],
  settings: LearnSettings,
  grad: Float64Array,
): { samples: number; loss: number } {
  const T = positions.length;
  if (T === 0) return { samples: 0, loss: 0 };
  const last = positions[T - 1] as MatchState;
  const players = last.playerCount;
  const { lambda, drawValue } = settings;
  let samples = 0;
  let loss = 0;
  // Backwards in time, so that the one forward pass of a position gives both its
  // value (for the λ-return of the position before) and its gradient.
  for (let p = 0; p < players; p++) {
    const end = exactValue(last, p);
    let G = Number.isNaN(end) ? drawValue : end;
    let nextValue = 0;
    for (let t = T - 1; t >= 0; t--) {
      const st = positions[t] as MatchState;
      if (t < T - 1) G = (1 - lambda) * nextValue + lambda * G;
      const exact = exactValue(st, p);
      if (!Number.isNaN(exact)) {
        G = exact;
        nextValue = exact;
        continue;
      }
      const v = sigmoid(net.forward(enc.encode(st, p)));
      nextValue = v;
      net.backward(v - G, grad);
      const vc = Math.min(1 - 1e-7, Math.max(1e-7, v));
      loss -= G * Math.log(vc) + (1 - G) * Math.log(1 - vc);
      samples++;
    }
  }
  return { samples, loss };
}

export { Encoder };
