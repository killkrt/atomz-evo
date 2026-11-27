/**
 * The six curated islands (development plan, M2). Each is built around one
 * idea; the description says which.
 */

import type { MapDefinition } from './format.ts';

/** A walled plateau in the middle: whoever holds it rains pawns on the plain. */
export const citadel: MapDefinition = {
  format: 2,
  id: 'citadel',
  name: 'Citadel',
  description: 'A walled plateau rules the plain. Hold it, or crack it with spells.',
  minPlayers: 2,
  maxPlayers: 4,
  heights: [
    '.111111.', //
    '11111111',
    '11222211',
    '11233211',
    '11233211',
    '11222211',
    '11111111',
    '.111111.',
  ],
  scenery: [
    '.t....b.', //
    't.......',
    '...r....',
    '........',
    '........',
    '....r...',
    '.......t',
    '.b....t.',
  ],
  dressing: [
    '.2......', //
    '1.......',
    '..soss..',
    '..s..s..',
    '..s..s..',
    '..ssos..',
    '.......2',
    '......1.',
  ],
};

/** Broad steps down a hillside: every step pours onto the one below. */
export const terraces: MapDefinition = {
  format: 2,
  id: 'terraces',
  name: 'Terraces',
  description: 'Broad steps down a hillside. Each step pours onto the one below.',
  minPlayers: 2,
  maxPlayers: 6,
  heights: [
    '44433221', //
    '44332211',
    '43322110',
    '33221100',
    '32211000',
    '22110000',
    '.110000.',
  ],
  scenery: [
    't.......', //
    '.....b..',
    '........',
    '..t.....',
    '........',
    '.......w',
    '.....ww.',
  ],
  dressing: [
    '3.......', //
    '.ss.....',
    '..ss....',
    '..2ss...',
    '....ss..',
    '.....s..',
    '........',
  ],
};

/** A sunken garden ringed by high ground: what falls in never climbs out. */
export const basin: MapDefinition = {
  format: 2,
  id: 'basin',
  name: 'Sunken Garden',
  description: 'High ground rings a sunken floor. What falls in never climbs out.',
  minPlayers: 2,
  maxPlayers: 4,
  heights: [
    '.222222.', //
    '22222222',
    '22111122',
    '22100122',
    '22100122',
    '22111122',
    '22222222',
    '.222222.',
  ],
  scenery: [
    '.r....t.', //
    '........',
    '........',
    '....w...',
    '...w....',
    '........',
    '........',
    '.t....r.',
  ],
  dressing: [
    '.o....2.', //
    '........',
    '..ssss..',
    '..s..s..',
    '..s..s..',
    '..ssss..',
    '........',
    '.2....a.',
  ],
};

/** A long ridge with one peak splits two plains of different height. */
export const ridge: MapDefinition = {
  format: 2,
  id: 'ridge',
  name: 'Long Ridge',
  description: 'A narrow ridge splits a high plain from a low one. Its peak feeds both.',
  minPlayers: 2,
  maxPlayers: 4,
  heights: [
    '..22222..', //
    '.2222222.',
    '222222222',
    '233343332',
    '111111111',
    '.1111111.',
    '..11111..',
  ],
  scenery: [
    '..t...b..', //
    '.r.......',
    '.........',
    '.........',
    '.........',
    '.w.......',
    '......t..',
  ],
  dressing: [
    '..2......', //
    '.l.......',
    '.........',
    '.sssssss.',
    '.........',
    '.........',
    '......2..',
  ],
};

/** Small isles joined by single-file causeways: every link is a chokepoint. */
export const archipelago: MapDefinition = {
  format: 2,
  id: 'archipelago',
  name: 'Archipelago',
  description: 'Small isles joined by narrow causeways. Every link is a chokepoint.',
  minPlayers: 2,
  maxPlayers: 6,
  heights: [
    '111....111', //
    '1111111111',
    '111....111',
    '.1......1.',
    '.1..11..1.',
    '.11112111.',
    '.1..11..1.',
    '.1......1.',
    '111....111',
    '1111111111',
    '111....111',
  ],
  scenery: [
    't........b', //
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    'b........t',
  ],
  dressing: [
    '2.........', //
    '...ssss...',
    '..........',
    '.s......s.',
    '.s......s.',
    '.sss..sss.',
    '.s......s.',
    '.s......s.',
    '..........',
    '...ssss...',
    '.........2',
  ],
};

/** A lattice of thin paths: one Pulverize in the right place splits it in two. */
export const lattice: MapDefinition = {
  format: 2,
  id: 'lattice',
  name: 'Lattice',
  description: 'Thin paths hold the island together. One Pulverize can break it apart.',
  minPlayers: 2,
  maxPlayers: 4,
  heights: [
    '11.111.11', //
    '111111111',
    '..1...1..',
    '1.1.1.1.1',
    '111121111',
    '1.1.1.1.1',
    '..1...1..',
    '111111111',
    '11.111.11',
  ],
  scenery: [
    't.......b', //
    '.........',
    '.........',
    '.........',
    '.........',
    '.........',
    '.........',
    '.........',
    'b.......t',
  ],
  dressing: [
    '2........', //
    '.........',
    '..s...s..',
    's.s.s.s.s',
    'sssssssss',
    's.s.s.s.s',
    '..s...s..',
    '.........',
    '........2',
  ],
};

export const curatedIslands: readonly MapDefinition[] = [
  citadel,
  terraces,
  basin,
  ridge,
  archipelago,
  lattice,
];
