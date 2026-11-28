/**
 * The tiny island of the how-to-play lesson (M5). Small enough to read at a
 * glance, with everything a first match needs: a two-level plateau that sends
 * downhill, open ground, a tree that blocks a block, and a pit that never bursts.
 *
 *   x → 0 1 2 3
 *   z0  3 3 2 t      t: a tree on a block of height 2
 *   z1  3 2 2 2
 *   z2  2 2 2 1      the pit (3, 2) has no outlets
 */

import type { MapDefinition } from './format.ts';

export const lessonIsland: MapDefinition = {
  format: 2,
  id: 'lesson',
  name: 'Little Isle',
  description: 'A tiny island to learn the rules on.',
  minPlayers: 2,
  maxPlayers: 2,
  heights: ['3322', '3222', '2221'],
  scenery: ['...t', '....', '....'],
  dressing: ['...1', '....', '.s..'],
};
