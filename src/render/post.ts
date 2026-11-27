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
  private enabled = true;
  private strength = 0.9;
  private glow = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    installToneCurve();
    this.renderer = renderer;
    // Drawn last in the scene, so it darkens the corners on every tier.
    scene.add(this.vignette.mesh);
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
    this.composer.addPass(new OutputPass());
  }

  set camera(camera: THREE.Camera) {
    this.renderPass.camera = camera;
  }

  configure(settings: BloomSettings): void {
    this.enabled = settings.enabled;
    this.vignette.configure(settings.enabled);
    this.strength = settings.strength;
    this.bloom.strength = settings.strength * this.glow;
    this.bloom.radius = settings.radius;
  }

  /** Multiplies the bloom of the tier (1 = as configured): a long chain reaction glows more. */
  setGlow(glow: number): void {
    if (glow === this.glow) return;
    this.glow = glow;
    this.bloom.strength = this.strength * glow;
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
    this.vignette.dispose();
    this.composer.dispose();
  }
}
