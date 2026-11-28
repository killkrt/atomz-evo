/// <reference lib="webworker" />
/**
 * AI seats in a match (M6): a worker that computes the AI's choices, so the
 * main thread keeps rendering while an AI rates its moves (a regular island can
 * have 196 cells: tens of milliseconds a move).
 */

import { boardOf } from '../ai/curriculum.ts';
import type { NetShape } from '../ai/net.ts';
import { AiPlayer } from '../ai/player.ts';
import type { MatchState } from '../engine/index.ts';

/** A match state without its board, which the worker builds from the map id. */
export type StateSnapshot = Omit<MatchState, 'board'>;

export interface ChooseRequest {
  readonly id: number;
  readonly mapId: string;
  readonly state: StateSnapshot;
  readonly shape: NetShape;
  readonly params: Float32Array;
  /** The match seed: the tie-break of equal ratings. */
  readonly seed: number;
}

export interface ChooseReply {
  readonly id: number;
  readonly cell: number;
  readonly error?: string;
}

let last: { params: Float32Array; seed: number; player: AiPlayer } | null = null;

self.onmessage = (e: MessageEvent<ChooseRequest>) => {
  const r = e.data;
  try {
    const board = boardOf(r.mapId);
    const s = { ...r.state, board } as MatchState;
    if (!last || last.params !== r.params || last.seed !== r.seed)
      last = { params: r.params, seed: r.seed, player: new AiPlayer(r.shape, r.params, r.seed) };
    const cell = last.player.choose(s);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({
      id: r.id,
      cell,
    } satisfies ChooseReply);
  } catch (err) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({
      id: r.id,
      cell: -1,
      error: err instanceof Error ? err.message : String(err),
    } satisfies ChooseReply);
  }
};
