/** The three greybox test maps of milestone M1, kept for tests and the benchmark. */

import type { MapDefinition } from './format.ts';

/** Open flat ground: every inner cell has four outlets. */
export const flatMap: MapDefinition = {
  format: 2,
  id: 'flat',
  name: 'Flat',
  description: 'Open flat ground.',
  minPlayers: 2,
  maxPlayers: 6,
  heights: ['111111', '111111', '111111', '111111', '111111', '111111'],
};

/** A raised plateau over a lower plain: the plateau rains pawns down, the plain cannot climb. */
export const twoLevelsMap: MapDefinition = {
  format: 2,
  id: 'two-levels',
  name: 'Two Levels',
  description: 'A plateau over a plain.',
  minPlayers: 2,
  maxPlayers: 6,
  heights: ['.22211.', '2222111', '2222111', '2221111', '1111111', '1111111', '.11111.'],
};

/**
 * A walled basin on the right, a single-file ridge down the middle and an
 * open plain on the left.
 */
export const basinRidgeMap: MapDefinition = {
  format: 2,
  id: 'basin-ridge',
  name: 'Basin and Ridge',
  description: 'A walled basin, a ridge and a plain.',
  minPlayers: 2,
  maxPlayers: 6,
  heights: ['.11121111', '111121001', '111121001', '111121001', '111121111', '.1112....'],
};

export const testMaps: readonly MapDefinition[] = [flatMap, twoLevelsMap, basinRidgeMap];
