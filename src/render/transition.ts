/**
 * Scene changes of the title reel: the view is drowned by an effect, the next
 * island is put in place while nothing of the old one shows, and the effect
 * clears off the new one. Five looks, one after the other: an old television
 * changing channel, a digital glitch, a mosaic, the colour draining away as on
 * old film, and a whirlpool. Reduced motion uses the film fade only.
 *
 * With the HDR pipeline the effect is drawn by the output pass as it reads the
 * frame (`TRANSITION_PARS`), so it can bend and split the picture. The low
 * tier draws straight to the screen and has no frame to read: there a cover
 * quad (`TransitionCover`) fades the view to the same dark through static.
 */

import * as THREE from 'three';

export type TransitionLook = 'tv' | 'glitch' | 'mosaic' | 'film' | 'whirl';

export const TRANSITION_LOOKS: readonly TransitionLook[] = [
  'tv',
  'glitch',
  'mosaic',
  'film',
  'whirl',
];

/** The shader's number for each look (0 is no transition). */
const LOOK_ID: Readonly<Record<TransitionLook, number>> = {
  tv: 1,
  glitch: 2,
  mosaic: 3,
  film: 4,
  whirl: 5,
};

export function lookId(look: TransitionLook | null): number {
  return look ? LOOK_ID[look] : 0;
}

/**
 * The dark an old television goes to as it changes channel (linear). The other
 * looks sink into the pale of the sky instead, so the dark title and menu stay
 * readable over them.
 */
export const DARK = new THREE.Color(0.012, 0.016, 0.026);

/** What the view sinks into at the height of a change of `look` (linear). */
export function coverColour(look: TransitionLook, mist: THREE.Color): THREE.Color {
  return look === 'tv' ? DARK : mist;
}

/**
 * How much of the change has happened (0–1) after `t` of it (0–1): it rises to
 * 1 at the half, where the islands are swapped, and falls back to 0.
 */
export function coverage(t: number): number {
  const half = t < 0.5 ? t * 2 : (1 - t) * 2;
  const x = Math.min(1, Math.max(0, half));
  return x * x * (3 - 2 * x);
}

export const TRANSITION_UNIFORMS = {
  uFx: { value: 0 },
  uFxK: { value: 0 },
  uFxTime: { value: 0 },
  uFxRes: { value: new THREE.Vector2(1, 1) },
  uFxCover: { value: DARK.clone() },
};

/**
 * Reads the frame through the effect of a scene change. Needs `chainSample(uv)`
 * defined before it.
 */
export const TRANSITION_PARS = /* glsl */ `
uniform float uFx;
uniform float uFxK;
uniform float uFxTime;
uniform vec2 uFxRes;
uniform vec3 uFxCover;

float fxHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float fxLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 fxSplit(vec2 uv, vec2 off) {
  return vec3(
    chainSample(uv + off).r,
    chainSample(uv).g,
    chainSample(uv - off).b
  );
}

vec2 fxWhirl(vec2 d, float a, float zoom, float aspect) {
  vec2 e = mat2(cos(a), -sin(a), sin(a), cos(a)) * d * zoom;
  e.x /= aspect;
  return clamp(e + 0.5, 0.0, 1.0);
}

vec4 transitionSample() {
  if (uFx < 0.5) return chainSample(vUv);
  float k = uFxK;
  float t = uFxTime;
  vec2 uv = vUv;
  vec3 col;
  float cover = 0.0;
  if (uFx < 1.5) {
    // An old television changing channel: rows tear sideways, a band rolls up the
    // picture, the colours slip apart, snow comes through, and at the height of it the
    // picture folds into a bright line and goes dark.
    float row = floor(uv.y * uFxRes.y / 3.0);
    float roll = exp(-pow((fract(uv.y - t * 0.8) - 0.5) * 7.0, 2.0));
    float tear = (fxHash(vec2(row, floor(t * 24.0))) - 0.5) * 0.05 * k * k;
    float wobble = sin(uv.y * 38.0 + t * 21.0) * 0.004 * k;
    float fold = smoothstep(0.72, 0.97, k);
    float h = mix(1.0, 0.006, fold);
    vec2 c = vec2(uv.x + tear + wobble + roll * 0.025 * k, (uv.y - 0.5) / h + 0.5);
    float inside = 1.0 - smoothstep(h * 0.5, h * 0.5 + 1.5 / uFxRes.y, abs(uv.y - 0.5));
    col = fxSplit(clamp(c, 0.0, 1.0), vec2(0.004 + roll * 0.008, 0.0) * k);
    float scan = 0.82 + 0.18 * sin(vUv.y * uFxRes.y * 2.0944);
    col *= mix(1.0, scan, k);
    float snow = fxHash(floor(vUv * uFxRes / 2.0) + fract(t * 37.0) * 311.0);
    col = mix(col, vec3(snow * 0.55), k * k * 0.75);
    col += roll * k * 0.06;
    col *= inside;
    // The line glows as the picture folds into it, then dies away.
    col += vec3(0.75, 0.85, 1.0) * inside * fold * (1.0 - smoothstep(0.93, 1.0, k)) * 0.9;
    cover = smoothstep(0.96, 1.0, k);
  } else if (uFx < 2.5) {
    // A digital glitch: blocks of the picture jump aside in stutters, the channels
    // part, the colours lose depth, and noise takes over.
    float beat = floor(t * 14.0);
    vec2 block = floor(uv * vec2(7.0, 22.0));
    float r = fxHash(block + beat * 1.7);
    float on = step(1.0 - k * 0.85, r);
    uv.x += on * (fxHash(block.yx + beat) - 0.5) * 0.22 * k;
    float line = fxHash(vec2(floor(uv.y * uFxRes.y / 2.0), beat));
    uv.x += step(1.0 - k * 0.2, line) * 0.04 * k;
    float split = (0.004 + 0.02 * fxHash(vec2(beat, 3.1))) * k;
    col = fxSplit(fract(uv), vec2(split, split * 0.3));
    float levels = mix(48.0, 3.0, k * k);
    col = floor(col * levels + 0.5) / levels;
    col = mix(col, vec3(1.0) - col, on * step(0.9, r) * k);
    float noise = fxHash(floor(vUv * uFxRes / 3.0) + beat * 13.0);
    col = mix(col, uFxCover * (0.86 + 0.28 * noise), smoothstep(0.7, 1.0, k));
    cover = smoothstep(0.97, 1.0, k);
  } else if (uFx < 3.5) {
    // A mosaic: the picture breaks into ever larger square tiles of fewer colours.
    float size = mix(1.0, uFxRes.y / 5.0, k * k * k);
    vec2 cell = uFxRes / max(size, 1.0);
    vec2 q = (floor(uv * cell) + 0.5) / cell;
    col = chainSample(q).rgb;
    float levels = mix(40.0, 4.0, k);
    col = floor(col * levels + 0.5) / levels;
    // A thin seam between the tiles.
    vec2 f = fract(uv * cell);
    float seam = step(0.5, size) * (1.0 - step(1.0 / max(size, 1.0), min(f.x, f.y)));
    col *= 1.0 - seam * 0.25 * k;
    col = mix(col, uFxCover, smoothstep(0.75, 1.0, k));
    cover = smoothstep(0.97, 1.0, k);
  } else if (uFx < 4.5) {
    // Old film: the colour drains away, grain and a dark edge come in, and the view
    // sinks into the dark. Nothing moves, so it serves for reduced motion too.
    col = chainSample(uv).rgb;
    float grey = fxLuma(col);
    col = mix(col, vec3(grey) * vec3(1.04, 1.0, 0.92), smoothstep(0.0, 0.6, k));
    float grain = fxHash(floor(vUv * uFxRes / 2.0) + floor(t * 18.0) * 7.0) - 0.5;
    col += grain * 0.07 * k;
    float d = length((vUv - 0.5) * vec2(1.0, uFxRes.y / uFxRes.x) * 1.6);
    col *= 1.0 - smoothstep(0.2, 1.0, d) * k * 0.8;
    col = mix(col, uFxCover, smoothstep(0.55, 1.0, k));
    cover = smoothstep(0.97, 1.0, k);
  } else {
    // A whirlpool: the view twists round its middle and draws in, the colours trail
    // apart along the turn, and the dark closes over it.
    float aspect = uFxRes.x / uFxRes.y;
    vec2 d = uv - 0.5;
    d.x *= aspect;
    float r = length(d);
    float turn = k * k * 5.0 * (1.0 - smoothstep(0.0, 0.85, r));
    float zoom = mix(1.0, 0.55, k * k);
    col = vec3(
      chainSample(fxWhirl(d, turn * (1.0 - 0.035 * k), zoom, aspect)).r,
      chainSample(fxWhirl(d, turn, zoom, aspect)).g,
      chainSample(fxWhirl(d, turn * (1.0 + 0.035 * k), zoom, aspect)).b
    );
    col *= 1.0 - smoothstep(0.1, 0.8, r) * k * 0.7;
    col = mix(col, uFxCover, smoothstep(0.7, 1.0, k));
    cover = smoothstep(0.97, 1.0, k);
  }
  return vec4(mix(col, uFxCover, cover), 1.0);
}
`;

/**
 * The scene change on the low tier: a screen-filling quad drawn last that
 * fades the view to the dark through a little static.
 */
export class TransitionCover {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uK: { value: 0 },
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uCover: { value: DARK.clone().convertLinearToSRGB() },
        uStatic: { value: 1 },
      },
      vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform float uK;
uniform float uTime;
uniform vec2 uRes;
uniform vec3 uCover;
uniform float uStatic;
varying vec2 vUv;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  float n = hash(floor(vUv * uRes / 2.0) + fract(uTime * 37.0) * 311.0);
  float scan = 0.5 + 0.5 * sin(vUv.y * uRes.y * 2.0944);
  vec3 c = uCover + vec3(n * 0.35 * uStatic * (1.0 - uK * uK));
  float a = clamp(uK * 1.15 - scan * 0.08 * uStatic * (1.0 - uK), 0.0, 1.0);
  gl_FragColor = vec4(c, a);
}
`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10_002;
    this.mesh.visible = false;
  }

  /**
   * Shows the cover at `k` (0 hides it) in `colour` (linear); `still`: no
   * static (film fade, reduced motion).
   */
  set(
    k: number,
    time: number,
    width: number,
    height: number,
    colour: THREE.Color,
    still: boolean,
  ): void {
    const u = this.material.uniforms as Record<string, THREE.IUniform>;
    this.mesh.visible = k > 0.001;
    ((u.uCover as THREE.IUniform).value as THREE.Color).copy(colour).convertLinearToSRGB();
    (u.uK as THREE.IUniform).value = k;
    (u.uTime as THREE.IUniform).value = time;
    ((u.uRes as THREE.IUniform).value as THREE.Vector2).set(width, height);
    (u.uStatic as THREE.IUniform).value = still ? 0 : 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
