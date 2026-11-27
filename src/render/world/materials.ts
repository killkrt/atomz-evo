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
};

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
varying vec3 vHazeWorld;
uniform vec3 uHazeColor;
uniform vec3 uHazeCentre;
uniform vec2 uHazeRadius;
uniform vec2 uHazeDepth;
uniform float uHazeMax;
float hazeAmount(vec3 w) {
  float far = smoothstep(uHazeRadius.x, uHazeRadius.y, length(w.xz - uHazeCentre.xz));
  float deep = smoothstep(uHazeDepth.x, uHazeDepth.y, uHazeCentre.y - w.y);
  return clamp(max(far, deep), 0.0, 1.0) * uHazeMax;
}
`;

const HAZE_FRAGMENT = /* glsl */ `
gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor, hazeAmount(vHazeWorld));
// The world never reaches the bloom threshold: only the orbs glow.
gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.985));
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
      .replace('#include <tonemapping_fragment>', HAZE_FRAGMENT);
  };
  material.customProgramCacheKey = () => `world-${key}-${sway ? 'sway' : 'still'}`;
  return material;
}

/** Vertex-coloured, softly lit terrain, ruins and plants. */
export function worldMaterial(sway = false): THREE.MeshLambertMaterial {
  return withWorld(new THREE.MeshLambertMaterial({ vertexColors: true }), 'lambert', sway);
}
