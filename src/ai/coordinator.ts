/**
 * The training coordinator (development plan, M6): the same code drives Node
 * worker threads headless and Web Workers in the game. It hands out jobs (one
 * training match, or one evaluation match) to a pool, adds a round's gradients
 * in match order, takes checkpoints at fixed match counts and keeps the steps.
 *
 * The pool, the clock and the storage are the adapter's; nothing here knows
 * about threads or time beyond the `clock` it is given.
 */

import {
  type EvalTask,
  evalMatch,
  evalTasks,
  GREEDY_RATING,
  RANDOM_RATING,
  ratingFrom,
} from './evaluate.ts';
import {
  addStep,
  type Checkpoint,
  latestStep,
  matchesOf,
  nextCheckpoint,
  type Profile,
  type ProfileSettings,
  STEP_WIN,
  type Step,
} from './profile.ts';
import { applyRound, type MatchGradient, MatchWorker } from './trainer.ts';

/** Evaluation matches per bot at a checkpoint, and against the latest step. */
export const CHECKPOINT_BOT_MATCHES = 60;
export const CHECKPOINT_STEP_MATCHES = 100;
/** Seeds of the evaluation sets: the same at every checkpoint, so the curve compares like with like. */
export const SALT_RANDOM = 0x1001;
export const SALT_GREEDY = 0x1002;
export const SALT_STEP = 0x1003;

export type Job =
  | { readonly kind: 'train'; readonly index: number }
  | {
      readonly kind: 'eval';
      readonly task: EvalTask;
      /** Key of the weights being measured, and of the step it meets. */
      readonly me: string;
      readonly step: string | null;
    };

export type JobResult =
  | { readonly kind: 'train'; readonly result: MatchGradient }
  | { readonly kind: 'eval'; readonly won: number; readonly turns: number };

/** What every job of one batch shares: sent once to each worker. */
export interface JobContext {
  readonly aiSeed: number;
  readonly settings: ProfileSettings;
  readonly weights: Readonly<Record<string, Float32Array>>;
}

/** Runs jobs on one thread: what each worker holds. */
export class JobRunner {
  private readonly worker = new MatchWorker();

  run(job: Job, ctx: JobContext): JobResult {
    if (job.kind === 'train') {
      const w = ctx.weights.current;
      if (!w) throw new Error('No weights to train');
      return { kind: 'train', result: this.worker.play(ctx.aiSeed, job.index, w, ctx.settings) };
    }
    const me = ctx.weights[job.me];
    if (!me) throw new Error('No weights to measure');
    const step = job.step ? (ctx.weights[job.step] ?? null) : null;
    const r = evalMatch(job.task, ctx.settings.shape, me, step);
    return { kind: 'eval', won: r.won, turns: r.turns };
  }
}

export interface Pool {
  /** Workers that play at the same time. */
  readonly size: number;
  /** Runs a batch of jobs; resolves with their results in job order. */
  run(ctx: JobContext, jobs: readonly Job[]): Promise<JobResult[]>;
}

/** A pool of one, on the calling thread. */
export class LocalPool implements Pool {
  readonly size = 1;
  private readonly runner = new JobRunner();

  async run(ctx: JobContext, jobs: readonly Job[]): Promise<JobResult[]> {
    return jobs.map((j) => this.runner.run(j, ctx));
  }
}

/** A finished training match, for watching it again and for the counters. */
export interface FinishedMatch {
  readonly index: number;
  readonly mapId: string;
  readonly players: number;
  readonly mode: 'classic' | 'points';
  readonly seed: number;
  readonly winner: number;
  readonly turns: number;
  readonly moves: Int32Array;
}

export interface CheckpointResult {
  readonly checkpoint: Checkpoint;
  /** The step reached at this checkpoint, if any. */
  readonly step: Step | null;
}

export interface StepResult {
  readonly kind: 'round' | 'checkpoint';
  readonly matches: readonly FinishedMatch[];
  readonly checkpoint: CheckpointResult | null;
  /** Mean training loss of the round's samples. */
  readonly loss: number;
}

/** Wins over a list of evaluation results. */
function share(results: readonly JobResult[], from: number, to: number): number {
  if (to <= from) return 0;
  let won = 0;
  for (let i = from; i < to; i++) {
    const r = results[i];
    if (r?.kind === 'eval') won += r.won;
  }
  return won / (to - from);
}

export interface CheckpointSize {
  /** Evaluation matches against each bot. */
  readonly bots: number;
  /** Matches against the latest step. */
  readonly step: number;
}

export class Coordinator {
  readonly profile: Profile;
  private readonly pool: Pool;
  private readonly clock: () => number;
  private readonly size: CheckpointSize;
  private readonly spacing: number;

  /**
   * @param clock seconds on any monotonic scale
   * @param size evaluation matches of a checkpoint (smaller only in tests)
   * @param spacing most matches between two checkpoints, below the profile's own
   *   plan if smaller. Checkpoints change no weights, only how often the curve is
   *   measured: the game measures more often than the headless command.
   */
  constructor(
    profile: Profile,
    pool: Pool,
    clock: () => number,
    size: CheckpointSize = { bots: CHECKPOINT_BOT_MATCHES, step: CHECKPOINT_STEP_MATCHES },
    spacing = Number.POSITIVE_INFINITY,
  ) {
    this.profile = profile;
    this.pool = pool;
    this.clock = clock;
    this.size = size;
    this.spacing = spacing;
  }

  /** Whether the next `step` takes a checkpoint. */
  checkpointDue(): boolean {
    const p = this.profile;
    const last = p.history[p.history.length - 1];
    if (!last) return true;
    const plan = p.settings.checkpoints;
    const every = Math.max(plan.first, Math.min(plan.every, this.spacing));
    return matchesOf(p) >= nextCheckpoint({ first: plan.first, every }, last.matches);
  }

  /** Plays one round of training, or takes a checkpoint when one is due. */
  async step(): Promise<StepResult> {
    const start = this.clock();
    if (this.checkpointDue()) {
      const c = await this.checkpoint(start);
      return { kind: 'checkpoint', matches: [], checkpoint: c, loss: 0 };
    }
    const p = this.profile;
    const first = matchesOf(p);
    const jobs: Job[] = [];
    for (let i = 0; i < p.settings.roundSize; i++) jobs.push({ kind: 'train', index: first + i });
    const results = await this.pool.run(this.context({ current: p.params }), jobs);
    const grads: MatchGradient[] = [];
    for (const r of results) if (r.kind === 'train') grads.push(r.result);
    applyRound(p, grads, p.settings);
    let loss = 0;
    let samples = 0;
    for (const g of grads) {
      loss += g.loss;
      samples += g.samples;
    }
    p.seconds += Math.max(0, this.clock() - start);
    return {
      kind: 'round',
      matches: grads.map((g) => ({
        index: g.index,
        mapId: g.mapId,
        players: g.players,
        mode: g.mode,
        seed: g.seed,
        winner: g.winner,
        turns: g.turns,
        moves: g.moves,
      })),
      checkpoint: null,
      loss: samples > 0 ? loss / samples : 0,
    };
  }

  private context(weights: Record<string, Float32Array>): JobContext {
    return { aiSeed: this.profile.seed, settings: this.profile.settings, weights };
  }

  /** Measures the AI against the bots and its latest step; records the checkpoint and any new step. */
  async checkpoint(start = this.clock()): Promise<CheckpointResult> {
    const p = this.profile;
    const latest = latestStep(p);
    const jobs: Job[] = [];
    const n = this.size.bots;
    const stepMatches = this.size.step;
    for (const task of evalTasks('random', n, SALT_RANDOM))
      jobs.push({ kind: 'eval', task, me: 'current', step: null });
    for (const task of evalTasks('greedy', n, SALT_GREEDY))
      jobs.push({ kind: 'eval', task, me: 'current', step: null });
    if (latest)
      for (const task of evalTasks('step', stepMatches, SALT_STEP))
        jobs.push({ kind: 'eval', task, me: 'current', step: 'step' });
    const weights: Record<string, Float32Array> = { current: p.params };
    if (latest) weights.step = latest.params;
    const results = await this.pool.run(this.context(weights), jobs);
    const vsRandom = share(results, 0, n);
    const vsGreedy = share(results, n, 2 * n);
    const vsStep = latest ? share(results, 2 * n, results.length) : -1;
    const records = [
      { rating: RANDOM_RATING, games: n, wins: Math.round(vsRandom * n) },
      { rating: GREEDY_RATING, games: n, wins: Math.round(vsGreedy * n) },
    ];
    if (latest)
      records.push({
        rating: latest.rating,
        games: stepMatches,
        wins: Math.round(vsStep * stepMatches),
      });
    const rating = ratingFrom(records);
    p.seconds += Math.max(0, this.clock() - start);
    const matches = matchesOf(p);
    let step: Step | null = null;
    if (!latest || vsStep >= STEP_WIN) {
      step = {
        number: p.chain + 1,
        matches,
        seconds: p.seconds,
        rating,
        vsRandom,
        vsGreedy,
        params: p.params.slice(),
      };
      addStep(p, step);
    }
    const checkpoint: Checkpoint = {
      matches,
      seconds: p.seconds,
      vsRandom,
      vsGreedy,
      vsStep,
      rating,
      step: step ? step.number : -1,
    };
    p.history.push(checkpoint);
    return { checkpoint, step };
  }

  /** Evaluation matches of any weights against a bot or another set of weights, in parallel. */
  async measure(
    tasks: readonly EvalTask[],
    me: Float32Array,
    other: Float32Array | null,
  ): Promise<{ wins: number; games: number; turns: number }> {
    const weights: Record<string, Float32Array> = { current: me };
    if (other) weights.step = other;
    const jobs: Job[] = tasks.map((task) => ({
      kind: 'eval',
      task,
      me: 'current',
      step: other ? 'step' : null,
    }));
    const results = await this.pool.run(this.context(weights), jobs);
    let wins = 0;
    let turns = 0;
    for (const r of results)
      if (r.kind === 'eval') {
        wins += r.won;
        turns += r.turns;
      }
    return { wins, games: tasks.length, turns };
  }
}
