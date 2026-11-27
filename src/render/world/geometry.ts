/**
 * A builder for the chunky, hand-painted world: flat-shaded triangles with a
 * colour on every vertex, so gradients, per-face variation and ambient
 * occlusion are baked into the geometry instead of painted into textures.
 */

import * as THREE from 'three';

export type V3 = readonly [number, number, number];
export type RGB = readonly [number, number, number];

export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  /** Per vertex: how much it sways (0 at the root) and its phase. Only kept when used. */
  private readonly swy: number[] = [];
  private swayBase = 0;
  private swayHeight = 0;
  private swayPhase = 0;
  private swayOn = false;
  private usedSway = false;

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Vertices added from now on sway with height above `base` (vegetation). */
  sway(base: number, height: number, phase: number): void {
    this.swayOn = true;
    this.usedSway = true;
    this.swayBase = base;
    this.swayHeight = Math.max(0.01, height);
    this.swayPhase = phase;
  }

  noSway(): void {
    this.swayOn = false;
  }

  private vertex(p: V3, n: V3, c: RGB): void {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    if (this.swayOn) {
      const w = Math.max(0, (p[1] - this.swayBase) / this.swayHeight);
      this.swy.push(w * w, this.swayPhase);
    } else this.swy.push(0, 0);
  }

  /** A triangle facing `normal`; the winding is fixed to match it. */
  tri(a: V3, b: V3, c: V3, normal: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * normal[0] + ny * normal[1] + nz * normal[2] >= 0) {
      this.vertex(a, normal, ca);
      this.vertex(b, normal, cb);
      this.vertex(c, normal, cc);
    } else {
      this.vertex(a, normal, ca);
      this.vertex(c, normal, cc);
      this.vertex(b, normal, cb);
    }
  }

  /** A quad a-b-c-d (in order around its rim) facing `normal`. */
  quad(a: V3, b: V3, c: V3, d: V3, normal: V3, ca: RGB, cb = ca, cc = ca, cd = ca): void {
    this.tri(a, b, c, normal, ca, cb, cc);
    this.tri(a, c, d, normal, ca, cc, cd);
  }

  /**
   * A box from `min` to `max` with every edge chamfered by `bevel`.
   * `shade` gives the colour of a vertex from its face normal and position.
   * Faces listed in `skip` (by outward axis, e.g. '-y') are left out.
   */
  bevelBox(
    min: V3,
    max: V3,
    bevel: number,
    shade: (normal: V3, p: V3) => RGB,
    skip: readonly string[] = [],
  ): void {
    const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const h: V3 = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
    const b = Math.min(bevel, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
    // Corner `s` seen from the face of axis `a`: full extent along a, inset on the others.
    const P = (s: V3, a: number): V3 => [
      c[0] + s[0] * (h[0] - (a === 0 ? 0 : b)),
      c[1] + s[1] * (h[1] - (a === 1 ? 0 : b)),
      c[2] + s[2] * (h[2] - (a === 2 ? 0 : b)),
    ];
    const axisName = ['x', 'y', 'z'];
    const col = (n: V3, p: V3) => shade(n, p);
    // Faces.
    for (let a = 0; a < 3; a++) {
      for (const sa of [-1, 1]) {
        if (skip.includes(`${sa < 0 ? '-' : '+'}${axisName[a]}`)) continue;
        const o1 = (a + 1) % 3;
        const o2 = (a + 2) % 3;
        const corners: V3[] = [];
        for (const [s1, s2] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          const s = [0, 0, 0];
          s[a] = sa;
          s[o1] = s1;
          s[o2] = s2;
          corners.push(P(s as unknown as V3, a));
        }
        const n = [0, 0, 0];
        n[a] = sa;
        const nn = n as unknown as V3;
        const [p0, p1, p2, p3] = corners as [V3, V3, V3, V3];
        this.quad(p0, p1, p2, p3, nn, col(nn, p0), col(nn, p1), col(nn, p2), col(nn, p3));
      }
    }
    if (b <= 0) return;
    const r2 = Math.SQRT1_2;
    // Edges between two faces.
    for (let a = 0; a < 3; a++) {
      for (let a2 = a + 1; a2 < 3; a2++) {
        const o = 3 - a - a2;
        for (const sa of [-1, 1]) {
          for (const sb of [-1, 1]) {
            const n = [0, 0, 0];
            n[a] = sa * r2;
            n[a2] = sb * r2;
            const nn = n as unknown as V3;
            if (nn[1] < -0.5 && skip.includes('-y')) continue;
            const s0 = [0, 0, 0];
            s0[a] = sa;
            s0[a2] = sb;
            s0[o] = -1;
            const s1 = [...s0];
            s1[o] = 1;
            const A = P(s0 as unknown as V3, a);
            const B = P(s1 as unknown as V3, a);
            const C = P(s1 as unknown as V3, a2);
            const D = P(s0 as unknown as V3, a2);
            this.quad(A, B, C, D, nn, col(nn, A), col(nn, B), col(nn, C), col(nn, D));
          }
        }
      }
    }
    // Corners.
    const r3 = 1 / Math.sqrt(3);
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          if (sy < 0 && skip.includes('-y')) continue;
          const s: V3 = [sx, sy, sz];
          const n: V3 = [sx * r3, sy * r3, sz * r3];
          const A = P(s, 0);
          const B = P(s, 1);
          const C = P(s, 2);
          this.tri(A, B, C, n, col(n, A), col(n, B), col(n, C));
        }
  }

  /**
   * A low-poly cone (or frustum when `topRadius` > 0) around the y axis,
   * flat shaded, `sides` facets, turned by `turn` radians.
   */
  cone(
    cx: number,
    y0: number,
    cz: number,
    radius: number,
    topRadius: number,
    height: number,
    sides: number,
    turn: number,
    shade: (normal: V3, p: V3) => RGB,
    withBase = false,
  ): void {
    const y1 = y0 + height;
    const slope = (radius - topRadius) / height;
    for (let i = 0; i < sides; i++) {
      const a0 = turn + (i / sides) * Math.PI * 2;
      const a1 = turn + ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const len = Math.hypot(1, slope);
      const n: V3 = [Math.sin(am) / len, slope / len, Math.cos(am) / len];
      const b0: V3 = [cx + Math.sin(a0) * radius, y0, cz + Math.cos(a0) * radius];
      const b1: V3 = [cx + Math.sin(a1) * radius, y0, cz + Math.cos(a1) * radius];
      if (topRadius <= 0) {
        const tip: V3 = [cx, y1, cz];
        this.tri(b0, b1, tip, n, shade(n, b0), shade(n, b1), shade(n, tip));
      } else {
        const t0: V3 = [cx + Math.sin(a0) * topRadius, y1, cz + Math.cos(a0) * topRadius];
        const t1: V3 = [cx + Math.sin(a1) * topRadius, y1, cz + Math.cos(a1) * topRadius];
        this.quad(b0, b1, t1, t0, n, shade(n, b0), shade(n, b1), shade(n, t1), shade(n, t0));
        const up: V3 = [0, 1, 0];
        const ct: V3 = [cx, y1, cz];
        this.tri(t0, t1, ct, up, shade(up, t0), shade(up, t1), shade(up, ct));
      }
      if (withBase) {
        const down: V3 = [0, -1, 0];
        const cb: V3 = [cx, y0, cz];
        this.tri(b0, b1, cb, down, shade(down, b0));
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.usedSway) g.setAttribute('sway', new THREE.Float32BufferAttribute(this.swy, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Linear RGB of a CSS colour. */
export function rgb(css: string): RGB {
  const c = new THREE.Color(css);
  return [c.r, c.g, c.b];
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scale(a: RGB, k: number): RGB {
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** Nudges a colour's lightness and warmth a little, for hand-painted variation. */
export function vary(a: RGB, light: number, warm = 0): RGB {
  const k = 1 + light;
  return [a[0] * k * (1 + warm), a[1] * k, a[2] * k * (1 - warm)];
}
