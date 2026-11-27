/**
 * Marks painted on the cell tops, all in one draw call. Four slots per cell:
 * - a frame just inside the edge, in the owner's colour, on a cell one pawn
 *   away from bursting;
 * - a glow for hover, the pressed cell, cells a spell can be aimed at and
 *   refused taps;
 * - the owner's mark: a soft pool of their colour under the orbs and their
 *   symbol, turned to face the viewer (the second cue besides colour);
 * - the sigil of a spell waiting on the cell, a slowly turning ring.
 * None of them is brighter than its colour: only the orbs glow.
 */

import * as THREE from 'three';
import { SYMBOL_SDF_GLSL } from './symbols.ts';

const SLOTS = 4;
const FRAME = 0;
const GLOW = 1;
const EMBLEM = 2;
const SIGIL = 3;

/** Overlay uniforms: the camera's yaw (symbols face the viewer) and the ambient clock. */
export const overlayUniforms = {
  uYaw: { value: Math.PI / 4 },
  uTime: { value: 0 },
};

export class CellOverlay {
  readonly mesh: THREE.InstancedMesh;
  private readonly mark: THREE.InstancedBufferAttribute;
  /** Per slot: style, symbol, and a free parameter. */
  private readonly style: THREE.InstancedBufferAttribute;
  private readonly cells: number;

  constructor(cells: number) {
    this.cells = cells;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const count = Math.max(1, cells * SLOTS);
    this.mark = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.mark.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aMark', this.mark);
    this.style = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.style.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aStyle', this.style);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: overlayUniforms,
      vertexShader: /* glsl */ `
attribute vec4 aMark;
attribute vec3 aStyle;
varying vec2 vUv;
varying vec4 vColour;
varying vec3 vStyle;
void main() {
  vUv = position.xz;
  vColour = aMark;
  vStyle = aStyle;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform float uYaw;
uniform float uTime;
varying vec2 vUv;
varying vec4 vColour;
varying vec3 vStyle;
${SYMBOL_SDF_GLSL}
float roundedSquare(vec2 p, float half_, float r) {
  vec2 q = abs(p) - vec2(half_ - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  if (vColour.a <= 0.001) discard;
  float style = vStyle.x;
  float d = roundedSquare(vUv, 0.45, 0.08);
  float aa = fwidth(d) * 1.2;
  float inside = 1.0 - smoothstep(-aa, 0.0, d);
  float alpha;
  if (style < 0.5) {
    // Frame: a crisp band just inside the edge.
    alpha = smoothstep(-0.045 - aa, -0.045, d) * inside;
  } else if (style < 1.5) {
    // Rim glow (hover).
    alpha = inside * (0.28 + 0.72 * smoothstep(-0.2, -0.01, d));
  } else if (style < 2.5) {
    // Flat fill (pressed, targets, refusals).
    alpha = inside * 0.85;
  } else if (style < 3.5) {
    // Owner's mark: a pool of colour and the symbol, upright for the viewer.
    vec2 fwd = vec2(-sin(uYaw), -cos(uYaw));
    vec2 right = vec2(cos(uYaw), -sin(uYaw));
    vec2 p = vec2(dot(vUv, right), dot(vUv, fwd)) / 0.33;
    float s = symbolSdf(p, vStyle.y) * 0.33;
    float saa = fwidth(s) * 1.3;
    float line = 1.0 - smoothstep(0.012, 0.012 + saa, abs(s) - 0.011);
    float fill = 1.0 - smoothstep(-saa, saa, s);
    float pool = inside * (1.0 - smoothstep(0.0, 0.5, length(vUv))) ;
    // vStyle.z: 0 at rest, 1 on a full cell (stronger fill).
    alpha = max(line, max(fill * mix(0.06, 0.1, vStyle.z), pool * 0.06));
  } else {
    // Spell sigil: a ring of dashes turning slowly, with a soft inner disc.
    float r = length(vUv);
    float a = atan(vUv.y, vUv.x) + uTime * 0.35;
    float ring = 1.0 - smoothstep(0.012, 0.012 + fwidth(r) * 1.3, abs(r - 0.36));
    float dashes = step(0.0, sin(a * 8.0));
    float inner = 1.0 - smoothstep(0.004, 0.004 + fwidth(r) * 1.3, abs(r - 0.3));
    float disc = (1.0 - smoothstep(0.2, 0.36, r)) * 0.22;
    alpha = max(max(ring * dashes, inner * 0.7), disc);
  }
  vec3 rgb = vColour.rgb;
  // Owner lines a shade deeper, so a light colour on pale stone stays itself, not a pastel.
  if (style < 0.5 || (style > 2.5 && style < 3.5)) rgb *= 0.84;
  gl_FragColor = vec4(rgb, alpha * vColour.a);
  #include <colorspace_fragment>
}
`,
    });
    this.mesh = new THREE.InstancedMesh(g, material, count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, ZERO);
  }

  /** Puts the slots of a cell on its top. */
  place(cell: number, x: number, y: number, z: number): void {
    const m = new THREE.Matrix4();
    for (let k = 0; k < SLOTS; k++) {
      this.mesh.setMatrixAt(cell * SLOTS + k, m.makeTranslation(x, y + 0.003 + k * 0.0005, z));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  hide(cell: number): void {
    for (let k = 0; k < SLOTS; k++) this.set(cell * SLOTS + k, null, 0, 0, 0, 0);
  }

  /** The frame of a full cell: colour and strength (null hides it). */
  frame(cell: number, colour: THREE.Color | null, strength = 1): void {
    this.set(cell * SLOTS + FRAME, colour, colour ? strength : 0, 0, 0, 0);
  }

  /** The glow slot of a cell. `style` 1 is a rim glow, 2 a flat fill. */
  glow(cell: number, colour: THREE.Color | null, strength: number, style: 1 | 2 = 1): void {
    this.set(cell * SLOTS + GLOW, colour, colour ? strength : 0, style, 0, 0);
  }

  /** The owner's mark: colour, symbol index, and how full the cell is (0 or 1). */
  emblem(
    cell: number,
    colour: THREE.Color | null,
    symbol: number,
    full: number,
    strength = 1,
  ): void {
    this.set(cell * SLOTS + EMBLEM, colour, colour ? strength : 0, 3, symbol, full);
  }

  /** The sigil of a waiting spell (null hides it). */
  sigil(cell: number, colour: THREE.Color | null, strength = 1): void {
    this.set(cell * SLOTS + SIGIL, colour, colour ? strength : 0, 4, 0, 0);
  }

  private set(
    slot: number,
    colour: THREE.Color | null,
    a: number,
    style: number,
    symbol: number,
    param: number,
  ): void {
    const arr = this.mark.array as Float32Array;
    const o = slot * 4;
    arr[o] = colour?.r ?? 0;
    arr[o + 1] = colour?.g ?? 0;
    arr[o + 2] = colour?.b ?? 0;
    arr[o + 3] = a;
    const st = this.style.array as Float32Array;
    st[slot * 3] = style;
    st[slot * 3 + 1] = symbol;
    st[slot * 3 + 2] = param;
  }

  commit(): void {
    this.mark.needsUpdate = true;
    this.style.needsUpdate = true;
  }

  get size(): number {
    return this.cells;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
