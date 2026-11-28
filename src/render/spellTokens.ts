/**
 * Spell tokens: a pale disc with the spell's icon, floating over its cell and
 * always facing the viewer. The icons are drawn in code into one small atlas.
 * Tokens are matte (never brighter than their colour): the orbs are the only
 * glowing things on the board.
 */

import * as THREE from 'three';
import { SPELLS, type SpellKind } from '../engine/index.ts';

const TILE = 128;

type P = readonly [number, number];

/** Traces a closed polygon as the current path. */
function polygon(g: CanvasRenderingContext2D, points: readonly P[]): void {
  g.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.closePath();
}

/** Draws the icon of a spell centred in a 128-pixel tile, in the current fill and stroke. */
function drawIcon(g: CanvasRenderingContext2D, spell: SpellKind): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (spell) {
    case 'skip': {
      // Two chevrons and a bar: the next turn is jumped over.
      for (const x of [34, 58]) {
        g.beginPath();
        g.moveTo(x, 40);
        g.lineTo(x + 24, 64);
        g.lineTo(x, 88);
        g.closePath();
        g.fill();
      }
      g.fillRect(84, 40, 9, 48);
      break;
    }
    case 'remove': {
      // An orb with a bar through it: one pawn taken away.
      g.beginPath();
      g.arc(64, 64, 27, 0, Math.PI * 2);
      g.fill();
      g.save();
      g.fillStyle = '#f6eedd';
      g.fillRect(47, 59, 34, 10);
      g.restore();
      break;
    }
    case 'pulverize': {
      // A solid block split open by a jagged crack, its halves tipping apart and chips
      // thrown up out of it: the cell is destroyed. (The M4 outline of a cube with a
      // crack read as a parcel.)
      const T: P = [64, 42.5];
      const R: P = [91, 56.5];
      const C: P = [64, 70.5];
      const L: P = [37, 56.5];
      const RB: P = [91, 83.5];
      const B: P = [64, 97.5];
      const LB: P = [37, 83.5];
      const crack: P[] = [
        [63, 20],
        [68, 40],
        [60, 52],
        [68, 66],
        [61, 80],
        [66, 92],
        [64, 120],
      ];
      const faces: [P[], string][] = [
        [[T, R, C, L], '#7d8b84'],
        [[L, C, B, LB], '#2d3833'],
        [[C, R, RB, B], '#4c5a53'],
      ];
      for (const side of [-1, 1]) {
        g.save();
        g.translate(side * 4, 1);
        // Each half tips outwards about the foot of the block, so the crack opens at the top.
        g.translate(64, 100);
        g.rotate(side * 0.11);
        g.translate(-64, -100);
        const edge = side < 0 ? -40 : 168;
        polygon(g, [[edge, -40], ...crack, [edge, 168]]);
        g.clip();
        for (const [pts, colour] of faces) {
          g.fillStyle = colour;
          polygon(g, pts);
          g.fill();
        }
        g.restore();
      }
      for (const [x, y, size, angle] of [
        [64, 27, 9, 0.6],
        [48, 22, 6, 0.2],
        [81, 20, 7, -0.4],
      ] as const) {
        g.save();
        g.translate(x, y);
        g.rotate(angle);
        polygon(g, [
          [0, -size * 0.6],
          [size * 0.6, size * 0.4],
          [-size * 0.55, size * 0.5],
        ]);
        g.fill();
        g.restore();
      }
      break;
    }
    case 'convert': {
      // Two arrows chasing each other round: the pawns change hands.
      g.lineWidth = 8;
      for (const start of [0.15, 1.15]) {
        const a0 = start * Math.PI;
        const a1 = a0 + 0.72 * Math.PI;
        g.beginPath();
        g.arc(64, 64, 26, a0, a1);
        g.stroke();
        const hx = 64 + Math.cos(a1) * 26;
        const hy = 64 + Math.sin(a1) * 26;
        const tx = -Math.sin(a1);
        const ty = Math.cos(a1);
        g.beginPath();
        g.moveTo(hx + tx * 14, hy + ty * 14);
        g.lineTo(hx + Math.cos(a1) * 12 - tx * 2, hy + Math.sin(a1) * 12 - ty * 2);
        g.lineTo(hx - Math.cos(a1) * 12 - tx * 2, hy - Math.sin(a1) * 12 - ty * 2);
        g.closePath();
        g.fill();
      }
      break;
    }
  }
}

/** Draws one token, disc and icon, in a 128-pixel tile at the origin. */
function drawToken(g: CanvasRenderingContext2D, spell: SpellKind): void {
  // The disc: ivory, a little darker towards its lower rim, with a thin edge.
  const grad = g.createLinearGradient(0, 8, 0, 120);
  grad.addColorStop(0, '#f1e8d6');
  grad.addColorStop(1, '#d9cab0');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(64, 64, 56, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#b8a587';
  g.stroke();
  g.fillStyle = '#2d3833';
  g.strokeStyle = '#2d3833';
  drawIcon(g, spell);
}

const iconUrls = new Map<SpellKind, string>();

/** The token of a spell as an image, for the interface: the same picture as on the board. */
export function spellIconUrl(spell: SpellKind): string {
  let url = iconUrls.get(spell);
  if (url === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const g = canvas.getContext('2d');
    if (g) drawToken(g, spell);
    url = canvas.toDataURL('image/png');
    iconUrls.set(spell, url);
  }
  return url;
}

function atlasTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * 2;
  canvas.height = TILE * 2;
  const g = canvas.getContext('2d');
  if (g) {
    SPELLS.forEach((spell, i) => {
      g.save();
      g.translate((i % 2) * TILE, Math.floor(i / 2) * TILE);
      drawToken(g, spell);
      g.restore();
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class SpellTokens {
  readonly mesh: THREE.InstancedMesh;
  private readonly tile: THREE.InstancedBufferAttribute;
  private readonly fade: THREE.InstancedBufferAttribute;
  private readonly texture: THREE.Texture;
  private n = 0;

  constructor(capacity: number) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.tile = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.tile.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTile', this.tile);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFade', this.fade);
    this.texture = atlasTexture();
    const material = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uAtlas: { value: this.texture } },
      vertexShader: /* glsl */ `
attribute float aTile;
attribute float aFade;
varying vec2 vUv;
varying float vFade;
void main() {
  float col = mod(aTile, 2.0);
  float row = floor(aTile / 2.0);
  // Canvas rows run downwards, texture rows upwards.
  vUv = vec2((col + uv.x) * 0.5, 1.0 - (row + 1.0 - uv.y) * 0.5);
  vFade = aFade;
  vec4 centre = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float size = length(instanceMatrix[0].xyz);
  centre.xy += position.xy * size;
  gl_Position = projectionMatrix * centre;
}
`,
      fragmentShader: /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying float vFade;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  if (t.a * vFade < 0.02) discard;
  gl_FragColor = vec4(min(t.rgb, vec3(0.985)), t.a * vFade);
  #include <colorspace_fragment>
}
`,
    });
    this.mesh = new THREE.InstancedMesh(g, material, Math.max(1, capacity));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 25;
  }

  begin(): void {
    this.n = 0;
  }

  add(x: number, y: number, z: number, size: number, spell: SpellKind, fade: number): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    const m = new THREE.Matrix4().makeScale(size, size, size).setPosition(x, y, z);
    this.mesh.setMatrixAt(this.n, m);
    (this.tile.array as Float32Array)[this.n] = SPELLS.indexOf(spell);
    (this.fade.array as Float32Array)[this.n] = fade;
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tile.needsUpdate = true;
    this.fade.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
