import { describe, expect, it } from 'vitest';
import { islandStats, loadIsland, type MapDefinition } from './format.ts';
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
