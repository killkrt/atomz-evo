/**
 * The diorama around the board: the island, its scenery and water, the sky,
 * clouds, distant islets, birds, and the light. The board renderer puts the
 * pawns and marks on top of it.
 */

import * as THREE from 'three';
import type { Island } from '../../maps/index.ts';
import { DEFAULT_POSE } from '../camera.ts';
import type { QualitySettings } from '../quality.ts';
import { seedOf } from './hash.ts';
import { shadowTint, worldMaterial, worldUniforms } from './materials.ts';
import type { WorldPalette } from './palette.ts';
import { buildScenery } from './scenery.ts';
import { buildIslets, createBirds, createClouds, createSkyBackdrop, skyUniforms } from './sky.ts';
import { buildTerrain, IslandLayout, LEVEL, outcrops } from './terrain.ts';
import { fallMaterial, waterMaterial } from './water.ts';

/** How far above a tile top its tallest dressing reaches, for framing. */
const DRESSING_HEIGHT = 0.9;

export class WorldScene {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly centre = new THREE.Vector3();
  radius = 1;
  /** Corners of the island to frame. */
  outline: THREE.Vector3[] = [];
  layout: IslandLayout | null = null;
  /** Block of each board cell. */
  private cellBlock = new Int32Array(0);
  private alive = new Uint8Array(0);
  private shown: Island | null = null;
  private readonly palette: WorldPalette;
  private quality: QualitySettings;
  private readonly terrainMaterial = worldMaterial(false);
  private readonly sceneryMaterial = worldMaterial(true);
  private readonly isletMaterial = worldMaterial(false);
  private readonly water: THREE.ShaderMaterial;
  private readonly falls: THREE.ShaderMaterial;
  /** Rebuilt when the board changes shape. */
  private readonly island = new THREE.Group();
  /** Rebuilt for a new island or a new quality tier. */
  private readonly surroundings = new THREE.Group();
  /** Distant islets, kept beside and behind the island as the camera turns. */
  private readonly islets = new THREE.Group();
  private fallEnds: readonly (readonly [number, number, number])[] = [];
  private seed = 1;

  constructor(scene: THREE.Scene, palette: WorldPalette, quality: QualitySettings) {
    this.palette = palette;
    this.quality = quality;
    this.water = waterMaterial(palette);
    this.falls = fallMaterial(palette);
    worldUniforms.uHazeColor.value.set(palette.sky.haze);
    worldUniforms.uShadowTint.value.copy(shadowTint(palette.light.shadow));

    scene.add(createSkyBackdrop(palette));
    const hemi = new THREE.HemisphereLight(
      palette.light.skyFill,
      palette.light.groundFill,
      palette.light.fillIntensity,
    );
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(palette.light.sun, palette.light.sunIntensity);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    scene.add(sun, sun.target);
    this.sun = sun;
    this.applyShadowQuality();
    this.group.add(this.island, this.surroundings);
    scene.add(this.group);
  }

  /** A new island; `alive` marks the cells still on the map. */
  setIsland(island: Island, alive: Uint8Array): void {
    this.shown = island;
    this.seed = seedOf(island.map.id);
    this.layout = new IslandLayout(
      [...island.tiles, ...outcrops(island.tiles, this.seed)],
      this.seed,
    );
    const layout = this.layout;
    this.cellBlock = new Int32Array(island.board.cellCount).fill(-1);
    island.tiles.forEach((t, i) => {
      if (t.cell >= 0) this.cellBlock[t.cell] = i;
    });
    this.alive = alive.slice();

    // Framing and haze.
    const xs = layout.blocks.map((t) => t.x);
    const zs = layout.blocks.map((t) => t.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const base = layout.minHeight * LEVEL;
    const topY = layout.maxHeight * LEVEL;
    this.centre.set((minX + maxX) / 2, (base + topY) / 2, (minZ + maxZ) / 2);
    this.radius = Math.hypot(maxX - minX + 1, maxZ - minZ + 1) / 2;
    this.outline = [];
    // Every block, outcrops included, stays in the frame.
    for (const t of layout.blocks) {
      const top = t.height * LEVEL + (t.scenery ? DRESSING_HEIGHT : 0.35);
      for (const [dx, dz] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ] as const) {
        this.outline.push(new THREE.Vector3(t.x + dx, top, t.z + dz));
        this.outline.push(new THREE.Vector3(t.x + dx, base - 1.1, t.z + dz));
      }
    }
    worldUniforms.uHazeCentre.value.set(this.centre.x, base, this.centre.z);
    worldUniforms.uHazeRadius.value.set(this.radius + 1.5, this.radius + 13);
    worldUniforms.uHazeDepth.value.set(1.0, 7.5);

    // The sun is aimed at the island, so its shadows always fit (see placeSun).
    this.sunYaw = Number.NaN;
    this.placeSun(DEFAULT_POSE.yaw);
    const cam = this.sun.shadow.camera;
    const r = this.radius + 1.5;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 20;
    cam.far = 62;
    cam.updateProjectionMatrix();

    this.buildIsland();
    this.buildSurroundings();
  }

  /** The island on show, and whether its blocks are those of `alive`. */
  shows(island: Island, alive: Uint8Array): boolean {
    if (this.shown !== island || this.alive.length !== alive.length) return false;
    for (let c = 0; c < alive.length; c++) if (this.alive[c] !== alive[c]) return false;
    return true;
  }

  /** The board changed shape (Pulverize): rebuild the island without the lost cells. */
  setAlive(alive: Uint8Array): void {
    this.alive = alive.slice();
    this.buildIsland();
  }

  setQuality(quality: QualitySettings): void {
    this.quality = quality;
    this.applyShadowQuality();
    if (this.layout) this.buildSurroundings();
  }

  /** Top of a cell's tile, where its pawns stand. */
  cellTop(cell: number): number {
    const layout = this.layout;
    const b = this.cellBlock[cell] ?? -1;
    return layout && b >= 0 ? layout.top(b) : 0;
  }

  /** Bottom of a cell's column. */
  cellBottom(cell: number): number {
    const layout = this.layout;
    const b = this.cellBlock[cell] ?? -1;
    return layout && b >= 0 ? layout.bottom(b) : -1;
  }

  /** A loose copy of one cell's column, to animate as it crumbles away. */
  columnOf(cell: number): THREE.Mesh | null {
    const layout = this.layout;
    const b = this.cellBlock[cell] ?? -1;
    if (!layout || b < 0) return null;
    const block = layout.blocks[b];
    if (!block) return null;
    const solo = new IslandLayout([block], this.seed);
    const parts = buildTerrain(solo, this.palette, () => true);
    const mesh = new THREE.Mesh(parts.terrain, this.terrainMaterial);
    mesh.castShadow = true;
    return mesh;
  }

  /** Per frame: the clock of the ambient motion and the camera the sky follows. */
  /**
   * Per frame: the clock of the ambient motion, and the camera the sky and the
   * light follow. Returns true when the light moved (shadows need a redraw).
   */
  update(seconds: number, camera: { yaw: number; pitch: number }, aspect: number): boolean {
    worldUniforms.uTime.value = seconds;
    const lightMoved = this.placeSun(camera.yaw);
    // The islets turn with the camera, a little slower, so they stay beside the island.
    this.islets.rotation.y = (camera.yaw - DEFAULT_POSE.yaw) * 0.85;
    skyUniforms.uYaw.value = camera.yaw;
    skyUniforms.uPitch.value = camera.pitch;
    skyUniforms.uAspect.value = aspect;
    return lightMoved;
  }

  private sunYaw = Number.NaN;

  /**
   * The key light keeps its place as seen from the camera: high on the viewer's
   * left and a little in front of the island, like the light of the style reference,
   * whichever way the island is turned. Its direction in the tokens is the one
   * seen from the default camera.
   */
  private placeSun(yaw: number): boolean {
    if (Math.abs(yaw - this.sunYaw) < 1e-4) return false;
    this.sunYaw = yaw;
    const [sx, sy, sz] = this.palette.light.sunDirection;
    const dir = new THREE.Vector3(sx, sy, sz)
      .normalize()
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw - DEFAULT_POSE.yaw);
    this.sun.position.copy(this.centre).addScaledVector(dir, 40);
    this.sun.target.position.copy(this.centre);
    this.sun.target.updateMatrixWorld();
    return true;
  }

  dispose(): void {
    clear(this.island);
    clear(this.islets);
    clear(this.surroundings);
    for (const m of [
      this.terrainMaterial,
      this.sceneryMaterial,
      this.isletMaterial,
      this.water,
      this.falls,
    ])
      m.dispose();
  }

  private applyShadowQuality(): void {
    const size = this.quality.shadowMapSize;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.shadow.radius = this.quality.shadowRadius;
    this.sun.shadow.blurSamples = 8;
  }

  private buildIsland(): void {
    const layout = this.layout;
    if (!layout) return;
    clear(this.island);
    const present = (i: number) => {
      const cell = (layout.blocks[i] as { cell: number }).cell;
      return cell < 0 || this.alive[cell] === 1;
    };
    const parts = buildTerrain(layout, this.palette, present);
    const terrain = new THREE.Mesh(parts.terrain, this.terrainMaterial);
    terrain.castShadow = true;
    terrain.receiveShadow = true;
    this.island.add(terrain);
    const scenery = new THREE.Mesh(buildScenery(layout, this.palette), this.sceneryMaterial);
    scenery.castShadow = true;
    // Scenery casts shadows but takes none: self-shadowing washed out the tall ruins.
    scenery.receiveShadow = false;
    this.island.add(scenery);
    if (parts.water) {
      this.island.add(new THREE.Mesh(parts.water.surface, this.water));
      if (parts.water.falls) {
        const falls = new THREE.Mesh(parts.water.falls, this.falls);
        falls.renderOrder = 2;
        this.island.add(falls);
      }
    }
    this.fallEnds = parts.fallEnds;
  }

  private buildSurroundings(): void {
    clear(this.surroundings);
    clear(this.islets);
    this.surroundings.add(this.islets);
    const q = this.quality;
    const below = (this.layout?.minHeight ?? 0) * LEVEL;
    // Cloud puffs drifting under and around the island, and mist where the waterfalls end.
    const spots: { x: number; y: number; z: number; size: number }[] = [];
    let s = this.seed;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let k = 0; k < q.clouds; k++) {
      const a = (k / q.clouds) * Math.PI * 2 + rand() * 0.6;
      const r = this.radius * (0.35 + rand() * 1.25);
      spots.push({
        x: this.centre.x + Math.cos(a) * r,
        y: below - 4.6 + rand() * 1.6,
        z: this.centre.z + Math.sin(a) * r,
        size: 3 + rand() * 3,
      });
    }
    for (const [x, y, z] of this.fallEnds.slice(0, 6)) {
      spots.push({ x, y, z, size: 1.8 + rand() * 0.8 });
    }
    const clouds = createClouds(this.palette, spots);
    clouds.userData.ownMaterial = true;
    this.surroundings.add(clouds);
    const islets = buildIslets(this.palette, this.radius, q.islets, this.seed, DEFAULT_POSE.yaw);
    this.islets.position.copy(this.centre);
    if (islets) {
      this.islets.add(new THREE.Mesh(islets.terrain, this.isletMaterial));
      this.islets.add(new THREE.Mesh(islets.scenery, this.isletMaterial));
    }
    const birds = createBirds(this.palette, this.radius, q.birds, this.seed, DEFAULT_POSE.yaw);
    if (birds) {
      birds.userData.ownMaterial = true;
      this.islets.add(birds);
    }
  }
}

/** Removes and frees every child (shared materials are kept). */
function clear(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    // Materials built for one object (clouds, birds) go with it.
    if (child.userData.ownMaterial) (mesh.material as THREE.Material).dispose();
  }
}
