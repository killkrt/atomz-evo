export * from './format.ts';
export * from './generator.ts';
export * from './islands.ts';
export * from './lesson.ts';
export * from './test-maps.ts';

import type { MapDefinition } from './format.ts';
import { generateIsland, isRandomMapId, parseRandomMapId } from './generator.ts';
import { curatedIslands } from './islands.ts';
import { lessonIsland } from './lesson.ts';
import { testMaps } from './test-maps.ts';

/** Finds a curated island, the lesson island, a test map, or the random island a `random-<players>-<seed>` id names. */
export function findMap(id: string): MapDefinition | undefined {
  if (isRandomMapId(id)) {
    const r = parseRandomMapId(id);
    return r ? generateIsland(r.seed, r.players) : undefined;
  }
  if (id === lessonIsland.id) return lessonIsland;
  return curatedIslands.find((m) => m.id === id) ?? testMaps.find((m) => m.id === id);
}
