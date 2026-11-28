/**
 * The aura of a spell being aimed: wisps of the spell's hue drifting in from
 * the edges of the view, Remove's rising, Convert's turning round, Pulverize's
 * flickering up like embers. A screen-filling quad drawn after the vignette and
 * blended over the frame, so it works the same with the HDR pipeline and
 * without it (low tier). It only ever mixes towards the hue, never adds light:
 * the frame stays below the bloom threshold and the orbs are still the only
 * glowing things.
 */

import * as THREE from 'three';

export class Aura {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uStrength: { value: 0 },
        uKind: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uEncode: { value: 1 },
      },
      vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform float uStrength;
uniform float uKind;
uniform float uTime;
uniform float uAspect;
uniform vec3 uTint;
uniform float uEncode;
varying vec2 vUv;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 c = vUv * 2.0 - 1.0;
  // 0 in the middle, 1 at the edges of the view.
  float edge = smoothstep(0.55, 1.12, length(c * vec2(0.92, 1.0)) * 0.86 + 0.14 * max(abs(c.x), abs(c.y)));
  vec2 p = vec2(c.x * uAspect, c.y) * 2.4;
  float t = uTime;
  vec2 flow;
  if (uKind < 0.5) flow = vec2(0.0, -t * 0.22);
  else if (uKind < 1.5) {
    // Turning round the middle of the view.
    float r = t * 0.12;
    p = mat2(cos(r), sin(r), -sin(r), cos(r)) * p;
    flow = vec2(0.0);
  } else flow = vec2(sin(t * 0.7) * 0.1, -t * 0.4);
  float wisps = noise(p + flow) * 0.65 + noise(p * 2.3 + flow * 1.7 + 3.1) * 0.35;
  wisps = smoothstep(0.35, 0.85, wisps);
  float a = uStrength * edge * (0.18 + 0.34 * wisps);
  gl_FragColor = vec4(pow(uTint, vec3(uEncode)), clamp(a, 0.0, 0.5));
}
`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10_001;
    this.mesh.visible = false;
  }

  /** `linear`: drawn into the HDR pipeline (true) or straight to the screen (false). */
  configure(linear: boolean): void {
    (this.material.uniforms.uEncode as THREE.IUniform).value = linear ? 1 : 1 / 2.2;
  }

  /**
   * Shows the aura at `strength` (0 hides it), in the spell's hue (linear) and
   * with its pattern (`AIM_PATTERN`), at `time` seconds of its clock.
   */
  set(strength: number, tint: THREE.Color, kind: number, time: number, aspect: number): void {
    this.mesh.visible = strength > 0.001;
    if (!this.mesh.visible) return;
    const u = this.material.uniforms as Record<string, THREE.IUniform>;
    (u.uStrength as THREE.IUniform).value = strength;
    ((u.uTint as THREE.IUniform).value as THREE.Color).copy(tint);
    (u.uKind as THREE.IUniform).value = kind;
    (u.uTime as THREE.IUniform).value = time;
    (u.uAspect as THREE.IUniform).value = aspect;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
