/** Balance lab worker: plays the matches it is sent and returns their results. */

import { parentPort } from 'node:worker_threads';
import { type MatchConfig, type MatchResult, runMatch } from './sim-core.ts';

export interface SimTask {
  readonly id: number;
  readonly config: MatchConfig;
  readonly seeds: readonly number[];
}

export interface SimReply {
  readonly id: number;
  readonly results: readonly MatchResult[];
}

parentPort?.on('message', (task: SimTask) => {
  const results = task.seeds.map((seed) => runMatch(task.config, seed));
  parentPort?.postMessage({ id: task.id, results } satisfies SimReply);
});
