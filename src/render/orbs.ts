/**
 * The orbs: pawns drawn as glowing spheres of energy. They are self-lit (the
 * sun and shadows do not touch them), brighter than anything in the world, and
 * the bloom pass turns their excess brightness into a halo of their colour.
 *
 * Per instance: the matrix, the colour (`instanceColor`) and `aGlow`, the
 * brightness (1 at rest; higher on an unstable cell or in flight, lower for a
 * fading trail or a frozen player). Colours are normalised to their brightest
 * channel in the shader, so every player's orbs glow equally.
 */

import * as THREE from 'three';

export const orbUniforms = {
  uTime: { value: 0 },
};

export function orbMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: orbUniforms,
    vertexShader: /* glsl */ `
attribute float aGlow;
varying vec3 vNormalV;
varying vec3 vObjN;
varying vec3 vColour;
varying float vGlow;
varying float vSeed;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalV = normalize(mat3(viewMatrix) * mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vObjN = normal;
  #ifdef USE_INSTANCING_COLOR
  vColour = instanceColor;
  #else
  vColour = vec3(1.0);
  #endif
  vGlow = aGlow;
  vSeed = fract(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719)));
  gl_Position = projectionMatrix * viewMatrix * world;
}
`,
    fragmentShader: /* glsl */ `
uniform float uTime;
varying vec3 vNormalV;
varying vec3 vObjN;
varying vec3 vColour;
varying float vGlow;
varying float vSeed;
void main() {
  vec3 n = normalize(vNormalV);
  float facing = clamp(n.z, 0.0, 1.0);
  float hueMax = max(max(vColour.r, vColour.g), max(vColour.b, 1e-3));
  vec3 hue = vColour / hueMax;
  // Light hues (yellow, aqua) are damped so they glow as much as the dark ones and keep
  // their colour instead of washing out to white.
  float lum = dot(hue, vec3(0.2126, 0.7152, 0.0722));
  float damp = mix(1.0, 0.82, smoothstep(0.35, 0.85, lum));
  // Slow churning bands across the surface: energy, not a solid ball.
  float a = atan(vObjN.z, vObjN.x);
  float churn = sin(vObjN.y * 6.0 + a * 2.0 + uTime * 2.4 + vSeed * 6.283)
              * sin(vObjN.y * 3.0 - a * 3.0 - uTime * 1.7 + vSeed * 3.1);
  float body = 0.98 + 0.08 * churn;
  // Brighter towards the middle, saturated at the rim, a little darker underneath.
  float core = pow(facing, 2.5);
  float under = 0.82 + 0.18 * smoothstep(-0.7, 0.5, n.y);
  vec3 col = hue * (0.78 * body + 0.34 * core) * under;
  // A small hot spot of white, high on the side facing the light.
  float spot = pow(max(dot(n, normalize(vec3(-0.35, 0.6, 0.72))), 0.0), 26.0);
  col += vec3(0.42) * spot + vec3(0.12) * pow(facing, 8.0);
  gl_FragColor = vec4(col * vGlow * damp, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
  });
}

/** An instanced set of orbs with a brightness per instance. */
export class OrbSet {
  readonly mesh: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedBufferAttribute;
  readonly capacity: number;
  private n = 0;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    this.capacity = capacity;
    const g = geometry.clone();
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.glow.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aGlow', this.glow);
    this.mesh = new THREE.InstancedMesh(g, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 20;
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  }

  begin(): void {
    this.n = 0;
  }

  get count(): number {
    return this.n;
  }

  /** Adds one orb; returns false when the set is full. */
  add(m: THREE.Matrix4, colour: THREE.Color, glow: number): boolean {
    if (this.n >= this.capacity) return false;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, colour);
    (this.glow.array as Float32Array)[this.n] = glow;
    this.n++;
    return true;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.glow.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
