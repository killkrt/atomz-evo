/**
 * Strength (development plan, M6): two-player evaluation matches on the curated
 * islands on fixed seeds, against the reference bots and against the AI's own
 * last step, and a rating on a scale anchored on the bots.
 *
 * Evaluation matches always play the best-rated choice: no exploration.
 */

import { type BotKind, botSeed, createBot } from '../bots/index.ts';
import {
  applyMove,
  createMatch,
  type MatchMode,
  type MatchState,
  NO_PLAYER,
} from '../engine/index.ts';
import { curatedIslands } from '../maps/index.ts';
import { boardOf, mix32, rulesOf } from './curriculum.ts';
import type { NetShape, Vec } from './net.ts';
import { AiPlayer } from './player.ts';

/** Turns after which an evaluation match is not won by anyone. */
export const EVAL_TURN_LIMIT = 1000;
/** The rating of the reference bots. */
export const RANDOM_RATING = 0;
export const GREEDY_RATING = 700;

export interface Chooser {
  choose(s: MatchState): number;
}

export type Opponent = BotKind | 'step';

export interface EvalTask {
  readonly mapId: string;
  readonly seed: number;
  /** Seat of the AI being measured: 0 plays first. */
  readonly seat: number;
  /** Who takes every other seat. */
  readonly opponent: Opponent;
  /** Seats in the match; 2 unless given. */
  readonly players?: number;
  readonly mode?: MatchMode;
}

/** `count` evaluation matches against `opponent`, spread evenly over the islands and both seats. */
export function evalTasks(opponent: Opponent, count: number, salt: number): EvalTask[] {
  const out: EvalTask[] = [];
  const islands = curatedIslands.length;
  for (let k = 0; k < count; k++) {
    out.push({
      mapId: (curatedIslands[k % islands] as { id: string }).id,
      seat: Math.floor(k / islands) % 2,
      seed: mix32(salt, k),
      opponent,
    });
  }
  return out;
}

/** Plays a match between choosers to its end or the turn limit. Returns the winner or -1. */
export function playOut(s: MatchState, seats: readonly Chooser[], turnLimit: number): number {
  while (s.winner === NO_PLAYER && s.turn < turnLimit) {
    const who = seats[s.current] as Chooser;
    applyMove(s, who.choose(s), null);
  }
  return s.winner;
}

/** Plays one evaluation match; 1 when the measured AI wins, else 0. */
export function evalMatch(
  task: EvalTask,
  shape: NetShape,
  params: Vec,
  stepParams: Vec | null,
): { won: number; turns: number } {
  const board = boardOf(task.mapId);
  const players = task.players ?? 2;
  const s = createMatch(board, players, task.seed, rulesOf(players, task.mode ?? 'classic'));
  const seats: Chooser[] = [];
  for (let seat = 0; seat < players; seat++) {
    if (seat === task.seat) seats.push(new AiPlayer(shape, params, task.seed));
    else if (task.opponent === 'step') {
      if (!stepParams) throw new Error('A step match needs the step');
      seats.push(new AiPlayer(shape, stepParams, mix32(task.seed, seat + 1)));
    } else seats.push(createBot(task.opponent, botSeed(task.seed, seat)));
  }
  const winner = playOut(s, seats, EVAL_TURN_LIMIT);
  return { won: winner === task.seat ? 1 : 0, turns: s.turn };
}

export interface Record {
  readonly rating: number;
  readonly games: number;
  readonly wins: number;
}

/**
 * The rating that best explains the results (maximum likelihood on the Elo
 * scale), with half a win and half a loss added against each opponent so that
 * a clean sweep still gives a finite number.
 */
export function ratingFrom(records: readonly Record[]): number {
  const list = records.filter((r) => r.games > 0);
  if (list.length === 0) return RANDOM_RATING;
  const expect = (r: number, o: number) => 1 / (1 + 10 ** ((o - r) / 400));
  let lo = -2000;
  let hi = 6000;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    let d = 0;
    for (const rec of list) d += rec.wins + 0.5 - (rec.games + 1) * expect(mid, rec.rating);
    if (d > 0) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}
