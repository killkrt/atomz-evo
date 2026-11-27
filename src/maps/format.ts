/**
 * Map format, version 2.
 *
 * A map is drawn as two layers of rows, one character per grid position. Rows
 * run along the x axis; successive rows go along the z axis.
 * - `heights`: a digit 0-9 is the height of a block, `.` is a grid position
 *   without a block.
 * - `scenery` (optional, same size): `.` leaves the block playable; a letter
 *   puts scenery on it, which blocks play (concept §5): `t` trees, `b` bushes,
 *   `r` ruins, `w` water. Scenery needs a block under it.
 *
 * - `dressing` (optional, same size): how the renderer dresses a block. It has
 *   no effect on play. On a playable cell, `s` paves it in sand stone (paths,
 *   courtyards, causeways). On ruins, `a` builds an arch, `o` a tower and `l` a
 *   low broken wall. On trees, a digit 1-3 is the number of trees. `.` lets the
 *   renderer choose.
 *
 * The engine only sees the playable cells: a block with scenery is not a cell,
 * so it is nobody's outlet. The renderer draws every block.
 */

import { type Board, createBoard, MAX_PLAYERS, MIN_PLAYERS } from '../engine/index.ts';

export type Scenery = 'tree' | 'bush' | 'ruin' | 'water';

const SCENERY_CODES: Readonly<Record<string, Scenery>> = {
  t: 'tree',
  b: 'bush',
  r: 'ruin',
  w: 'water',
};

export interface MapDefinition {
  readonly format: 2;
  readonly id: string;
  /** Map data, like everything else here: names are not interface text. */
  readonly name: string;
  /** One line on the idea the island is built around. */
  readonly description: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly heights: readonly string[];
  readonly scenery?: readonly string[];
  /** Visual dressing, no effect on play (see the format notes above). */
  readonly dressing?: readonly string[];
}

/** Dressing codes allowed on each kind of block; `.` is always allowed. */
const DRESSING_CODES: Readonly<Record<Scenery | 'cell', string>> = {
  cell: 's',
  ruin: 'aol',
  tree: '123',
  bush: '',
  water: '',
};

/** One block of the island. */
export interface Tile {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  /** Scenery on the block, or null when it is a playable cell. */
  readonly scenery: Scenery | null;
  /** Board cell of a playable block, or -1. */
  readonly cell: number;
  /** Dressing code of the block, `.` when the renderer chooses (see the format notes). */
  readonly dressing: string;
}

export interface Island {
  readonly map: MapDefinition;
  readonly width: number;
  readonly depth: number;
  /** Every block, playable or not, in row-major order. */
  readonly tiles: readonly Tile[];
  /** The playable cells, as the engine sees them. */
  readonly board: Board;
}

export function loadIsland(map: MapDefinition): Island {
  const depth = map.heights.length;
  if (depth === 0) throw new Error(`Map ${map.id} has no rows`);
  const width = (map.heights[0] as string).length;
  const scenery = map.scenery ?? map.heights.map((r) => '.'.repeat(r.length));
  if (scenery.length !== depth)
    throw new Error(`Map ${map.id}: scenery has ${scenery.length} rows`);
  const dressing = map.dressing ?? map.heights.map((r) => '.'.repeat(r.length));
  if (dressing.length !== depth)
    throw new Error(`Map ${map.id}: dressing has ${dressing.length} rows`);
  const blocks: {
    x: number;
    z: number;
    height: number;
    scenery: Scenery | null;
    dressing: string;
  }[] = [];
  const playable: (number | null)[] = [];
  for (let z = 0; z < depth; z++) {
    const row = map.heights[z] as string;
    const srow = scenery[z] as string;
    const drow = dressing[z] as string;
    if (row.length !== width || srow.length !== width || drow.length !== width) {
      throw new Error(`Map ${map.id}: row ${z} does not have ${width} characters`);
    }
    for (let x = 0; x < width; x++) {
      const ch = row[x] as string;
      const sc = srow[x] as string;
      const dc = drow[x] as string;
      if (ch === '.') {
        if (sc !== '.') throw new Error(`Map ${map.id}: scenery without a block at ${x},${z}`);
        if (dc !== '.') throw new Error(`Map ${map.id}: dressing without a block at ${x},${z}`);
        playable.push(null);
        continue;
      }
      if (ch < '0' || ch > '9')
        throw new Error(`Map ${map.id}: invalid height '${ch}' at ${x},${z}`);
      const kind = sc === '.' ? null : SCENERY_CODES[sc];
      if (kind === undefined)
        throw new Error(`Map ${map.id}: invalid scenery '${sc}' at ${x},${z}`);
      if (dc !== '.' && !DRESSING_CODES[kind ?? 'cell'].includes(dc))
        throw new Error(`Map ${map.id}: invalid dressing '${dc}' at ${x},${z}`);
      const height = Number(ch);
      blocks.push({ x, z, height, scenery: kind, dressing: dc });
      playable.push(kind === null ? height : null);
    }
  }
  const board = createBoard({ width, depth, heights: playable });
  const tiles: Tile[] = blocks.map((b) => ({
    ...b,
    cell: b.scenery === null ? (board.gridIndex[b.z * width + b.x] as number) : -1,
  }));
  if (
    map.minPlayers < MIN_PLAYERS ||
    map.maxPlayers > MAX_PLAYERS ||
    map.minPlayers > map.maxPlayers
  ) {
    throw new Error(`Map ${map.id}: invalid player counts`);
  }
  if (board.cellCount < map.maxPlayers) {
    throw new Error(`Map ${map.id} has fewer cells than its maximum player count`);
  }
  return { map, width, depth, tiles, board };
}

/** The board of a map, for code that needs no scenery. */
export function boardFromMap(map: MapDefinition): Board {
  return loadIsland(map).board;
}

/** Whether the given grid positions form one piece, side by side (no diagonals). */
export function isConnected(
  width: number,
  depth: number,
  filled: (x: number, z: number) => boolean,
): boolean {
  let start = -1;
  let total = 0;
  for (let i = 0; i < width * depth; i++) {
    if (filled(i % width, Math.floor(i / width))) {
      total++;
      if (start < 0) start = i;
    }
  }
  if (total === 0) return false;
  const seen = new Uint8Array(width * depth);
  const stack = [start];
  seen[start] = 1;
  let reached = 0;
  while (stack.length > 0) {
    const i = stack.pop() as number;
    reached++;
    const x = i % width;
    const z = Math.floor(i / width);
    for (const [dx, dz] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
      const j = nz * width + nx;
      if (!seen[j] && filled(nx, nz)) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return reached === total;
}

/**
 * Number of summits: groups of side-by-side playable cells at one height that
 * no other cell can send pawns to, because every playable cell beside the
 * group is lower. Once one player owns a whole summit, no burst can take it,
 * so two summits held by two players can never meet in a burst.
 */
export function countSummits(board: Board): number {
  const n = board.cellCount;
  const group = new Int32Array(n).fill(-1);
  let summits = 0;
  for (let c = 0; c < n; c++) {
    if ((group[c] as number) >= 0) continue;
    const h = board.height[c] as number;
    const stack = [c];
    group[c] = c;
    let fed = false;
    while (stack.length > 0) {
      const a = stack.pop() as number;
      const x = board.x[a] as number;
      const z = board.z[a] as number;
      for (const [dx, dz] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as const) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= board.width || nz >= board.depth) continue;
        const b = board.gridIndex[nz * board.width + nx] as number;
        if (b < 0) continue;
        const hb = board.height[b] as number;
        if (hb > h) fed = true;
        else if (hb === h && (group[b] as number) < 0) {
          group[b] = c;
          stack.push(b);
        }
      }
    }
    if (!fed) summits++;
  }
  return summits;
}

/** Facts about an island that its guarantees are checked against. */
export function islandStats(island: Island): {
  blocks: number;
  cells: number;
  levels: number;
  /** Share of playable cells on the most common height. */
  largestLevelShare: number;
  blocksConnected: boolean;
  cellsConnected: boolean;
  summits: number;
} {
  const { width, depth, tiles, board } = island;
  const at = new Map<number, Tile>();
  for (const t of tiles) at.set(t.z * width + t.x, t);
  const byLevel = new Map<number, number>();
  for (let c = 0; c < board.cellCount; c++) {
    const h = board.height[c] as number;
    byLevel.set(h, (byLevel.get(h) ?? 0) + 1);
  }
  return {
    blocks: tiles.length,
    cells: board.cellCount,
    levels: byLevel.size,
    largestLevelShare: Math.max(...byLevel.values()) / Math.max(1, board.cellCount),
    blocksConnected: isConnected(width, depth, (x, z) => at.has(z * width + x)),
    cellsConnected: isConnected(
      width,
      depth,
      (x, z) => (board.gridIndex[z * width + x] as number) >= 0,
    ),
    summits: countSummits(board),
  };
}
