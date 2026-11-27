/**
 * Random island generator. Seeded: the same seed and player count always give
 * the same island.
 *
 * Guarantees, checked on every island it returns:
 * - the island is one piece, and so are its playable cells (side by side);
 * - it has at least `minCells(players)` playable cells;
 * - real height variety: at least three levels, and no level holds more than
 *   60% of the playable cells;
 * - a single summit (see `countSummits`): with two summits, two players who
 *   each hold one can never be reached by a burst, and only spells can end
 *   the match.
 */

import { nextInt, nextRandom, type RandomSource, seedState } from '../engine/index.ts';
import { islandStats, loadIsland, type MapDefinition } from './format.ts';

const RANDOM_PREFIX = 'random-';
const MAX_ATTEMPTS = 200;

/** Fewest playable cells a random island has for a number of players. */
export function minCells(players: number): number {
  return 6 * players + 12;
}

export function randomMapId(seed: number, players: number): string {
  return `${RANDOM_PREFIX}${players}-${seed >>> 0}`;
}

export function isRandomMapId(id: string): boolean {
  return id.startsWith(RANDOM_PREFIX);
}

export function parseRandomMapId(id: string): { seed: number; players: number } | null {
  const m = /^random-([2-6])-(\d{1,10})$/.exec(id);
  if (!m) return null;
  return { players: Number(m[1]), seed: Number(m[2]) >>> 0 };
}

export function generateIsland(seed: number, players: number): MapDefinition {
  if (!Number.isInteger(players) || players < 2 || players > 6) {
    throw new Error('A random island is for 2 to 6 players');
  }
  const src: RandomSource = { rng: seedState((seed ^ Math.imul(players, 0x2545f491)) >>> 0) };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const map = tryIsland(src, seed >>> 0, players);
    if (map) return { ...map, dressing: dressIsland(map, seed >>> 0) };
  }
  throw new Error(`No island met the guarantees for seed ${seed}`);
}

/** Whether an island meets the generator's guarantees for a number of players. */
export function meetsGuarantees(map: MapDefinition, players: number): boolean {
  const stats = islandStats(loadIsland(map));
  return (
    stats.blocksConnected &&
    stats.cellsConnected &&
    stats.cells >= minCells(players) &&
    stats.levels >= 3 &&
    stats.largestLevelShare <= 0.6 &&
    stats.summits === 1
  );
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function range(src: RandomSource, lo: number, hi: number): number {
  return lo + nextRandom(src) * (hi - lo);
}

function tryIsland(src: RandomSource, seed: number, players: number): MapDefinition | null {
  const cellsTarget = minCells(players) + 6 + nextInt(src, 10);
  const sceneryShare = range(src, 0.08, 0.16);
  const blocks = Math.round(cellsTarget / (1 - sceneryShare));
  const side = Math.ceil(Math.sqrt(blocks)) + 4;
  const width = side + nextInt(src, 3) - 1;
  const depth = side + nextInt(src, 3) - 1;
  const n = width * depth;
  const filled = new Uint8Array(n);
  const idx = (x: number, z: number) => z * width + x;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < width && z < depth;

  // Shape: grow a blob from the middle, favouring spots with many filled neighbours.
  filled[idx(width >> 1, depth >> 1)] = 1;
  let count = 1;
  const cand: number[] = [];
  const weight: number[] = [];
  const compactness = range(src, 1.2, 2.6);
  while (count < blocks) {
    cand.length = 0;
    weight.length = 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (filled[i]) continue;
      const x = i % width;
      const z = (i / width) | 0;
      let k = 0;
      for (const [dx, dz] of DIRS) if (inside(x + dx, z + dz) && filled[idx(x + dx, z + dz)]) k++;
      if (k === 0) continue;
      const w = k ** compactness;
      cand.push(i);
      weight.push(w);
      total += w;
    }
    if (cand.length === 0) return null;
    let r = nextRandom(src) * total;
    let pick = cand[cand.length - 1] as number;
    for (let j = 0; j < cand.length; j++) {
      r -= weight[j] as number;
      if (r <= 0) {
        pick = cand[j] as number;
        break;
      }
    }
    filled[pick] = 1;
    count++;
  }

  // Heights: a base level shaped by a few features.
  const height = new Int8Array(n).fill(1);
  const tiles: number[] = [];
  for (let i = 0; i < n; i++) if (filled[i]) tiles.push(i);
  const anyTile = () => tiles[nextInt(src, tiles.length)] as number;
  const features = 2 + nextInt(src, 3);
  let raised = false;
  for (let f = 0; f < features; f++) {
    const kind = f === features - 1 && !raised ? nextInt(src, 3) : nextInt(src, 4);
    const c = anyTile();
    const cx = c % width;
    const cz = (c / width) | 0;
    if (kind === 0) {
      // Plateau.
      const radius = range(src, 1.4, 2.9);
      const lift = 1 + nextInt(src, 2);
      for (const i of tiles) {
        const d = Math.hypot((i % width) - cx, ((i / width) | 0) - cz);
        if (d <= radius) height[i] = (height[i] as number) + lift;
      }
      raised = true;
    } else if (kind === 1) {
      // Ridge along one axis.
      const along = nextInt(src, 2) === 0;
      const half = 2 + nextInt(src, 3);
      for (const i of tiles) {
        const x = i % width;
        const z = (i / width) | 0;
        const on = along
          ? z === cz && Math.abs(x - cx) <= half
          : x === cx && Math.abs(z - cz) <= half;
        if (on) height[i] = (height[i] as number) + 2;
      }
      raised = true;
    } else if (kind === 2) {
      // Terraces: steps along one axis.
      const alongX = nextInt(src, 2) === 0;
      const step = 2 + nextInt(src, 2);
      const flip = nextInt(src, 2) === 0;
      for (const i of tiles) {
        const t = alongX ? i % width : (i / width) | 0;
        const len = alongX ? width : depth;
        const u = flip ? len - 1 - t : t;
        height[i] = (height[i] as number) + Math.floor(u / step);
      }
      raised = true;
    } else {
      // Basin.
      const radius = range(src, 1.1, 2.3);
      for (const i of tiles) {
        const d = Math.hypot((i % width) - cx, ((i / width) | 0) - cz);
        if (d <= radius) height[i] = (height[i] as number) - 1;
      }
    }
  }
  let low = 99;
  for (const i of tiles) low = Math.min(low, height[i] as number);
  for (const i of tiles) height[i] = Math.min(9, Math.max(0, (height[i] as number) - low));

  // Scenery in small clusters, never cutting the playable cells in two.
  const scenery = new Array<string>(n).fill('.');
  const playable = (i: number) => filled[i] === 1 && scenery[i] === '.';
  const cellsConnected = () => {
    const start = tiles.find(playable);
    if (start === undefined) return false;
    const seen = new Uint8Array(n);
    const stack = [start];
    seen[start] = 1;
    let reached = 0;
    while (stack.length) {
      const i = stack.pop() as number;
      reached++;
      const x = i % width;
      const z = (i / width) | 0;
      for (const [dx, dz] of DIRS) {
        if (!inside(x + dx, z + dz)) continue;
        const j = idx(x + dx, z + dz);
        if (!seen[j] && playable(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    return reached === tiles.filter(playable).length;
  };
  let toPlace = Math.round(blocks * sceneryShare);
  for (let tries = 0; toPlace > 0 && tries < 200; tries++) {
    const roll = nextRandom(src);
    const code = roll < 0.5 ? 't' : roll < 0.7 ? 'b' : roll < 0.85 ? 'r' : 'w';
    let c = anyTile();
    // Ruins prefer high ground, water the lowest.
    if (code === 'r' || code === 'w') {
      for (let k = 0; k < 4; k++) {
        const other = anyTile();
        const better =
          code === 'r'
            ? (height[other] as number) > (height[c] as number)
            : (height[other] as number) < (height[c] as number);
        if (better) c = other;
      }
    }
    const size = code === 'r' ? 1 : 1 + nextInt(src, 3);
    let at = c;
    for (let k = 0; k < size && toPlace > 0; k++) {
      if (playable(at)) {
        scenery[at] = code;
        if (cellsConnected()) toPlace--;
        else scenery[at] = '.';
      }
      const [dx, dz] = DIRS[nextInt(src, 4)] as readonly [number, number];
      const x = (at % width) + dx;
      const z = ((at / width) | 0) + dz;
      if (inside(x, z) && filled[idx(x, z)]) at = idx(x, z);
    }
  }

  // Trim to the bounding box.
  let x0 = width;
  let x1 = -1;
  let z0 = depth;
  let z1 = -1;
  for (const i of tiles) {
    const x = i % width;
    const z = (i / width) | 0;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const heights: string[] = [];
  const sceneryRows: string[] = [];
  for (let z = z0; z <= z1; z++) {
    let h = '';
    let s = '';
    for (let x = x0; x <= x1; x++) {
      const i = idx(x, z);
      h += filled[i] ? String(height[i]) : '.';
      s += filled[i] ? (scenery[i] as string) : '.';
    }
    heights.push(h);
    sceneryRows.push(s);
  }
  const map: MapDefinition = {
    format: 2,
    id: randomMapId(seed, players),
    name: islandName(seed, players),
    description: '',
    minPlayers: players,
    maxPlayers: players,
    heights,
    scenery: sceneryRows,
  };
  return meetsGuarantees(map, players) ? map : null;
}

/**
 * Visual dressing of a random island (map format notes): the summit is paved
 * when it is small, so are single-file corridors; ruins and trees get a style.
 * It draws from a generator of its own, so the island itself never changes.
 */
function dressIsland(map: MapDefinition, seed: number): string[] {
  const src: RandomSource = { rng: seedState((seed * 0x9e3779b1 + 0x51ed) >>> 0) };
  const { heights } = map;
  const scenery = map.scenery ?? heights.map((r) => '.'.repeat(r.length));
  const depth = heights.length;
  const width = (heights[0] as string).length;
  const h = (x: number, z: number) => {
    const c = x >= 0 && z >= 0 && x < width && z < depth ? (heights[z] as string)[x] : '.';
    return c === undefined || c === '.' ? -1 : Number(c);
  };
  const playable = (x: number, z: number) => h(x, z) >= 0 && (scenery[z] as string)[x] === '.';
  let top = -1;
  let topCount = 0;
  for (let z = 0; z < depth; z++)
    for (let x = 0; x < width; x++) {
      if (!playable(x, z)) continue;
      const v = h(x, z);
      if (v > top) {
        top = v;
        topCount = 0;
      }
      if (v === top) topCount++;
    }
  // A path or two: the longest straight runs of playable cells at one height.
  const runs: { cells: [number, number][]; alongX: boolean }[] = [];
  for (const alongX of [true, false]) {
    const outer = alongX ? depth : width;
    const inner = alongX ? width : depth;
    for (let o = 0; o < outer; o++) {
      let run: [number, number][] = [];
      for (let i = 0; i <= inner; i++) {
        const x = alongX ? i : o;
        const z = alongX ? o : i;
        const prev = run[run.length - 1];
        const ok = i < inner && playable(x, z) && (!prev || h(x, z) === h(prev[0], prev[1]));
        if (ok) run.push([x, z]);
        else {
          if (run.length >= 4) runs.push({ cells: run, alongX });
          run = i < inner && playable(x, z) ? [[x, z]] : [];
        }
      }
    }
  }
  runs.sort((p, q) => q.cells.length - p.cells.length || nextInt(src, 3) - 1);
  const paths = new Set<number>();
  const first = runs[0];
  if (first) {
    for (const [x, z] of first.cells) paths.add(z * width + x);
    const second = runs.find((r) => r.alongX !== first.alongX);
    if (second && nextRandom(src) < 0.6)
      for (const [x, z] of second.cells) paths.add(z * width + x);
  }
  const rows: string[] = [];
  for (let z = 0; z < depth; z++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const sc = (scenery[z] as string)[x];
      let code = '.';
      if (h(x, z) < 0) code = '.';
      else if (sc === 'r') code = 'aol'[nextInt(src, 3)] as string;
      else if (sc === 't') code = String(1 + nextInt(src, 3));
      else if (sc === '.') {
        const alongX = playable(x - 1, z) && playable(x + 1, z);
        const alongZ = playable(x, z - 1) && playable(x, z + 1);
        const sides = [
          playable(x - 1, z),
          playable(x + 1, z),
          playable(x, z - 1),
          playable(x, z + 1),
        ].filter(Boolean).length;
        const corridor = sides === 2 && (alongX || alongZ);
        const summit = h(x, z) === top && topCount <= 6;
        if (corridor || summit || paths.has(z * width + x)) code = 's';
      }
      row += code;
    }
    rows.push(row);
  }
  return rows;
}

const ONSETS = [
  '',
  'b',
  'd',
  'f',
  'g',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'z',
  'th',
  'br',
];
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'ae', 'io'];
const CODAS = ['', '', 'n', 'r', 'l', 's', 'th', 'm'];

/** A made-up name for a random island, from its seed. */
function islandName(seed: number, players: number): string {
  const src: RandomSource = { rng: seedState((seed * 31 + players) >>> 0) };
  const syllables = 2 + nextInt(src, 2);
  let name = '';
  for (let i = 0; i < syllables; i++) {
    name += ONSETS[nextInt(src, ONSETS.length)] as string;
    name += VOWELS[nextInt(src, VOWELS.length)] as string;
    if (i === syllables - 1) name += CODAS[nextInt(src, CODAS.length)] as string;
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}
