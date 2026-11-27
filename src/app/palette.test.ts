/**
 * The six player colours stay distinguishable for normal vision and for the
 * three kinds of dichromacy, and stand out against the world (development
 * plan, M4). Colour-blind vision is simulated with the matrices of Machado,
 * Oliveira and Fernandes (2009) at full severity; distances are measured in
 * OKLab, where 0.02 is about the smallest difference anyone notices.
 */

import { describe, expect, it } from 'vitest';
import { PLAYER_SYMBOLS } from '../render/symbols.ts';
import { playerColors, playerSymbols, world } from './palette.ts';

type Vec3 = readonly [number, number, number];
type Mat3 = readonly [Vec3, Vec3, Vec3];

const SIMULATIONS: Readonly<Record<string, Mat3>> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

function linear(hex: string): Vec3 {
  const c = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return [c[0] as number, c[1] as number, c[2] as number];
}

function simulate(m: Mat3, v: Vec3): Vec3 {
  const row = (r: Vec3) => Math.min(1, Math.max(0, r[0] * v[0] + r[1] * v[1] + r[2] * v[2]));
  return [row(m[0]), row(m[1]), row(m[2])];
}

function oklab([r, g, b]: Vec3): Vec3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('player colours', () => {
  it('are six, each with its own symbol', () => {
    expect(playerColors).toHaveLength(6);
    expect(new Set(playerColors).size).toBe(6);
    expect([...playerSymbols]).toEqual([...PLAYER_SYMBOLS]);
  });

  for (const [vision, matrix] of Object.entries(SIMULATIONS)) {
    it(`stay apart with ${vision} vision`, () => {
      const lab = playerColors.map((c) => oklab(simulate(matrix, linear(c))));
      for (let i = 0; i < lab.length; i++) {
        for (let j = i + 1; j < lab.length; j++) {
          const d = distance(lab[i] as Vec3, lab[j] as Vec3);
          expect(d, `players ${i + 1} and ${j + 1}`).toBeGreaterThan(0.12);
        }
      }
    });
  }

  it('stand out against grass, stone, cliffs and water', () => {
    const grounds = [
      world.grass.low,
      world.grass.high,
      world.stone.light,
      world.cliff.light,
      world.water.shallow,
    ];
    for (const [p, c] of playerColors.entries()) {
      for (const g of grounds) {
        const d = distance(oklab(linear(c)), oklab(linear(g)));
        expect(d, `player ${p + 1} on ${g}`).toBeGreaterThan(0.09);
      }
    }
  });
});
