/**
 * Marks painted on the cell tops, all in one draw call: the frame of a full
 * cell in its owner's colour, and a soft glow for hover, the pressed cell,
 * cells a spell can be aimed at and a refused tap. Two slots per cell: a frame
 * and a glow.
 */

import * as THREE from 'three';

export class CellOverlay {
  readonly mesh: THREE.InstancedMesh;
  private readonly mark: THREE.InstancedBufferAttribute;
  private readonly style: THREE.InstancedBufferAttribute;
  private readonly cells: number;

  constructor(cells: number) {
    this.cells = cells;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const count = Math.max(1, cells * 2);
    // Per slot: colour and strength, and a style (0 = frame, 1 = glow, 2 = fill).
    this.mark = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.mark.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aMark', this.mark);
    this.style = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.style.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aStyle', this.style);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
attribute vec4 aMark;
attribute float aStyle;
varying vec2 vUv;
varying vec4 vColour;
varying float vStyle;
void main() {
  vUv = position.xz;
  vColour = aMark;
  vStyle = aStyle;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`,
      fragmentShader: /* glsl */ `
varying vec2 vUv;
varying vec4 vColour;
varying float vStyle;
void main() {
  if (vColour.a <= 0.001) discard;
  // Distance to the edge of a rounded square of half-size 0.45.
  vec2 q = abs(vUv) - vec2(0.45 - 0.08);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.08;
  float aa = fwidth(d) * 1.2;
  float alpha;
  if (vStyle < 0.5) {
    // A crisp frame just inside the edge.
    alpha = smoothstep(-0.055 - aa, -0.055, d) * (1.0 - smoothstep(-aa, 0.0, d));
  } else if (vStyle < 1.5) {
    // A glow that is strongest at the rim.
    float inside = 1.0 - smoothstep(-aa, 0.0, d);
    alpha = inside * (0.28 + 0.72 * smoothstep(-0.2, -0.01, d));
  } else {
    alpha = (1.0 - smoothstep(-aa, 0.0, d)) * 0.85;
  }
  gl_FragColor = vec4(vColour.rgb, alpha * vColour.a);
  #include <colorspace_fragment>
}
`,
    });
    this.mesh = new THREE.InstancedMesh(g, material, count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, zero);
  }

  /** Puts the two slots of a cell on its top. */
  place(cell: number, x: number, y: number, z: number): void {
    const m = new THREE.Matrix4().makeTranslation(x, y + 0.004, z);
    this.mesh.setMatrixAt(cell * 2, m);
    this.mesh.setMatrixAt(cell * 2 + 1, new THREE.Matrix4().makeTranslation(x, y + 0.005, z));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  hide(cell: number): void {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.mesh.setMatrixAt(cell * 2, zero);
    this.mesh.setMatrixAt(cell * 2 + 1, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** The frame slot of a cell: colour and strength (0 hides it). */
  frame(cell: number, colour: THREE.Color | null, strength = 1): void {
    this.set(cell * 2, colour, colour ? strength : 0, 0);
  }

  /** The glow slot of a cell. `style` 1 is a rim glow, 2 a flat fill. */
  glow(cell: number, colour: THREE.Color | null, strength: number, style: 1 | 2 = 1): void {
    this.set(cell * 2 + 1, colour, colour ? strength : 0, style);
  }

  private set(slot: number, colour: THREE.Color | null, a: number, style: number): void {
    const arr = this.mark.array as Float32Array;
    const o = slot * 4;
    arr[o] = colour?.r ?? 0;
    arr[o + 1] = colour?.g ?? 0;
    arr[o + 2] = colour?.b ?? 0;
    arr[o + 3] = a;
    (this.style.array as Float32Array)[slot] = style;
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
