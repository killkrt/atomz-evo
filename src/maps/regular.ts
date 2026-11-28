/**
 * Regular islands: a geometric shape at the size the player sets, flat or with
 * a regular relief. Unlike random islands they have no scenery and no seed;
 * the parameters are the whole island, and its map id spells them out:
 * `regular-<shape>-<width>x<depth>[-t<thickness>]-<relief>[<levels>]`, for
 * example `regular-rectangle-8x6-flat` or `regular-ring-10x10-t2-pyramid3`.
 *
 * Guarantees, for every set of parameters (after `normalizeRegular`):
 * - the island and its cells are one piece, side by side;
 * - it has at least `MIN_REGULAR_CELLS` cells, two per player for six players;
 * - a single summit (see `countSummits`).
 */

import { loadIsland, type MapDefinition } from './format.ts';

export const REGULAR_SHAPES = ['rectangle', 'oval', 'diamond', 'cross', 'ring'] as const;
export type RegularShape = (typeof REGULAR_SHAPES)[number];

/** Flat ground, steps rising to the middle, steps along one side, or steps sinking to the middle. */
export const REGULAR_RELIEFS = ['flat', 'pyramid', 'terraces', 'basin'] as const;
export type RegularRelief = (typeof REGULAR_RELIEFS)[number];

export interface RegularParams {
  readonly shape: RegularShape;
  readonly relief: RegularRelief;
  /** Blocks along x. */
  readonly width: number;
  /** Blocks along z. */
  readonly depth: number;
  /** Width of the arms of a cross, or of the walls of a ring, in blocks. Other shapes ignore it. */
  readonly thickness: number;
  /** Height levels of a relief, the lowest included. Flat ground ignores it. */
  readonly levels: number;
}

/** Smallest and largest side of a regular island, in blocks. */
export const REGULAR_SIZE = { min: 4, max: 14 } as const;
/** Most height levels a relief has. */
export const MAX_REGULAR_LEVELS = 5;
/** Fewest cells of a regular island: two per player for six players. */
export const MIN_REGULAR_CELLS = 12;

export const defaultRegular: RegularParams = {
  shape: 'rectangle',
  relief: 'flat',
  width: 8,
  depth: 6,
  thickness: 2,
  levels: 3,
};

const PREFIX = 'regular-';

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? Math.round(v) : lo));

/** Whether a grid position belongs to the shape. */
function insideFn(
  shape: RegularShape,
  width: number,
  depth: number,
  thickness: number,
): (x: number, z: number) => boolean {
  const cx = (width - 1) / 2;
  const cz = (depth - 1) / 2;
  const a = width / 2;
  const b = depth / 2;
  const eps = 1e-9;
  switch (shape) {
    case 'rectangle':
      return () => true;
    case 'oval':
      return (x, z) => ((x - cx) / a) ** 2 + ((z - cz) / b) ** 2 <= 1 + eps;
    case 'diamond': {
      // A staircase from tip to tip: on an even side the two middle blocks make the tip.
      const hx = Math.floor((width - 1) / 2);
      const hz = Math.floor((depth - 1) / 2);
      const ex = (x: number) => Math.abs(x - cx) - (width % 2 === 0 ? 0.5 : 0);
      const ez = (z: number) => Math.abs(z - cz) - (depth % 2 === 0 ? 0.5 : 0);
      return (x, z) => ex(x) / hx + ez(z) / hz <= 1 + eps;
    }
    case 'cross': {
      const x0 = Math.floor((width - thickness) / 2);
      const z0 = Math.floor((depth - thickness) / 2);
      return (x, z) => (x >= x0 && x < x0 + thickness) || (z >= z0 && z < z0 + thickness);
    }
    case 'ring':
      return (x, z) =>
        x < thickness || z < thickness || x >= width - thickness || z >= depth - thickness;
  }
}

function crossCells(width: number, depth: number, t: number): number {
  return t * width + t * depth - t * t;
}

/** The thicknesses a cross or a ring of this size can have, or null for the other shapes. */
export function thicknessRange(
  shape: RegularShape,
  width: number,
  depth: number,
): { min: number; max: number } | null {
  const side = Math.min(width, depth);
  if (shape === 'ring') return { min: 1, max: Math.max(1, Math.floor((side - 1) / 2)) };
  if (shape !== 'cross') return null;
  // The arms stick out by a block at least on each side; a cross has enough cells.
  const max = Math.max(1, side - 2);
  let min = 1;
  while (min < max && crossCells(width, depth, min) < MIN_REGULAR_CELLS) min++;
  return { min, max };
}

/** The eight positions around a block, diagonals included. */
const AROUND: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
/** The four positions side by side with a block. */
const SIDES: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

/**
 * Distance of every block of the shape from the open sky around it: 1 on the
 * outline. A pyramid counts steps side by side, so it rises evenly to one
 * middle. A basin counts diagonal steps too: then the rim of an oval or a
 * diamond takes in the corners of its staircase and stays one piece side by
 * side, a single summit.
 */
function distances(
  width: number,
  depth: number,
  inside: (x: number, z: number) => boolean,
  diagonal: boolean,
): Int32Array {
  const steps = diagonal ? AROUND : SIDES;
  const d = new Int32Array(width * depth).fill(-1);
  // The outside: positions without a block reached from beyond the edges. A ring's hole is not.
  const outside = new Uint8Array(width * depth);
  const stack: number[] = [];
  for (let x = 0; x < width; x++)
    for (let z = 0; z < depth; z++) {
      const edge = x === 0 || z === 0 || x === width - 1 || z === depth - 1;
      if (edge && !inside(x, z)) {
        outside[z * width + x] = 1;
        stack.push(z * width + x);
      }
    }
  while (stack.length > 0) {
    const i = stack.pop() as number;
    const x = i % width;
    const z = (i / width) | 0;
    for (const [nx, nz] of [
      [x - 1, z],
      [x + 1, z],
      [x, z - 1],
      [x, z + 1],
    ] as const) {
      if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
      const j = nz * width + nx;
      if (!outside[j] && !inside(nx, nz)) {
        outside[j] = 1;
        stack.push(j);
      }
    }
  }
  let front: number[] = [];
  for (let z = 0; z < depth; z++)
    for (let x = 0; x < width; x++) {
      if (!inside(x, z)) continue;
      const open = (nx: number, nz: number) =>
        nx < 0 || nz < 0 || nx >= width || nz >= depth || outside[nz * width + nx] === 1;
      let edge = false;
      for (const [dx, dz] of steps) if (open(x + dx, z + dz)) edge = true;
      if (edge) {
        d[z * width + x] = 1;
        front.push(z * width + x);
      }
    }
  for (let step = 2; front.length > 0; step++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % width;
      const z = (i / width) | 0;
      for (const [dx, dz] of steps) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
        const j = nz * width + nx;
        if (d[j] === -1 && inside(nx, nz)) {
          d[j] = step;
          next.push(j);
        }
      }
    }
    front = next;
  }
  return d;
}

/** The most levels a relief can have on a shape of this size: 1 when it cannot be built. */
export function levelsMax(
  p: Pick<RegularParams, 'shape' | 'width' | 'depth' | 'thickness'>,
  relief: RegularRelief,
): number {
  if (relief === 'flat') return 1;
  if (relief === 'terraces') return Math.min(MAX_REGULAR_LEVELS, Math.max(p.width, p.depth));
  const inside = insideFn(p.shape, p.width, p.depth, p.thickness);
  const d = distances(p.width, p.depth, inside, relief === 'basin');
  let top = 0;
  for (const v of d) top = Math.max(top, v);
  return Math.min(MAX_REGULAR_LEVELS, top);
}

/**
 * Parameters as the island is built from them: sides and thickness within
 * their ranges, levels no more than the relief can have, and flat ground when
 * the relief cannot be built at all (a ring one block thick has no middle to
 * rise to). Fields a shape or relief ignores keep their value.
 */
export function normalizeRegular(p: RegularParams): RegularParams {
  const shape = REGULAR_SHAPES.includes(p.shape) ? p.shape : defaultRegular.shape;
  const width = clamp(p.width, REGULAR_SIZE.min, REGULAR_SIZE.max);
  const depth = clamp(p.depth, REGULAR_SIZE.min, REGULAR_SIZE.max);
  const range = thicknessRange(shape, width, depth);
  const thickness = range
    ? clamp(p.thickness, range.min, range.max)
    : clamp(p.thickness, 1, REGULAR_SIZE.max);
  let relief = REGULAR_RELIEFS.includes(p.relief) ? p.relief : defaultRegular.relief;
  const most = levelsMax({ shape, width, depth, thickness }, relief);
  if (most < 2) relief = 'flat';
  const levels =
    relief === 'flat' ? clamp(p.levels, 2, MAX_REGULAR_LEVELS) : clamp(p.levels, 2, most);
  return { shape, relief, width, depth, thickness, levels };
}

export function regularMapId(params: RegularParams): string {
  const p = normalizeRegular(params);
  const t = p.shape === 'cross' || p.shape === 'ring' ? `-t${p.thickness}` : '';
  const r = p.relief === 'flat' ? 'flat' : `${p.relief}${p.levels}`;
  return `${PREFIX}${p.shape}-${p.width}x${p.depth}${t}-${r}`;
}

export function isRegularMapId(id: string): boolean {
  return id.startsWith(PREFIX);
}

/** The parameters a regular map id names, or null when it is not one, or not written the one way it is. */
export function parseRegularMapId(id: string): RegularParams | null {
  const m =
    /^regular-(rectangle|oval|diamond|cross|ring)-(\d{1,2})x(\d{1,2})(?:-t(\d{1,2}))?-(flat|pyramid|terraces|basin)(\d)?$/.exec(
      id,
    );
  if (!m) return null;
  const p = normalizeRegular({
    shape: m[1] as RegularShape,
    width: Number(m[2]),
    depth: Number(m[3]),
    thickness: m[4] === undefined ? defaultRegular.thickness : Number(m[4]),
    relief: m[5] as RegularRelief,
    levels: m[6] === undefined ? defaultRegular.levels : Number(m[6]),
  });
  return regularMapId(p) === id ? p : null;
}

const SHAPE_NAMES: Readonly<Record<RegularShape, string>> = {
  rectangle: 'Rectangle',
  oval: 'Oval',
  diamond: 'Diamond',
  cross: 'Cross',
  ring: 'Ring',
};

function nameOf(p: RegularParams): string {
  const square = p.width === p.depth;
  const shape =
    square && p.shape === 'rectangle' ? 'Square' : square && p.shape === 'oval' ? 'Disc' : null;
  return `${shape ?? SHAPE_NAMES[p.shape]} ${p.width} × ${p.depth}`;
}

function descriptionOf(p: RegularParams): string {
  const relief =
    p.relief === 'flat'
      ? 'Flat ground.'
      : p.relief === 'pyramid'
        ? `A pyramid of ${p.levels} levels.`
        : p.relief === 'terraces'
          ? `${p.levels} terraces down one side.`
          : `A basin of ${p.levels} levels.`;
  if (p.shape === 'cross') return `Arms ${p.thickness} wide. ${relief}`;
  if (p.shape === 'ring') return `Walls ${p.thickness} thick. ${relief}`;
  return relief;
}

const cache = new Map<string, MapDefinition>();

/** The regular island of a set of parameters. The same parameters always give the same island. */
export function regularIsland(params: RegularParams): MapDefinition {
  const p = normalizeRegular(params);
  const id = regularMapId(p);
  const hit = cache.get(id);
  if (hit) return hit;
  const { width, depth, levels } = p;
  const inside = insideFn(p.shape, width, depth, p.thickness);
  const d = distances(width, depth, inside, p.relief === 'basin');
  let top = 1;
  for (const v of d) top = Math.max(top, v);
  const alongX = width >= depth;
  const len = alongX ? width : depth;
  const heightAt = (x: number, z: number): number => {
    const k = d[z * width + x] as number;
    switch (p.relief) {
      case 'flat':
        return 0;
      case 'pyramid':
        return Math.floor(((k - 1) * levels) / top);
      case 'basin':
        return levels - 1 - Math.floor(((k - 1) * levels) / top);
      case 'terraces':
        return Math.floor(((alongX ? x : z) * levels) / len);
    }
  };
  const heights: string[] = [];
  const summit: [number, number][] = [];
  let high = -1;
  for (let z = 0; z < depth; z++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      if (!inside(x, z)) {
        row += '.';
        continue;
      }
      const h = heightAt(x, z);
      if (h > high) {
        high = h;
        summit.length = 0;
      }
      if (h === high) summit.push([x, z]);
      row += String(h);
    }
    heights.push(row);
  }
  // A small summit is paved, so the top of a pyramid reads at a glance (dressing only).
  const paved = new Set<number>();
  if (p.relief !== 'flat' && summit.length <= 6)
    for (const [x, z] of summit) paved.add(z * width + x);
  const dressing = heights.map((row, z) =>
    [...row].map((c, x) => (c !== '.' && paved.has(z * width + x) ? 's' : '.')).join(''),
  );
  const map: MapDefinition = {
    format: 2,
    id,
    name: nameOf(p),
    description: descriptionOf(p),
    minPlayers: 2,
    maxPlayers: 6,
    heights,
    ...(paved.size > 0 ? { dressing } : {}),
  };
  if (cache.size > 64) cache.clear();
  cache.set(id, map);
  return map;
}

/**
 * Whether classic matches on a regular island are likely to stall: a relief
 * on 110 cells or more, or a basin on 70 or more. Measured with greedy bots
 * and normal spells (2 and 4 players, 12 matches each, every shape from 6 to
 * 14 blocks a side): this flags 76 of the 78 islands where a quarter of the
 * matches or more reached 1,500 turns; flat islands do not stall. Points
 * matches end on every one of them.
 */
export function regularStallRisk(params: RegularParams): boolean {
  const p = normalizeRegular(params);
  if (p.relief === 'flat') return false;
  const cells = loadIsland(regularIsland(p)).board.cellCount;
  return cells >= (p.relief === 'basin' ? 70 : 110);
}
