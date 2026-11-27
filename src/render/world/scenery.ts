/**
 * The procedural scenery kit: stylised conifers, cube bushes and ruined
 * sand-stone arches, towers and walls, built on the blocks the map gives
 * scenery to. Everything goes into one mesh; trees carry a sway weight.
 */

import type * as THREE from 'three';
import { MeshBuilder, mix, type RGB, rgb, scale, type V3, vary } from './geometry.ts';
import { Dice, hash } from './hash.ts';
import type { WorldPalette } from './palette.ts';
import type { Block, IslandLayout } from './terrain.ts';

/** Builds every tree, bush and ruin standing on the island. */
export function buildScenery(layout: IslandLayout, palette: WorldPalette): THREE.BufferGeometry {
  const out = new MeshBuilder();
  const tones = {
    conifer: rgb(palette.foliage.conifer),
    tip: rgb(palette.foliage.coniferTip),
    trunk: rgb(palette.foliage.trunk),
    bush: rgb(palette.foliage.bush),
    bushTop: rgb(palette.foliage.bushTop),
    stoneLight: rgb(palette.stone.light),
    stoneDark: rgb(palette.stone.dark),
    moss: rgb(palette.grass.lip),
  };
  const done = new Set<number>();
  layout.blocks.forEach((b, i) => {
    if (!b.scenery || done.has(i)) return;
    const dice = new Dice(hash(b.x, b.z, layout.seed, 101) * 4294967296);
    const y = layout.top(i);
    if (b.scenery === 'tree') {
      const count = /[1-3]/.test(b.dressing) ? Number(b.dressing) : 1 + dice.int(3);
      const spots = treeSpots(count, dice);
      for (const [ox, oz, s] of spots) conifer(out, b.x + ox, y, b.z + oz, s, dice, tones);
    } else if (b.scenery === 'bush') {
      bushes(out, b, y, dice, tones);
    } else if (b.scenery === 'ruin') {
      let style = b.dressing;
      if (!/[aol]/.test(style)) {
        const r = dice.next();
        style = r < 0.4 ? 'o' : r < 0.75 ? 'a' : 'l';
      }
      if (style === 'a') {
        // An arch spans two side-by-side arch blocks when there are two.
        for (const [dx, dz] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const j = layout.index(b.x + dx, b.z + dz);
          const nb = j >= 0 ? (layout.blocks[j] as Block) : null;
          if (nb && nb.scenery === 'ruin' && nb.dressing === 'a' && nb.height === b.height) {
            done.add(j);
            arch(out, b.x, b.z, b.x + dx, b.z + dz, y, dice, tones);
            return;
          }
        }
        const alongX = dice.next() < 0.5;
        arch(
          out,
          b.x - (alongX ? 0.3 : 0),
          b.z - (alongX ? 0 : 0.3),
          b.x + (alongX ? 0.3 : 0),
          b.z + (alongX ? 0 : 0.3),
          y,
          dice,
          tones,
        );
      } else if (style === 'o') tower(out, b.x, b.z, y, dice, tones);
      else wall(out, b.x, b.z, y, dice, tones);
    }
  });
  return out.build();
}

interface Tones {
  conifer: RGB;
  tip: RGB;
  trunk: RGB;
  bush: RGB;
  bushTop: RGB;
  stoneLight: RGB;
  stoneDark: RGB;
  moss: RGB;
}

function treeSpots(count: number, dice: Dice): [number, number, number][] {
  const j = () => dice.range(-0.06, 0.06);
  if (count === 1) return [[j(), j(), dice.range(1.05, 1.2)]];
  if (count === 2)
    return [
      [-0.2 + j(), -0.16 + j(), dice.range(0.92, 1.08)],
      [0.2 + j(), 0.18 + j(), dice.range(0.72, 0.86)],
    ];
  return [
    [-0.22 + j(), -0.2 + j(), dice.range(0.86, 1.0)],
    [0.24 + j(), -0.1 + j(), dice.range(0.68, 0.8)],
    [-0.02 + j(), 0.24 + j(), dice.range(0.74, 0.88)],
  ];
}

/** A conifer of three tiers of six-sided cones on a short trunk. */
function conifer(
  out: MeshBuilder,
  x: number,
  y: number,
  z: number,
  s: number,
  dice: Dice,
  t: Tones,
): void {
  const turn = dice.next() * Math.PI;
  const height = 1.16 * s;
  out.sway(y, height, dice.next() * 6.28);
  const trunk = vary(t.trunk, dice.range(-0.05, 0.05));
  out.bevelBox(
    [x - 0.05 * s, y, z - 0.05 * s],
    [x + 0.05 * s, y + 0.2 * s, z + 0.05 * s],
    0.012,
    (n) => scale(trunk, n[1] > 0.5 ? 1 : 0.85),
  );
  const green = vary(t.conifer, dice.range(-0.06, 0.06), dice.range(-0.02, 0.02));
  const tip = vary(t.tip, dice.range(-0.05, 0.05));
  const tiers: [number, number, number][] = [
    // base height, radius, tier height
    [0.16, 0.34, 0.44],
    [0.43, 0.28, 0.4],
    [0.68, 0.2, 0.48],
  ];
  tiers.forEach(([b, r, h], k) => {
    const y0 = y + b * s;
    const y1 = y0 + h * s;
    out.cone(
      x,
      y0,
      z,
      r * s,
      0,
      h * s,
      6,
      turn + k * 0.5,
      (_n, p) => {
        const up = (p[1] - y0) / (y1 - y0);
        return mix(scale(green, 0.72), mix(green, tip, 0.6), Math.min(1, up * 1.25));
      },
      true,
    );
  });
  out.noSway();
}

/** One to three cube bushes, the big ones sometimes with a smaller cube on top. */
function bushes(out: MeshBuilder, b: Block, y: number, dice: Dice, t: Tones): void {
  const count = 1 + dice.int(3);
  const spots: [number, number][] =
    count === 1
      ? [[0, 0]]
      : count === 2
        ? [
            [-0.17, -0.12],
            [0.18, 0.16],
          ]
        : [
            [-0.2, -0.18],
            [0.2, -0.12],
            [0, 0.2],
          ];
  for (const [ox, oz] of spots) {
    const size = (count === 1 ? 0.42 : 0.3) * dice.range(0.85, 1.12);
    const cx = b.x + ox + dice.range(-0.04, 0.04);
    const cz = b.z + oz + dice.range(-0.04, 0.04);
    const tint = dice.range(-0.06, 0.06);
    cube(out, cx, y, cz, size, size * dice.range(0.85, 1.05), tint, t);
    if (size > 0.36 && dice.next() < 0.6) {
      const s2 = size * 0.5;
      cube(
        out,
        cx + dice.range(-0.06, 0.06),
        y + size * 0.95,
        cz + dice.range(-0.06, 0.06),
        s2,
        s2,
        tint + 0.03,
        t,
      );
    }
  }
}

function cube(
  out: MeshBuilder,
  cx: number,
  y: number,
  cz: number,
  w: number,
  h: number,
  tint: number,
  t: Tones,
): void {
  const side = vary(t.bush, tint);
  const top = vary(t.bushTop, tint);
  out.bevelBox(
    [cx - w / 2, y, cz - w / 2],
    [cx + w / 2, y + h, cz + w / 2],
    0.045,
    (n, p) => {
      if (n[1] > 0.5) return top;
      const k = (p[1] - y) / h;
      return mix(scale(side, 0.78), mix(side, top, 0.35), k);
    },
    ['-y'],
  );
}

/** A sand-stone block with its own shade, sometimes with moss on top. */
function stone(
  out: MeshBuilder,
  min: V3,
  max: V3,
  dice: Dice,
  t: Tones,
  mossy = 0.25,
  spread = 0.45,
): void {
  const base = vary(
    mix(t.stoneLight, t.stoneDark, 0.15 + dice.next() * spread),
    dice.range(-0.025, 0.025),
    0.01,
  );
  const moss = dice.next() < mossy;
  const top = moss ? mix(base, t.moss, 0.7) : vary(base, 0.05);
  const y0 = min[1];
  const h = max[1] - min[1];
  out.bevelBox(
    min,
    max,
    0.035,
    (n, p) => {
      if (n[1] > 0.5) return top;
      const k = (p[1] - y0) / h;
      return scale(base, 0.88 + 0.12 * k);
    },
    ['-y'],
  );
}

/** A square tower of big stacked blocks, with doorways on two sides and a broken top. */
function tower(out: MeshBuilder, x: number, z: number, y: number, dice: Dice, t: Tones): void {
  const half = 0.38;
  const wallT = 0.2;
  const course = 0.3;
  const courses = 4 + dice.int(2);
  const doorHalf = 0.12;
  const doorCourses = 2;
  for (let k = 0; k < courses; k++) {
    const y0 = y + k * course;
    const y1 = y0 + course - 0.01;
    const last = k === courses - 1;
    // Four walls; the corners alternate course by course, like real masonry.
    const flip = k % 2 === 0;
    const walls: [number, number, number, number, boolean][] = flip
      ? [
          [-half, -half, half, -half + wallT, false],
          [-half, half - wallT, half, half, true],
          [-half, -half + wallT, -half + wallT, half - wallT, false],
          [half - wallT, -half + wallT, half, half - wallT, true],
        ]
      : [
          [-half + wallT, -half, half - wallT, -half + wallT, false],
          [-half + wallT, half - wallT, half - wallT, half, true],
          [-half, -half, -half + wallT, half, false],
          [half - wallT, -half, half, half, true],
        ];
    for (const [ax, az, bx, bz, hasDoor] of walls) {
      const alongX = bx - ax > bz - az;
      const len = alongX ? bx - ax : bz - az;
      const door = hasDoor && k < doorCourses;
      const split = len / 2 + (flip ? 0.06 : -0.06);
      const pieces: [number, number][] = door
        ? [
            [0, len / 2 - doorHalf],
            [len / 2 + doorHalf, len],
          ]
        : [
            [0, split],
            [split, len],
          ];
      for (const [s0, s1] of pieces) {
        if (last && dice.next() < 0.4) continue;
        const min: V3 = alongX ? [x + ax + s0, y0, z + az] : [x + ax, y0, z + az + s0];
        const max: V3 = alongX
          ? [x + ax + s1 - 0.01, y1, z + bz]
          : [x + bx, y1, z + az + s1 - 0.01];
        stone(out, min, max, dice, t, last ? 0.5 : 0, 0.3);
      }
    }
  }
  rubble(out, x, z, y, half + 0.04, 2, dice, t);
}

/** An arch: two pillars and a lintel, from (ax, az) to (bx, bz). */
function arch(
  out: MeshBuilder,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  dice: Dice,
  t: Tones,
): void {
  const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
  const span = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
  const pillar = span > 0.8 ? 0.3 : 0.22;
  const depth = span > 0.8 ? 0.34 : 0.26;
  const height = span > 0.8 ? 1.25 : 0.95;
  const course = height / 5;
  const pillarAt = (px: number, pz: number) => {
    for (let k = 0; k < 5; k++) {
      const w = pillar * (k % 2 === 0 ? 1 : 0.94);
      const d = depth * (k % 2 === 0 ? 0.96 : 1);
      const hx = alongX ? w / 2 : d / 2;
      const hz = alongX ? d / 2 : w / 2;
      stone(
        out,
        [px - hx, y + k * course, pz - hz],
        [px + hx, y + (k + 1) * course - 0.008, pz + hz],
        dice,
        t,
        0.05,
      );
    }
  };
  pillarAt(ax, az);
  pillarAt(bx, bz);
  // Lintel in two or three blocks, one of them sometimes fallen.
  const pieces = span > 0.8 ? 3 : 2;
  const len = span + pillar;
  const startX = Math.min(ax, bx) - (alongX ? pillar / 2 : depth / 2);
  const startZ = Math.min(az, bz) - (alongX ? depth / 2 : pillar / 2);
  const broken = dice.next() < 0.35 ? dice.int(pieces) : -1;
  for (let p = 0; p < pieces; p++) {
    if (p === broken && p !== 1) continue;
    const s0 = (p / pieces) * len;
    const s1 = ((p + 1) / pieces) * len - 0.008;
    const y0 = y + height;
    const y1 = y0 + course * 1.1;
    const min: V3 = alongX ? [startX + s0, y0, startZ] : [startX, y0, startZ + s0];
    const max: V3 = alongX ? [startX + s1, y1, startZ + depth] : [startX + depth, y1, startZ + s1];
    stone(out, min, max, dice, t, 0.5);
  }
  // Corbels under the lintel round the opening off.
  const inner = 0.09;
  for (const [px, pz, sgn] of [
    [ax, az, 1],
    [bx, bz, -1],
  ] as const) {
    const ox = alongX ? sgn * (pillar / 2 + inner / 2) : 0;
    const oz = alongX ? 0 : sgn * (pillar / 2 + inner / 2);
    const hx = alongX ? inner / 2 : depth / 2 - 0.02;
    const hz = alongX ? depth / 2 - 0.02 : inner / 2;
    stone(
      out,
      [px + ox - hx, y + height - course * 0.8, pz + oz - hz],
      [px + ox + hx, y + height - 0.004, pz + oz + hz],
      dice,
      t,
      0,
    );
  }
  rubble(out, (ax + bx) / 2, (az + bz) / 2, y, 0.4, 2, dice, t);
}

/** A low broken wall across the block, with fallen blocks around it. */
function wall(out: MeshBuilder, x: number, z: number, y: number, dice: Dice, t: Tones): void {
  const alongX = dice.next() < 0.5;
  const course = 0.18;
  const thick = 0.22;
  const counts = [4, 3, 2];
  counts.forEach((n, k) => {
    const len = 0.84;
    const step = len / 4;
    const start = -len / 2 + (k % 2) * step * 0.5;
    for (let p = 0; p < n; p++) {
      if (k > 0 && dice.next() < 0.25) continue;
      const s0 = start + p * step;
      const s1 = s0 + step - 0.008;
      const y0 = y + k * course;
      const y1 = y0 + course - 0.008;
      const min: V3 = alongX ? [x + s0, y0, z - thick / 2] : [x - thick / 2, y0, z + s0];
      const max: V3 = alongX ? [x + s1, y1, z + thick / 2] : [x + thick / 2, y1, z + s1];
      stone(out, min, max, dice, t, k === n - 1 ? 0.4 : 0.15);
    }
  });
  rubble(out, x, z, y, 0.32, 3, dice, t);
}

function rubble(
  out: MeshBuilder,
  x: number,
  z: number,
  y: number,
  radius: number,
  count: number,
  dice: Dice,
  t: Tones,
): void {
  for (let k = 0; k < count; k++) {
    const a = dice.next() * Math.PI * 2;
    const r = radius * dice.range(0.75, 1.0);
    const cx = Math.max(-0.4, Math.min(0.4, Math.cos(a) * r));
    const cz = Math.max(-0.4, Math.min(0.4, Math.sin(a) * r));
    const s = dice.range(0.08, 0.13);
    stone(out, [x + cx - s, y, z + cz - s], [x + cx + s, y + s * 1.1, z + cz + s], dice, t, 0.3);
  }
}
