/**
 * The island builder: every block of the map as a chunky column with a
 * bevelled top (grass or sand-stone paving), terracotta cliff courses with a
 * drip of moss, and a rocky underside that tapers away below the island.
 * Water blocks are sunken, with a surface of their own and waterfalls where
 * they meet the edge of the island.
 */

import type * as THREE from 'three';
import type { Scenery } from '../../maps/index.ts';
import { MeshBuilder, mix, type RGB, rgb, scale, type V3, vary } from './geometry.ts';
import { hash } from './hash.ts';
import type { WorldPalette } from './palette.ts';

/** Height of one level of the map. */
export const LEVEL = 0.5;
/** How far a water block's floor sits below the tile top. */
export const WATER_FLOOR = 0.2;
/** How far the water surface sits below the tile top. */
export const WATER_SURFACE = 0.085;
/** Height of one course of cliff blocks: two levels, so cliffs read as stacked cubes. */
const COURSE = 2 * LEVEL;
/** Bevel of a block's top edges. */
const BEVEL = 0.055;
/** How far below the island's underside the waterfalls thin out into mist. */
const FALL_DEPTH = 0.8;

/** A block of the island as the builder needs it. */
export interface Block {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly scenery: Scenery | null;
  readonly dressing: string;
  /** Board cell, or -1 for a block taken by scenery (or a decorative block). */
  readonly cell: number;
  /** A decorative outcrop around the rim, not part of the map. */
  readonly decor?: boolean;
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Where every block of an island sits: tops, bottoms, neighbours. */
export class IslandLayout {
  readonly blocks: readonly Block[];
  private readonly grid = new Map<number, number>();
  private readonly bottoms: number[];
  private readonly depthIn: number[];
  readonly seed: number;
  readonly minHeight: number;
  readonly maxHeight: number;

  /** `deepen` hangs the underside further down (tall distant islets). */
  constructor(blocks: readonly Block[], seed: number, deepen = 0) {
    this.blocks = blocks;
    this.seed = seed;
    // Decorative outcrops stand apart: they are not anyone's neighbour.
    blocks.forEach((b, i) => {
      if (!b.decor) this.grid.set(key(b.x, b.z), i);
    });
    const map = blocks.filter((b) => !b.decor);
    this.minHeight = Math.min(...map.map((b) => b.height));
    this.maxHeight = Math.max(...map.map((b) => b.height));
    // Distance of each block from the rim: the underside hangs deeper in the middle.
    this.depthIn = blocks.map(() => 0);
    let frontier: number[] = [];
    blocks.forEach((b, i) => {
      if (b.decor) return;
      if (DIRS.some(([dx, dz]) => !this.grid.has(key(b.x + dx, b.z + dz)))) {
        this.depthIn[i] = 1;
        frontier.push(i);
      }
    });
    let d = 1;
    while (frontier.length > 0) {
      const next: number[] = [];
      d++;
      for (const i of frontier) {
        const b = blocks[i] as Block;
        for (const [dx, dz] of DIRS) {
          const j = this.grid.get(key(b.x + dx, b.z + dz));
          if (j !== undefined && this.depthIn[j] === 0) {
            this.depthIn[j] = d;
            next.push(j);
          }
        }
      }
      frontier = next;
    }
    this.bottoms = blocks.map((b, i) => {
      if (b.decor) return b.height * LEVEL - 0.9 - 1.2 * hash(b.x, b.z, seed, 1);
      const depth = this.depthIn[i] as number;
      const base = this.minHeight * LEVEL - 0.6;
      return base - deepen - 0.75 * Math.min(depth, 4) - 0.7 * hash(b.x, b.z, seed, 1);
    });
  }

  index(x: number, z: number): number {
    return this.grid.get(key(x, z)) ?? -1;
  }

  /** Top of the tile surface (where pawns stand). */
  top(i: number): number {
    return (this.blocks[i] as Block).height * LEVEL;
  }

  /** Top of the solid block: lower under water. */
  solidTop(i: number): number {
    const b = this.blocks[i] as Block;
    return b.height * LEVEL - (b.scenery === 'water' ? WATER_FLOOR : 0);
  }

  bottom(i: number): number {
    return this.bottoms[i] as number;
  }

  depth(i: number): number {
    return this.depthIn[i] as number;
  }

  isWater(i: number): boolean {
    return i >= 0 && (this.blocks[i] as Block).scenery === 'water';
  }
}

function key(x: number, z: number): number {
  return (x + 512) * 4096 + (z + 512);
}

export interface TerrainParts {
  readonly terrain: THREE.BufferGeometry;
  readonly water: WaterGeometry | null;
  /** Points where the waterfalls vanish, for mist. */
  readonly fallEnds: readonly V3[];
}

export interface WaterGeometry {
  readonly surface: THREE.BufferGeometry;
  readonly falls: THREE.BufferGeometry | null;
}

/**
 * Builds the island. `present` says whether a block is still on the map
 * (pulverized cells are left out, leaving a hole).
 */
export function buildTerrain(
  layout: IslandLayout,
  palette: WorldPalette,
  present: (i: number) => boolean,
): TerrainParts {
  const out = new MeshBuilder();
  const P = palettes(palette);
  const n = layout.blocks.length;
  const levels = Math.max(1, layout.maxHeight - layout.minHeight);
  const seed = layout.seed;
  const alive = (i: number) => i >= 0 && present(i);

  for (let i = 0; i < n; i++) {
    if (!present(i)) continue;
    const b = layout.blocks[i] as Block;
    const top = layout.solidTop(i);
    const bottom = layout.bottom(i);
    if (b.decor) {
      rockPillar(out, P, b, top, bottom, seed);
      continue;
    }
    const x0 = b.x - 0.5;
    const x1 = b.x + 0.5;
    const z0 = b.z - 0.5;
    const z1 = b.z + 0.5;
    const water = b.scenery === 'water';
    const paved = b.dressing === 's' || (b.scenery === 'ruin' && b.dressing !== 'l');
    const levelT = Math.max(0, (b.height - layout.minHeight) / levels);

    // ---- top surface colour
    let surface: RGB;
    if (water) surface = scale(P.waterDeep, 0.75);
    else if (paved)
      surface = vary(mix(P.stoneLight, P.stoneDark, hash(b.x, b.z, seed, 2) * 0.55), 0.03 * levelT);
    else if (b.scenery === 'tree' || b.scenery === 'bush')
      // Shaded forest floor under trees and bushes: blocked ground never looks like a cell.
      surface = mix(P.grassLip, scale(P.grassLow, 0.62), 0.45);
    else surface = mix(P.grassLow, P.grassHigh, levelT);
    // Tile-to-tile variation: lighter or darker, yellower or greener, as if painted by hand.
    surface = vary(
      surface,
      (hash(b.x, b.z, seed, 3) - 0.5) * (paved ? 0.1 : 0.16),
      (hash(b.x, b.z, seed, 4) - 0.5) * (paved ? 0.04 : 0.1),
    );

    // Occlusion on the top from higher neighbours (sides and corners), fading inwards.
    const higher = (dx: number, dz: number) => {
      const j = layout.index(b.x + dx, b.z + dz);
      return alive(j) && layout.solidTop(j) > top + 0.01;
    };
    const near = { px: higher(1, 0), nx: higher(-1, 0), pz: higher(0, 1), nz: higher(0, -1) };
    const ao = (u: number, v: number): number => {
      let k = 1;
      const e = (t: number) => Math.max(0, t) ** 2;
      if (near.px) k *= 1 - 0.26 * e(u);
      if (near.nx) k *= 1 - 0.26 * e(-u);
      if (near.pz) k *= 1 - 0.26 * e(v);
      if (near.nz) k *= 1 - 0.26 * e(-v);
      for (const [su, sv] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ] as const) {
        if (higher(su, sv) && !higher(su, 0) && !higher(0, sv))
          k *= 1 - 0.18 * e(u * su) * e(v * sv);
      }
      return Math.max(0.6, k);
    };
    // Painted light across the tile, lighter towards the sun, with a few brush strokes.
    const turn = hash(b.x, b.z, seed, 22) < 0.5 ? 1 : -1;
    const sheen = (u: number, v: number) => 1 + 0.05 * (-u * 0.6 * turn + v * 0.8);
    const stroke = (iu: number, iv: number) =>
      1 + (hash(b.x * 5 + iu, b.z * 5 + iv, seed, 21) - 0.5) * (water ? 0 : 0.1);
    const h = 0.5 - BEVEL;
    const grid = [-1, -1 / 3, 1 / 3, 1];
    const topAt = (iu: number, iv: number): V3 => [
      b.x + (grid[iu] as number) * h,
      top,
      b.z + (grid[iv] as number) * h,
    ];
    const colAt = (iu: number, iv: number): RGB => {
      const u = grid[iu] as number;
      const v = grid[iv] as number;
      return scale(surface, ao(u, v) * sheen(u, v) * stroke(iu, iv));
    };
    const up: V3 = [0, 1, 0];
    for (let iu = 0; iu < 3; iu++) {
      for (let iv = 0; iv < 3; iv++) {
        out.quad(
          topAt(iu, iv),
          topAt(iu + 1, iv),
          topAt(iu + 1, iv + 1),
          topAt(iu, iv + 1),
          up,
          colAt(iu, iv),
          colAt(iu + 1, iv),
          colAt(iu + 1, iv + 1),
          colAt(iu, iv + 1),
        );
      }
    }

    // ---- bevel around the top
    const edgeTone = (u: number, v: number) => scale(surface, 0.93 * ao(u, v));
    const y1 = top - BEVEL;
    const chamfers: [V3, V3, V3, V3, V3, [number, number], [number, number]][] = [
      // inner a, inner b, outer b, outer a, normal, (u,v) of a, (u,v) of b
      [
        [x0 + BEVEL, top, z0 + BEVEL],
        [x1 - BEVEL, top, z0 + BEVEL],
        [x1, y1, z0],
        [x0, y1, z0],
        [0, Math.SQRT1_2, -Math.SQRT1_2],
        [-1, -1],
        [1, -1],
      ],
      [
        [x1 - BEVEL, top, z0 + BEVEL],
        [x1 - BEVEL, top, z1 - BEVEL],
        [x1, y1, z1],
        [x1, y1, z0],
        [Math.SQRT1_2, Math.SQRT1_2, 0],
        [1, -1],
        [1, 1],
      ],
      [
        [x1 - BEVEL, top, z1 - BEVEL],
        [x0 + BEVEL, top, z1 - BEVEL],
        [x0, y1, z1],
        [x1, y1, z1],
        [0, Math.SQRT1_2, Math.SQRT1_2],
        [1, 1],
        [-1, 1],
      ],
      [
        [x0 + BEVEL, top, z1 - BEVEL],
        [x0 + BEVEL, top, z0 + BEVEL],
        [x0, y1, z0],
        [x0, y1, z1],
        [-Math.SQRT1_2, Math.SQRT1_2, 0],
        [-1, 1],
        [-1, -1],
      ],
    ];
    for (const [a, c, d, e, nrm, ua, ub] of chamfers) {
      const ca = edgeTone(ua[0], ua[1]);
      const cb = edgeTone(ub[0], ub[1]);
      out.quad(a, c, d, e, nrm, ca, cb, cb, ca);
    }

    // ---- sides
    DIRS.forEach(([dx, dz], side) => {
      const j = layout.index(b.x + dx, b.z + dz);
      const intervals: [number, number, boolean][] = []; // lo, hi, lo is a concave corner
      const hi = y1;
      if (!alive(j)) intervals.push([bottom, hi, false]);
      else {
        const nTop = layout.solidTop(j);
        const nBottom = layout.bottom(j);
        // Down into the groove of the lower block's bevel, so no gap shows at the step.
        if (nTop < hi - 0.001) intervals.push([Math.max(nTop - BEVEL, bottom), hi, true]);
        if (nBottom > bottom + 0.001) intervals.push([bottom, Math.min(nBottom, hi), false]);
      }
      const normal: V3 = [dx, 0, dz];
      // The face runs from corner p to corner q (seen from outside, left to right).
      const px = dx !== 0 ? b.x + dx * 0.5 : b.x - dz * 0.5;
      const pz = dz !== 0 ? b.z + dz * 0.5 : b.z + dx * 0.5;
      const qx = dx !== 0 ? px : b.x + dz * 0.5;
      const qz = dz !== 0 ? pz : b.z - dx * 0.5;
      for (const [lo, top2, concave] of intervals) {
        if (top2 - lo < 0.002) continue;
        // Two halves along the face, each with its own drip of moss.
        for (let half = 0; half < 2; half++) {
          const t0 = half * 0.5;
          const t1 = t0 + 0.5;
          const ax = px + (qx - px) * t0;
          const az = pz + (qz - pz) * t0;
          const bx = px + (qx - px) * t1;
          const bz = pz + (qz - pz) * t1;
          let y = top2;
          const reachesTop = top2 >= hi - 0.001;
          if (reachesTop && !water) {
            // Moss (or worn stone) lip just under the top edge.
            const lip = paved ? 0.035 : 0.05 + 0.11 * hash(b.x, b.z, side * 2 + half, seed);
            const yl = Math.max(lo, y - lip);
            const lipColour = paved
              ? scale(surface, 0.86)
              : vary(P.grassLip, (hash(b.x, b.z, side, 9) - 0.5) * 0.08);
            out.quad(
              [ax, y, az],
              [bx, y, bz],
              [bx, yl, bz],
              [ax, yl, az],
              normal,
              lipColour,
              lipColour,
              scale(lipColour, 0.84),
              scale(lipColour, 0.84),
            );
            y = yl;
          }
          // Cliff courses, one per level, so blocks read as stacked cubes.
          while (y > lo + 0.001) {
            const course = Math.floor((y - 0.0005) / COURSE);
            const yb = Math.max(lo, course * COURSE);
            const cTop = cliffColour(P, b.x, b.z, course, side, y, seed);
            const cBottom = cliffColour(P, b.x, b.z, course, side, yb, seed);
            const shadeTop = 1.04;
            let shadeBottom = 0.9;
            if (concave && yb <= lo + 0.001) shadeBottom *= 0.78;
            out.quad(
              [ax, y, az],
              [bx, y, bz],
              [bx, yb, bz],
              [ax, yb, az],
              normal,
              scale(cTop, shadeTop),
              scale(cTop, shadeTop),
              scale(cBottom, shadeBottom),
              scale(cBottom, shadeBottom),
            );
            y = yb;
          }
        }
      }
    });

    // ---- hanging pillars under the island, longer towards the middle, so the underside tapers
    const depth = layout.depth(i);
    if (hash(b.x, b.z, seed, 11) < 0.35 + 0.15 * depth) {
      let y = bottom + 0.02;
      let inset = 0.06 + 0.1 * hash(b.x, b.z, seed, 12);
      const pieces = 1 + Math.floor(hash(b.x, b.z, seed, 13) * Math.min(3, depth + 0.5));
      for (let k = 0; k < pieces; k++) {
        const len = 0.4 + (0.3 + 0.25 * depth) * hash(b.x, b.z, seed, 14 + k);
        const tone = scale(P.under, 0.95 - 0.06 * k);
        out.bevelBox(
          [x0 + inset, y - len, z0 + inset],
          [x1 - inset, y, z1 - inset],
          0.05,
          (nrm) => scale(tone, nrm[1] < -0.5 ? 0.72 : 0.94 + 0.06 * nrm[0]),
          ['+y'],
        );
        y -= len - 0.02;
        inset += 0.08 + 0.08 * hash(b.x, b.z, seed, 18 + k);
        if (inset > 0.4) break;
      }
    }
  }

  const water = buildWater(layout, P, present, out);
  return { terrain: out.build(), water: water.geometry, fallEnds: water.fallEnds };
}

interface Tones {
  grassLow: RGB;
  grassHigh: RGB;
  grassLip: RGB;
  cliffLight: RGB;
  cliffDark: RGB;
  under: RGB;
  stoneLight: RGB;
  stoneDark: RGB;
  waterShallow: RGB;
  waterDeep: RGB;
  foam: RGB;
}

function palettes(p: WorldPalette): Tones {
  return {
    grassLow: rgb(p.grass.low),
    grassHigh: rgb(p.grass.high),
    grassLip: rgb(p.grass.lip),
    cliffLight: rgb(p.cliff.light),
    cliffDark: rgb(p.cliff.dark),
    under: rgb(p.cliff.under),
    stoneLight: rgb(p.stone.light),
    stoneDark: rgb(p.stone.dark),
    waterShallow: rgb(p.water.shallow),
    waterDeep: rgb(p.water.deep),
    foam: rgb(p.water.foam),
  };
}

/** Colour of a cliff course at height y: block-to-block variation, darker and cooler deep down. */
function cliffColour(
  P: Tones,
  x: number,
  z: number,
  course: number,
  side: number,
  y: number,
  seed: number,
): RGB {
  const v = hash(x, z, course + 64, seed + side);
  const base = mix(P.cliffLight, P.cliffDark, 0.1 + 0.65 * v);
  const deep = Math.min(1, Math.max(0, -y / 2.8));
  return vary(mix(base, P.under, deep * 0.85), (hash(x, z, course, 77) - 0.5) * 0.05);
}

function buildWater(
  layout: IslandLayout,
  P: Tones,
  present: (i: number) => boolean,
  curbs: MeshBuilder,
): { geometry: WaterGeometry | null; fallEnds: V3[] } {
  const surface = new MeshBuilder();
  const falls = new MeshBuilder();
  const fallEnds: V3[] = [];
  let any = false;
  layout.blocks.forEach((b, i) => {
    if (b.scenery !== 'water' || !present(i)) return;
    any = true;
    const y = layout.top(i) - WATER_SURFACE;
    // Foam where the water meets a bank; the colour channel carries it (r = foam).
    const bank = DIRS.map(([dx, dz]) => {
      const j = layout.index(b.x + dx, b.z + dz);
      return j >= 0 && present(j) && !layout.isWater(j) && layout.top(j) >= layout.top(i);
    });
    const foamAt = (u: number, v: number): RGB => {
      let f = 0;
      if (v < 0 && bank[0]) f = 1;
      if (u > 0 && bank[1]) f = 1;
      if (v > 0 && bank[2]) f = 1;
      if (u < 0 && bank[3]) f = 1;
      return [f, 0, 0];
    };
    const at = (u: number, v: number): V3 => [b.x + u * 0.5, y, b.z + v * 0.5];
    for (const [u0, v0] of [
      [-1, -1],
      [0, -1],
      [0, 0],
      [-1, 0],
    ] as const) {
      const u1 = u0 + 1;
      const v1 = v0 + 1;
      surface.quad(
        at(u0, v0),
        at(u1, v0),
        at(u1, v1),
        at(u0, v1),
        [0, 1, 0],
        foamAt(u0, v0),
        foamAt(u1, v0),
        foamAt(u1, v1),
        foamAt(u0, v1),
      );
    }
    DIRS.forEach(([dx, dz]) => {
      const j = layout.index(b.x + dx, b.z + dz);
      const edgeX = b.x + dx * 0.5;
      const edgeZ = b.z + dz * 0.5;
      // Across the edge: from p to q.
      const px = dx !== 0 ? edgeX : b.x - 0.4;
      const pz = dz !== 0 ? edgeZ : b.z - 0.4;
      const qx = dx !== 0 ? edgeX : b.x + 0.4;
      const qz = dz !== 0 ? edgeZ : b.z + 0.4;
      const outward: V3 = [dx, 0, dz];
      // A sheet spans the whole edge; it softens only where the next block along has none.
      const perpX = dx !== 0 ? 0 : 1;
      const perpZ = dx !== 0 ? 1 : 0;
      const fallsToo = (k: number) => {
        const n = layout.index(b.x + perpX * k, b.z + perpZ * k);
        if (n < 0 || !present(n) || !layout.isWater(n)) return false;
        const m = layout.index(b.x + perpX * k + dx, b.z + perpZ * k + dz);
        return m < 0 || !present(m) || (layout.isWater(m) && layout.top(m) < layout.top(n));
      };
      const ends = (fallsToo(-1) ? 0 : 1) + (fallsToo(1) ? 0 : 2);
      const sx0 = dx !== 0 ? edgeX : b.x - 0.5;
      const sz0 = dz !== 0 ? edgeZ : b.z - 0.5;
      const sx1 = dx !== 0 ? edgeX : b.x + 0.5;
      const sz1 = dz !== 0 ? edgeZ : b.z + 0.5;
      if (j < 0 || !present(j)) {
        // Off the edge of the island: a waterfall that thins into mist below the island.
        const bottom = layout.bottom(i) - FALL_DEPTH;
        addFall(falls, sx0, sz0, sx1, sz1, outward, y, bottom, ends);
        fallEnds.push([(px + qx) / 2 + dx * 0.3, bottom + 0.6, (pz + qz) / 2 + dz * 0.3]);
      } else if (layout.isWater(j) && layout.top(j) < layout.top(i)) {
        // Down to a lower pool: a short cascade.
        addFall(falls, sx0, sz0, sx1, sz1, outward, y, layout.top(j) - WATER_SURFACE, ends);
      } else if (!layout.isWater(j) && layout.top(j) < layout.top(i)) {
        // A lower dry block: a low stone curb holds the water in.
        const t = 0.07;
        const lo = layout.solidTop(i);
        const minX = Math.min(px, qx) - (dz !== 0 ? 0.1 : dx > 0 ? t : 0);
        const maxX = Math.max(px, qx) + (dz !== 0 ? 0.1 : dx < 0 ? t : 0);
        const minZ = Math.min(pz, qz) - (dx !== 0 ? 0.1 : dz > 0 ? t : 0);
        const maxZ = Math.max(pz, qz) + (dx !== 0 ? 0.1 : dz < 0 ? t : 0);
        curbs.bevelBox([minX, lo, minZ], [maxX, y + 0.05, maxZ], 0.02, (nrm) =>
          scale(P.stoneLight, nrm[1] > 0.5 ? 1 : 0.86),
        );
      }
    });
  });
  if (!any) return { geometry: null, fallEnds };
  return {
    geometry: {
      surface: surface.build(),
      falls: falls.vertexCount > 0 ? falls.build() : null,
    },
    fallEnds,
  };
}

/**
 * A sheet of falling water from (p, q) at height `top` down to `bottom`, curving
 * over the edge. The colour channel carries (u across, distance fallen, 0).
 */
function addFall(
  out: MeshBuilder,
  px: number,
  pz: number,
  qx: number,
  qz: number,
  outward: V3,
  top: number,
  bottom: number,
  ends: number,
): void {
  const profile: [number, number][] = [
    [0, 0],
    [0.06, -0.025],
    [0.12, -0.1],
    [0.15, -0.24],
    [0.16, -0.45],
  ];
  let last = profile[profile.length - 1] as [number, number];
  const drop = top - bottom;
  for (let d = 0.8; d < drop; d += 0.8) {
    profile.push([last[0] + 0.012, -d]);
  }
  last = [0.17 + 0.012 * drop, -drop];
  profile.push(last);
  const steps = 3;
  for (let k = 0; k + 1 < profile.length; k++) {
    const [o0, d0] = profile[k] as [number, number];
    const [o1, d1] = profile[k + 1] as [number, number];
    for (let s = 0; s < steps; s++) {
      const u0 = s / steps;
      const u1 = (s + 1) / steps;
      const at = (u: number, o: number, d: number): V3 => [
        px + (qx - px) * u + outward[0] * o,
        top + d,
        pz + (qz - pz) * u + outward[2] * o,
      ];
      const n: V3 = [outward[0], 0.3, outward[2]];
      out.quad(
        at(u0, o0, d0),
        at(u1, o0, d0),
        at(u1, o1, d1),
        at(u0, o1, d1),
        n,
        [u0, -d0, ends],
        [u1, -d0, ends],
        [u1, -d1, ends],
        [u0, -d1, ends],
      );
    }
  }
}

/**
 * Decorative outcrops around the rim of an island: a few lower blocks with a
 * tree or bushes, outside the map. Like scenery they take no part in play.
 * None go into holes inside the island or under a waterfall.
 */
export function outcrops(blocks: readonly Block[], seed: number): Block[] {
  const at = new Map<number, Block>();
  for (const b of blocks) at.set(key(b.x, b.z), b);
  const xs = blocks.map((b) => b.x);
  const zs = blocks.map((b) => b.z);
  const x0 = Math.min(...xs) - 1;
  const x1 = Math.max(...xs) + 1;
  const z0 = Math.min(...zs) - 1;
  const z1 = Math.max(...zs) + 1;
  // Empty positions reachable from outside the island.
  const outside = new Set<number>();
  const stack: [number, number][] = [[x0, z0]];
  outside.add(key(x0, z0));
  while (stack.length > 0) {
    const [x, z] = stack.pop() as [number, number];
    for (const [dx, dz] of DIRS) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      const k = key(nx, nz);
      if (outside.has(k) || at.has(k)) continue;
      outside.add(k);
      stack.push([nx, nz]);
    }
  }
  const out: Block[] = [];
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (!outside.has(key(x, z))) continue;
      const around = DIRS.map(([dx, dz]) => at.get(key(x + dx, z + dz))).filter(
        (b): b is Block => b !== undefined,
      );
      if (around.length === 0 || around.some((b) => b.scenery === 'water')) continue;
      if (hash(x, z, seed, 31) > 0.26) continue;
      const low = Math.min(...around.map((b) => b.height));
      const r = hash(x, z, seed, 32);
      const kind = r < 0.45 ? 'tree' : r < 0.68 ? 'bush' : 'ruin';
      out.push({
        x,
        z,
        height: low - 1 - (hash(x, z, seed, 33) < 0.4 ? 1 : 0),
        scenery: kind,
        dressing:
          kind === 'tree'
            ? String(1 + Math.floor(hash(x, z, seed, 34) * 2))
            : kind === 'ruin'
              ? hash(x, z, seed, 35) < 0.5
                ? 'o'
                : 'l'
              : '.',
        cell: -1,
        decor: true,
      });
    }
  }
  return out;
}

/** A decorative outcrop: a rough rock pillar with a mossy top, narrower than a cell. */
function rockPillar(
  out: MeshBuilder,
  P: Tones,
  b: Block,
  top: number,
  bottom: number,
  seed: number,
): void {
  const inset = 0.1 + 0.06 * hash(b.x, b.z, seed, 41);
  const moss = vary(
    mix(P.grassLip, scale(P.grassLow, 0.6), 0.5),
    (hash(b.x, b.z, seed, 42) - 0.5) * 0.1,
  );
  const rock = mix(P.cliffDark, P.under, 0.3);
  // A rock body, and a mossy cap on it a little wider, like a tuft of turf.
  out.bevelBox(
    [b.x - 0.5 + inset, bottom, b.z - 0.5 + inset],
    [b.x + 0.5 - inset, top - 0.1, b.z + 0.5 - inset],
    0.06,
    (nrm, p) => {
      const deep = Math.min(1, Math.max(0, (top - p[1]) / 2.2));
      return scale(mix(rock, P.under, deep), (nrm[1] > 0.5 ? 1 : 0.9) + 0.08 * nrm[0]);
    },
    ['-y'],
  );
  const capIn = inset - 0.03;
  out.bevelBox(
    [b.x - 0.5 + capIn, top - 0.14, b.z - 0.5 + capIn],
    [b.x + 0.5 - capIn, top, b.z + 0.5 - capIn],
    0.05,
    (nrm) => (nrm[1] > 0.5 ? moss : scale(moss, 0.78)),
    ['-y'],
  );
  // A narrower piece hangs below it.
  const in2 = inset + 0.12;
  const len = 0.4 + 0.6 * hash(b.x, b.z, seed, 43);
  out.bevelBox(
    [b.x - 0.5 + in2, bottom - len, b.z - 0.5 + in2],
    [b.x + 0.5 - in2, bottom + 0.02, b.z + 0.5 - in2],
    0.05,
    (nrm) => scale(P.under, nrm[1] < -0.5 ? 0.7 : 0.9),
    ['+y'],
  );
}
