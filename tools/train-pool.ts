/**
 * The headless pool: Node worker threads running `train-worker.ts`, one job at
 * a time each, handed out as they come free. Results come back in job order,
 * so the coordinator's result never depends on timing.
 */

import { Worker } from 'node:worker_threads';
import type { Job, JobContext, JobResult, Pool } from '../src/ai/coordinator.ts';
import type { WorkerMessage } from './train-worker.ts';

export class NodePool implements Pool {
  readonly size: number;
  private readonly workers: Worker[] = [];

  constructor(size: number) {
    this.size = Math.max(1, size);
    for (let i = 0; i < this.size; i++) {
      this.workers.push(new Worker(new URL('./train-worker.ts', import.meta.url)));
    }
  }

  run(ctx: JobContext, jobs: readonly Job[]): Promise<JobResult[]> {
    return new Promise((resolve, reject) => {
      const results: (JobResult | undefined)[] = new Array(jobs.length);
      let next = 0;
      let done = 0;
      if (jobs.length === 0) {
        resolve([]);
        return;
      }
      const cleanups: (() => void)[] = [];
      const finish = (err?: unknown) => {
        for (const c of cleanups) c();
        if (err) reject(err);
        else resolve(results as JobResult[]);
      };
      for (const w of this.workers) {
        w.postMessage({ type: 'context', context: ctx } satisfies WorkerMessage);
        const send = () => {
          if (next >= jobs.length) return;
          const id = next++;
          w.postMessage({ type: 'job', id, job: jobs[id] as Job } satisfies WorkerMessage);
        };
        const onMessage = (m: { id: number; result: JobResult }) => {
          results[m.id] = m.result;
          done++;
          if (done === jobs.length) finish();
          else send();
        };
        const onError = (e: unknown) => finish(e);
        w.on('message', onMessage);
        w.on('error', onError);
        cleanups.push(() => {
          w.off('message', onMessage);
          w.off('error', onError);
        });
        send();
      }
    });
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }
}
