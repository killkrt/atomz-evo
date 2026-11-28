/**
 * Water: a turquoise surface with slow ripples and foam along the banks, and
 * waterfalls whose streaks pour off the island and thin out into the haze.
 */

import * as THREE from 'three';
import { HAZE_FRAGMENT_PARS, worldUniforms } from './materials.ts';
import type { WorldPalette } from './palette.ts';

const VERTEX = /* glsl */ `
attribute vec3 color;
varying vec3 vData;
varying vec3 vHazeWorld;
void main() {
  vData = color;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vHazeWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export function waterMaterial(palette: WorldPalette): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      uShallow: { value: new THREE.Color(palette.water.shallow) },
      uDeep: { value: new THREE.Color(palette.water.deep) },
      uFoam: { value: new THREE.Color(palette.water.foam) },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
varying vec3 vData;
${HAZE_FRAGMENT_PARS}
void main() {
  vec2 p = vHazeWorld.xz;
  float t = uTime;
  float a = sin(p.x * 5.1 + t * 0.9 + sin(p.y * 3.3 + t * 0.6) * 1.4);
  float b = sin(p.y * 6.3 - t * 0.7 + sin(p.x * 2.7 - t * 0.5) * 1.6);
  float ripple = a * b;
  vec3 col = mix(uDeep, uShallow, 0.62 + 0.2 * ripple);
  col = mix(col, uFoam, smoothstep(0.72, 0.95, ripple) * 0.35);
  float bank = pow(clamp(vData.r, 0.0, 1.0), 5.0);
  bank *= 0.75 + 0.25 * sin(p.x * 9.0 + p.y * 7.0 + t * 1.4);
  col = mix(col, uFoam, smoothstep(0.15, 0.6, bank) * 0.7);
  gl_FragColor = vec4(col, 1.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor, hazeAmount(vHazeWorld));
  gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vHazeWorld);
  #include <colorspace_fragment>
}
`,
  });
}

export function fallMaterial(palette: WorldPalette): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      uShallow: { value: new THREE.Color(palette.water.shallow) },
      uFoam: { value: new THREE.Color(palette.water.foam) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uFoam;
varying vec3 vData;
${HAZE_FRAGMENT_PARS}
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float u = vData.x;
  float fallen = vData.y;
  float lane = floor(u * 11.0);
  float speed = 1.4 + h1(lane) * 0.8;
  float s = fract(fallen * (0.55 + h1(lane + 3.0) * 0.4) - uTime * speed * 0.5 + h1(lane + 7.0));
  float streak = smoothstep(0.0, 0.25, s) * (1.0 - smoothstep(0.45, 0.9, s));
  vec3 col = mix(uShallow, uFoam, 0.45 + 0.5 * streak);
  // Whiter where it tips over the edge.
  col = mix(col, uFoam, (1.0 - smoothstep(0.0, 0.35, fallen)) * 0.5);
  // Soft sides only where the sheet ends (flags: 1 = start, 2 = end).
  float flags = vData.z;
  float startSoft = mod(flags, 2.0);
  float endSoft = step(1.5, flags);
  float edge = mix(1.0, smoothstep(0.0, 0.16, u), startSoft) * mix(1.0, smoothstep(1.0, 0.84, u), endSoft);
  float thin = 1.0 - smoothstep(1.4, 3.8, fallen);
  float alpha = edge * thin * (0.86 + 0.14 * streak);
  float haze = hazeAmount(vHazeWorld);
  gl_FragColor = vec4(mix(col, uHazeColor, haze), alpha * (1.0 - haze * 0.85));
  gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vHazeWorld);
  #include <colorspace_fragment>
}
`,
  });
}
