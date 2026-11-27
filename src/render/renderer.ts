/**
 * The board renderer: the diorama (world/), the pawns and marks on it, and the
 * animation of each move. Everything on the board changes only through engine
 * events passed to `play`. Pawns are still placeholder orbs; M4 gives them
 * their final form.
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
import type { Island } from '../maps/index.ts';
import { type CameraPose, CameraRig, type Insets } from './camera.ts';
import { CellOverlay } from './overlay.ts';
import { deviceTier, FrameWatch, QUALITY, type QualityTier, requestedTier } from './quality.ts';
import { applyEvent, type BoardView, copyView, emptyView } from './viewModel.ts';
import type { WorldPalette } from './world/palette.ts';
import { WorldScene } from './world/world.ts';

export type { CameraPose, Insets } from './camera.ts';
export type { QualityTier } from './quality.ts';

export interface RendererOptions {
  readonly canvas: HTMLCanvasElement;
  /** Element above the canvas that holds the count labels. */
  readonly labelLayer: HTMLElement;
  readonly palette: WorldPalette;
  readonly players: readonly string[];
  readonly onCellTap: (cell: number) => void;
  /** Whether a cell can be played now (hover and press marks show only on those). */
  readonly isPlayable: (cell: number) => boolean;
  /** Short label of each spell for its marker on the board (interface text). */
  readonly spellLabels: Readonly<Record<SpellKind, string>>;
}

/** Draw calls and triangles of one frame, shadow pass included. */
export interface FrameStats {
  calls: number;
  triangles: number;
  tier: QualityTier;
}

const ORB_RADIUS = 0.15;
const MAX_ORBS = 4096;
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

export class BoardRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly rig = new CameraRig();
  private readonly opts: RendererOptions;
  private readonly world: WorldScene;
  private readonly boardGroup = new THREE.Group();
  private readonly orbMesh: THREE.InstancedMesh;
  private readonly playerColors: THREE.Color[];
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly marks: { hover: THREE.Color; target: THREE.Color; refuse: THREE.Color };

  private board: Board | null = null;
  private threshold: BurstThreshold = 'over';
  private view: BoardView = emptyView(new Int32Array(0));
  /** Invisible columns of the playable cells, for picking. Not in the scene. */
  private pickColumns: THREE.InstancedMesh | null = null;
  private overlay: CellOverlay | null = null;
  private labels: (HTMLDivElement | null)[] = [];
  private pops: Float32Array = new Float32Array(0);
  private flash: Float32Array = new Float32Array(0);
  private burstRings: THREE.InstancedMesh | null = null;
  private chevrons: THREE.InstancedMesh | null = null;
  /** Source and target cell of each chevron (one per outlet of the board). */
  private chevronLinks: Int32Array = new Int32Array(0);
  private chevronMatrices: THREE.Matrix4[] = [];
  private spellMarkers: THREE.InstancedMesh | null = null;
  private spellLabels: (HTMLDivElement | null)[] = [];
  /** Spell markers growing in (1 → 0). */
  private spellPops: Float32Array = new Float32Array(0);
  /** Cells a spell can be aimed at now, or null outside the targeting step. */
  private targets: Uint8Array | null = null;
  /** A pulverized cell's column, falling away. */
  private crumble: { cell: number; mesh: THREE.Mesh } | null = null;
  /** The match is won: the board stops showing full cells. */
  private over = false;
  private shadowDirty = true;
  /** When set, the animation clock only moves through `stepAnimation` (debug, screenshots). */
  private manualClock = false;
  /** Seconds of ambient motion (water, clouds, birds, trees), or a fixed time. */
  private ambient = 0;
  private ambientFixed: number | null = null;
  private readonly flightMesh: THREE.InstancedMesh;
  /** Soft spots on the ground straight below orbs in flight, so their height reads in a still. */
  private readonly dropShadows: THREE.InstancedMesh;
  private hovered = -1;
  private pressed = -1;

  private tier: QualityTier;
  private tierLocked: boolean;
  private readonly watch = new FrameWatch();
  private stats: FrameStats;
  private statsWaiters: ((s: FrameStats) => void)[] = [];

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
  private lastMove = 0;
  private pinchDistance = 0;
  private pinchMid: { x: number; y: number } | null = null;
  /** A drag with the right mouse button pans instead of turning. */
  private panning = false;

  constructor(opts: RendererOptions) {
    this.opts = opts;
    const { canvas, palette } = opts;
    const asked = requestedTier();
    this.tier = asked ?? deviceTier();
    this.tierLocked = asked !== null;
    this.stats = { calls: 0, triangles: 0, tier: this.tier };
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[this.tier].pixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    // Shadows are re-rendered only when something moves (see tick), not on every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = true;

    this.world = new WorldScene(this.scene, palette, QUALITY[this.tier]);
    this.scene.add(this.boardGroup);
    this.marks = {
      hover: new THREE.Color(palette.marks.hover),
      target: new THREE.Color(palette.marks.target),
      refuse: new THREE.Color(palette.marks.refuse),
    };

    this.playerColors = opts.players.map((c) => new THREE.Color(c));
    const orbGeometry = new THREE.SphereGeometry(ORB_RADIUS, 20, 14);
    const orbMaterial = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.35,
      metalness: 0,
    });
    // Orbs glow a little in their own colour, so they read as the brightest things on the board.
    orbMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * 0.45;',
      );
    };
    orbMaterial.customProgramCacheKey = () => 'placeholder-orb';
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
        color: '#2a2320',
        transparent: true,
        opacity: 0.38,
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
    canvas.addEventListener('contextmenu', this.onContextMenu);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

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
    this.board = board;
    this.threshold = threshold;
    this.view = copyView(view);
    this.shadowDirty = true;
    this.pops = new Float32Array(board.cellCount);
    this.flash = new Float32Array(board.cellCount);
    this.spellPops = new Float32Array(board.cellCount);
    this.over = false;
    this.hovered = -1;
    this.pressed = -1;
    this.targets = null;
    if (targets) this.setTargets(targets);
    this.removeCrumble();
    this.world.setIsland(island, this.view.alive);
    this.buildBoard();
    for (const l of this.labels) l?.remove();
    this.labels = new Array(board.cellCount).fill(null);
    for (const l of this.spellLabels) l?.remove();
    this.spellLabels = new Array(board.cellCount).fill(null);
    this.rig.frame(this.world.centre, this.world.radius, this.world.outline);
    this.rig.resetView(false);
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

  /** True once the camera has come to rest. */
  get settled(): boolean {
    return this.rig.settled;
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
    const p = this.cellTop(cell).project(this.rig.camera);
    const rect = this.opts.canvas.getBoundingClientRect();
    return {
      x: rect.left + ((p.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - p.y) / 2) * rect.height,
    };
  }

  /** Screen space covered by the interface. The camera eases to the new framing. */
  setInsets(insets: Insets, immediate = false): void {
    this.rig.setInsets(insets, immediate);
  }

  getCamera(): CameraPose {
    return this.rig.current;
  }

  setCamera(pose: Partial<CameraPose>): void {
    this.rig.set(pose);
  }

  /** Back to the default view, easing there. */
  resetCamera(animated = true): void {
    this.rig.resetView(animated);
  }

  /** The cells marked on the terrain as hovered and pressed, or -1 (debug, tests). */
  get pointerMarks(): { hovered: number; pressed: number } {
    return { hovered: this.hovered, pressed: this.pressed };
  }

  get quality(): QualityTier {
    return this.tier;
  }

  /** Switches to a quality tier and keeps it (no automatic step-down). */
  setQuality(tier: QualityTier, locked = true): void {
    this.tierLocked = locked;
    if (tier === this.tier) return;
    this.tier = tier;
    this.watch.reset();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[tier].pixelRatio));
    this.world.setQuality(QUALITY[tier]);
    this.resize();
    this.shadowDirty = true;
  }

  /** Stops the ambient motion at a given time (seconds), or lets it run again with null. */
  setAmbientTime(seconds: number | null): void {
    this.ambientFixed = seconds;
    if (seconds !== null) this.ambient = seconds;
  }

  /** Draw calls and triangles of the next frame that also redraws the shadows. */
  measureFrame(): Promise<FrameStats> {
    this.shadowDirty = true;
    return new Promise((resolve) => this.statsWaiters.push(resolve));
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
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    for (const l of this.labels) l?.remove();
    for (const l of this.spellLabels) l?.remove();
    this.world.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- board

  private cellTopY(cell: number): number {
    return this.world.cellTop(cell);
  }

  private cellTop(cell: number): THREE.Vector3 {
    const board = this.board as Board;
    return new THREE.Vector3(board.x[cell] as number, this.cellTopY(cell), board.z[cell] as number);
  }

  /** Pawn-side pieces of the board: picking columns, marks, chevrons, rings, spell markers. */
  private buildBoard(): void {
    for (const child of [...this.boardGroup.children]) {
      this.boardGroup.remove(child);
      disposeObject(child);
    }
    this.pickColumns?.geometry.dispose();
    (this.pickColumns?.material as THREE.Material | undefined)?.dispose();
    const board = this.board as Board;
    const n = board.cellCount;

    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const pick = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), Math.max(1, n));
    const m = new THREE.Matrix4();
    for (let c = 0; c < n; c++) {
      const top = this.cellTopY(c);
      const bottom = this.world.cellBottom(c);
      pick.setMatrixAt(
        c,
        m
          .makeScale(1, top - bottom, 1)
          .setPosition(board.x[c] as number, bottom, board.z[c] as number),
      );
    }
    pick.updateMatrixWorld(true);
    pick.computeBoundingSphere();
    this.pickColumns = pick;

    this.overlay?.dispose();
    this.overlay = new CellOverlay(n);
    for (let c = 0; c < n; c++) {
      this.overlay.place(c, board.x[c] as number, this.cellTopY(c), board.z[c] as number);
    }
    this.boardGroup.add(this.overlay.mesh);

    // A small painted notch on each cell pointing to each of its outlets: which way pawns
    // flow, and how many outlets (the capacity) the cell has.
    const shape = new THREE.Shape();
    shape.moveTo(-0.085, 0);
    shape.lineTo(0.085, 0);
    shape.lineTo(0, 0.075);
    shape.closePath();
    const chevronGeometry = new THREE.ShapeGeometry(shape);
    chevronGeometry.rotateX(-Math.PI / 2); // lie flat, pointing to -z
    const chevronCount = board.outlets.length;
    const chevrons = new THREE.InstancedMesh(
      chevronGeometry,
      new THREE.MeshBasicMaterial({
        // Each notch darkens the ground under it by its own grey: faint on open ground,
        // clearer on owned, hovered and pressed cells, where the flow matters now.
        color: '#ffffff',
        transparent: true,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      Math.max(1, chevronCount),
    );
    chevrons.count = chevronCount;
    chevrons.setColorAt(0, new THREE.Color(1, 1, 1));
    chevrons.renderOrder = 4;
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
        q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
        const cm = new THREE.Matrix4().compose(
          new THREE.Vector3(x + dx * 0.36, top + 0.003, z + dz * 0.36),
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

    // Spell markers: a pale crystal floating over the cell (placeholder until M4). Not glowing:
    // the orbs are the only bright things on the board.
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

  /** Marks on the cell tops: full cells, hover, the pressed cell, spell targets, refusals. */
  private paintMarks(now: number): void {
    const board = this.board;
    const overlay = this.overlay;
    if (!board || !overlay) return;
    const { owner } = this.view;
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);
    for (let c = 0; c < board.cellCount; c++) {
      if (!this.view.alive[c]) {
        overlay.hide(c);
        continue;
      }
      const o = owner[c] as number;
      const full = !this.over && o >= 0 && this.isFull(c);
      overlay.frame(c, full ? (this.playerColors[o] as THREE.Color) : null, 0.95);
      const f = this.flash[c] as number;
      if (f > 0) overlay.glow(c, this.marks.refuse, 0.7 * f, 2);
      else if (c === this.pressed) overlay.glow(c, this.marks.hover, 0.78, 2);
      else if (this.targets?.[c]) overlay.glow(c, this.marks.target, 0.35 + 0.35 * pulse, 2);
      else if (c === this.hovered) overlay.glow(c, this.marks.hover, 0.85, 1);
      else overlay.glow(c, null, 0);
    }
    overlay.commit();
    const chevrons = this.chevrons;
    if (chevrons?.instanceColor) {
      const grey = new THREE.Color();
      for (let j = 0; j < this.chevronMatrices.length; j++) {
        const from = this.chevronLinks[j * 2] as number;
        const marked =
          (owner[from] as number) >= 0 || from === this.hovered || from === this.pressed;
        const k = marked ? 0.62 : 0.86;
        chevrons.setColorAt(j, grey.setRGB(k, k, k));
      }
      chevrons.instanceColor.needsUpdate = true;
    }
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
        // The block falls away; its pawns fade as they go.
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
            this.startCrumble(e.cell);
          },
          flights,
          end: () => {
            this.removeCrumble();
            this.paintChevrons();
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

  /** The pulverized cell's block leaves the island and falls as a loose piece. */
  private startCrumble(cell: number): void {
    this.removeCrumble();
    const mesh = this.world.columnOf(cell);
    this.world.setAlive(this.view.alive);
    this.shadowDirty = true;
    if (!mesh) return;
    this.crumble = { cell, mesh };
    this.scene.add(mesh);
  }

  private removeCrumble(): void {
    if (!this.crumble) return;
    this.scene.remove(this.crumble.mesh);
    this.crumble.mesh.geometry.dispose();
    this.crumble = null;
  }

  private animateCrumble(): void {
    const c = this.crumble;
    const board = this.board;
    if (!c || !board) return;
    const t = this.active ? Math.min(1, this.active.elapsed / this.active.step.duration) : 1;
    const x = board.x[c.cell] as number;
    const z = board.z[c.cell] as number;
    const k = Math.max(0.001, 1 - t * t);
    // Shrink towards the block's own centre line while it drops.
    c.mesh.scale.set(0.4 + 0.6 * k, 1, 0.4 + 0.6 * k);
    c.mesh.position.set(x * (1 - c.mesh.scale.x), -t * t * 3.2, z * (1 - c.mesh.scale.z));
    c.mesh.rotation.set(0, 0, 0);
    c.mesh.visible = t < 0.98;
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
    this.removeCrumble();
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
    if (this.ambientFixed === null && !this.manualClock) this.ambient += dt / 1000;
    this.rig.update(dt);
    const cam = this.rig.current;
    const canvas = this.opts.canvas;
    const lightMoved = this.world.update(
      this.ambient,
      cam,
      canvas.clientWidth / Math.max(1, canvas.clientHeight),
    );
    const shadows = this.animating || this.shadowDirty || lightMoved;
    if (shadows) {
      this.renderer.shadowMap.needsUpdate = true;
      // One more refresh after the animation ends, for the final position.
      this.shadowDirty = this.animating;
    }
    // Marks pulse with the ambient clock, so a frozen clock gives a still frame.
    const t = this.ambient * 1000;
    this.paintMarks(t);
    this.animateCrumble();
    this.updateOrbs(t);
    this.paintBurstRings();
    this.updateSpellMarkers(t);
    this.renderer.render(this.scene, this.rig.camera);
    const info = this.renderer.info.render;
    if (shadows) {
      this.stats = { calls: info.calls, triangles: info.triangles, tier: this.tier };
      const waiters = this.statsWaiters;
      this.statsWaiters = [];
      for (const w of waiters) w(this.stats);
    }
    this.updateLabels();
    this.updateSpellLabels(t);
    if (!this.tierLocked) {
      const next = this.watch.sample(dt, this.tier, this.animating || shadows);
      if (next) this.setQuality(next, false);
    }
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
        // The spot on the ground below the orb.
        const ground = t < 0.5 ? fl.groundFrom : fl.groundTo;
        m.makeTranslation(
          pos.set(0, 0, 0).lerpVectors(fl.from, fl.to, t).x,
          ground + 0.006,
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
        .project(this.rig.camera);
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
        .project(this.rig.camera);
      label.style.display = 'block';
      label.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px) translate(-50%, -50%)`;
      const text = String(n);
      if (label.textContent !== text) label.textContent = text;
      const color = this.opts.players[owner[c] as number] ?? '#333';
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
    this.rig.setViewport(w, h);
  }

  // ----------------------------------------------------------------- input

  private pick(clientX: number, clientY: number): number {
    if (!this.pickColumns) return -1;
    const rect = this.opts.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    // Pulverized cells are gone: never picked, even while their column still crumbles.
    for (const hit of this.raycaster.intersectObject(this.pickColumns, false)) {
      const c = hit.instanceId ?? -1;
      if (c >= 0 && this.view.alive[c]) return c;
    }
    return -1;
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.opts.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    try {
      this.opts.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers (tests) cannot be captured; dragging still works.
    }
    this.rig.stop();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.lastMove = performance.now();
    if (this.pointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.dragged = false;
      this.panning = e.pointerType === 'mouse' && e.button === 2;
      const cell = this.panning ? -1 : this.pick(e.clientX, e.clientY);
      this.pressed = cell >= 0 && this.opts.isPlayable(cell) ? cell : -1;
    } else if (this.pointers.size === 2) {
      this.dragged = true;
      this.pressed = -1;
      this.pinchDistance = this.currentPinchDistance();
      this.pinchMid = this.currentPinchMid();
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
    const now = performance.now();
    const dt = now - this.lastMove;
    this.lastMove = now;
    if (this.pointers.size === 2) {
      const d = this.currentPinchDistance();
      const mid = this.currentPinchMid();
      const rect = this.opts.canvas.getBoundingClientRect();
      if (this.pinchDistance > 0 && mid) {
        this.rig.zoomAt(d / this.pinchDistance, mid.x - rect.left, mid.y - rect.top, false);
      }
      if (this.pinchMid && mid) this.rig.panBy(mid.x - this.pinchMid.x, mid.y - this.pinchMid.y);
      this.pinchDistance = d;
      this.pinchMid = mid;
      return;
    }
    const start = this.dragStart;
    if (!this.dragged && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
      this.dragged = true;
      this.pressed = -1;
      this.setHover(-1);
    }
    if (this.dragged) {
      if (this.panning) this.rig.panBy(dx, dy);
      else this.rig.drag(dx, dy, dt);
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const wasTap = this.pointers.size === 1 && !this.dragged && !this.panning;
    const wasDrag = this.pointers.size === 1 && this.dragged && !this.panning;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) {
      this.pinchDistance = 0;
      this.pinchMid = null;
    }
    this.pressed = -1;
    if (wasTap) {
      const cell = this.pick(e.clientX, e.clientY);
      if (cell >= 0) this.opts.onCellTap(cell);
    }
    if (wasDrag) this.rig.release(performance.now() - this.lastMove);
    if (this.pointers.size === 0) {
      this.dragStart = null;
      this.dragged = false;
      this.panning = false;
    }
    if (e.pointerType === 'mouse') this.setHover(this.pick(e.clientX, e.clientY));
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.pressed = -1;
    if (this.pointers.size === 0) {
      this.dragStart = null;
      this.dragged = false;
      this.panning = false;
    }
  };

  private readonly onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.setHover(-1);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.local(e);
    this.rig.zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y, true);
  };

  private readonly onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private currentPinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private currentPinchMid(): { x: number; y: number } | null {
    const [a, b] = [...this.pointers.values()];
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  }

  private setHover(cell: number): void {
    this.hovered = cell >= 0 && this.opts.isPlayable(cell) ? cell : -1;
  }
}

const WHITE = new THREE.Color('#ffffff');
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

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

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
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
