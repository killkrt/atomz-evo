/**
 * Materials of the world. They share a clock (for ambient motion) and the
 * haze: things far from the island, or deep below it, fade into the sky.
 */

import * as THREE from 'three';

/** Uniforms shared by every world material. */
export const worldUniforms = {
  uTime: { value: 0 },
  uHazeColor: { value: new THREE.Color('#b9cfc4') },
  /** Island centre; haze is measured from it. */
  uHazeCentre: { value: new THREE.Vector3() },
  /** Horizontal distance from the centre where haze starts and where it is full. */
  uHazeRadius: { value: new THREE.Vector2(8, 30) },
  /** Depth below the centre where haze starts and where it is full. */
  uHazeDepth: { value: new THREE.Vector2(1.5, 7) },
  /** Most haze anything gets (1 = vanishes into the sky). */
  uHazeMax: { value: 0.92 },
  /**
   * What sunlight blocked by something else is multiplied by: a cool, deeper
   * shade, so cast shadows read like the painted ones of the style reference
   * instead of a faint grey (see `shadowTint`).
   */
  uShadowTint: { value: new THREE.Color(1, 1, 1) },
  /**
   * The colour grade of the world (see `GRADE_PARS`): x is the saturation (1 =
   * as painted; lower while a spell is aimed, higher in a long chain reaction),
   * y how far cells marked in `uGradeMask` keep their own colour (0–1).
   */
  uGrade: { value: new THREE.Vector2(1, 0) },
  /** One texel per grid square of the island: 1 on cells that keep their colour. */
  uGradeMask: { value: emptyMask() },
  /** The grid of the mask: world x and z of square (0, 0), then width and depth. */
  uGradeGrid: { value: new THREE.Vector4(0, 0, 1, 1) },
  /**
   * The magic of a spell being aimed (see `GRADE_PARS`): x its strength (0–1),
   * y the spell's pattern (0 Remove, 1 Convert, 2 Pulverize), z its clock in
   * seconds, w the strength of the preview on the square under the pointer.
   */
  uAim: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** The square previewed (grid x and z, or -1), and the heights the pattern spans. */
  uAimCell: { value: new THREE.Vector4(-1, -1, -1e4, 1e4) },
  /** The spell's hue (linear). */
  uAimTint: { value: new THREE.Color(1, 1, 1) },
  /**
   * The tension of the board (0–1): how many cells are one pawn from bursting.
   * Warm colours grow a little richer and cool ones a little quieter with it.
   */
  uTension: { value: 0 },
};

/** The pattern of each spell's magic, as `uAim.y` takes it. */
export const AIM_PATTERN = { remove: 0, convert: 1, pulverize: 2, skip: 0 } as const;

function emptyMask(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  t.needsUpdate = true;
  return t;
}

/**
 * The grade every world shader ends with: saturation from `uGrade`, cells in
 * the mask spared from a drop in saturation, then the clamp that keeps the
 * world below the bloom threshold (only the orbs glow). At saturation 1 and no
 * spell aimed it is exactly the clamp alone.
 *
 * While a spell is aimed (`uAim.x` > 0) the muted world also takes on the
 * spell's hue, its own pattern drifts over the island (motes of light that wink
 * out for Remove, slow spiral arms for Convert, smouldering cracks for
 * Pulverize), and the square under the pointer previews the effect. Everything
 * stays under the clamp: the magic is a mood, never a glow.
 */
export const GRADE_PARS = /* glsl */ `
uniform vec2 uGrade;
uniform sampler2D uGradeMask;
uniform vec4 uGradeGrid;
uniform vec4 uAim;
uniform vec4 uAimCell;
uniform vec3 uAimTint;
uniform float uTension;
float aimHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
vec2 aimHash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
// Distance to the nearest edge between cells of a jittered grid: a web of cracks.
float aimCracks(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      float d = length(g + aimHash2(i + g) - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
// The spell's pattern over the island at w, 0–1.
float aimPattern(vec3 w, float kind, float t) {
  // The height shifts the pattern, so the cliffs carry it too without streaks.
  vec2 p = w.xz + vec2(w.y * 0.37, -w.y * 0.23);
  if (kind < 0.5) {
    // Remove: motes of light that wink in and out as they drift.
    vec2 q = p * 2.1 + vec2(t * 0.05, t * 0.11);
    vec2 o = aimHash2(floor(q));
    float d = length(fract(q) - (0.2 + 0.6 * o));
    float wink = pow(0.5 + 0.5 * sin(t * 1.4 + o.x * 6.283), 5.0);
    return smoothstep(0.17, 0.02, d) * wink;
  }
  if (kind < 1.5) {
    // Convert: slow spiral arms turning round the middle of the island.
    vec2 d = p - (uGradeGrid.xy + uGradeGrid.zw * 0.5 - 0.5);
    float v = sin(atan(d.y, d.x) * 3.0 - length(d) * 1.3 + t * 0.8);
    float n = 0.65 + 0.35 * sin(p.x * 1.7 + t * 0.6) * sin(p.y * 1.3 - t * 0.4);
    return smoothstep(0.5, 1.0, v) * n;
  }
  // Pulverize: a web of cracks that smoulders, cell by cell.
  vec2 q = p * 1.55;
  float edge = 1.0 - smoothstep(0.0, 0.07, aimCracks(q));
  return edge * (0.5 + 0.5 * sin(t * 1.2 + aimHash(floor(q)) * 6.283));
}
// The effect previewed on the square under the pointer; l is the point's place on it (-0.5 to 0.5).
vec3 aimPreview(vec3 c, vec2 l, float kind, float t, float k) {
  float r = length(l);
  float inside = 1.0 - smoothstep(0.36, 0.48, max(abs(l.x), abs(l.y)));
  if (kind < 0.5) {
    // Remove: rings of light rising out of the middle and thinning away.
    float ph = fract(t * 0.55);
    float ring = exp(-pow((r - 0.06 - ph * 0.42) / 0.045, 2.0)) * (1.0 - ph);
    return c + uAimTint * k * inside * (0.4 * ring + 0.14 * (1.0 - smoothstep(0.0, 0.3, r)));
  }
  if (kind < 1.5) {
    // Convert: a tight whirl turning in place.
    float v = sin(atan(l.y, l.x) * 2.0 + r * 15.0 - t * 2.6);
    return c + uAimTint * k * inside * 0.32 * smoothstep(0.2, 1.0, v) * (1.0 - smoothstep(0.25, 0.5, r));
  }
  // Pulverize: the ground darkens and splits along glowing cracks.
  float edge = 1.0 - smoothstep(0.0, 0.05, aimCracks(l * 3.4 + 7.0));
  float flicker = 0.8 + 0.2 * sin(t * 9.0 + r * 12.0);
  return mix(c, c * 0.5, k * inside * 0.6) + uAimTint * k * inside * 0.75 * edge * flicker;
}
vec3 worldGrade(vec3 c, vec3 w) {
  float s = uGrade.x;
  vec2 g = floor(w.xz + 0.5) - uGradeGrid.xy;
  // Faces on the border of a square (cliffs, steps) belong to no cell: they stay muted,
  // so a target's column never leaves streaks of colour down the cliffs.
  vec2 inner = w.xz - floor(w.xz + 0.5);
  bool square = max(abs(inner.x), abs(inner.y)) < 0.47 && g.x >= 0.0 && g.y >= 0.0 && g.x < uGradeGrid.z && g.y < uGradeGrid.w;
  float keep = 0.0;
  if (s < 1.0 && uGrade.y > 0.0 && square) {
    keep = texture2D(uGradeMask, (g + 0.5) / uGradeGrid.zw).r * uGrade.y;
    s = mix(s, 1.0, keep);
  }
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 col = mix(vec3(l), c, s);
  if (uTension > 0.001 && g.x >= -1.0 && g.y >= -1.0 && g.x <= uGradeGrid.z && g.y <= uGradeGrid.w
      && w.y > uAimCell.z) {
    // Tension, on the island only (the sky and the clouds keep their colour): the warm
    // colours (redder than green: cliffs, terracotta, stone) gain saturation, the cool ones
    // (grass, water) lose a little.
    float warm = smoothstep(0.0, 0.1, col.r - col.g);
    float lt = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(lt), col, 1.0 + uTension * (0.5 * warm - 0.08 * (1.0 - warm)));
    col *= mix(vec3(1.0), vec3(1.04, 0.995, 0.97), uTension * warm);
  }
  float magic = uAim.x;
  if (magic > 0.001) {
    // The muted world takes on the spell's hue; the targets keep their own colour.
    col = mix(col, l * uAimTint * 1.12, 0.3 * magic * (1.0 - keep));
    bool island = g.x >= -1.0 && g.y >= -1.0 && g.x <= uGradeGrid.z && g.y <= uGradeGrid.w
      && w.y > uAimCell.z && w.y < uAimCell.w;
    if (island) col += uAimTint * aimPattern(w, uAim.y, uAim.z) * magic * mix(0.17, 0.1, keep);
    if (square && uAim.w > 0.001 && all(lessThan(abs(g - uAimCell.xy), vec2(0.5)))) col = aimPreview(col, inner, uAim.y, uAim.z, uAim.w * magic);
  }
  return clamp(col, 0.0, 0.985);
}
`;

/**
 * The multiplier of cast shadows: towards a cool blue-violet, `darkness` of the
 * way (the palette's `light.shadow`). Faces turned away from the sun keep the
 * plain fill light: only shadow cast by one thing on another takes the tint.
 */
export function shadowTint(darkness: number): THREE.Color {
  const cool = new THREE.Color(0.4, 0.47, 0.74);
  return new THREE.Color(1, 1, 1).lerp(cool, Math.min(1, Math.max(0, darkness)));
}

const HAZE_VERTEX_PARS = /* glsl */ `
varying vec3 vHazeWorld;
uniform float uTime;
#ifdef USE_SWAY
attribute vec2 sway;
#endif
`;

const SWAY_VERTEX = /* glsl */ `
#include <begin_vertex>
#ifdef USE_SWAY
{
  vec4 swayRoot = modelMatrix * vec4(position, 1.0);
  float ph = sway.y + swayRoot.x * 0.37 + swayRoot.z * 0.23;
  transformed.x += sin(uTime * 1.3 + ph) * 0.03 * sway.x;
  transformed.z += sin(uTime * 1.05 + ph * 1.7) * 0.022 * sway.x;
}
#endif
`;

const HAZE_VERTEX = /* glsl */ `
#include <project_vertex>
{
  vec4 hzWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  hzWorld = instanceMatrix * hzWorld;
  #endif
  vHazeWorld = (modelMatrix * hzWorld).xyz;
}
`;

export const HAZE_FRAGMENT_PARS = /* glsl */ `
${GRADE_PARS}
varying vec3 vHazeWorld;
uniform vec3 uHazeColor;
uniform vec3 uHazeCentre;
uniform vec2 uHazeRadius;
uniform vec2 uHazeDepth;
uniform float uHazeMax;
uniform vec3 uShadowTint;
float hazeAmount(vec3 w) {
  float far = smoothstep(uHazeRadius.x, uHazeRadius.y, length(w.xz - uHazeCentre.xz));
  float deep = smoothstep(uHazeDepth.x, uHazeDepth.y, uHazeCentre.y - w.y);
  return clamp(max(far, deep), 0.0, 1.0) * uHazeMax;
}
`;

/** Records how much of the sun a lit face loses to a cast shadow. */
const SHADOW_CAPTURE = /* glsl */ `
float dirShadow = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
directLight.color *= dirShadow;
castShade = max( castShade, ( 1.0 - dirShadow ) * smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) ) );
`;

export const SHADOW_LINE =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';

const HAZE_FRAGMENT = /* glsl */ `
gl_FragColor.rgb *= mix( vec3( 1.0 ), uShadowTint, castShade );
gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor, hazeAmount(vHazeWorld));
// The world never reaches the bloom threshold: only the orbs glow.
gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vHazeWorld);
#include <tonemapping_fragment>
`;

/** Adds the shared clock, haze and (optionally) sway to a built-in material. */
function withWorld<T extends THREE.Material>(material: T, key: string, sway: boolean): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worldUniforms);
    if (sway) shader.defines = { ...shader.defines, USE_SWAY: '' };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HAZE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', SWAY_VERTEX)
      .replace('#include <project_vertex>', HAZE_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HAZE_FRAGMENT_PARS}`)
      .replace(
        '#include <lights_fragment_begin>',
        `float castShade = 0.0;\n${THREE.ShaderChunk.lights_fragment_begin.replace(SHADOW_LINE, SHADOW_CAPTURE)}`,
      )
      .replace('#include <tonemapping_fragment>', HAZE_FRAGMENT);
  };
  material.customProgramCacheKey = () => `world-${key}-${sway ? 'sway' : 'still'}`;
  return material;
}

/** Vertex-coloured, softly lit terrain, ruins and plants. */
export function worldMaterial(sway = false): THREE.MeshLambertMaterial {
  return withWorld(new THREE.MeshLambertMaterial({ vertexColors: true }), 'lambert', sway);
}
