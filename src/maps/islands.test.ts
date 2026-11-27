import { describe, expect, it } from 'vitest';
import { islandStats, loadIsland, type MapDefinition } from './format.ts';
import { generateIsland } from './generator.ts';
import { curatedIslands } from './islands.ts';

describe('curated islands', () => {
  it('are six, each one piece with one summit and room for its players', () => {
    expect(curatedIslands).toHaveLength(6);
    expect(new Set(curatedIslands.map((m) => m.id)).size).toBe(6);
    for (const map of curatedIslands) {
      const stats = islandStats(loadIsland(map));
      expect(stats.blocksConnected, map.id).toBe(true);
      expect(stats.cellsConnected, map.id).toBe(true);
      expect(stats.summits, map.id).toBe(1);
      expect(stats.cells, map.id).toBeGreaterThanOrEqual(8 * map.maxPlayers);
      expect(map.description.length, map.id).toBeGreaterThan(10);
    }
  });

  it('use every kind of scenery between them', () => {
    const kinds = new Set(curatedIslands.flatMap((m) => loadIsland(m).tiles.map((t) => t.scenery)));
    for (const k of ['tree', 'bush', 'ruin', 'water']) expect(kinds.has(k as never)).toBe(true);
  });
});

describe('map format', () => {
  const base: MapDefinition = {
    format: 2,
    id: 't',
    name: 'T',
    description: '',
    minPlayers: 2,
    maxPlayers: 2,
    heights: ['111', '1.1'],
    scenery: ['t..', '...'],
  };

  it('keeps blocks with scenery out of play: not cells, not outlets', () => {
    const island = loadIsland(base);
    expect(island.tiles).toHaveLength(5);
    expect(island.board.cellCount).toBe(4);
    const tree = island.tiles.find((t) => t.scenery === 'tree');
    expect(tree?.cell).toBe(-1);
    // The cell beside the tree has one outlet fewer.
    expect(Array.from(island.board.capacity)).toEqual([1, 2, 0, 1]);
  });

  it('rejects scenery without a block, unknown codes and mismatched rows', () => {
    expect(() => loadIsland({ ...base, scenery: ['...', '.t.'] })).toThrow();
    expect(() => loadIsland({ ...base, scenery: ['x..', '...'] })).toThrow();
    expect(() => loadIsland({ ...base, heights: ['111', '11'] })).toThrow();
    expect(() => loadIsland({ ...base, maxPlayers: 7 })).toThrow();
  });
});

describe('dressing layer', () => {
  const base: MapDefinition = {
    format: 2,
    id: 'd',
    name: 'D',
    description: '',
    minPlayers: 2,
    maxPlayers: 2,
    heights: ['111', '111'],
    scenery: ['.tr', '...'],
  };

  it('is dressing only: the board is the same with or without it', () => {
    for (const map of curatedIslands) {
      const dressed = loadIsland(map).board;
      const { dressing: _d, ...plain } = map;
      const bare = loadIsland(plain).board;
      expect(Array.from(dressed.height), map.id).toEqual(Array.from(bare.height));
      expect(Array.from(dressed.outlets), map.id).toEqual(Array.from(bare.outlets));
    }
  });

  it('dresses every curated island by hand', () => {
    for (const map of curatedIslands) {
      expect(map.dressing, map.id).toBeDefined();
      expect(
        loadIsland(map).tiles.some((t) => t.dressing === 's'),
        map.id,
      ).toBe(true);
    }
  });

  it('accepts paving on cells, styles on ruins and tree counts, and nothing else', () => {
    expect(() => loadIsland({ ...base, dressing: ['s3a', 's..'] })).not.toThrow();
    expect(() => loadIsland({ ...base, dressing: ['a..', '...'] })).toThrow(/invalid dressing/);
    expect(() => loadIsland({ ...base, dressing: ['.s.', '...'] })).toThrow(/invalid dressing/);
    expect(() => loadIsland({ ...base, dressing: ['...'] })).toThrow(/dressing has 1 rows/);
  });

  it('dresses random islands without changing them', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const map = generateIsland(seed, 2 + (seed % 5));
      expect(map.dressing?.length).toBe(map.heights.length);
      const island = loadIsland(map);
      const { dressing: _d, ...plain } = map;
      const bare = loadIsland(plain);
      expect(Array.from(island.board.outlets)).toEqual(Array.from(bare.board.outlets));
    }
  });
});
