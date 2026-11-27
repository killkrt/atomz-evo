/**
 * Board topology: cells on a square grid at different heights, and the
 * outlets each cell can send pawns to (side by side, same height or lower).
 */

export interface BoardLayout {
  /** Number of columns (x axis). */
  readonly width: number;
  /** Number of rows (z axis). */
  readonly depth: number;
  /** Row-major heights, `null` where the grid has no cell. Length `width * depth`. */
  readonly heights: ReadonlyArray<number | null>;
}

export interface Board {
  readonly width: number;
  readonly depth: number;
  readonly cellCount: number;
  /** Grid column of each cell. */
  readonly x: Int16Array;
  /** Grid row of each cell. */
  readonly z: Int16Array;
  /** Height level of each cell. */
  readonly height: Int16Array;
  /** Cell index at each grid position (row-major), or -1. */
  readonly gridIndex: Int32Array;
  /** Outlets of cell `c` are `outlets[outletStart[c] .. outletStart[c + 1])`. */
  readonly outletStart: Int32Array;
  readonly outlets: Int32Array;
  /** Capacity of each cell: the number of its outlets. */
  readonly capacity: Int32Array;
}

/** Neighbour order is fixed so that every result is reproducible: -z, +x, +z, -x. */
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export function createBoard(layout: BoardLayout): Board {
  const { width, depth, heights } = layout;
  if (!Number.isInteger(width) || !Number.isInteger(depth) || width < 1 || depth < 1) {
    throw new Error('Board size must be positive integers');
  }
  if (heights.length !== width * depth) {
    throw new Error(`Board needs ${width * depth} heights, got ${heights.length}`);
  }
  const gridIndex = new Int32Array(width * depth).fill(-1);
  let cellCount = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (h !== null && h !== undefined) {
      if (!Number.isInteger(h) || h < 0) throw new Error(`Invalid height ${h}`);
      gridIndex[i] = cellCount++;
    }
  }
  const x = new Int16Array(cellCount);
  const z = new Int16Array(cellCount);
  const height = new Int16Array(cellCount);
  for (let i = 0; i < heights.length; i++) {
    const c = gridIndex[i] as number;
    if (c < 0) continue;
    x[c] = i % width;
    z[c] = Math.floor(i / width);
    height[c] = heights[i] as number;
  }
  const outletStart = new Int32Array(cellCount + 1);
  const list: number[] = [];
  for (let c = 0; c < cellCount; c++) {
    outletStart[c] = list.length;
    const cx = x[c] as number;
    const cz = z[c] as number;
    const ch = height[c] as number;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
      const n = gridIndex[nz * width + nx] as number;
      if (n >= 0 && (height[n] as number) <= ch) list.push(n);
    }
  }
  outletStart[cellCount] = list.length;
  const capacity = new Int32Array(cellCount);
  for (let c = 0; c < cellCount; c++) {
    capacity[c] = (outletStart[c + 1] as number) - (outletStart[c] as number);
  }
  return {
    width,
    depth,
    cellCount,
    x,
    z,
    height,
    gridIndex,
    outletStart,
    outlets: Int32Array.from(list),
    capacity,
  };
}

/** The outlets of one cell, as a new array. Convenience for tests, rendering and tools. */
export function outletsOf(board: Board, cell: number): number[] {
  const start = board.outletStart[cell] as number;
  const end = board.outletStart[cell + 1] as number;
  return Array.from(board.outlets.subarray(start, end));
}

/** Cell at a grid position, or -1. */
export function cellAt(board: Board, x: number, z: number): number {
  if (x < 0 || z < 0 || x >= board.width || z >= board.depth) return -1;
  return board.gridIndex[z * board.width + x] as number;
}
