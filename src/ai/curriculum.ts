/**
 * What an AI trains on (development plan, M6): one default mix for every AI, in
 * the game and headless. Small regular islands (cheap, and the shared weights
 * carry over to larger ones), the curated islands and random islands; two to
 * six players, weighted towards two; both modes.
 *
 * Every training match is a function of the AI's seed and the match's number,
 * so a training is reproduced by its seed and the number of matches.
 */

import { type Board, gameRules, type MatchMode, type MatchRules } from '../engine/index.ts';
import {
  curatedIslands,
  findMap,
  loadIsland,
  type MapDefinition,
  REGULAR_RELIEFS,
  REGULAR_SHAPES,
  randomMapId,
  regularIsland,
} from '../maps/index.ts';

export interface CurriculumMix {
  /** Shares of small regular, curated and random islands (any scale). */
  readonly small: number;
  readonly curated: number;
  readonly random: number;
  /** Largest side of a small regular island. */
  readonly smallMax: number;
  /** Shares of 2, 3, 4, 5 and 6 players. */
  readonly players: readonly [number, number, number, number, number];
  /** Share of matches in the points mode. */
  readonly points: number;
}

export const defaultMix: CurriculumMix = {
  small: 0.5,
  curated: 0.35,
  random: 0.15,
  smallMax: 7,
  players: [0.7, 0.12, 0.12, 0.03, 0.03],
  points: 0.25,
};

export interface TrainingMatch {
  readonly mapId: string;
  readonly players: number;
  readonly mode: MatchMode;
  /** Seed of the match itself (spells) and of its exploration. */
  readonly seed: number;
}

/** A 32-bit mix of two numbers. */
export function mix32(a: number, b: number): number {
  let h =
    Math.imul((a >>> 0) ^ 0x7f4a7c15, 0x9e3779b1) ^ Math.imul((b >>> 0) + 0x632be5ab, 0x85ebca77);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A float in [0, 1) from a stream number and a draw number. */
function draw(stream: number, k: number): number {
  return mix32(stream, k) / 4294967296;
}

function pick(weights: readonly number[], u: number): number {
  let total = 0;
  for (const w of weights) total += w;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += (weights[i] as number) / total;
    if (u < acc) return i;
  }
  return weights.length - 1;
}

/** The `index`-th training match of an AI with seed `aiSeed`. */
export function curriculumMatch(
  aiSeed: number,
  index: number,
  mix: CurriculumMix = defaultMix,
): TrainingMatch {
  const stream = mix32(aiSeed, index);
  const seed = mix32(stream, 99);
  const players = 2 + pick(mix.players, draw(stream, 1));
  const mode: MatchMode = draw(stream, 2) < mix.points ? 'points' : 'classic';
  const kind = pick([mix.small, mix.curated, mix.random], draw(stream, 3));
  let mapId: string;
  if (kind === 1) {
    const fits = curatedIslands.filter((m) => m.minPlayers <= players && players <= m.maxPlayers);
    const list = fits.length > 0 ? fits : curatedIslands;
    mapId = (list[Math.floor(draw(stream, 4) * list.length)] as MapDefinition).id;
  } else if (kind === 2) {
    mapId = randomMapId(mix32(stream, 5), players);
  } else {
    const shape =
      REGULAR_SHAPES[Math.floor(draw(stream, 6) * REGULAR_SHAPES.length)] ?? 'rectangle';
    const relief = REGULAR_RELIEFS[Math.floor(draw(stream, 7) * REGULAR_RELIEFS.length)] ?? 'flat';
    const span = mix.smallMax - 4 + 1;
    const width = 4 + Math.floor(draw(stream, 8) * span);
    const depth = 4 + Math.floor(draw(stream, 9) * span);
    const levels = 2 + Math.floor(draw(stream, 10) * 2);
    mapId = regularIsland({ shape, width, depth, thickness: 2, relief, levels }).id;
  }
  return { mapId, players, mode, seed };
}

const boards = new Map<string, Board>();

/** The board of a map id, kept for the islands seen most. */
export function boardOf(mapId: string): Board {
  let b = boards.get(mapId);
  if (b) return b;
  const def = findMap(mapId);
  if (!def) throw new Error(`Unknown map ${mapId}`);
  b = loadIsland(def).board;
  if (boards.size > 256) boards.clear();
  boards.set(mapId, b);
  return b;
}

/** Rules of a match by player count and mode (one object per pair, so states can share copies). */
const rulesCache = new Map<string, MatchRules>();
export function rulesOf(players: number, mode: MatchMode): MatchRules {
  const key = `${players}-${mode}`;
  let r = rulesCache.get(key);
  if (!r) {
    r = gameRules(players, { mode });
    rulesCache.set(key, r);
  }
  return r;
}
