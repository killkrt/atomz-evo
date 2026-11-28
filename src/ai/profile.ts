/**
 * An AI profile (development plan, M6): everything a training is, in one value
 * and one file. The game and the headless command read and write the same file
 * with this code.
 *
 * Steps of strength: at every checkpoint the AI plays its latest step; when it
 * wins at least 60% it is clearly stronger and its weights become a new step,
 * numbered by its place in the chain. Five are kept: the latest; as the lowest,
 * the first step that wins three matches in four against the random bot (the
 * untrained start until one does); and three between, as evenly spread by their
 * place in the chain as the steps still kept allow (`keepSteps`).
 */

import type { CurriculumMix } from './curriculum.ts';
import { CELL_FEATURES, GLOBAL_FEATURES } from './encode.ts';
import { type AdamState, createAdam, initParams, type NetShape, paramCount } from './net.ts';
import type { LearnSettings } from './selfplay.ts';
import { defaultTrain, type TrainSettings } from './trainer.ts';

export const PROFILE_FORMAT = 1;
/** Steps a player's AI keeps. */
export const STEPS_KEPT = 5;
/** Share of the matches against its latest step an AI must win for a new step. */
export const STEP_WIN = 0.6;
/** Share of the matches against the random bot that makes a step the lowest one kept. */
export const LOWEST_WIN = 0.75;
export const NAME_MAX = 40;

/** When checkpoints fall: at 0, then `first`, doubling up to `every`, then every `every` matches. */
export interface CheckpointPlan {
  readonly first: number;
  readonly every: number;
}

export interface Checkpoint {
  /** Training matches played when it was taken. */
  readonly matches: number;
  /** Time trained by then, in seconds. */
  readonly seconds: number;
  readonly vsRandom: number;
  readonly vsGreedy: number;
  /** Share won against the latest step, or -1 at the first checkpoint. */
  readonly vsStep: number;
  readonly rating: number;
  /** The step reached at this checkpoint, or -1. */
  readonly step: number;
}

export interface Step {
  /** Place in the chain: 0 is the untrained start. */
  readonly number: number;
  readonly matches: number;
  readonly seconds: number;
  readonly rating: number;
  readonly vsRandom: number;
  readonly vsGreedy: number;
  readonly params: Float32Array;
}

export interface ProfileSettings extends TrainSettings {
  readonly checkpoints: CheckpointPlan;
}

/** The settings every new AI trains with, in the game and headless. */
export const defaultSettings: ProfileSettings = {
  ...defaultTrain,
  checkpoints: { first: 256, every: 1024 },
};

export interface Profile {
  readonly format: typeof PROFILE_FORMAT;
  readonly id: string;
  name: string;
  readonly seed: number;
  readonly settings: ProfileSettings;
  readonly params: Float32Array;
  readonly adam: AdamState;
  /** Rounds of training played. */
  round: number;
  /** Time trained, in seconds, wherever it was trained. */
  seconds: number;
  history: Checkpoint[];
  /** Steps kept, by place in the chain. */
  steps: Step[];
  /** Number of the latest step reached (kept or not). */
  chain: number;
  /** The lowest step: the first to win three in four against random, or -1. */
  lowest: number;
  /** Keep every step instead of five (the built-in AI's long run). */
  keepAll: boolean;
}

export function matchesOf(p: Profile): number {
  return p.round * p.settings.roundSize;
}

export function newProfile(
  id: string,
  name: string,
  seed: number,
  settings: ProfileSettings,
  keepAll = false,
): Profile {
  const params = initParams(settings.shape, seed) as Float32Array;
  return {
    format: PROFILE_FORMAT,
    id,
    name: cleanName(name),
    seed: seed >>> 0,
    settings,
    params,
    adam: createAdam(paramCount(settings.shape)),
    round: 0,
    seconds: 0,
    history: [],
    steps: [],
    chain: -1,
    lowest: -1,
    keepAll,
  };
}

export function cleanName(name: string): string {
  let kept = '';
  for (const ch of name) {
    const code = ch.codePointAt(0) as number;
    // Control characters are dropped.
    if (code >= 32 && code !== 127) kept += ch;
  }
  const n = kept.trim().slice(0, NAME_MAX);
  return n.length > 0 ? n : 'AI';
}

/** The matches count of the checkpoint after `matches`. */
export function nextCheckpoint(plan: CheckpointPlan, matches: number): number {
  if (matches < plan.first) return plan.first;
  let c = plan.first;
  while (c < plan.every) {
    c *= 2;
    if (c > matches) return Math.min(c, plan.every);
  }
  return (Math.floor(matches / plan.every) + 1) * plan.every;
}

/** The latest step, against which a checkpoint measures the AI. */
export function latestStep(p: Profile): Step | null {
  return p.steps[p.steps.length - 1] ?? null;
}

/**
 * How uneven a spread of step numbers is: its largest gap first, then the sum
 * of squared gaps. Lower is more even. The largest gap comes first because the
 * steps are dropped one at a time and never come back: judged by the squares
 * alone, the step before the latest would always go and the middle ones would
 * stay where they were early on.
 */
function unevenness(numbers: readonly number[]): number {
  let largest = 0;
  let squares = 0;
  for (let i = 1; i < numbers.length; i++) {
    const gap = (numbers[i] as number) - (numbers[i - 1] as number);
    largest = Math.max(largest, gap);
    squares += gap * gap;
  }
  return largest * 1e9 + squares;
}

/**
 * Brings the steps kept back to five after a step was added: the lowest and
 * the latest stay; of those between, the one whose loss leaves the most even
 * spread goes, until five are left. Steps below the lowest are dropped.
 */
export function keepSteps(steps: readonly Step[], lowest: number, keepAll: boolean): Step[] {
  let list = [...steps].sort((a, b) => a.number - b.number);
  if (keepAll) return list;
  if (lowest >= 0) list = list.filter((s) => s.number >= lowest);
  while (list.length > STEPS_KEPT) {
    let best = 1;
    let bestScore = Infinity;
    for (let i = 1; i < list.length - 1; i++) {
      const rest = list.filter((_, j) => j !== i).map((s) => s.number);
      const score = unevenness(rest);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    list = list.filter((_, j) => j !== best);
  }
  return list;
}

/**
 * Five steps from a whole chain at once, by the same rule: the lowest, the
 * latest and the three between that spread most evenly.
 */
export function pickLevels(steps: readonly Step[], lowest: number, count = STEPS_KEPT): Step[] {
  let list = [...steps].sort((a, b) => a.number - b.number);
  if (lowest >= 0) list = list.filter((s) => s.number >= lowest);
  if (list.length <= count) return list;
  const n = list.length;
  const inner = count - 2;
  let best: number[] = [];
  let bestScore = Infinity;
  const pick: number[] = [];
  const walk = (from: number) => {
    if (pick.length === inner) {
      const nums = [0, ...pick, n - 1].map((i) => (list[i] as Step).number);
      const score = unevenness(nums);
      if (score < bestScore) {
        bestScore = score;
        best = [...pick];
      }
      return;
    }
    for (let i = from; i < n - 1 - (inner - pick.length - 1); i++) {
      pick.push(i);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(1);
  return [0, ...best, n - 1].map((i) => list[i] as Step);
}

/** Records a step reached at a checkpoint and applies the rule for the steps kept. */
export function addStep(p: Profile, step: Step): void {
  p.chain = step.number;
  if (p.lowest < 0 && step.vsRandom >= LOWEST_WIN) p.lowest = step.number;
  p.steps = keepSteps([...p.steps, step], p.lowest, p.keepAll);
}

// ------------------------------------------------------------------ file

/** Most characters a profile file may have. */
export const FILE_MAX = 40_000_000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) B64_INDEX[B64.charCodeAt(i)] = i;

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const v =
      ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number);
    out += B64[(v >> 18) & 63] + (B64[(v >> 12) & 63] as string) + B64[(v >> 6) & 63] + B64[v & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const v = (bytes[i] as number) << 16;
    out += `${B64[(v >> 18) & 63]}${B64[(v >> 12) & 63]}==`;
  } else if (rest === 2) {
    const v = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8);
    out += `${B64[(v >> 18) & 63]}${B64[(v >> 12) & 63]}${B64[(v >> 6) & 63]}=`;
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new Error('Bad base64 length');
  let pad = 0;
  if (text.endsWith('==')) pad = 2;
  else if (text.endsWith('=')) pad = 1;
  const out = new Uint8Array((text.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    let v = 0;
    for (let j = 0; j < 4; j++) {
      const ch = text.charCodeAt(i + j);
      let d: number;
      if (ch === 61 && i + j >= text.length - pad) d = 0;
      else {
        d = ch < 128 ? (B64_INDEX[ch] as number) : -1;
        if (d < 0) throw new Error('Bad base64 character');
      }
      v = (v << 6) | d;
    }
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length) out[o++] = (v >> 8) & 255;
    if (o < out.length) out[o++] = v & 255;
  }
  return out;
}

function f32ToB64(a: Float32Array): string {
  return toBase64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
}
function f64ToB64(a: Float64Array): string {
  return toBase64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
}
function b64ToF32(text: unknown, length: number, what: string): Float32Array {
  if (typeof text !== 'string' || text.length > ((length * 4 + 2) / 3) * 4 + 4)
    throw new Error(`${what}: wrong size`);
  const bytes = fromBase64(text);
  if (bytes.length !== length * 4) throw new Error(`${what}: wrong size`);
  const out = new Float32Array(length);
  new Uint8Array(out.buffer).set(bytes);
  for (const v of out)
    if (!Number.isFinite(v) || Math.abs(v) > 1e6) throw new Error(`${what}: bad number`);
  return out;
}
function b64ToF64(text: unknown, length: number, what: string): Float64Array {
  if (typeof text !== 'string' || text.length > ((length * 8 + 2) / 3) * 4 + 4)
    throw new Error(`${what}: wrong size`);
  const bytes = fromBase64(text);
  if (bytes.length !== length * 8) throw new Error(`${what}: wrong size`);
  const out = new Float64Array(length);
  new Uint8Array(out.buffer).set(bytes);
  for (const v of out)
    if (!Number.isFinite(v) || Math.abs(v) > 1e12) throw new Error(`${what}: bad number`);
  return out;
}

/** The profile as one JSON document, numbers in base64. Little-endian, as every target is. */
export function profileToFile(p: Profile): string {
  return JSON.stringify({
    kind: 'atomz-evo-ai',
    format: p.format,
    id: p.id,
    name: p.name,
    seed: p.seed,
    settings: p.settings,
    params: f32ToB64(p.params),
    adam: { t: p.adam.t, m: f64ToB64(p.adam.m), v: f64ToB64(p.adam.v) },
    round: p.round,
    seconds: p.seconds,
    history: p.history,
    steps: p.steps.map((s) => ({ ...s, params: f32ToB64(s.params) })),
    chain: p.chain,
    lowest: p.lowest,
    keepAll: p.keepAll,
  });
}

type Json = { readonly [k: string]: unknown };

function obj(v: unknown, what: string): Json {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw new Error(`${what}: not an object`);
  return v as Json;
}
function num(v: unknown, what: string, min: number, max: number, integer = false): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    v < min ||
    v > max ||
    (integer && !Number.isInteger(v))
  )
    throw new Error(`${what}: bad number`);
  return v;
}
function str(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string' || v.length > max) throw new Error(`${what}: bad text`);
  return v;
}
function bool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw new Error(`${what}: not true or false`);
  return v;
}
function arr(v: unknown, what: string, max: number): readonly unknown[] {
  if (!Array.isArray(v) || v.length > max) throw new Error(`${what}: bad list`);
  return v;
}

function readSettings(v: unknown): ProfileSettings {
  const o = obj(v, 'settings');
  const sh = obj(o.shape, 'shape');
  const shape: NetShape = {
    features: num(sh.features, 'features', CELL_FEATURES, CELL_FEATURES, true),
    globals: num(sh.globals, 'globals', GLOBAL_FEATURES, GLOBAL_FEATURES, true),
    hidden: num(sh.hidden, 'hidden', 1, 64, true),
    rounds: num(sh.rounds, 'rounds', 1, 6, true),
    readout: num(sh.readout, 'readout', 1, 64, true),
  };
  const l = obj(o.learn, 'learn');
  const learn: LearnSettings = {
    lambda: num(l.lambda, 'lambda', 0, 1),
    epsilon: num(l.epsilon, 'epsilon', 0, 1),
    drawValue: num(l.drawValue, 'drawValue', 0, 1),
    turnsPerCell: num(l.turnsPerCell, 'turnsPerCell', 1, 100),
    minTurns: num(l.minTurns, 'minTurns', 1, 100_000, true),
  };
  const a = obj(o.adam, 'adam');
  const adam = {
    rate: num(a.rate, 'rate', 0, 1),
    beta1: num(a.beta1, 'beta1', 0, 1),
    beta2: num(a.beta2, 'beta2', 0, 1),
    epsilon: num(a.epsilon, 'epsilon', 0, 1),
    clip: num(a.clip, 'clip', 0, 1e9),
  };
  const m = obj(o.mix, 'mix');
  const pl = arr(m.players, 'players', 5);
  if (pl.length !== 5) throw new Error('players: bad list');
  const mix: CurriculumMix = {
    small: num(m.small, 'small', 0, 1e6),
    curated: num(m.curated, 'curated', 0, 1e6),
    random: num(m.random, 'random', 0, 1e6),
    smallMax: num(m.smallMax, 'smallMax', 4, 14, true),
    players: pl.map((x) => num(x, 'players', 0, 1e6)) as unknown as CurriculumMix['players'],
    points: num(m.points, 'points', 0, 1),
  };
  if (mix.small + mix.curated + mix.random <= 0) throw new Error('mix: empty');
  if (mix.players.every((x) => x === 0)) throw new Error('players: empty');
  const c = obj(o.checkpoints, 'checkpoints');
  const checkpoints = {
    first: num(c.first, 'first', 1, 1e9, true),
    every: num(c.every, 'every', 1, 1e9, true),
  };
  return {
    shape,
    learn,
    adam,
    roundSize: num(o.roundSize, 'roundSize', 1, 4096, true),
    mix,
    checkpoints,
  };
}

const HISTORY_MAX = 100_000;
const STEPS_MAX = 2_000;

/** Reads a profile file, checking every field. Throws on anything out of place. */
export function profileFromFile(text: string): Profile {
  if (typeof text !== 'string' || text.length > FILE_MAX) throw new Error('The file is too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The file is not an AI');
  }
  const o = obj(raw, 'file');
  if (o.kind !== 'atomz-evo-ai') throw new Error('The file is not an AI');
  if (o.format !== PROFILE_FORMAT) throw new Error('Unknown AI format');
  const settings = readSettings(o.settings);
  const size = paramCount(settings.shape);
  const id = str(o.id, 'id', 64);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('id: bad text');
  const adamRaw = obj(o.adam, 'adam');
  const history = arr(o.history, 'history', HISTORY_MAX).map((h, i): Checkpoint => {
    const e = obj(h, `history ${i}`);
    return {
      matches: num(e.matches, 'matches', 0, 1e12, true),
      seconds: num(e.seconds, 'seconds', 0, 1e12),
      vsRandom: num(e.vsRandom, 'vsRandom', 0, 1),
      vsGreedy: num(e.vsGreedy, 'vsGreedy', 0, 1),
      vsStep: num(e.vsStep, 'vsStep', -1, 1),
      rating: num(e.rating, 'rating', -1e5, 1e5),
      step: num(e.step, 'step', -1, 1e9, true),
    };
  });
  const steps = arr(o.steps, 'steps', STEPS_MAX).map((v, i): Step => {
    const e = obj(v, `step ${i}`);
    return {
      number: num(e.number, 'number', 0, 1e9, true),
      matches: num(e.matches, 'matches', 0, 1e12, true),
      seconds: num(e.seconds, 'seconds', 0, 1e12),
      rating: num(e.rating, 'rating', -1e5, 1e5),
      vsRandom: num(e.vsRandom, 'vsRandom', 0, 1),
      vsGreedy: num(e.vsGreedy, 'vsGreedy', 0, 1),
      params: b64ToF32(e.params, size, `step ${i}`),
    };
  });
  for (let i = 1; i < steps.length; i++)
    if ((steps[i] as Step).number <= (steps[i - 1] as Step).number)
      throw new Error('steps: out of order');
  return {
    format: PROFILE_FORMAT,
    id,
    name: cleanName(str(o.name, 'name', 1000)),
    seed: num(o.seed, 'seed', 0, 0xffffffff, true),
    settings,
    params: b64ToF32(o.params, size, 'weights'),
    adam: {
      t: num(adamRaw.t, 'adam', 0, 1e12, true),
      m: b64ToF64(adamRaw.m, size, 'adam'),
      v: b64ToF64(adamRaw.v, size, 'adam'),
    },
    round: num(o.round, 'round', 0, 1e12, true),
    seconds: num(o.seconds, 'seconds', 0, 1e12),
    history,
    steps,
    chain: num(o.chain, 'chain', -1, 1e9, true),
    lowest: num(o.lowest, 'lowest', -1, 1e9, true),
    keepAll: bool(o.keepAll, 'keepAll'),
  };
}
