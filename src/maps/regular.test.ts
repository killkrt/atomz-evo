import { describe, expect, it } from 'vitest';
import { islandStats, loadIsland } from './format.ts';
import { findMap } from './index.ts';
import {
  defaultRegular,
  levelsMax,
  MIN_REGULAR_CELLS,
  normalizeRegular,
  parseRegularMapId,
  REGULAR_RELIEFS,
  REGULAR_SHAPES,
  REGULAR_SIZE,
  type RegularParams,
  regularIsland,
  regularMapId,
  regularStallRisk,
  thicknessRange,
} from './regular.ts';

/** Every island the parameters can name, each once. */
function* everyIsland(step = 1): Generator<RegularParams> {
  for (const shape of REGULAR_SHAPES)
    for (let width = REGULAR_SIZE.min; width <= REGULAR_SIZE.max; width += step)
      for (let depth = REGULAR_SIZE.min; depth <= REGULAR_SIZE.max; depth += step) {
        const t = thicknessRange(shape, width, depth) ?? { min: 2, max: 2 };
        for (let thickness = t.min; thickness <= t.max; thickness++)
          for (const relief of REGULAR_RELIEFS) {
            const most = levelsMax({ shape, width, depth, thickness }, relief);
            if (relief !== 'flat' && most < 2) continue;
            const top = relief === 'flat' ? 2 : most;
            for (let levels = 2; levels <= top; levels++)
              yield { shape, relief, width, depth, thickness, levels };
          }
      }
}

describe('regular islands', () => {
  it('meet their guarantees for every set of parameters', () => {
    let n = 0;
    for (const p of everyIsland()) {
      const map = regularIsland(p);
      const island = loadIsland(map);
      const stats = islandStats(island);
      const where = map.id;
      expect(stats.blocksConnected, where).toBe(true);
      expect(stats.cellsConnected, where).toBe(true);
      expect(stats.cells, where).toBeGreaterThanOrEqual(MIN_REGULAR_CELLS);
      expect(stats.summits, where).toBe(1);
      expect(stats.levels, where).toBe(p.relief === 'flat' ? 1 : p.levels);
      expect(island.width, where).toBe(p.width);
      expect(island.depth, where).toBe(p.depth);
      expect(map.minPlayers, where).toBe(2);
      expect(map.maxPlayers, where).toBe(6);
      n++;
    }
    expect(n).toBeGreaterThan(5000);
  });

  it('have one id for each island, which names it back', () => {
    for (const p of everyIsland(3)) {
      const id = regularMapId(p);
      const back = parseRegularMapId(id);
      expect(back, id).not.toBeNull();
      expect(regularMapId(back as RegularParams)).toBe(id);
      expect(findMap(id), id).toEqual(regularIsland(p));
      expect(regularIsland(p).id).toBe(id);
    }
    expect(regularMapId({ ...defaultRegular, shape: 'rectangle', width: 8, depth: 6 })).toBe(
      'regular-rectangle-8x6-flat',
    );
    expect(
      regularMapId({
        shape: 'ring',
        relief: 'pyramid',
        width: 10,
        depth: 10,
        thickness: 3,
        levels: 3,
      }),
    ).toBe('regular-ring-10x10-t3-pyramid3');
  });

  it('turn down ids that are not written the one way their island is', () => {
    for (const id of [
      'regular-rectangle-8x6',
      'regular-rectangle-08x6-flat',
      'regular-rectangle-3x6-flat',
      'regular-rectangle-15x6-flat',
      'regular-rectangle-8x6-t2-flat',
      'regular-rectangle-8x6-flat3',
      'regular-ring-8x6-flat',
      'regular-ring-8x6-t9-flat',
      'regular-ring-8x8-t1-pyramid2',
      'regular-hexagon-8x6-flat',
      'regular-rectangle-8x6-pyramid9',
    ]) {
      expect(parseRegularMapId(id), id).toBeNull();
      expect(findMap(id), id).toBeUndefined();
    }
  });

  it('bring parameters back within their ranges', () => {
    expect(
      normalizeRegular({ ...defaultRegular, width: 40, depth: 1, levels: 9, relief: 'pyramid' }),
    ).toMatchObject({ width: REGULAR_SIZE.max, depth: REGULAR_SIZE.min, levels: 2 });
    // A ring one block thick has no middle to rise to: it stays flat.
    expect(
      normalizeRegular({ ...defaultRegular, shape: 'ring', thickness: 1, relief: 'basin' }),
    ).toMatchObject({ relief: 'flat', thickness: 1 });
    // A small cross gets arms wide enough for its cells.
    expect(
      normalizeRegular({ ...defaultRegular, shape: 'cross', width: 4, depth: 4, thickness: 1 })
        .thickness,
    ).toBe(2);
  });

  it('build the shapes they are named for', () => {
    const at = (p: Partial<RegularParams>) =>
      regularIsland({ ...defaultRegular, ...p }).heights.join('/');
    expect(at({ width: 5, depth: 4 })).toBe('00000/00000/00000/00000');
    expect(at({ shape: 'ring', width: 5, depth: 5, thickness: 1 })).toBe(
      '00000/0...0/0...0/0...0/00000',
    );
    expect(at({ shape: 'cross', width: 6, depth: 6, thickness: 2 })).toBe(
      '..00../..00../000000/000000/..00../..00..',
    );
    expect(at({ shape: 'diamond', width: 5, depth: 5 })).toBe('..0../.000./00000/.000./..0..');
    expect(at({ shape: 'rectangle', relief: 'pyramid', width: 5, depth: 5, levels: 3 })).toBe(
      '00000/01110/01210/01110/00000',
    );
    expect(at({ shape: 'rectangle', relief: 'terraces', width: 6, depth: 4, levels: 3 })).toBe(
      '001122/001122/001122/001122',
    );
  });

  it('flag the large or deep reliefs where classic matches stall', () => {
    const p = (q: Partial<RegularParams>) => ({ ...defaultRegular, ...q });
    expect(regularStallRisk(p({ width: 14, depth: 14 }))).toBe(false);
    expect(regularStallRisk(p({ width: 8, depth: 8, relief: 'pyramid' }))).toBe(false);
    expect(regularStallRisk(p({ width: 14, depth: 14, relief: 'terraces', levels: 5 }))).toBe(true);
    expect(regularStallRisk(p({ width: 9, depth: 9, relief: 'basin' }))).toBe(true);
    expect(regularStallRisk(p({ width: 8, depth: 8, relief: 'basin' }))).toBe(false);
  });
});
