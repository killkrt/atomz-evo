/**
 * Everything around the island: a pale teal sky with a sea of clouds low on the
 * horizon, cloud puffs drifting under the island, distant islets in the haze
 * and a few birds wheeling around.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Tile } from '../../maps/index.ts';
import { Dice } from './hash.ts';
import { GRADE_PARS, HAZE_FRAGMENT_PARS, worldUniforms } from './materials.ts';
import type { WorldPalette } from './palette.ts';
import { buildScenery } from './scenery.ts';
import { buildTerrain, IslandLayout } from './terrain.ts';

/** Uniforms the sky reads from the camera. */
export const skyUniforms = {
  uYaw: { value: 0 },
  uPitch: { value: 1 },
  uAspect: { value: 1 },
};

/** A full-screen backdrop drawn behind everything. */
export function createSkyBackdrop(palette: WorldPalette): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      ...skyUniforms,
      uTop: { value: new THREE.Color(palette.sky.top) },
      uHorizon: { value: new THREE.Color(palette.sky.horizon) },
      uCloud: { value: new THREE.Color(palette.sky.cloud) },
      uCloudShade: { value: new THREE.Color(palette.sky.cloudShade) },
      uSun: { value: new THREE.Color(palette.light.sun) },
    },
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform float uYaw;
uniform float uPitch;
uniform float uAspect;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
uniform vec3 uSun;
varying vec2 vUv;
${GRADE_PARS}
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
             mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}
void main() {
  vec2 uv = vUv;
  // Tilting the camera down lowers the horizon.
  float horizon = 0.1 + (1.25 - uPitch) * 0.5;
  float g = smoothstep(horizon - 0.1, 1.05, uv.y);
  vec3 col = mix(uHorizon, uTop, g);
  // Warm light from high on the left.
  vec2 sp = vec2((uv.x - 0.12) * uAspect, uv.y - 1.05);
  col = mix(col, uSun, exp(-dot(sp, sp) * 2.2) * 0.28);
  // A sea of clouds low on the horizon, drifting slowly; turning the camera slides it.
  vec2 cp = vec2(uv.x * uAspect * 1.5 - uYaw * 1.1 + uTime * 0.006, uv.y * 4.2);
  float shape = fbm(cp) + 0.35 * fbm(cp * 2.6 + 4.0);
  float lift = (uv.y - horizon) * 4.2;
  float cloud = smoothstep(0.66, 0.76, shape - lift);
  vec3 cloudCol = mix(uCloudShade, uCloud, smoothstep(0.0, 0.3, shape - lift - 0.62));
  col = mix(col, cloudCol, cloud * 0.95);
  // Thin wisps higher up.
  float wisp = smoothstep(0.66, 0.9, fbm(vec2(uv.x * uAspect * 0.9 - uYaw * 0.5 + uTime * 0.004, uv.y * 9.0 + 3.0)));
  col = mix(col, uCloud, wisp * 0.18 * smoothstep(horizon, horizon + 0.25, uv.y));
  // Dither against banding.
  col += (hash2(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
  gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vec3(1e4));
  #include <colorspace_fragment>
}
`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** Soft billboard puffs of cloud. Each instance: position and size in its matrix. */
export function createClouds(
  palette: WorldPalette,
  spots: readonly { x: number; y: number; z: number; size: number; mist?: boolean }[],
): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      uCloud: { value: new THREE.Color(palette.sky.cloud) },
      uShade: { value: new THREE.Color(palette.sky.cloudShade) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vHazeWorld;
void main() {
  vUv = position.xy + 0.5;
  vec4 centre = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float size = length(instanceMatrix[0].xyz);
  vSeed = fract(centre.x * 0.137 + centre.z * 0.311);
  centre.x += sin(uTime * 0.05 + vSeed * 6.28) * 0.6;
  centre.z += cos(uTime * 0.04 + vSeed * 4.0) * 0.4;
  vec4 world = modelMatrix * centre;
  vHazeWorld = world.xyz;
  vec4 view = viewMatrix * world;
  view.xy += position.xy * size * vec2(1.6, 1.0);
  gl_Position = projectionMatrix * view;
}
`,
    fragmentShader: /* glsl */ `
uniform vec3 uCloud;
uniform vec3 uShade;
varying vec2 vUv;
varying float vSeed;
${HAZE_FRAGMENT_PARS}
float blob(vec2 p, vec2 c, float r) { return smoothstep(r, r * 0.35, length(p - c)); }
void main() {
  vec2 p = vUv;
  float s = vSeed * 6.28;
  float d = blob(p, vec2(0.5, 0.42), 0.32);
  d = max(d, blob(p, vec2(0.3 + 0.05 * sin(s), 0.38), 0.22));
  d = max(d, blob(p, vec2(0.7 + 0.05 * cos(s), 0.4), 0.24));
  d = max(d, blob(p, vec2(0.45 + 0.08 * sin(s * 2.0), 0.56), 0.22));
  d = max(d, blob(p, vec2(0.62, 0.55 + 0.05 * cos(s * 3.0)), 0.18));
  d *= smoothstep(0.08, 0.3, p.y);
  if (d < 0.01) discard;
  vec3 col = mix(uShade, uCloud, smoothstep(0.25, 0.65, p.y));
  float haze = hazeAmount(vHazeWorld) * 0.6;
  gl_FragColor = vec4(mix(col, uHazeColor, haze), d * 0.88);
  gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vHazeWorld);
  #include <colorspace_fragment>
}
`,
  });
  const quad = new THREE.PlaneGeometry(1, 1);
  const mesh = new THREE.InstancedMesh(quad, material, Math.max(1, spots.length));
  const m = new THREE.Matrix4();
  spots.forEach((s, i) => {
    m.makeScale(s.size, s.size, s.size).setPosition(s.x, s.y, s.z);
    mesh.setMatrixAt(i, m);
  });
  mesh.count = spots.length;
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/**
 * Small floating islets beside and behind the island, mostly lost in the haze.
 * Built around the origin as seen from the default camera; the world turns
 * them along with the camera, so they stay out of the way of the board.
 */
export function buildIslets(
  palette: WorldPalette,
  radius: number,
  count: number,
  seed: number,
  viewYaw: number,
): { terrain: THREE.BufferGeometry; scenery: THREE.BufferGeometry } | null {
  if (count <= 0) return null;
  const dice = new Dice(seed ^ 0x51a7);
  const terrains: THREE.BufferGeometry[] = [];
  const sceneries: THREE.BufferGeometry[] = [];
  const shapes = [
    [[0, 0]],
    [
      [0, 0],
      [1, 0],
    ],
    [
      [0, 0],
      [1, 0],
      [0, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [2, 0],
      [1, 1],
    ],
    [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
    ],
    [
      [0, 0],
      [1, 0],
      [2, 0],
    ],
  ];
  // Angle (in the ground plane) of the direction away from the camera.
  const behind = Math.atan2(-Math.cos(viewYaw), -Math.sin(viewYaw));
  for (let k = 0; k < count; k++) {
    const shape = shapes[dice.int(shapes.length)] as number[][];
    const blocks: Tile[] = shape.map(([x, z], i) => {
      const tree = i === 0 || dice.next() < 0.35;
      return {
        x: x as number,
        z: z as number,
        height: dice.int(3),
        scenery: tree ? 'tree' : null,
        dressing: tree ? String(1 + dice.int(2)) : '.',
        cell: -1,
      };
    });
    const layout = new IslandLayout(blocks, seed + k * 31, 0.6 + dice.next() * 1.4);
    const parts = buildTerrain(layout, palette, () => true);
    const props = buildScenery(layout, palette);
    props.deleteAttribute('sway');
    // Alternate left and right of the island, from beside it to behind it.
    // Each side gets its islets spread from beside the island to behind it.
    const side = k % 2 === 0 ? 1 : -1;
    const rank = Math.floor(k / 2);
    const perSide = Math.ceil(count / 2);
    const angle = behind + side * (1.35 + (0.6 * (rank + dice.next() * 0.5)) / perSide);
    const dist = radius + 4 + rank * 2.2 + dice.next() * 1.5;
    const s = dice.range(0.42, 0.62);
    const m = new THREE.Matrix4()
      .makeTranslation(Math.cos(angle) * dist, dice.range(-4.6, -2.4), Math.sin(angle) * dist)
      .multiply(new THREE.Matrix4().makeScale(s, s, s))
      .multiply(new THREE.Matrix4().makeTranslation(-0.5, 0, -0.5));
    parts.terrain.applyMatrix4(m);
    props.applyMatrix4(m);
    terrains.push(parts.terrain);
    sceneries.push(props);
    parts.water?.surface.dispose();
    parts.water?.falls?.dispose();
  }
  const terrain = mergeGeometries(terrains);
  const scenery = mergeGeometries(sceneries);
  for (const g of [...terrains, ...sceneries]) g.dispose();
  if (!terrain || !scenery) return null;
  return { terrain, scenery };
}

/**
 * A few birds crossing the sky behind the island, in small loose flocks. Like
 * the islets they are laid out as seen from the default camera and turn with
 * it, so they never fly across the board. Their flight runs on the GPU.
 */
export function createBirds(
  palette: WorldPalette,
  radius: number,
  count: number,
  seed: number,
  viewYaw: number,
): THREE.Mesh | null {
  if (count <= 0) return null;
  const dice = new Dice(seed ^ 0xb1d5);
  const pos: number[] = [];
  const params: number[] = [];
  const span = radius * 2 + 12;
  const flock = { depth: radius + 2 + dice.next() * 3, height: 1.8 + dice.next() * 1.4 };
  for (let k = 0; k < count; k++) {
    const p = [
      flock.depth + dice.range(-1.2, 1.2), // distance behind the island
      flock.height + dice.range(-0.6, 0.6), // height
      dice.next() * span, // where along the lane it starts
      dice.range(0.55, 0.75), // speed
    ];
    // Two wings: body at the origin, tips sideways (x) and swept back (-z).
    const wing = [
      [0, 0, 0.03, -1, 0, -0.04, 0, 0, -0.03],
      [0, 0, 0.03, 0, 0, -0.03, 1, 0, -0.04],
    ];
    for (const w of wing) {
      for (let v = 0; v < 3; v++) {
        pos.push((w[v * 3] as number) * 0.15, w[v * 3 + 1] as number, (w[v * 3 + 2] as number) * 2);
        params.push(...(p as [number, number, number, number]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('bird', new THREE.Float32BufferAttribute(params, 4));
  // Away from the camera, and to its right, in the ground plane of the default view.
  const behind = new THREE.Vector3(-Math.sin(viewYaw), 0, -Math.cos(viewYaw));
  const right = new THREE.Vector3(Math.cos(viewYaw), 0, -Math.sin(viewYaw));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...worldUniforms,
      uBehind: { value: behind },
      uRight: { value: right },
      uSpan: { value: span },
      uBird: { value: new THREE.Color(palette.sky.bird) },
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
uniform float uTime;
uniform vec3 uBehind;
uniform vec3 uRight;
uniform float uSpan;
attribute vec4 bird;
varying vec3 vHazeWorld;
varying float vShade;
void main() {
  float along = mod(bird.z + uTime * bird.w, uSpan) - uSpan * 0.5;
  vec3 at = uRight * along + uBehind * bird.x;
  at.y = bird.y + 0.2 * sin(uTime * 0.4 + bird.z);
  vec3 fwd = uRight;
  vec3 side = uBehind;
  float flap = sin(uTime * 8.0 + bird.z * 5.0);
  vec3 p = position;
  p.y += abs(p.x) * 0.9 * flap;
  vShade = 0.85 + 0.15 * flap;
  vec3 local = at + side * p.x + vec3(0.0, p.y, 0.0) + fwd * p.z;
  vec4 world = modelMatrix * vec4(local, 1.0);
  vHazeWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`,
    fragmentShader: /* glsl */ `
uniform vec3 uBird;
varying float vShade;
${HAZE_FRAGMENT_PARS}
void main() {
  vec3 col = uBird * vShade;
  gl_FragColor = vec4(mix(col, uHazeColor, hazeAmount(vHazeWorld) * 0.3), 1.0);
  gl_FragColor.rgb = worldGrade(gl_FragColor.rgb, vHazeWorld);
  #include <colorspace_fragment>
}
`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
