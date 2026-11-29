/**
 * Training in the game (M6): the coordinator of `ai/` on a pool of Web Workers,
 * one fewer than the cores, so the main thread only renders. Training runs on
 * the training screen, where it is watched, and pauses on leaving it.
 *
 * The profile is saved at every checkpoint and on pause. What the screen shows
 * (counters, the curve, the steps, the matches just finished) is published to a
 * store; the watching mode of the controller replays the finished matches.
 */

import { create } from 'zustand';
import {
  type CheckpointSize,
  Coordinator,
  type FinishedMatch,
  type Job,
  type JobContext,
  type JobResult,
  type Pool,
} from '../ai/coordinator.ts';
import { type Checkpoint, matchesOf, type Profile, type Step } from '../ai/profile.ts';
import { loadAi, saveAi } from './ais.ts';
import type { TrainWorkerMessage } from './train-worker.ts';

export type TrainingStatus = 'idle' | 'starting' | 'running' | 'pausing' | 'paused';

export interface TrainingState {
  status: TrainingStatus;
  /** The AI on the training screen, or null. */
  aiId: string | null;
  name: string;
  matches: number;
  /** Time trained in all, in seconds, wherever it was trained. */
  seconds: number;
  history: readonly Checkpoint[];
  /** Steps kept, without their weights. */
  steps: readonly Omit<Step, 'params'>[];
  /** The latest step reached during this session, for the moment it is shown. `key` changes each time. */
  newStep: { readonly number: number; readonly key: number } | null;
  /** Workers training. */
  workers: number;
  /** Training matches finished per minute, over the last rounds. */
  rate: number;
  /** A checkpoint is being taken (evaluation matches). */
  measuring: boolean;
}

/**
 * Most matches between two checkpoints in the game (user decision): half the
 * headless spacing, so the curve moves about twice as often for about a tenth
 * of the training speed. The headless command keeps the profile's plan.
 */
export const GAME_CHECKPOINT_SPACING = 2048;

export const useTraining = create<TrainingState>(() => ({
  status: 'idle',
  aiId: null,
  name: '',
  matches: 0,
  seconds: 0,
  history: [],
  steps: [],
  newStep: null,
  workers: 0,
  rate: 0,
  measuring: false,
}));

/** A pool of Web Workers running `train-worker.ts`. */
export class WebPool implements Pool {
  readonly size: number;
  private readonly workers: Worker[] = [];

  constructor(size: number) {
    this.size = Math.max(1, size);
    for (let i = 0; i < this.size; i++)
      this.workers.push(
        new Worker(new URL('./train-worker.ts', import.meta.url), { type: 'module' }),
      );
  }

  run(ctx: JobContext, jobs: readonly Job[]): Promise<JobResult[]> {
    return new Promise((resolve, reject) => {
      const results: (JobResult | undefined)[] = new Array(jobs.length);
      if (jobs.length === 0) {
        resolve([]);
        return;
      }
      let next = 0;
      let done = 0;
      const offs: (() => void)[] = [];
      const finish = (err?: unknown) => {
        for (const off of offs) off();
        if (err) reject(err);
        else resolve(results as JobResult[]);
      };
      for (const w of this.workers) {
        w.postMessage({ type: 'context', context: ctx } satisfies TrainWorkerMessage);
        const send = () => {
          if (next >= jobs.length) return;
          const id = next++;
          w.postMessage({ type: 'job', id, job: jobs[id] as Job } satisfies TrainWorkerMessage);
        };
        const onMessage = (e: MessageEvent<{ id: number; result: JobResult }>) => {
          results[e.data.id] = e.data.result;
          done++;
          if (done === jobs.length) finish();
          else send();
        };
        const onError = (e: ErrorEvent) => finish(new Error(e.message));
        w.addEventListener('message', onMessage);
        w.addEventListener('error', onError);
        offs.push(() => {
          w.removeEventListener('message', onMessage);
          w.removeEventListener('error', onError);
        });
        send();
      }
    });
  }

  close(): void {
    for (const w of this.workers) w.terminate();
  }
}

/**
 * Workers the game trains on: two fewer than the cores, at least one. With one fewer,
 * the browser's own drawing found no core free and missed frames while the AI was
 * watched (M6, `npm run perf -- --training`).
 */
export function trainingWorkers(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, cores - 2);
}

/** A test configuration: small checkpoints and a set number of workers. */
export interface TrainingTestConfig {
  readonly checkpoint?: CheckpointSize;
  readonly workers?: number;
}

type MatchListener = (m: FinishedMatch) => void;

class TrainingService {
  private pool: WebPool | null = null;
  private coordinator: Coordinator | null = null;
  private profile: Profile | null = null;
  private running = false;
  private loop: Promise<void> | null = null;
  private stepKey = 0;
  private readonly listeners = new Set<MatchListener>();
  private recent: { at: number; matches: number }[] = [];
  /** Tests: a tiny configuration applied to the AIs trained from now on. */
  test: TrainingTestConfig | null = null;

  /** Called with every training match that finishes, in order. */
  onMatch(f: MatchListener): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  get current(): Profile | null {
    return this.profile;
  }

  /** Opens an AI on the training screen, without starting. */
  async open(id: string): Promise<boolean> {
    if (this.profile?.id === id) return true;
    await this.pause();
    const p = await loadAi(id);
    if (!p) return false;
    this.adopt(p);
    return true;
  }

  private adopt(p: Profile): void {
    this.profile = p;
    this.coordinator = null;
    this.publish('idle');
  }

  /** Starts or resumes training the open AI. */
  async start(): Promise<void> {
    // A pause still finishing its round ends first: one loop at a time drives the coordinator.
    if (!this.running && this.loop) await this.loop;
    const p = this.profile;
    if (!p || this.running) return;
    this.running = true;
    this.publish('starting');
    if (!this.pool) this.pool = new WebPool(this.test?.workers ?? trainingWorkers());
    this.coordinator ??= new Coordinator(
      p,
      this.pool,
      () => performance.now() / 1000,
      this.test?.checkpoint,
      GAME_CHECKPOINT_SPACING,
    );
    this.recent = [];
    this.publish('running');
    this.loop = this.run(this.coordinator);
  }

  private async run(c: Coordinator): Promise<void> {
    while (this.running && this.coordinator === c) {
      const due = c.checkpointDue();
      if (due) useTraining.setState({ measuring: true });
      let r: Awaited<ReturnType<Coordinator['step']>>;
      try {
        r = await c.step();
      } catch (err) {
        // A failed round (a worker that died) pauses the training; what was saved stays.
        console.error('Training stopped:', err);
        this.running = false;
        break;
      }
      if (this.coordinator !== c) return;
      if (r.kind === 'checkpoint') {
        if (r.checkpoint?.step && c.profile.history.length > 1)
          useTraining.setState({
            newStep: { number: r.checkpoint.step.number, key: ++this.stepKey },
          });
        await saveAi(c.profile);
      } else {
        for (const m of r.matches) for (const f of this.listeners) f(m);
        const now = performance.now();
        this.recent.push({ at: now, matches: r.matches.length });
        while (this.recent.length > 1 && now - (this.recent[0] as { at: number }).at > 20_000)
          this.recent.shift();
      }
      useTraining.setState({ measuring: false });
      this.publish(this.running ? 'running' : 'pausing');
    }
    if (this.profile) await saveAi(this.profile);
    this.publish('paused');
  }

  /** The AI open here was renamed in the lab: its next save keeps the new name. */
  rename(id: string, name: string): void {
    if (this.profile?.id !== id) return;
    this.profile.name = name;
    this.publish(useTraining.getState().status);
  }

  /** Pauses after the round under way; the profile is saved. */
  async pause(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.publish('pausing');
    await this.loop;
    this.loop = null;
  }

  /** Pauses and lets the AI go (leaving the training screen, or deleting the AI). */
  async close(): Promise<void> {
    await this.pause();
    this.profile = null;
    this.coordinator = null;
    this.pool?.close();
    this.pool = null;
    useTraining.setState({ status: 'idle', aiId: null, newStep: null });
  }

  private publish(status: TrainingStatus): void {
    const p = this.profile;
    let rate = 0;
    if (this.recent.length > 1) {
      const first = this.recent[0] as { at: number };
      const last = this.recent[this.recent.length - 1] as { at: number };
      const n = this.recent.slice(1).reduce((a, b) => a + b.matches, 0);
      rate = last.at > first.at ? (n / (last.at - first.at)) * 60_000 : 0;
    }
    useTraining.setState({
      status,
      aiId: p?.id ?? null,
      name: p?.name ?? '',
      matches: p ? matchesOf(p) : 0,
      seconds: p?.seconds ?? 0,
      history: p ? [...p.history] : [],
      steps: p ? p.steps.map(({ params: _, ...rest }) => rest) : [],
      workers: this.pool?.size ?? 0,
      rate,
    });
  }
}

export const training = new TrainingService();
