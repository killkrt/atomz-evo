/**
 * AI seats (M6): where the weights of a seat come from, and the worker that
 * plays them. A seat names a built-in level or one of the player's AIs with a
 * step; its weights are copied when the match starts, so training that AI or
 * deleting it meanwhile does not change or break the match.
 */

import { CELL_FEATURES, GLOBAL_FEATURES } from '../ai/encode.ts';
import { type NetShape, paramCount } from '../ai/net.ts';
import { fromBase64, type Profile, profileFromFile, type Step, toBase64 } from '../ai/profile.ts';
import type { MatchState } from '../engine/index.ts';
import type { ChooseReply, ChooseRequest, StateSnapshot } from './ai-worker.ts';
import { loadAi } from './ais.ts';
import { isLevelSeat, LEVEL_SEATS, parseAiSeat, type SeatKind } from './store.ts';

/** The weights an AI seat plays with, copied into the match. */
export interface SeatWeights {
  /** The AI's name, as it was when the match started. */
  readonly name: string;
  /** Its step (place in the chain), or the level 1 to 5 for a built-in seat. */
  readonly step: number;
  readonly rating: number;
  readonly shape: NetShape;
  readonly params: Float32Array;
}

let builtin: Promise<Profile> | null = null;

/** The built-in AI: five steps, the five levels (`src/ai/builtin.json`, written by `npm run train -- --levels`). */
export function loadBuiltin(): Promise<Profile> {
  builtin ??= import('../ai/builtin.json?raw').then((m) => profileFromFile(m.default));
  return builtin;
}

/** The built-in level of a seat, 1 to 5. */
export function levelOf(kind: SeatKind): number {
  return LEVEL_SEATS.indexOf(kind as (typeof LEVEL_SEATS)[number]) + 1;
}

/** The weights of every AI seat of a setup; null for the other seats. Throws when an AI is gone. */
export async function weightsFor(seats: readonly SeatKind[]): Promise<(SeatWeights | null)[]> {
  const out: (SeatWeights | null)[] = [];
  for (const kind of seats) {
    if (isLevelSeat(kind)) {
      const b = await loadBuiltin();
      const level = levelOf(kind);
      const s = b.steps[level - 1] as Step;
      out.push({
        name: b.name,
        step: level,
        rating: s.rating,
        shape: b.settings.shape,
        params: s.params.slice(),
      });
      continue;
    }
    const ai = parseAiSeat(kind);
    if (!ai) {
      out.push(null);
      continue;
    }
    const p = await loadAi(ai.id);
    const step = p?.steps.find((s) => s.number === ai.step) ?? p?.steps[p.steps.length - 1];
    if (!p || !step) throw new Error(`AI ${ai.id} is not here`);
    out.push({
      name: p.name,
      step: step.number,
      rating: step.rating,
      shape: p.settings.shape,
      params: step.params.slice(),
    });
  }
  return out;
}

/** Seat weights as the autosave keeps them. */
export interface SavedWeights {
  readonly name: string;
  readonly step: number;
  readonly rating: number;
  readonly hidden: number;
  readonly rounds: number;
  readonly readout: number;
  readonly params: string;
}

export function saveWeights(w: SeatWeights): SavedWeights {
  const { hidden, rounds, readout } = w.shape;
  const bytes = new Uint8Array(w.params.buffer, w.params.byteOffset, w.params.byteLength);
  return {
    name: w.name,
    step: w.step,
    rating: w.rating,
    hidden,
    rounds,
    readout,
    params: toBase64(bytes),
  };
}

/** Weights back from an autosave, checked; null when they do not read. */
export function readWeights(v: unknown): SeatWeights | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const ints = [o.hidden, o.rounds, o.readout, o.step];
  if (!ints.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1e9))
    return null;
  if (typeof o.name !== 'string' || typeof o.params !== 'string' || typeof o.rating !== 'number')
    return null;
  const shape: NetShape = {
    features: CELL_FEATURES,
    globals: GLOBAL_FEATURES,
    hidden: o.hidden as number,
    rounds: o.rounds as number,
    readout: o.readout as number,
  };
  if (
    shape.hidden < 1 ||
    shape.hidden > 64 ||
    shape.rounds < 1 ||
    shape.rounds > 6 ||
    shape.readout < 1 ||
    shape.readout > 64
  )
    return null;
  try {
    const bytes = fromBase64(o.params);
    if (bytes.length !== paramCount(shape) * 4) return null;
    const params = new Float32Array(bytes.length / 4);
    new Uint8Array(params.buffer).set(bytes);
    if (!params.every(Number.isFinite)) return null;
    return { name: o.name, step: o.step as number, rating: o.rating, shape, params };
  } catch {
    return null;
  }
}

/** The worker that computes AI choices; one for the whole game. */
class AiSeatPlayer {
  private worker: Worker | null = null;
  private nextId = 0;
  private readonly waiting = new Map<
    number,
    { resolve: (cell: number) => void; reject: (e: Error) => void }
  >();

  private get w(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<ChooseReply>) => {
        const p = this.waiting.get(e.data.id);
        if (!p) return;
        this.waiting.delete(e.data.id);
        if (e.data.error || e.data.cell < 0) p.reject(new Error(e.data.error ?? 'No choice'));
        else p.resolve(e.data.cell);
      };
    }
    return this.worker;
  }

  /** The AI's choice in `s` (a placement, or the target of its spell). */
  choose(mapId: string, s: MatchState, weights: SeatWeights, seed: number): Promise<number> {
    const { board: _, ...state } = s;
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      const req: ChooseRequest = {
        id,
        mapId,
        state: state as StateSnapshot,
        shape: weights.shape,
        params: weights.params,
        seed,
      };
      this.w.postMessage(req);
    });
  }
}

export const aiSeatPlayer = new AiSeatPlayer();
