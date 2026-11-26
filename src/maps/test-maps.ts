/** The three greybox test maps of milestone M1. */

import type { MapDefinition } from './format.ts';

/** Open flat ground: every inner cell has four outlets. */
export const flatMap: MapDefinition = {
  format: 1,
  id: 'flat',
  name: 'Flat',
  minPlayers: 2,
  maxPlayers: 6,
  rows: ['111111', '111111', '111111', '111111', '111111', '111111'],
};

/** A raised plateau over a lower plain: the plateau rains pawns down, the plain cannot climb. */
export const twoLevelsMap: MapDefinition = {
  format: 1,
  id: 'two-levels',
  name: 'Two Levels',
  minPlayers: 2,
  maxPlayers: 6,
  rows: ['.22211.', '2222111', '2222111', '2221111', '1111111', '1111111', '.11111.'],
};

/**
 * A walled basin on the right, a single-file ridge down the middle and an
 * open plain on the left.
 */
export const basinRidgeMap: MapDefinition = {
  format: 1,
  id: 'basin-ridge',
  name: 'Basin and Ridge',
  minPlayers: 2,
  maxPlayers: 6,
  rows: ['.11132222', '111132112', '111132112', '111132112', '111132222', '.1113....'],
};

export const testMaps: readonly MapDefinition[] = [flatMap, twoLevelsMap, basinRidgeMap];

export function findMap(id: string): MapDefinition | undefined {
  return testMaps.find((m) => m.id === id);
}
