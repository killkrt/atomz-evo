/**
 * Greybox board renderer (M1): plain blocks, plain spheres for pawns, bursts
 * animated wave by wave. Everything on screen changes only through engine
 * events passed to `play`.
 */

import * as THREE from 'three';
import {
  type Board,
  type BurstThreshold,
  limitFor,
  type MatchEvent,
  SPELLS,
  type SpellKind,
} from '../engine/index.ts';
import type { Island, Scenery } from '../maps/index.ts';
import { applyEvent, type BoardView, copyView, emptyView } from './viewModel.ts';

export interface RendererColors {
  readonly players: readonly string[];
  readonly background: string;
  readonly levels: readonly string[];
  readonly side: string;
  readonly edge: string;
  readonly hover: string;
  /** Top colour of a block taken by scenery, per kind. */
  readonly scenery: Readonly<Record<Scenery, string>>;
  /** Tint of the cells a spell can be aimed at. */
  readonly target: string;
}

export interface RendererOptions {
  readonly canvas: HTMLCanvasElement;
  /** Element above the canvas that holds the count labels. */
  readonly labelLayer: HTMLElement;
  readonly colors: RendererColors;
  readonly onCellTap: (cell: number) => void;
  /** Whether a hovered cell should be highlighted as playable. */
  readonly isPlayable: (cell: number) => boolean;
  /** Short label of each spell for its marker on the board (interface text). */
  readonly spellLabels: Readonly<Record<SpellKind, string>>;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CameraPose {
  yaw: number;
  pitch: number;
  zoom: number;
}

const LEVEL_HEIGHT = 0.36;
const BASE_Y = -0.6;
const ORB_RADIUS = 0.15;
const MAX_ORBS = 4096;
const MIN_PITCH = 0.72;
const MAX_PITCH = 1.25;
const DEFAULT_POSE: CameraPose = { yaw: Math.PI / 4, pitch: 1.0, zoom: 1 };
/** Cells with this many pawns or more also show their count as a number. */
const LABEL_FROM = 5;

/** Orb offsets on a cell top for 1–5 orbs, in cell units (x, y, z). */
const LAYOUTS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [],
  [[0, 0, 0]],
  [
    [-0.19, 0, 0],
    [0.19, 0, 0],
  ],
  [
    [0, 0, -0.2],
    [-0.19, 0, 0.13],
    [0.19, 0, 0.13],
  ],
  [
    [-0.19, 0, -0.19],
    [0.19, 0, -0.19],
    [-0.19, 0, 0.19],
    [0.19, 0, 0.19],
  ],
  [
    [-0.19, 0, -0.19],
    [0.19, 0, -0.19],
    [-0.19, 0, 0.19],
    [0.19, 0, 0.19],
    [0, 0.2, 0],
  ],
];

interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  arc: number;
  player: number;
  /** Ground height under the start and the end of the flight. */
  groundFrom?: number;
  groundTo?: number;
  /** Shrinks to nothing on the way (pawns lost when an endless chain is cut). */
  vanish?: boolean;
}

interface Step {
  /** Duration in ms at speed 1. */
  duration: number;
  begin: () => void;
  flights: Flight[];
  /** Cells that burst in this step; they are lit while it plays. */
  bursting?: readonly number[];
  /** A cell crumbling away while this step plays (Pulverize). */
  crumbling?: number;
  end: () => void;
}

export class GreyboxRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private readonly opts: RendererOptions;
  private readonly boardGroup = new THREE.Group();
  private readonly orbMesh: THREE.InstancedMesh;
  private readonly playerColors: THREE.Color[];
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;

  private board: Board | null = null;
  private island: Island | null = null;
  private threshold: BurstThreshold = 'over';
  private view: BoardView = emptyView(new Int32Array(0));
  private columns: THREE.InstancedMesh | null = null;
  private labels: (HTMLDivElement | null)[] = [];
  private pops: Float32Array = new Float32Array(0);
  private flash: Float32Array = new Float32Array(0);
  private frames: THREE.InstancedMesh | null = null;
  private burstRings: THREE.InstancedMesh | null = null;
  private chevrons: THREE.InstancedMesh | null = null;
  /** Source and target cell of each chevron (one per outlet of the board). */
  private chevronLinks: Int32Array = new Int32Array(0);
  private chevronMatrices: THREE.Matrix4[] = [];
  private columnMatrices: THREE.Matrix4[] = [];
  private spellMarkers: THREE.InstancedMesh | null = null;
  private spellLabels: (HTMLDivElement | null)[] = [];
  /** Spell markers growing in (1 → 0) or shrinking out (-1 → 0). */
  private spellPops: Float32Array = new Float32Array(0);
  /** Cells a spell can be aimed at now, or null outside the targeting step. */
  private targets: Uint8Array | null = null;
  private edges: THREE.LineSegments | null = null;
  /** Corner points of the island, for framing it exactly. */
  private outline: THREE.Vector3[] = [];
  /** The match is won: the board stops showing full cells. */
  private over = false;
  private shadowDirty = true;
  /** When set, the animation clock only moves through `stepAnimation` (debug, screenshots). */
  private manualClock = false;
  private readonly flightMesh: THREE.InstancedMesh;
  /** Soft spots on the ground straight below orbs in flight, so their height reads in a still. */
  private readonly dropShadows: THREE.InstancedMesh;
  private hovered = -1;
  private center = new THREE.Vector3();
  private radius = 1;
  private pose: CameraPose = { ...DEFAULT_POSE };
  /** Screen space covered by the interface, in CSS pixels; the island is framed in the rest. */
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private targetInsets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  private steps: Step[] = [];
  private active: { step: Step; elapsed: number } | null = null;
  private idleResolvers: (() => void)[] = [];
  private speed = 1;
  private lastTime = 0;
  private frame = 0;
  private disposed = false;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number } | null = null;
  private dragged = false;
  private pinchDistance = 0;

  constructor(opts: RendererOptions) {
    this.opts = opts;
    const { canvas, colors } = opts;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    // Shadows are re-rendered only when something moves (see tick), not on every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(colors.background);

    const hemi = new THREE.HemisphereLight('#ffffff', '#a3abb2', 1.8);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#ffffff', 1.9);
    sun.position.set(-6, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 6;
    sun.shadow.blurSamples = 8;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    this.scene.add(this.boardGroup);

    this.playerColors = colors.players.map((c) => new THREE.Color(c));
    const orbGeometry = new THREE.SphereGeometry(ORB_RADIUS, 24, 16);
    const orbMaterial = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.35,
      metalness: 0,
      emissive: '#ffffff',
      emissiveIntensity: 0.0,
    });
    // Orbs glow a little in their own colour, so they read as the brightest things on the board.
    orbMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * 0.45;',
      );
    };
    this.orbMesh = new THREE.InstancedMesh(orbGeometry, orbMaterial, MAX_ORBS);
    this.orbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.orbMesh.castShadow = true;
    this.orbMesh.frustumCulled = false;
    this.orbMesh.count = 0;
    this.orbMesh.renderOrder = 20;
    this.orbMesh.setColorAt(0, new THREE.Color());
    this.scene.add(this.orbMesh);

    // Orbs in flight cast no shadow, so they never leave stains on the cells below.
    this.flightMesh = new THREE.InstancedMesh(orbGeometry, orbMaterial, 1024);
    this.flightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flightMesh.frustumCulled = false;
    this.flightMesh.count = 0;
    this.flightMesh.renderOrder = 20;
    this.flightMesh.setColorAt(0, new THREE.Color());
    this.scene.add(this.flightMesh);

    const spot = new THREE.PlaneGeometry(ORB_RADIUS * 2.6, ORB_RADIUS * 2.6);
    spot.rotateX(-Math.PI / 2);
    this.dropShadows = new THREE.InstancedMesh(
      spot,
      new THREE.MeshBasicMaterial({
        color: '#1f262c',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        alphaMap: softSpotTexture(),
      }),
      1024,
    );
    this.dropShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropShadows.frustumCulled = false;
    this.dropShadows.count = 0;
    this.scene.add(this.dropShadows);

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly sun: THREE.DirectionalLight;

  /**
   * Replaces the island and shows `view` at once, without animation.
   * `targets` lists the cells a waiting spell can be aimed at, if any.
   */
  setIsland(
    island: Island,
    view: BoardView,
    threshold: BurstThreshold,
    targets: readonly number[] | null = null,
  ): void {
    this.cancelAnimation();
    const board = island.board;
    this.island = island;
    this.board = board;
    this.threshold = threshold;
    this.view = copyView(view);
    this.shadowDirty = true;
    this.pops = new Float32Array(board.cellCount);
    this.flash = new Float32Array(board.cellCount);
    this.spellPops = new Float32Array(board.cellCount);
    this.over = false;
    this.hovered = -1;
    this.targets = null;
    if (targets) this.setTargets(targets);
    this.buildTerrain(island);
    for (const l of this.labels) l?.remove();
    this.labels = new Array(board.cellCount).fill(null);
    for (const l of this.spellLabels) l?.remove();
    this.spellLabels = new Array(board.cellCount).fill(null);
    this.resetCamera();
  }

  private setTargets(cells: readonly number[] | null): void {
    if (!cells || !this.board) {
      this.targets = null;
      return;
    }
    this.targets = new Uint8Array(this.board.cellCount);
    for (const c of cells) this.targets[c] = 1;
  }

  /** Animation speed multiplier. 0 means instant. */
  setSpeed(speed: number): void {
    this.speed = Math.max(0, speed);
  }

  /** True once the camera has reached its framing. */
  get settled(): boolean {
    const a = this.insets;
    const b = this.targetInsets;
    return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
  }

  get animating(): boolean {
    return this.active !== null || this.steps.length > 0;
  }

  /** Plays the events of one move. Resolves when the animation has finished. */
  play(events: readonly MatchEvent[]): Promise<void> {
    this.steps.push(...this.buildSteps(events));
    if (this.speed === 0) this.flushSteps();
    return this.idle();
  }

  idle(): Promise<void> {
    if (!this.animating) return Promise.resolve();
    return new Promise((resolve) => this.idleResolvers.push(resolve));
  }

  /** Briefly marks a cell that cannot be played. */
  flashCell(cell: number): void {
    if (cell >= 0 && cell < this.flash.length) this.flash[cell] = 1;
  }

  /** Screen position (CSS pixels, viewport) of the top centre of a cell. */
  cellScreenPoint(cell: number): { x: number; y: number } | null {
    const board = this.board;
    if (!board || cell < 0 || cell >= board.cellCount) return null;
    const p = this.cellTop(cell).project(this.camera);
    const rect = this.opts.canvas.getBoundingClientRect();
    return {
      x: rect.left + ((p.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - p.y) / 2) * rect.height,
    };
  }

  /** Screen space covered by the interface. The camera eases to the new framing. */
  setInsets(insets: Insets, immediate = false): void {
    this.targetInsets = { ...insets };
    if (immediate) {
      this.insets = { ...insets };
      this.updateCamera();
    }
  }

  private easeInsets(dt: number): void {
    const k = 1 - Math.exp(-dt / 90);
    let moved = false;
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const d = this.targetInsets[side] - this.insets[side];
      if (Math.abs(d) < 0.5) {
        if (d !== 0) {
          this.insets[side] = this.targetInsets[side];
          moved = true;
        }
        continue;
      }
      this.insets[side] += d * k;
      moved = true;
    }
    if (moved) this.updateCamera();
  }

  getCamera(): CameraPose {
    return { ...this.pose };
  }

  setCamera(pose: Partial<CameraPose>): void {
    this.pose = {
      yaw: pose.yaw ?? this.pose.yaw,
      pitch: clamp(pose.pitch ?? this.pose.pitch, MIN_PITCH, MAX_PITCH),
      zoom: clamp(pose.zoom ?? this.pose.zoom, 0.6, 3),
    };
    this.updateCamera();
  }

  resetCamera(): void {
    this.setCamera(DEFAULT_POSE);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    const { canvas } = this.opts;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
    for (const l of this.labels) l?.remove();
    for (const l of this.spellLabels) l?.remove();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- terrain

  private cellTopY(cell: number): number {
    const board = this.board as Board;
    return (board.height[cell] as number) * LEVEL_HEIGHT;
  }

  private cellTop(cell: number): THREE.Vector3 {
    const board = this.board as Board;
    return new THREE.Vector3(board.x[cell] as number, this.cellTopY(cell), board.z[cell] as number);
  }

  private buildTerrain(island: Island): void {
    for (const child of [...this.boardGroup.children]) {
      this.boardGroup.remove(child);
      disposeObject(child);
    }
    const board = island.board;
    const { colors } = this.opts;
    const n = board.cellCount;

    // Columns: one instanced box per playable cell, from the base to its top.
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const material = columnMaterial();
    const columns = new THREE.InstancedMesh(box, material, Math.max(1, n));
    columns.castShadow = true;
    columns.receiveShadow = true;
    const m = new THREE.Matrix4();
    let maxTop = 0;
    this.outline = [];
    this.columnMatrices = [];
    for (let c = 0; c < n; c++) {
      const top = this.cellTopY(c);
      const x = board.x[c] as number;
      const z = board.z[c] as number;
      const cm = new THREE.Matrix4().makeScale(0.98, top - BASE_Y, 0.98).setPosition(x, BASE_Y, z);
      this.columnMatrices.push(cm);
      columns.setMatrixAt(c, cm);
    }
    for (const t of island.tiles) {
      const top = t.height * LEVEL_HEIGHT;
      maxTop = Math.max(maxTop, top);
      for (const [dx, dz] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ] as const) {
        this.outline.push(new THREE.Vector3(t.x + dx, top + 0.4, t.z + dz));
        this.outline.push(new THREE.Vector3(t.x + dx, BASE_Y, t.z + dz));
      }
    }
    this.columns = columns;
    this.paintColumns();
    this.boardGroup.add(columns);
    columns.updateMatrixWorld(true);

    // Blocks taken by scenery: same columns, their own top colour, and a simple prop on top.
    const blocked = island.tiles.filter((t) => t.scenery !== null);
    if (blocked.length > 0) {
      const rocks = new THREE.InstancedMesh(box, columnMaterial(), blocked.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;
      const color = new THREE.Color();
      blocked.forEach((t, i) => {
        const top = t.height * LEVEL_HEIGHT - (t.scenery === 'water' ? 0.08 : 0);
        rocks.setMatrixAt(i, m.makeScale(0.98, top - BASE_Y, 0.98).setPosition(t.x, BASE_Y, t.z));
        rocks.setColorAt(i, color.set(colors.scenery[t.scenery as Scenery]));
      });
      this.boardGroup.add(rocks);
      this.boardGroup.add(...sceneryProps(blocked));
    }

    // Outline of every block, for crisp edges.
    this.edges = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: colors.edge, transparent: true, opacity: 0.55 }),
    );
    this.buildEdges();
    this.boardGroup.add(this.edges);

    // A chevron on each cell pointing to each of its outlets: which way pawns flow, and how
    // many outlets (the capacity) the cell has. A pulverized cell takes its chevrons with it.
    const shape = new THREE.Shape();
    shape.moveTo(-0.13, 0);
    shape.lineTo(0.13, 0);
    shape.lineTo(0, 0.12);
    shape.closePath();
    const chevronGeometry = new THREE.ShapeGeometry(shape);
    chevronGeometry.rotateX(-Math.PI / 2); // lie flat, pointing to -z
    const chevronCount = board.outlets.length;
    const chevrons = new THREE.InstancedMesh(
      chevronGeometry,
      new THREE.MeshBasicMaterial({ color: '#68727b' }),
      Math.max(1, chevronCount),
    );
    chevrons.count = chevronCount;
    this.chevronLinks = new Int32Array(chevronCount * 2);
    this.chevronMatrices = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let c = 0; c < n; c++) {
      const x = board.x[c] as number;
      const z = board.z[c] as number;
      const top = this.cellTopY(c);
      for (let j = board.outletStart[c] as number; j < (board.outletStart[c + 1] as number); j++) {
        const t = board.outlets[j] as number;
        const dx = (board.x[t] as number) - x;
        const dz = (board.z[t] as number) - z;
        // Geometry points to -z; turn it to face (dx, dz).
        q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
        const cm = new THREE.Matrix4().compose(
          new THREE.Vector3(x + dx * 0.33, top + 0.006, z + dz * 0.33),
          q,
          new THREE.Vector3(1, 1, 1),
        );
        this.chevronMatrices.push(cm);
        this.chevronLinks[j * 2] = c;
        this.chevronLinks[j * 2 + 1] = t;
      }
    }
    this.chevrons = chevrons;
    this.paintChevrons();
    this.boardGroup.add(chevrons);

    // A frame around the top of every full cell (one more pawn bursts it), in the owner's colour.
    const frameShape = new THREE.Shape();
    frameShape.moveTo(-0.47, -0.47);
    frameShape.lineTo(0.47, -0.47);
    frameShape.lineTo(0.47, 0.47);
    frameShape.lineTo(-0.47, 0.47);
    frameShape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-0.435, -0.435);
    hole.lineTo(-0.435, 0.435);
    hole.lineTo(0.435, 0.435);
    hole.lineTo(0.435, -0.435);
    hole.closePath();
    frameShape.holes.push(hole);
    const frameGeometry = new THREE.ShapeGeometry(frameShape);
    frameGeometry.rotateX(-Math.PI / 2);
    const frames = new THREE.InstancedMesh(
      frameGeometry,
      new THREE.MeshBasicMaterial(),
      Math.max(1, n),
    );
    frames.setColorAt(0, new THREE.Color());
    this.frames = frames;
    this.boardGroup.add(frames);

    // A white ring inside the top of each cell bursting in the current wave.
    const ringShape = new THREE.Shape();
    ringShape.absarc(0, 0, 0.36, 0, Math.PI * 2, false);
    const ringHole = new THREE.Path();
    ringHole.absarc(0, 0, 0.29, 0, Math.PI * 2, true);
    ringShape.holes.push(ringHole);
    const ringGeometry = new THREE.ShapeGeometry(ringShape, 40);
    ringGeometry.rotateX(-Math.PI / 2);
    this.burstRings = new THREE.InstancedMesh(
      ringGeometry,
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      Math.max(1, n),
    );
    this.burstRings.count = 0;
    this.boardGroup.add(this.burstRings);

    // Spell markers: a pale crystal floating over the cell. Not glowing: the orbs are the
    // only bright things on the board.
    const crystal = new THREE.OctahedronGeometry(0.17, 0);
    crystal.scale(1, 1.35, 1);
    this.spellMarkers = new THREE.InstancedMesh(
      crystal,
      new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.5, flatShading: true }),
      Math.max(1, n),
    );
    this.spellMarkers.castShadow = true;
    this.spellMarkers.count = 0;
    this.spellMarkers.frustumCulled = false;
    this.boardGroup.add(this.spellMarkers);

    // A soft ground disc under the island to catch its shadow.
    const xs = island.tiles.map((t) => t.x);
    const zs = island.tiles.map((t) => t.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    this.center.set((minX + maxX) / 2, (maxTop + BASE_Y) / 2, (minZ + maxZ) / 2);
    this.radius = Math.hypot(maxX - minX + 1, maxZ - minZ + 1) / 2;
    const shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(this.radius * 2.2, 48),
      new THREE.ShadowMaterial({ opacity: 0.12 }),
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.set(this.center.x, BASE_Y - 0.01, this.center.z);
    shadowCatcher.receiveShadow = true;
    this.boardGroup.add(shadowCatcher);

    const r = this.radius + 2;
    const cam = this.sun.shadow.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 0.5;
    cam.far = 60;
    cam.updateProjectionMatrix();
    this.sun.position.set(this.center.x - 6, 16, this.center.z + 9);
    this.sun.target.position.copy(this.center);
  }

  /** Outlines of the blocks still on the map. */
  private buildEdges(): void {
    const island = this.island;
    const edges = this.edges;
    if (!island || !edges) return;
    const positions: number[] = [];
    for (const t of island.tiles) {
      if (t.cell >= 0 && !this.view.alive[t.cell]) continue;
      const top = t.height * LEVEL_HEIGHT - (t.scenery === 'water' ? 0.08 : 0);
      pushBoxEdges(positions, t.x - 0.49, BASE_Y, t.z - 0.49, t.x + 0.49, top + 0.001, t.z + 0.49);
    }
    edges.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    edges.geometry = g;
  }

  /** Hides the chevrons of pulverized cells and those pointing at them. */
  private paintChevrons(): void {
    const chevrons = this.chevrons;
    if (!chevrons) return;
    const alive = this.view.alive;
    for (let j = 0; j < this.chevronMatrices.length; j++) {
      const from = this.chevronLinks[j * 2] as number;
      const to = this.chevronLinks[j * 2 + 1] as number;
      const show = alive[from] === 1 && alive[to] === 1;
      chevrons.setMatrixAt(j, show ? (this.chevronMatrices[j] as THREE.Matrix4) : ZERO);
    }
    chevrons.instanceMatrix.needsUpdate = true;
  }

  /** Column matrices: pulverized cells are gone, a crumbling one sinks and shrinks. */
  private placeColumns(): void {
    const columns = this.columns;
    const board = this.board;
    if (!columns || !board) return;
    const crumbling = this.active?.step.crumbling ?? -1;
    const t = this.active ? Math.min(1, this.active.elapsed / this.active.step.duration) : 0;
    const m = new THREE.Matrix4();
    for (let c = 0; c < board.cellCount; c++) {
      if (c === crumbling) {
        const top = this.cellTopY(c);
        const k = 1 - t * t;
        m.makeScale(
          0.98 * (0.4 + 0.6 * k),
          Math.max(0.001, (top - BASE_Y) * k),
          0.98 * (0.4 + 0.6 * k),
        );
        m.setPosition(board.x[c] as number, BASE_Y - t * 1.2, board.z[c] as number);
        columns.setMatrixAt(c, m);
      } else {
        columns.setMatrixAt(
          c,
          this.view.alive[c] ? (this.columnMatrices[c] as THREE.Matrix4) : ZERO,
        );
      }
    }
    columns.instanceMatrix.needsUpdate = true;
    columns.computeBoundingSphere();
  }

  private paintColumns(): void {
    const board = this.board;
    const columns = this.columns;
    if (!board || !columns) return;
    const { colors } = this.opts;
    const levels = colors.levels.map((c) => new THREE.Color(c));
    const heights = Array.from(board.height);
    const minH = Math.min(...heights);
    const hover = new THREE.Color(colors.hover);
    const flash = new THREE.Color('#7d868e');
    const target = new THREE.Color(colors.target);
    const color = new THREE.Color();
    const pulse = 0.5 + 0.12 * Math.sin(performance.now() / 260);
    for (let c = 0; c < board.cellCount; c++) {
      const level = Math.min(levels.length - 1, (board.height[c] as number) - minH);
      color.copy(levels[level] as THREE.Color);
      if (this.targets?.[c]) color.lerp(target, pulse);
      if (c === this.hovered) color.lerp(hover, 0.7);
      const f = this.flash[c] as number;
      if (f > 0) color.lerp(flash, f);
      columns.setColorAt(c, color);
    }
    if (columns.instanceColor) columns.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------- animation

  private buildSteps(events: readonly MatchEvent[]): Step[] {
    const steps: Step[] = [];
    // Ownership as it will be when each step plays, to colour the lost pawns of a cut.
    const sim = copyView(this.view);
    let i = 0;
    while (i < events.length) {
      const e = events[i] as MatchEvent;
      if (e.type === 'placed') {
        applyEvent(sim, e);
        const target = this.cellTop(e.cell);
        const index = Math.min(e.count, 5) - 1;
        const offset = (
          LAYOUTS[Math.min(e.count, 5)] as ReadonlyArray<readonly [number, number, number]>
        )[index];
        const to = target
          .clone()
          .add(
            new THREE.Vector3(offset?.[0] ?? 0, ORB_RADIUS + (offset?.[1] ?? 0), offset?.[2] ?? 0),
          );
        steps.push({
          duration: 240,
          begin: () => {},
          flights: [
            { from: to.clone().add(new THREE.Vector3(0, 2.2, 0)), to, arc: 0, player: e.player },
          ],
          end: () => {
            applyEvent(this.view, e);
            this.pops[e.cell] = 1;
          },
        });
        i++;
      } else if (e.type === 'wave') {
        // Collect the whole wave: bursts first, then arrivals.
        const wave = e.index;
        const group: MatchEvent[] = [];
        i++;
        while (i < events.length) {
          const g = events[i] as MatchEvent;
          if (
            g.type !== 'burst' &&
            g.type !== 'transferred' &&
            g.type !== 'captured' &&
            g.type !== 'eliminated'
          )
            break;
          group.push(g);
          applyEvent(sim, g);
          i++;
        }
        const bursts = group.filter((g) => g.type === 'burst');
        const rest = group.filter((g) => g.type !== 'burst');
        const flights: Flight[] = [];
        for (const b of bursts) {
          if (b.type !== 'burst') continue;
          const source = this.cellTop(b.cell).add(new THREE.Vector3(0, ORB_RADIUS + 0.2, 0));
          for (const t of b.targets) {
            // Land above the stack, so an arriving orb never passes through the orbs at rest.
            const to = this.cellTop(t).add(new THREE.Vector3(0, ORB_RADIUS + 0.38, 0));
            // Leave from the side facing the target, so the orbs fan out at once.
            const dir = new THREE.Vector3(to.x - source.x, 0, to.z - source.z).normalize();
            const from = source.clone().addScaledVector(dir, 0.2);
            flights.push({
              from,
              to,
              arc: 1.15 + Math.max(0, from.y - to.y) * 0.15,
              groundFrom: this.cellTopY(b.cell),
              groundTo: this.cellTopY(t),
              player: b.player,
            });
          }
        }
        // Waves speed up as the chain grows, so long chains keep moving.
        const duration = Math.max(150, 420 * 0.92 ** (wave - 1));
        steps.push({
          duration,
          begin: () => {
            for (const b of bursts) applyEvent(this.view, b);
          },
          flights,
          bursting: e.cells,
          end: () => {
            for (const g of rest) {
              applyEvent(this.view, g);
              if (g.type === 'transferred') this.pops[g.to] = 1;
            }
          },
        });
      } else if (e.type === 'chainCut') {
        // The pawns lost by the cut rise and fade away.
        const flights: Flight[] = [];
        for (const { cell, removed } of e.cells) {
          const from = this.cellTop(cell).add(new THREE.Vector3(0, ORB_RADIUS + 0.2, 0));
          const owner = sim.owner[cell] as number;
          for (let r = 0; r < Math.min(removed, 6); r++) {
            const to = from.clone().add(new THREE.Vector3((r - 1) * 0.16, 1.5 + r * 0.1, 0));
            flights.push({ from, to, arc: 0, player: owner, vanish: true });
          }
        }
        applyEvent(sim, e);
        steps.push({
          duration: 900,
          begin: () => applyEvent(this.view, e),
          flights,
          end: () => {
            for (const { cell } of e.cells) this.pops[cell] = 1;
          },
        });
        i++;
      } else if (
        e.type === 'spellSpawned' ||
        e.type === 'spellLost' ||
        e.type === 'spellActivated'
      ) {
        applyEvent(sim, e);
        const appear = e.type === 'spellSpawned';
        steps.push({
          duration: appear ? 320 : 120,
          begin: () => {
            applyEvent(this.view, e);
            if (appear) this.spellPops[e.cell] = 1;
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'targetRequested' || e.type === 'targetChosen') {
        const targets = e.type === 'targetRequested' ? e.targets : null;
        steps.push({
          duration: e.type === 'targetChosen' ? 200 : 0,
          begin: () => {
            this.setTargets(targets);
            if (e.type === 'targetChosen') this.flash[e.cell] = 1;
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'pawnRemoved') {
        // The removed pawn rises and fades away.
        const owner = sim.owner[e.cell] as number;
        applyEvent(sim, e);
        const from = this.cellTop(e.cell).add(new THREE.Vector3(0, ORB_RADIUS + 0.2, 0));
        steps.push({
          duration: 700,
          begin: () => applyEvent(this.view, e),
          flights: [
            {
              from,
              to: from.clone().add(new THREE.Vector3(0, 1.6, 0)),
              arc: 0,
              player: owner,
              vanish: true,
            },
          ],
          end: () => {
            this.pops[e.cell] = 1;
          },
        });
        i++;
      } else if (e.type === 'converted') {
        applyEvent(sim, e);
        steps.push({
          duration: 420,
          begin: () => {
            applyEvent(this.view, e);
            this.pops[e.cell] = 1;
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'pulverized') {
        // The block sinks and crumbles away; its pawns fade as they go.
        applyEvent(sim, e);
        const from = this.cellTop(e.cell).add(new THREE.Vector3(0, ORB_RADIUS + 0.2, 0));
        const flights: Flight[] = [];
        for (let r = 0; r < Math.min(e.pawns, 6); r++) {
          const to = from.clone().add(new THREE.Vector3((r - 1) * 0.16, -1.6, 0));
          flights.push({ from, to, arc: 0.3, player: e.owner, vanish: true });
        }
        steps.push({
          duration: 950,
          crumbling: e.cell,
          begin: () => {
            applyEvent(this.view, e);
            this.shadowDirty = true;
          },
          flights,
          end: () => {
            this.paintChevrons();
            this.buildEdges();
            this.shadowDirty = true;
          },
        });
        i++;
      } else if (e.type === 'won') {
        // The match is over: full-cell frames no longer mean anything.
        steps.push({
          duration: 0,
          begin: () => {
            this.over = true;
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else {
        // turn and eliminated outside a wave: nothing to show on the board.
        i++;
      }
    }
    return steps;
  }

  private flushSteps(): void {
    if (this.active) {
      this.active.step.end();
      this.active = null;
    }
    for (const s of this.steps) {
      s.begin();
      s.end();
    }
    this.steps = [];
    this.shadowDirty = true;
    this.resolveIdle();
  }

  private cancelAnimation(): void {
    this.steps = [];
    this.active = null;
    this.resolveIdle();
  }

  /** Stops (or restarts) the animation clock; while stopped, only `stepAnimation` moves it. */
  setManualClock(manual: boolean): void {
    this.manualClock = manual;
  }

  /** Advances the animation by `ms` at the current speed (debug, screenshots). */
  stepAnimation(ms: number): void {
    this.advance(ms);
    this.decay(ms);
  }

  private resolveIdle(): void {
    const list = this.idleResolvers;
    this.idleResolvers = [];
    for (const r of list) r();
  }

  private advance(dt: number): void {
    let budget = dt * this.speed;
    if (this.speed === 0) {
      this.flushSteps();
      return;
    }
    while (budget > 0) {
      if (!this.active) {
        const next = this.steps.shift();
        if (!next) break;
        next.begin();
        this.active = { step: next, elapsed: 0 };
      }
      const a = this.active;
      const left = a.step.duration - a.elapsed;
      if (budget < left) {
        a.elapsed += budget;
        budget = 0;
      } else {
        budget -= left;
        a.step.end();
        this.active = null;
      }
    }
    if (!this.animating) this.resolveIdle();
  }

  // ------------------------------------------------------------- per frame

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(100, now - this.lastTime);
    this.lastTime = now;
    if (!this.manualClock) {
      this.advance(dt);
      this.decay(dt);
    }
    this.easeInsets(dt);
    if (this.animating || this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      // One more refresh after the animation ends, for the final position.
      this.shadowDirty = this.animating;
    }
    this.paintColumns();
    this.placeColumns();
    this.updateOrbs(now);
    this.paintBurstRings();
    this.updateSpellMarkers(now);
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    this.updateSpellLabels(now);
    this.frame = requestAnimationFrame(this.tick);
  };

  private decay(dt: number): void {
    for (let c = 0; c < this.pops.length; c++) {
      this.pops[c] = Math.max(0, (this.pops[c] as number) - dt / 260);
      this.flash[c] = Math.max(0, (this.flash[c] as number) - dt / 400);
      this.spellPops[c] = Math.max(0, (this.spellPops[c] as number) - dt / 320);
    }
  }

  private updateOrbs(now: number): void {
    const board = this.board;
    if (!board) {
      this.orbMesh.count = 0;
      this.flightMesh.count = 0;
      this.dropShadows.count = 0;
      return;
    }
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const q = new THREE.Quaternion();
    let k = 0;
    const { owner, count } = this.view;
    for (let c = 0; c < board.cellCount && k < MAX_ORBS; c++) {
      const n = count[c] as number;
      const o = owner[c] as number;
      if (n <= 0 || o < 0) continue;
      const layout = LAYOUTS[Math.min(n, 5)] as ReadonlyArray<readonly [number, number, number]>;
      const top = this.cellTop(c);
      // A cell one pawn away from bursting breathes gently.
      const full = this.isFull(c);
      const pulse = full ? 1 + 0.07 * Math.sin(now / 140 + c) : 1;
      const pop = 1 + 0.35 * (this.pops[c] as number);
      for (const [ox, oy, oz] of layout) {
        pos.set(top.x + ox, top.y + ORB_RADIUS + oy, top.z + oz);
        const s = pulse * pop;
        scale.set(s, s, s);
        m.compose(pos, q, scale);
        this.orbMesh.setMatrixAt(k, m);
        this.orbMesh.setColorAt(k, this.playerColors[o] as THREE.Color);
        k++;
      }
    }
    this.orbMesh.count = k;
    this.orbMesh.instanceMatrix.needsUpdate = true;
    if (this.orbMesh.instanceColor) this.orbMesh.instanceColor.needsUpdate = true;

    let f = 0;
    let d = 0;
    const a = this.active;
    const tint = new THREE.Color();
    const place = (fl: Flight, raw: number, size: number) => {
      const t = easeInOut(Math.min(1, Math.max(0, raw)));
      pos.lerpVectors(fl.from, fl.to, t);
      pos.y += Math.sin(Math.PI * t) * fl.arc;
      const sz = size * (fl.vanish ? Math.max(0.001, Math.min(1, (1 - t) / 0.45)) : 1);
      scale.set(sz, sz, sz);
      m.compose(pos, q, scale);
      this.flightMesh.setMatrixAt(f, m);
      // Lost pawns fade to white as they rise, so they never read as a pawn in play.
      const base = this.playerColors[fl.player] as THREE.Color;
      this.flightMesh.setColorAt(f, fl.vanish ? tint.copy(base).lerp(WHITE, 0.25 + 0.6 * t) : base);
      f++;
      return t;
    };
    if (a) {
      const raw = a.elapsed / a.step.duration;
      for (const fl of a.step.flights) {
        if (f >= 1024 || d >= 1024) break;
        const t = place(fl, raw, 1);
        if (fl.groundFrom === undefined || fl.groundTo === undefined) continue;
        // A short trail behind the orb, then the spot on the ground below it.
        const ground = t < 0.5 ? fl.groundFrom : fl.groundTo;
        m.makeTranslation(
          pos.set(0, 0, 0).lerpVectors(fl.from, fl.to, t).x,
          ground + 0.003,
          fl.from.z + (fl.to.z - fl.from.z) * t,
        );
        this.dropShadows.setMatrixAt(d++, m);
      }
    }
    this.dropShadows.count = d;
    this.dropShadows.instanceMatrix.needsUpdate = true;
    this.flightMesh.count = f;
    this.flightMesh.instanceMatrix.needsUpdate = true;
    if (this.flightMesh.instanceColor) this.flightMesh.instanceColor.needsUpdate = true;
    this.paintFrames();
  }

  private paintFrames(): void {
    const board = this.board;
    const frames = this.frames;
    if (!board || !frames) return;
    const { owner } = this.view;
    const m = new THREE.Matrix4();
    for (let c = 0; c < board.cellCount; c++) {
      const o = owner[c] as number;
      const full = !this.over && o >= 0 && this.isFull(c);
      const s = full ? 1 : 0;
      m.makeScale(s, s, s);
      m.setPosition(board.x[c] as number, this.cellTopY(c) + 0.008, board.z[c] as number);
      frames.setMatrixAt(c, m);
      if (full) frames.setColorAt(c, this.playerColors[o] as THREE.Color);
    }
    frames.instanceMatrix.needsUpdate = true;
    if (frames.instanceColor) frames.instanceColor.needsUpdate = true;
  }

  /** One more pawn would burst the cell. */
  private isFull(c: number): boolean {
    const cap = this.view.capacity[c] as number;
    if (cap <= 0 || this.view.owner[c] === -1) return false;
    return (this.view.count[c] as number) >= limitFor(cap, this.threshold);
  }

  private spellTop(c: number, now: number): THREE.Vector3 {
    const bob = 0.05 * Math.sin(now / 420 + c * 1.7);
    return this.cellTop(c).add(new THREE.Vector3(0, 0.95 + bob, 0));
  }

  private updateSpellMarkers(now: number): void {
    const markers = this.spellMarkers;
    const board = this.board;
    if (!markers || !board) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    let k = 0;
    for (let c = 0; c < board.cellCount; c++) {
      if ((this.view.spell[c] as number) < 0 || !this.view.alive[c]) continue;
      const grow = 1 - (this.spellPops[c] as number);
      q.setFromAxisAngle(UP, now / 900 + c);
      const sz = Math.max(0.001, grow);
      scale.set(sz, sz, sz);
      m.compose(this.spellTop(c, now), q, scale);
      markers.setMatrixAt(k++, m);
    }
    markers.count = k;
    markers.instanceMatrix.needsUpdate = true;
  }

  /** A small label naming the spell, just above each marker. */
  private updateSpellLabels(now: number): void {
    const board = this.board;
    if (!board) return;
    const layer = this.opts.labelLayer;
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    for (let c = 0; c < board.cellCount; c++) {
      const k = this.view.spell[c] as number;
      let label = this.spellLabels[c] ?? null;
      if (k < 0 || !this.view.alive[c]) {
        if (label) label.style.display = 'none';
        continue;
      }
      if (!label) {
        label = document.createElement('div');
        label.className = 'spell-label';
        label.dataset.cell = String(c);
        layer.appendChild(label);
        this.spellLabels[c] = label;
      }
      const spell = SPELLS[k] as SpellKind;
      const text = this.opts.spellLabels[spell];
      if (label.textContent !== text) label.textContent = text;
      if (label.dataset.spell !== spell) label.dataset.spell = spell;
      const p = this.spellTop(c, now)
        .add(new THREE.Vector3(0, 0.32, 0))
        .project(this.camera);
      label.style.display = 'block';
      label.style.opacity = String(1 - (this.spellPops[c] as number));
      label.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px) translate(-50%, -100%)`;
    }
  }

  private paintBurstRings(): void {
    const rings = this.burstRings;
    const board = this.board;
    if (!rings || !board) return;
    const cells = this.active?.step.bursting ?? [];
    const m = new THREE.Matrix4();
    let k = 0;
    for (const c of cells) {
      m.makeTranslation(board.x[c] as number, this.cellTopY(c) + 0.01, board.z[c] as number);
      rings.setMatrixAt(k++, m);
    }
    rings.count = k;
    rings.instanceMatrix.needsUpdate = true;
  }

  private updateLabels(): void {
    const board = this.board;
    if (!board) return;
    const { count, owner } = this.view;
    const layer = this.opts.labelLayer;
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    for (let c = 0; c < board.cellCount; c++) {
      const n = count[c] as number;
      let label = this.labels[c] ?? null;
      if (n < LABEL_FROM) {
        if (label) label.style.display = 'none';
        continue;
      }
      if (!label) {
        label = document.createElement('div');
        label.className = 'cell-count';
        label.dataset.cell = String(c);
        layer.appendChild(label);
        this.labels[c] = label;
      }
      const p = this.cellTop(c)
        .add(new THREE.Vector3(0, 0.62, 0))
        .project(this.camera);
      label.style.display = 'block';
      label.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px) translate(-50%, -50%)`;
      const text = String(n);
      if (label.textContent !== text) label.textContent = text;
      const color = this.opts.colors.players[owner[c] as number] ?? '#333';
      if (label.style.getPropertyValue('--player') !== color)
        label.style.setProperty('--player', color);
    }
  }

  // ---------------------------------------------------------------- camera

  private resize(): void {
    const canvas = this.opts.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.updateCamera();
  }

  private updateCamera(): void {
    const canvas = this.opts.canvas;
    const aspect = Math.max(0.1, canvas.clientWidth / Math.max(1, canvas.clientHeight));
    const { yaw, pitch, zoom } = this.pose;
    const dir = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );
    this.camera.position.copy(this.center).addScaledVector(dir, 40);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.center);
    this.camera.updateMatrixWorld(true);
    // Fit the island exactly as it is seen now: its outline projected on the screen axes.
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    let minR = 0;
    let maxR = 0;
    let minU = 0;
    let maxU = 0;
    const d = new THREE.Vector3();
    for (const p of this.outline) {
      d.subVectors(p, this.center);
      const r = d.dot(right);
      const u = d.dot(up);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
    }
    if (this.outline.length === 0) {
      minR = -this.radius;
      maxR = this.radius;
      minU = -this.radius;
      maxU = this.radius;
    }
    // Frame the island in the part of the screen the interface leaves free.
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    const insets = this.insets;
    const fx = Math.max(0.35, (w - insets.left - insets.right) / w);
    const fy = Math.max(0.35, (h - insets.top - insets.bottom) / h);
    const half =
      (Math.max((maxU - minU) / (2 * fy), (maxR - minR) / (2 * fx * aspect)) * 1.08) / zoom;
    // Centre of the island on screen axes, and centre of the free area in device coordinates.
    const cR = (minR + maxR) / 2;
    const cU = (minU + maxU) / 2;
    const nx = (insets.left - insets.right) / w;
    const ny = (insets.bottom - insets.top) / h;
    this.camera.left = cR - half * aspect * (1 + nx);
    this.camera.right = cR + half * aspect * (1 - nx);
    this.camera.top = cU + half * (1 - ny);
    this.camera.bottom = cU - half * (1 + ny);
    this.camera.updateProjectionMatrix();
  }

  // ----------------------------------------------------------------- input

  private pick(clientX: number, clientY: number): number {
    if (!this.columns) return -1;
    const rect = this.opts.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    // Pulverized cells are gone: never picked, even while their column still crumbles.
    for (const hit of this.raycaster.intersectObject(this.columns, false)) {
      const c = hit.instanceId ?? -1;
      if (c >= 0 && this.view.alive[c]) return c;
    }
    return -1;
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    try {
      this.opts.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers (tests) cannot be captured; dragging still works.
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.dragged = false;
    } else if (this.pointers.size === 2) {
      this.dragged = true;
      this.pinchDistance = this.currentPinchDistance();
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse') this.setHover(this.pick(e.clientX, e.clientY));
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    if (this.pointers.size === 2) {
      const d = this.currentPinchDistance();
      if (this.pinchDistance > 0)
        this.setCamera({ zoom: this.pose.zoom * (d / this.pinchDistance) });
      this.pinchDistance = d;
      return;
    }
    const start = this.dragStart;
    if (!this.dragged && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
      this.dragged = true;
      this.setHover(-1);
    }
    if (this.dragged) {
      this.setCamera({ yaw: this.pose.yaw - dx * 0.008, pitch: this.pose.pitch + dy * 0.006 });
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const wasTap = this.pointers.size === 1 && !this.dragged;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDistance = 0;
    if (wasTap) {
      const cell = this.pick(e.clientX, e.clientY);
      if (cell >= 0) this.opts.onCellTap(cell);
    }
    if (this.pointers.size === 0) {
      this.dragStart = null;
      this.dragged = false;
    }
    if (e.pointerType === 'mouse') this.setHover(this.pick(e.clientX, e.clientY));
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) {
      this.dragStart = null;
      this.dragged = false;
    }
  };

  private readonly onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.setHover(-1);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.setCamera({ zoom: this.pose.zoom * Math.exp(-e.deltaY * 0.0015) });
  };

  private currentPinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private setHover(cell: number): void {
    this.hovered = cell >= 0 && this.opts.isPlayable(cell) ? cell : -1;
  }
}

const WHITE = new THREE.Color('#ffffff');
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Column material: side faces darker than tops so that levels read clearly. */
function columnMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vTopness;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTopness = step(0.5, normal.y);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTopness;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n diffuseColor.rgb *= mix(0.72, 1.0, vTopness);',
      );
  };
  return material;
}

/**
 * Greybox props on the blocks taken by scenery: a cone for trees, a cube for
 * bushes, a broken pillar for ruins; water is a sunken blue top. Plain shapes:
 * M3 replaces them with the real scenery.
 */
function sceneryProps(
  tiles: readonly { x: number; z: number; height: number; scenery: Scenery | null }[],
): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const make = (
    geometry: THREE.BufferGeometry,
    color: string,
    list: { x: number; y: number; z: number; s: number }[],
  ) => {
    if (list.length === 0) return;
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }),
      list.length,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.makeScale(p.s, p.s, p.s).setPosition(p.x, p.y, p.z));
    });
    out.push(mesh);
  };
  const top = (t: { height: number }) => t.height * LEVEL_HEIGHT;
  const trees = tiles.filter((t) => t.scenery === 'tree');
  const cone = new THREE.ConeGeometry(0.3, 0.78, 6);
  cone.translate(0, 0.39 + 0.12, 0);
  make(
    cone,
    '#4f6b4a',
    trees.map((t) => ({ x: t.x, y: top(t), z: t.z, s: 1 })),
  );
  const trunk = new THREE.CylinderGeometry(0.06, 0.07, 0.14, 6);
  trunk.translate(0, 0.07, 0);
  make(
    trunk,
    '#6b5a48',
    trees.map((t) => ({ x: t.x, y: top(t), z: t.z, s: 1 })),
  );
  const bush = new THREE.BoxGeometry(0.46, 0.34, 0.46);
  bush.translate(0, 0.17, 0);
  make(
    bush,
    '#66805c',
    tiles.filter((t) => t.scenery === 'bush').map((t) => ({ x: t.x, y: top(t), z: t.z, s: 1 })),
  );
  const pillar = new THREE.BoxGeometry(0.26, 0.7, 0.26);
  pillar.translate(-0.16, 0.35, 0);
  const stub = new THREE.BoxGeometry(0.26, 0.32, 0.26);
  stub.translate(0.18, 0.16, 0.08);
  const ruins = tiles
    .filter((t) => t.scenery === 'ruin')
    .map((t) => ({ x: t.x, y: top(t), z: t.z, s: 1 }));
  make(pillar, '#b9ad97', ruins);
  make(stub, '#b9ad97', ruins);
  return out;
}

/** A soft round spot, drawn in code: white in the middle fading to black at the rim. */
function softSpotTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    r.addColorStop(0, '#ffffff');
    r.addColorStop(0.45, '#9a9a9a');
    r.addColorStop(1, '#000000');
    g.fillStyle = r;
    g.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function pushBoxEdges(
  out: number[],
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): void {
  const c = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y0, z1],
    [x0, y0, z1],
    [x0, y1, z0],
    [x1, y1, z0],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const pairs = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
  for (const i of pairs) out.push(...(c[i] as number[]));
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) for (const x of mat) x.dispose();
    else mat?.dispose();
  });
}
