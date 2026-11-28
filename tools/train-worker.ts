/** Headless training worker: runs the jobs the coordinator sends (`tools/train.ts`). */

import { parentPort } from 'node:worker_threads';
import { type Job, type JobContext, JobRunner } from '../src/ai/coordinator.ts';

export type WorkerMessage =
  | { readonly type: 'context'; readonly context: JobContext }
  | { readonly type: 'job'; readonly id: number; readonly job: Job };

const runner = new JobRunner();
let context: JobContext | null = null;

parentPort?.on('message', (m: WorkerMessage) => {
  if (m.type === 'context') {
    context = m.context;
    return;
  }
  if (!context) throw new Error('A job came before its context');
  const result = runner.run(m.job, context);
  const transfer =
    result.kind === 'train' ? [result.result.grad.buffer, result.result.moves.buffer] : [];
  parentPort?.postMessage({ id: m.id, result }, transfer as ArrayBuffer[]);
});
