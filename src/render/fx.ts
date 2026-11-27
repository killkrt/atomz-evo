/**
 * Short-lived effects: sparks, flashes, shockwave rings, dust and swirls. Each
 * layer is one instanced quad, so any number of effects costs one draw call.
 * Particles live on the CPU (position, velocity, life) and are written to the
 * instances every frame; their clock is the animation clock, so they freeze
 * with it for still frames.
 *
 * Kinds of particle:
 * - glow: a soft round light, added to what is behind it (energy; may exceed
 *   1 and bloom, as the orbs do);
 * - ring: a thin ring lying on the ground (shockwaves), added;
 * - dust: a soft puff, blended normally (crumbling stone);
 * - spark: a small hard dot of light, added.
 */

import * as THREE from 'three';

export type FxKind = 'glow' | 'ring' | 'dust' | 'spark';
const KIND_ID: Readonly<Record<FxKind, number>> = { glow: 0, ring: 1, dust: 2, spark: 3 };

export interface FxSpec {
  kind: FxKind;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Downward acceleration, units per second². */
  gravity?: number;
  /** Velocity kept per second (1 = no drag). */
  drag?: number;
  /** Size (diameter) at birth and at death. */
  size: number;
  sizeEnd?: number;
  colour: THREE.Color;
  /** Brightness multiplier of the colour (above 1 blooms, for energy only). */
  intensity?: number;
  alpha?: number;
  alphaEnd?: number;
  /** Seconds. */
  life: number;
  /** Seconds before it appears. */
  delay?: number;
  /** Orbit around (x, z): radius at birth and death, turns per second. */
  orbit?: { r0: number; r1: number; spin: number; angle: number; y1: number };
}

interface Particle extends Required<Omit<FxSpec, 'orbit' | 'kind'>> {
  kind: number;
  age: number;
  orbit: FxSpec['orbit'] | null;
}

export class FxLayer {
  readonly mesh: THREE.InstancedMesh;
  private readonly colour: THREE.InstancedBufferAttribute;
  private readonly kind: THREE.InstancedBufferAttribute;
  private readonly particles: Particle[] = [];
  /** One-frame particles (trails), drawn once by `draw` and dropped. */
  private readonly stamps: FxSpec[] = [];
  private readonly capacity: number;

  constructor(capacity: number, ground: boolean) {
    this.capacity = capacity;
    const g = new THREE.PlaneGeometry(1, 1);
    if (ground) g.rotateX(-Math.PI / 2);
    this.colour = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.colour.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aColour', this.colour);
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.kind.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aKind', this.kind);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Premultiplied: additive kinds write no alpha, dust writes its coverage.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      defines: ground ? { GROUND: '' } : {},
      vertexShader: /* glsl */ `
attribute vec4 aColour;
attribute float aKind;
varying vec2 vUv;
varying vec4 vColour;
varying float vKind;
void main() {
  vUv = position.xy * 2.0;
  vColour = aColour;
  vKind = aKind;
  #ifdef GROUND
  vUv = position.xz * 2.0;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  #else
  // Billboard: the quad faces the camera, sized by the instance's scale.
  vec4 centre = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float size = length(instanceMatrix[0].xyz);
  centre.xy += position.xy * size;
  // Pulled towards the camera a little so it is not cut by the ground it sits on.
  centre.z += size * 0.5;
  gl_Position = projectionMatrix * centre;
  #endif
}
`,
      fragmentShader: /* glsl */ `
varying vec2 vUv;
varying vec4 vColour;
varying float vKind;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a;
  bool additive = true;
  if (vKind < 0.5) {
    a = pow(1.0 - r, 2.2);
  } else if (vKind < 1.5) {
    float w = fwidth(r) * 1.5 + 0.05;
    a = 1.0 - smoothstep(0.0, w, abs(r - 0.85));
  } else if (vKind < 2.5) {
    a = smoothstep(1.0, 0.25, r) * 0.9;
    additive = false;
  } else {
    a = 1.0 - smoothstep(0.35, 1.0, r);
  }
  a *= vColour.a;
  vec3 rgb = vColour.rgb * a;
  gl_FragColor = vec4(rgb, additive ? 0.0 : a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
    });
    this.mesh = new THREE.InstancedMesh(g, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = ground ? 6 : 30;
  }

  get active(): number {
    return this.particles.length;
  }

  spawn(spec: FxSpec): void {
    if (this.particles.length >= this.capacity) return;
    this.particles.push({
      kind: KIND_ID[spec.kind],
      x: spec.x,
      y: spec.y,
      z: spec.z,
      vx: spec.vx ?? 0,
      vy: spec.vy ?? 0,
      vz: spec.vz ?? 0,
      gravity: spec.gravity ?? 0,
      drag: spec.drag ?? 1,
      size: spec.size,
      sizeEnd: spec.sizeEnd ?? spec.size,
      colour: spec.colour.clone(),
      intensity: spec.intensity ?? 1,
      alpha: spec.alpha ?? 1,
      alphaEnd: spec.alphaEnd ?? 0,
      life: Math.max(0.01, spec.life),
      delay: spec.delay ?? 0,
      age: 0,
      orbit: spec.orbit ?? null,
    });
  }

  /** Adds a particle for the next frame only (a trail behind something moving). */
  stamp(spec: FxSpec): void {
    this.stamps.push(spec);
  }

  clear(): void {
    this.particles.length = 0;
    this.stamps.length = 0;
    this.mesh.count = 0;
  }

  /** Advances every particle by `dt` seconds of animation time. */
  update(dt: number): void {
    let w = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i] as Particle;
      if (p.delay > 0) {
        p.delay -= dt;
        this.particles[w++] = p;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) continue;
      this.particles[w++] = p;
      if (!p.orbit) {
        const k = p.drag ** dt;
        p.vx *= k;
        p.vy *= k;
        p.vz *= k;
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
    }
    this.particles.length = w;
  }

  /** Writes the particles (and this frame's stamps) to the instances. */
  draw(): void {
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const col = this.colour.array as Float32Array;
    const kinds = this.kind.array as Float32Array;
    let n = 0;
    const put = (
      kind: number,
      size: number,
      colour: THREE.Color,
      intensity: number,
      alpha: number,
    ) => {
      s.set(size, size, size);
      m.compose(pos, q, s);
      this.mesh.setMatrixAt(n, m);
      col[n * 4] = colour.r * intensity;
      col[n * 4 + 1] = colour.g * intensity;
      col[n * 4 + 2] = colour.b * intensity;
      col[n * 4 + 3] = alpha;
      kinds[n] = kind;
      n++;
    };
    for (const p of this.particles) {
      if (p.delay > 0 || n >= this.capacity) continue;
      const t = p.age / p.life;
      if (p.orbit) {
        const o = p.orbit;
        const r = o.r0 + (o.r1 - o.r0) * t;
        const a = o.angle + o.spin * Math.PI * 2 * p.age;
        pos.set(p.x + Math.cos(a) * r, p.y + (o.y1 - p.y) * t, p.z + Math.sin(a) * r);
      } else pos.set(p.x, p.y, p.z);
      put(
        p.kind,
        p.size + (p.sizeEnd - p.size) * t,
        p.colour,
        p.intensity,
        p.alpha + (p.alphaEnd - p.alpha) * t,
      );
    }
    for (const st of this.stamps) {
      if (n >= this.capacity) break;
      pos.set(st.x, st.y, st.z);
      put(KIND_ID[st.kind], st.size, st.colour, st.intensity ?? 1, st.alpha ?? 1);
    }
    this.stamps.length = 0;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colour.needsUpdate = true;
    this.kind.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
