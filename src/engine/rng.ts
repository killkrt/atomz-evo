/**
 * Seeded random numbers (mulberry32). The generator state is a single uint32
 * kept in the match state, so a match is reproduced by its seed and moves.
 */

export interface RandomSource {
  rng: number;
}

/** Normalises any number into a valid generator state. */
export function seedState(seed: number): number {
  return (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
}

/** Returns a float in [0, 1) and advances the generator held in `source`. */
export function nextRandom(source: RandomSource): number {
  source.rng = (source.rng + 0x6d2b79f5) >>> 0;
  let t = source.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Returns an integer in [0, n). */
export function nextInt(source: RandomSource, n: number): number {
  return Math.floor(nextRandom(source) * n);
}
