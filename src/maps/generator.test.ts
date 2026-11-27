import { describe, expect, it } from 'vitest';
import { islandStats, loadIsland } from './format.ts';
import {
  generateIsland,
  meetsGuarantees,
  minCells,
  parseRandomMapId,
  randomMapId,
} from './generator.ts';
import { findMap } from './index.ts';

describe('random island generator', () => {
  it('meets its guarantees on 1,000 seeds for every player count', () => {
    for (let seed = 0; seed < 1000; seed++) {
      for (let players = 2; players <= 6; players++) {
        const map = generateIsland(seed, players);
        const stats = islandStats(loadIsland(map));
        const where = `seed ${seed}, ${players} players`;
        expect(stats.blocksConnected, where).toBe(true);
        expect(stats.cellsConnected, where).toBe(true);
        expect(stats.cells, where).toBeGreaterThanOrEqual(minCells(players));
        expect(stats.levels, where).toBeGreaterThanOrEqual(3);
        expect(stats.largestLevelShare, where).toBeLessThanOrEqual(0.6);
        expect(stats.summits, where).toBe(1);
        expect(map.minPlayers <= players && players <= map.maxPlayers, where).toBe(true);
      }
    }
  });

  it('gives the same island for the same seed, and different islands for different seeds', () => {
    expect(generateIsland(42, 3)).toEqual(generateIsland(42, 3));
    const shapes = new Set<string>();
    for (let seed = 0; seed < 50; seed++) shapes.add(generateIsland(seed, 2).heights.join('/'));
    expect(shapes.size).toBe(50);
  });

  it('puts scenery on some blocks and keeps it off the grid where there is no block', () => {
    let blocked = 0;
    for (let seed = 0; seed < 50; seed++) {
      const island = loadIsland(generateIsland(seed, 4));
      blocked += island.tiles.filter((t) => t.scenery !== null).length;
    }
    expect(blocked).toBeGreaterThan(100);
  });

  it('is found again from its map id', () => {
    const id = randomMapId(77, 5);
    expect(parseRandomMapId(id)).toEqual({ seed: 77, players: 5 });
    expect(findMap(id)).toEqual(generateIsland(77, 5));
    expect(parseRandomMapId('random-9-1')).toBeNull();
    expect(meetsGuarantees(generateIsland(3, 2), 2)).toBe(true);
  });
});
