/// <reference lib="webworker" />
/** Training worker of the game: runs the jobs the coordinator sends (`app/training.ts`). */

import { type Job, type JobContext, JobRunner } from '../ai/coordinator.ts';

export type TrainWorkerMessage =
  | { readonly type: 'context'; readonly context: JobContext }
  | { readonly type: 'job'; readonly id: number; readonly job: Job };

const runner = new JobRunner();
let context: JobContext | null = null;

self.onmessage = (e: MessageEvent<TrainWorkerMessage>) => {
  const m = e.data;
  if (m.type === 'context') {
    context = m.context;
    return;
  }
  if (!context) return;
  const result = runner.run(m.job, context);
  const transfer: Transferable[] =
    result.kind === 'train' ? [result.result.grad.buffer, result.result.moves.buffer] : [];
  (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id: m.id, result }, transfer);
};
