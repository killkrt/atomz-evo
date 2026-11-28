/**
 * Training (development plan, M6): rounds of self-play matches, each turned into
 * a gradient, then one optimiser step per round.
 *
 * A round's matches are played with the same copy of the weights. Their
 * gradients are added in match order and the sum is divided by the number of
 * samples, so the result depends on the seed and the number of matches only,
 * never on how many threads played them or in what order they finished.
 */

import { boardOf, type CurriculumMix, curriculumMatch, defaultMix, rulesOf } from './curriculum.ts';
import { netShape } from './encode.ts';
import {
  type AdamSettings,
  type AdamState,
  adamStep,
  createAdam,
  defaultAdam,
  initParams,
  Net,
  type NetShape,
  paramCount,
  type Vec,
} from './net.ts';
import { Rater } from './player.ts';
import { type LearnSettings, selfPlay } from './selfplay.ts';

export interface TrainSettings {
  readonly shape: NetShape;
  readonly learn: LearnSettings;
  readonly adam: AdamSettings;
  /** Matches per round: one optimiser step each. */
  readonly roundSize: number;
  readonly mix: CurriculumMix;
}

export const defaultLearn: LearnSettings = {
  lambda: 0.7,
  epsilon: 0.05,
  drawValue: 0.4,
  turnsPerCell: 6,
  minTurns: 120,
};

export const defaultTrain: TrainSettings = {
  shape: netShape(12, 2, 16),
  learn: defaultLearn,
  adam: { ...defaultAdam, rate: 3e-3, clip: 0 },
  roundSize: 16,
  mix: defaultMix,
};

/** The whole state of a training that changes as it goes. */
export interface TrainState {
  readonly seed: number;
  readonly params: Vec;
  readonly adam: AdamState;
  /** Rounds played. */
  round: number;
}

export function newTraining(seed: number, settings: TrainSettings): TrainState {
  const params = initParams(settings.shape, seed);
  return { seed, params, adam: createAdam(paramCount(settings.shape)), round: 0 };
}

/** What one training match gives back to the coordinator. */
export interface MatchGradient {
  readonly index: number;
  readonly grad: Float64Array;
  readonly samples: number;
  readonly loss: number;
  readonly turns: number;
  readonly winner: number;
  readonly mapId: string;
  readonly players: number;
  readonly mode: 'classic' | 'points';
  readonly seed: number;
  readonly moves: Int32Array;
}

/** A thread's tools for playing training matches with the weights of a round. */
export class MatchWorker {
  private rater: Rater | null = null;
  private shape: NetShape | null = null;

  /** Plays the `index`-th training match of the AI with `params` and returns its gradient. */
  play(aiSeed: number, index: number, params: Vec, settings: TrainSettings): MatchGradient {
    if (!this.rater || this.shape !== settings.shape) {
      this.rater = new Rater(new Net(settings.shape, params));
      this.shape = settings.shape;
    }
    this.rater.net.params = params;
    const m = curriculumMatch(aiSeed, index, settings.mix);
    const board = boardOf(m.mapId);
    const grad = new Float64Array(params.length);
    const r = selfPlay(
      this.rater,
      board,
      m.players,
      rulesOf(m.players, m.mode),
      m.seed,
      settings.learn,
      grad,
    );
    return {
      index,
      grad,
      samples: r.samples,
      loss: r.loss,
      turns: r.turns,
      winner: r.winner,
      mapId: m.mapId,
      players: m.players,
      mode: m.mode,
      seed: m.seed,
      moves: r.moves,
    };
  }
}

/** Adds a round's gradients in match order and takes one optimiser step. */
export function applyRound(
  state: TrainState,
  results: readonly MatchGradient[],
  settings: TrainSettings,
): void {
  const sorted = [...results].sort((a, b) => a.index - b.index);
  const size = state.params.length;
  const total = new Float64Array(size);
  let samples = 0;
  for (const r of sorted) {
    samples += r.samples;
    const g = r.grad;
    for (let i = 0; i < size; i++) total[i] = (total[i] as number) + (g[i] as number);
  }
  if (samples > 0) {
    const inv = 1 / samples;
    for (let i = 0; i < size; i++) total[i] = (total[i] as number) * inv;
    adamStep(state.params, total, state.adam, settings.adam);
  }
  state.round++;
}

/** One round on the calling thread. */
export function trainRound(
  state: TrainState,
  settings: TrainSettings,
  worker: MatchWorker,
): MatchGradient[] {
  const results: MatchGradient[] = [];
  const first = state.round * settings.roundSize;
  for (let i = 0; i < settings.roundSize; i++) {
    results.push(worker.play(state.seed, first + i, state.params, settings));
  }
  applyRound(state, results, settings);
  return results;
}
