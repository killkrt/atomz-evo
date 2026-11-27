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
};

function emptyMask(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  t.needsUpdate = true;
  return t;
}

/**
 * The grade every world shader ends with: saturation from `uGrade`, cells in
 * the mask spared from a drop in saturation, then the clamp that keeps the
 * world below the bloom threshold (only the orbs glow). At saturation 1 it is
 * exactly the clamp alone.
 */
export const GRADE_PARS = /* glsl */ `
uniform vec2 uGrade;
uniform sampler2D uGradeMask;
uniform vec4 uGradeGrid;
vec3 worldGrade(vec3 c, vec3 w) {
  float s = uGrade.x;
  if (s < 1.0 && uGrade.y > 0.0) {
    vec2 g = floor(w.xz + 0.5) - uGradeGrid.xy;
    // Faces on the border of a square (cliffs, steps) belong to no cell: they stay muted,
    // so a target's column never leaves streaks of colour down the cliffs.
    vec2 inner = abs(w.xz - floor(w.xz + 0.5));
    if (max(inner.x, inner.y) < 0.47 && g.x >= 0.0 && g.y >= 0.0 && g.x < uGradeGrid.z && g.y < uGradeGrid.w) {
      float keep = texture2D(uGradeMask, (g + 0.5) / uGradeGrid.zw).r;
      s = mix(s, 1.0, keep * uGrade.y);
    }
  }
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(l), c, s), 0.0, 0.985);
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
