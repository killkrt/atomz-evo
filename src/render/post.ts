/**
 * The HDR pipeline: the scene is drawn into a half-float target, the orbs (the
 * only things brighter than 1) bloom, and a hue-keeping tone curve brings the
 * result back to the screen. Without bloom (low tier) the scene is drawn
 * straight to the screen with the same tone curve. A soft vignette
 * (`vignette.ts`) frames the island on every tier.
 *
 * The world never exceeds 1 (its materials are lit softly and clamped), so the
 * bloom threshold picks out the orbs and their effects and nothing else. The
 * threshold is taken on the brightest channel, not on luminance: a saturated
 * red or blue orb has a low luminance but must glow as much as a yellow one.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Aura } from './aura.ts';
import {
  coverColour,
  lookId,
  TRANSITION_PARS,
  TRANSITION_UNIFORMS,
  TransitionCover,
  type TransitionLook,
} from './transition.ts';
import { Vignette } from './vignette.ts';

/** Values above this (on the brightest channel) bloom. */
export const BLOOM_THRESHOLD = 1.0;

/**
 * Tone curve: anything at or below 1 is untouched; above 1 the colour keeps its
 * hue and runs towards white the brighter it is, so a glowing red orb stays red
 * with a hot core instead of clipping to orange or pink.
 */
const CUSTOM_TONE = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  float m = max( max( color.r, color.g ), color.b );
  if ( m <= 1.0 ) return color;
  vec3 hue = color / m;
  float hot = clamp( ( m - 1.0 ) / 3.0, 0.0, 1.0 );
  return mix( hue, vec3( 1.0 ), hot * 0.25 );
}`;

let toneInstalled = false;

/** Installs the tone curve in three's shader chunks (once). */
export function installToneCurve(): void {
  if (toneInstalled) return;
  toneInstalled = true;
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    CUSTOM_TONE,
  );
}

const MAX_CHANNEL_HIGH_PASS = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 defaultColor;
uniform float defaultOpacity;
uniform float luminosityThreshold;
uniform float smoothWidth;
varying vec2 vUv;
void main() {
  vec4 texel = texture2D( tDiffuse, vUv );
  float m = max( max( texel.r, texel.g ), texel.b );
  // Only the light above the threshold spreads: a hot core glows, the rest of an orb
  // does not, so a board full of orbs is not washed in their colour.
  float excess = max( m - luminosityThreshold, 0.0 ) * smoothstep( 0.0, smoothWidth, m - luminosityThreshold );
  gl_FragColor = vec4( texel.rgb * ( excess / max( m, 1e-3 ) ), 1.0 );
}`;

/**
 * The look of a long chain reaction, drawn by the output pass itself (HDR
 * tiers only, no extra pass): each wave sends a ring of refraction in the
 * chain's colour out from where it burst, and the chain's colour creeps in
 * from the edges as the chain charges (a colour split was tried and read as a
 * misprint). While nothing is
 * charged the pass reads its input as before.
 */
const CHAIN_UNIFORMS = {
  uChain: { value: 0 },
  uHeat: { value: 0 },
  uPulse: { value: 0 },
  uAge: { value: 1 },
  uCentre: { value: new THREE.Vector2(0.5, 0.5) },
  uTint: { value: new THREE.Color(1, 1, 1) },
  uAspect: { value: 1 },
  uRipple: { value: 1 },
};

const CHAIN_PARS = /* glsl */ `
uniform float uChain;
uniform float uHeat;
uniform float uPulse;
uniform float uAge;
uniform vec2 uCentre;
uniform vec3 uTint;
uniform float uAspect;
uniform float uRipple;
vec4 chainSample(vec2 uv) {
  if (uChain < 0.5) return texture2D(tDiffuse, uv);
  vec2 d = uv - uCentre;
  d.x *= uAspect;
  float r = length(d);
  vec2 dir = r > 1e-4 ? d / r : vec2(0.0);
  // The ring of the last wave: it widens and fades as it travels out.
  float radius = 0.03 + uAge * 0.42;
  float width = 0.035 + uAge * 0.05;
  float fade = (1.0 - uAge) * (1.0 - uAge);
  float band = exp(-pow((r - radius) / width, 2.0)) * uPulse * uRipple;
  float ring = band * fade;
  // A gentle bend: more would show the sky through it as a pale bubble.
  vec2 offs = dir * ring * 0.012;
  offs.x /= uAspect;
  vec3 col = texture2D(tDiffuse, uv - offs).rgb;
  // The chain's colour glows in from the edges, and the ring carries it.
  vec2 e = uv - 0.5;
  float edge = smoothstep(0.3, 1.0, length(e) * 1.414);
  col += uTint * (edge * uHeat * 0.4 + band * (1.0 - uAge) * 0.45);
  return vec4(col, 1.0);
}
`;

/** What the output pass shows of a long chain: see `CHAIN_PARS`. */
export interface ChainLook {
  /** How charged the chain is, 0–1. */
  readonly heat: number;
  /** Strength of the last wave's ring, 0–1, and how far it has gone (0–1). */
  readonly pulse: number;
  readonly age: number;
  /** Where the last wave burst, in view coordinates (0–1, origin bottom left). */
  readonly centre: { readonly x: number; readonly y: number };
  /** The chain's colour (linear). */
  readonly tint: THREE.Color;
  /** Reduced motion: no ring, only the colour from the edges. */
  readonly calm: boolean;
}

export interface BloomSettings {
  readonly enabled: boolean;
  readonly strength: number;
  readonly radius: number;
}

export class PostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly vignette = new Vignette();
  /** The aura of a spell being aimed, drawn over the vignette. */
  readonly aura = new Aura();
  /** The scene change of the title reel on the low tier (the HDR tiers draw it in the output pass). */
  private readonly cover = new TransitionCover();
  private readonly output = new OutputPass();
  private enabled = true;
  /** The pale of the sky that most scene changes sink into (linear). */
  private readonly mist = new THREE.Color(0.6, 0.68, 0.64);
  private strength = 0.9;
  private glow = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    installToneCurve();
    this.renderer = renderer;
    // Drawn last in the scene, so it darkens the corners on every tier.
    scene.add(this.vignette.mesh, this.aura.mesh, this.cover.mesh);
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = 1;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    this.composer = new EffectComposer(renderer, target);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.9, 0.55, BLOOM_THRESHOLD);
    (this.bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth = { value: 0.25 };
    this.bloom.materialHighPassFilter.fragmentShader = MAX_CHANNEL_HIGH_PASS;
    this.bloom.materialHighPassFilter.needsUpdate = true;
    // A tight halo: most weight on the smallest blurs, so the glow hugs the orbs instead of
    // washing the ground around them in their colour.
    (this.bloom.compositeMaterial.uniforms.bloomFactors as THREE.IUniform).value = [
      1.0, 0.6, 0.22, 0.06, 0.0,
    ];
    this.composer.addPass(this.bloom);
    // The output pass draws the look of a long chain as it reads the frame.
    // So does the scene change of the title reel.
    Object.assign(
      this.output.uniforms,
      THREE.UniformsUtils.clone(CHAIN_UNIFORMS),
      THREE.UniformsUtils.clone(TRANSITION_UNIFORMS),
    );
    const shader = this.output.material.fragmentShader;
    this.output.material.fragmentShader = shader
      .replace('varying vec2 vUv;', `varying vec2 vUv;\n${CHAIN_PARS}\n${TRANSITION_PARS}`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = transitionSample();');
    if (this.output.material.fragmentShader === shader) throw new Error('output shader changed');
    this.composer.addPass(this.output);
  }

  set camera(camera: THREE.Camera) {
    this.renderPass.camera = camera;
  }

  configure(settings: BloomSettings): void {
    this.enabled = settings.enabled;
    this.vignette.configure(settings.enabled);
    this.aura.configure(settings.enabled);
    this.strength = settings.strength;
    this.bloom.strength = settings.strength * this.glow;
    this.bloom.radius = settings.radius;
  }

  /** The tension of the board (0–1), for the vignette. */
  setTension(t: number): void {
    this.vignette.setTension(t);
  }

  /** Multiplies the bloom of the tier (1 = as configured): a long chain reaction glows more. */
  setGlow(glow: number): void {
    if (glow === this.glow) return;
    this.glow = glow;
    this.bloom.strength = this.strength * glow;
  }

  /** The look of a long chain reaction (nothing is drawn while it is not charged). */
  setChain(look: ChainLook): void {
    const u = this.output.uniforms as Record<string, THREE.IUniform>;
    const active = look.heat > 0.001 || (look.pulse > 0.001 && look.age < 1);
    (u.uChain as THREE.IUniform).value = active ? 1 : 0;
    if (!active) return;
    (u.uHeat as THREE.IUniform).value = look.heat;
    (u.uPulse as THREE.IUniform).value = look.pulse;
    (u.uAge as THREE.IUniform).value = Math.min(1, look.age);
    ((u.uCentre as THREE.IUniform).value as THREE.Vector2).set(look.centre.x, look.centre.y);
    ((u.uTint as THREE.IUniform).value as THREE.Color).copy(look.tint);
    const size = this.renderer.getDrawingBufferSize(TMP_SIZE);
    (u.uAspect as THREE.IUniform).value = size.x / Math.max(1, size.y);
    (u.uRipple as THREE.IUniform).value = look.calm ? 0 : 1;
  }

  /**
   * A scene change of the title reel: `look` at `k` (0–1, 1 hides the view
   * entirely); null or 0 draws nothing. `time` drives its noise, in seconds.
   */
  setTransition(look: TransitionLook | null, k: number, time: number): void {
    const u = this.output.uniforms as Record<string, THREE.IUniform>;
    const on = look !== null && k > 0.001;
    (u.uFx as THREE.IUniform).value = on && this.enabled ? lookId(look) : 0;
    const size = this.renderer.getDrawingBufferSize(TMP_SIZE);
    const colour = coverColour(look ?? 'film', this.mist);
    this.cover.set(on && !this.enabled ? k : 0, time, size.x, size.y, colour, look === 'film');
    if (!on) return;
    ((u.uFxCover as THREE.IUniform).value as THREE.Color).copy(colour);
    (u.uFxK as THREE.IUniform).value = k;
    (u.uFxTime as THREE.IUniform).value = time;
    ((u.uFxRes as THREE.IUniform).value as THREE.Vector2).set(size.x, size.y);
  }

  /** The colour of the sky's haze, that scene changes sink into. */
  setMist(colour: THREE.Color): void {
    this.mist.copy(colour);
  }

  /** Size in CSS pixels; the composer applies the renderer's pixel ratio. */
  setSize(width: number, height: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.enabled) this.composer.render();
    else this.renderer.render(scene, camera);
  }

  dispose(): void {
    this.bloom.dispose();
    this.output.dispose();
    this.vignette.dispose();
    this.aura.dispose();
    this.cover.dispose();
    this.composer.dispose();
  }
}

const TMP_SIZE = new THREE.Vector2();
