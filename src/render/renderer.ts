/**
 * The board renderer: the diorama (world/), the orbs and marks on it, and the
 * animation of each move. Everything on the board changes only through engine
 * events passed to `play`; each animation step announces a cue (render/cues.ts)
 * as it starts, which the sound follows.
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
import { type CameraPose, CameraRig, DEFAULT_POSE, type Insets, MENU_POSE } from './camera.ts';
import type { Cue } from './cues.ts';
import { Debris } from './debris.ts';
import { FxLayer } from './fx.ts';
import { OrbSet, orbMaterial, orbUniforms } from './orbs.ts';
import { CellOverlay, overlayUniforms } from './overlay.ts';
import { PostPipeline } from './post.ts';
import { deviceTier, FrameWatch, QUALITY, type QualityTier, requestedTier } from './quality.ts';
import { type SinkPose, sinkPose } from './sinking.ts';
import { SpellTokens } from './spellTokens.ts';
import { coverage, type TransitionLook } from './transition.ts';
import { applyEvent, type BoardView, copyView, emptyView } from './viewModel.ts';
import { AIM_PATTERN, worldUniforms } from './world/materials.ts';
import type { WorldPalette } from './world/palette.ts';
import { WorldScene } from './world/world.ts';

export type { CameraPose, Insets } from './camera.ts';
export type { Cue } from './cues.ts';
export type { QualityTier } from './quality.ts';
export type { TransitionLook } from './transition.ts';

export interface RendererOptions {
  readonly canvas: HTMLCanvasElement;
  /** Element above the canvas that holds the count labels. */
  readonly labelLayer: HTMLElement;
  readonly palette: WorldPalette;
  readonly players: readonly string[];
  readonly onCellTap: (cell: number) => void;
  /** Whether a cell can be played now (hover and press marks show only on those). */
  readonly isPlayable: (cell: number) => boolean;
  /** Called as each part of a move starts to be shown. */
  readonly onCue?: (cue: Cue) => void;
}

/** A spell waiting for its target: which, whose, and the cells it can be aimed at. */
export interface Aim {
  readonly spell: SpellKind;
  readonly player: number;
  readonly targets: readonly number[];
}

/** Draw calls and triangles of one frame, shadow pass included. */
export interface FrameStats {
  calls: number;
  triangles: number;
  tier: QualityTier;
}

/** What the board shows for one cell once the animation is over (tests). */
export interface ShownCell {
  /** Pawns the cell shows: its number label, or else its orbs. */
  count: number;
  /** Orbs drawn on the cell. */
  orbs: number;
  /** The player whose colour and symbol the cell shows, or -1. */
  owner: number;
  alive: boolean;
  spell: SpellKind | null;
  /** Outlet notches drawn on the cell. */
  outlets: number;
  /** The cell shows the frame of a cell one pawn away from bursting. */
  full: boolean;
}

const ORB_RADIUS = 0.16;
/** Radians per second of the slow turn behind the menus. */
const ATTRACT_SPIN = 0.07;
/** Width of a spell token. */
const TOKEN_SIZE = 0.66;
/** How far above the cell top an orb's lowest point floats. */
const HOVER = 0.07;
const MAX_ORBS = 4096;
const MAX_FLIGHT_ORBS = 4096;
/** Cells with this many pawns or more show their count as a number too. */
const LABEL_FROM = 5;
/** The most orbs drawn on one cell; a label gives the count above it. */
const MAX_SHOWN = 5;

/** Orb offsets on a cell top for 1–5 orbs, in cell units (x, y, z): the faces of a die. */
const LAYOUTS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [],
  [[0, 0, 0]],
  [
    [-0.15, 0, -0.15],
    [0.15, 0, 0.15],
  ],
  [
    [0, 0, -0.21],
    [-0.19, 0, 0.11],
    [0.19, 0, 0.11],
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
    [0, 0.24, 0],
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
  /** Shrinks to nothing on the way (pawns lost to a cut, a Remove or a Pulverize). */
  vanish?: boolean;
  /** Falls straight down, speeding up (a placed pawn). */
  drop?: boolean;
  /** Leaves a short trail of light. */
  trail?: boolean;
}

interface Step {
  /** Duration in ms at speed 1. */
  duration: number;
  begin: () => void;
  flights: Flight[];
  /** A cell crumbling away while this step plays (Pulverize). */
  crumbling?: number;
  end: () => void;
}

/** A scene change of the title reel under way. */
interface SceneChange {
  look: TransitionLook;
  /** Progress, 0–1; the islands are swapped at the half. */
  t: number;
  ms: number;
  /** Seconds since it started (drives its noise). */
  time: number;
  /** Puts the next scene in place; dropped once run, or when the change is cancelled. */
  swap: (() => void) | null;
  done: () => void;
}

/** Length of a scene change of the title reel, in ms. */
const TRANSITION_MS = 1700;

/** A spell token leaving the board: claimed, expired, or falling with its cell. */
interface LeavingToken {
  cell: number;
  spell: SpellKind;
  how: 'claimed' | 'expired' | 'destroyed';
  age: number;
}

export class BoardRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly post: PostPipeline;
  private readonly scene = new THREE.Scene();
  private readonly rig = new CameraRig();
  private readonly opts: RendererOptions;
  private readonly world: WorldScene;
  private readonly boardGroup = new THREE.Group();
  private readonly orbs: OrbSet;
  private readonly flightOrbs: OrbSet;
  private readonly fxAir = new FxLayer(4096, false);
  private readonly fxGround = new FxLayer(1024, true);
  private readonly debris = new Debris(160);
  private readonly tokens: SpellTokens;
  private readonly playerColors: THREE.Color[];
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly marks: {
    hover: THREE.Color;
    target: THREE.Color;
    refuse: THREE.Color;
    spell: THREE.Color;
    frost: THREE.Color;
  };
  private readonly palette: WorldPalette;

  private board: Board | null = null;
  private threshold: BurstThreshold = 'over';
  private view: BoardView = emptyView(new Int32Array(0));
  /** Invisible columns of the playable cells, for picking. Not in the scene. */
  private pickColumns: THREE.InstancedMesh | null = null;
  private overlay: CellOverlay | null = null;
  private labels: (HTMLDivElement | null)[] = [];
  private pops: Float32Array = new Float32Array(0);
  private flash: Float32Array = new Float32Array(0);
  /** Cells changing colour (1 → 0) and the owner they change from. */
  private flip: Float32Array = new Float32Array(0);
  private flipFrom: Int8Array = new Int8Array(0);
  /** Players frozen by a lost turn (1 → 0). */
  private frozen = new Float32Array(6);
  private chevrons: THREE.InstancedMesh | null = null;
  /** Source and target cell of each chevron (one per outlet of the board). */
  private chevronLinks: Int32Array = new Int32Array(0);
  private chevronMatrices: THREE.Matrix4[] = [];
  /** Spell markers growing in (1 → 0). */
  private spellPops: Float32Array = new Float32Array(0);
  private leaving: LeavingToken[] = [];
  /** Cells a spell can be aimed at now, or null outside the targeting step. */
  private targets: Uint8Array | null = null;
  /** A pulverized cell's column, falling away. */
  private crumble: { cell: number; mesh: THREE.Mesh } | null = null;
  /**
   * A Pulverize previewed: the target's column, taken out of the island to fall
   * away in a loop (see `sinking.ts`), and its clock in seconds.
   */
  private sinking: { cell: number; mesh: THREE.Mesh; clock: number } | null = null;
  /** Where the previewed column is now. */
  private sink: SinkPose = NO_SINK;
  /** The match is won: the board stops showing full cells. */
  private over = false;
  /** The winner while the board celebrates, or -1. */
  private winner = -1;
  private shadowDirty = true;
  /** When set, the animation clock only moves through `stepAnimation` (debug, screenshots). */
  private manualClock = false;
  /** Seconds of ambient motion (water, clouds, birds, trees, idle orbs), or a fixed time. */
  private ambient = 0;
  private ambientFixed: number | null = null;
  /** Seconds of animation time, for effects that follow the animation clock. */
  private animTime = 0;
  /** Soft spots on the ground straight below orbs in flight, so their height reads in a still. */
  private readonly dropShadows: THREE.InstancedMesh;
  private hovered = -1;
  private pressed = -1;
  /** Orbs and owner drawn on each cell in the last frame (tests). */
  private shownOrbs: Int32Array = new Int32Array(0);
  private shownOwner: Int8Array = new Int8Array(0);
  private shownFull: Uint8Array = new Uint8Array(0);
  /** A seeded stream for effect directions, so frame sequences repeat exactly. */
  private fxSeed = 1;

  private tier: QualityTier;
  private tierLocked: boolean;
  private readonly watch = new FrameWatch();
  private stats: FrameStats;
  private statsWaiters: ((s: FrameStats) => void)[] = [];

  private steps: Step[] = [];
  private active: { step: Step; elapsed: number } | null = null;
  private idleResolvers: (() => void)[] = [];
  private speed = 1;
  /** Fast-forward multiplier for the move being shown; back to 1 when it ends. */
  private boost = 1;
  private reducedMotion = false;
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
  /** Behind the menus: the view sits lower and further out and turns slowly. */
  private attract = false;
  /** Cells the lesson asks to play, or null. */
  private hints: Uint8Array | null = null;
  /** The cell the keyboard cursor is on, or -1. */
  private cursor = -1;
  /** Paused: the animation clock and ambient motion stop until resumed. */
  private paused = false;
  /** How far the world is muted for aiming a spell (0–1), easing towards `targets`. */
  private aimMute = 0;
  /** Which cells keep their colour while the world is muted: the spell's targets. */
  private gradeMask: THREE.DataTexture | null = null;
  /** The spell aimed now, or last (its hue stays while the magic fades), and who aims it. */
  private aimSpell: SpellKind = 'remove';
  private aimPlayer = -1;
  /** The hue of each spell's magic (linear). */
  private readonly spellTints: Record<SpellKind, THREE.Color>;
  /** How strongly the target under the pointer previews the spell's effect (0–1). */
  private previewStrength = 0;
  /** The target previewed last, kept while its preview fades. */
  private previewShown = -1;
  /** The cell whose notches, and those pointing at it, a Pulverize preview hides, or -1. */
  private cut = -1;
  /** How charged a long chain reaction is (0–1): the world's colour and the glow rise with it. */
  private heat = 0;
  /** The ring of the last wave of a long chain: strength, age (0–1), where, and in what colour. */
  private pulse = 0;
  private pulseAge = 1;
  private readonly pulseCentre = new THREE.Vector2(0.5, 0.5);
  private readonly chainTint = new THREE.Color(1, 1, 1);
  /** The shake of the view in a long chain reaction (0–1), set by each wave and dying away. */
  private trauma = 0;
  /**
   * The tension of the board (0–1), easing towards `tensionTarget`: how many
   * cells are one pawn from bursting, read from the board shown.
   */
  private tension = 0;
  private tensionTarget = 0;
  /** The heartbeat the full cells throb to under tension: its phase, in beats. */
  private beat = 0;
  private beatAmbient = 0;
  /** The turn just passed to `turnPlayer`: their cells light up in a ripple (1 → 0). */
  private turnGlow = 0;
  private turnPlayer = -1;
  /** Distance of each cell from the middle of the island, 0–1 (the turn ripple). */
  private cellReach: Float32Array = new Float32Array(0);
  /** The cell whose outlet notches are drawn large (hovered or pressed), or -1. */
  private emphasised = -1;
  /** The scene change of the title reel under way, or null. */
  private change: SceneChange | null = null;

  constructor(opts: RendererOptions) {
    this.opts = opts;
    const { canvas, palette } = opts;
    this.palette = palette;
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
    // Several passes make one frame; the counters are reset once per frame.
    this.renderer.info.autoReset = false;
    this.post = new PostPipeline(this.renderer, this.scene, this.rig.camera);
    this.post.configure(QUALITY[this.tier].bloom);
    this.post.setMist(new THREE.Color(palette.sky.haze));

    this.world = new WorldScene(this.scene, palette, QUALITY[this.tier]);
    this.scene.add(this.boardGroup);
    this.marks = {
      hover: new THREE.Color(palette.marks.hover),
      target: new THREE.Color(palette.marks.target),
      refuse: new THREE.Color(palette.marks.refuse),
      spell: new THREE.Color(palette.marks.spell),
      frost: new THREE.Color(palette.marks.frost),
    };

    this.playerColors = opts.players.map((c) => new THREE.Color(c));
    this.spellTints = Object.fromEntries(
      SPELLS.map((k) => [k, new THREE.Color(palette.spells[k])]),
    ) as Record<SpellKind, THREE.Color>;
    const orbGeometry = new THREE.SphereGeometry(ORB_RADIUS, 20, 14);
    const material = orbMaterial();
    this.orbs = new OrbSet(orbGeometry, material, MAX_ORBS);
    this.flightOrbs = new OrbSet(orbGeometry, material, MAX_FLIGHT_ORBS);
    orbGeometry.dispose();
    this.scene.add(this.orbs.mesh, this.flightOrbs.mesh);
    this.scene.add(this.fxGround.mesh, this.fxAir.mesh, this.debris.mesh);
    this.tokens = new SpellTokens(64);
    this.scene.add(this.tokens.mesh);

    const spot = new THREE.PlaneGeometry(ORB_RADIUS * 2.6, ORB_RADIUS * 2.6);
    spot.rotateX(-Math.PI / 2);
    this.dropShadows = new THREE.InstancedMesh(
      spot,
      new THREE.MeshBasicMaterial({
        color: '#2a2320',
        transparent: true,
        opacity: 0.26,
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
   * `aim` is the spell waiting for its target, if any.
   */
  private spin = true;

  setIsland(
    island: Island,
    view: BoardView,
    threshold: BurstThreshold,
    aim: Aim | null = null,
    keepCamera = false,
  ): void {
    this.cancelAnimation();
    const board = island.board;
    this.board = board;
    this.threshold = threshold;
    this.view = copyView(view);
    this.shadowDirty = true;
    const n = board.cellCount;
    this.pops = new Float32Array(n);
    this.flash = new Float32Array(n);
    this.flip = new Float32Array(n);
    this.flipFrom = new Int8Array(n).fill(-1);
    this.frozen.fill(0);
    this.spellPops = new Float32Array(n);
    this.shownOrbs = new Int32Array(n);
    this.shownOwner = new Int8Array(n).fill(-1);
    this.shownFull = new Uint8Array(n);
    this.leaving = [];
    this.over = false;
    this.winner = -1;
    this.hovered = -1;
    this.pressed = -1;
    this.cursor = -1;
    this.hints = null;
    this.targets = null;
    this.emphasised = -1;
    this.heat = 0;
    this.trauma = 0;
    this.tension = 0;
    this.tensionTarget = 0;
    this.turnGlow = 0;
    this.turnPlayer = -1;
    this.pulse = 0;
    this.pulseAge = 1;
    this.previewStrength = 0;
    this.previewShown = -1;
    this.cut = -1;
    if (aim) {
      this.aimSpell = aim.spell;
      this.aimPlayer = aim.player;
      this.setTargets(aim.targets);
    }
    // A position loaded with a spell to aim is shown muted at once.
    this.aimMute = aim ? 1 : 0;
    this.removeCrumble();
    this.dropSinking();
    this.clearEffects();
    // The same island with the same blocks (the next match watched on it): the world stays.
    if (!this.world.shows(island, this.view.alive)) this.world.setIsland(island, this.view.alive);
    this.buildBoard();
    this.cellReach = new Float32Array(n);
    {
      let mx = 0;
      let mz = 0;
      for (let c = 0; c < n; c++) {
        mx += board.x[c] as number;
        mz += board.z[c] as number;
      }
      mx /= Math.max(1, n);
      mz /= Math.max(1, n);
      let far = 1e-6;
      for (let c = 0; c < n; c++) {
        const d = Math.hypot((board.x[c] as number) - mx, (board.z[c] as number) - mz);
        this.cellReach[c] = d;
        far = Math.max(far, d);
      }
      for (let c = 0; c < n; c++) this.cellReach[c] = (this.cellReach[c] as number) / far;
    }
    // The spell's pattern covers the island from its tops to a little way down its cliffs.
    let low = Infinity;
    let high = -Infinity;
    for (let c = 0; c < n; c++) {
      low = Math.min(low, this.cellTopY(c));
      high = Math.max(high, this.cellTopY(c));
    }
    worldUniforms.uAimCell.value.set(-1, -1, low - 1.6, high + 2.5);
    for (const l of this.labels) l?.remove();
    this.labels = new Array(n).fill(null);
    this.rig.frame(this.world.centre, this.world.radius, this.world.outline);
    if (!keepCamera) {
      const pose = this.attract ? MENU_POSE : DEFAULT_POSE;
      this.rig.easeTo(pose, false);
    }
  }

  /**
   * Behind the menus (true) the view eases lower and further out and turns
   * slowly; in a match (false) it eases back to the default view.
   */
  setAttract(on: boolean, animated = true, spin = true): void {
    // The slow turn redraws the shadows on every frame: the training screen, where the
    // workers take every core, keeps the view still (M6).
    this.spin = spin;
    if (on === this.attract) return;
    this.attract = on;
    const yaw = this.rig.current.yaw;
    this.rig.easeTo(on ? { ...MENU_POSE, yaw } : DEFAULT_POSE, animated, 1300);
  }

  /**
   * A scene change of the title reel: `look` takes over the view, `swap` puts
   * the next scene in place once nothing of the old one shows, and the effect
   * clears off the new one. Reduced motion always uses the film fade. Resolves
   * when the change is over, or cancelled.
   */
  transition(look: TransitionLook, swap: () => void, ms = TRANSITION_MS): Promise<void> {
    // A change still under way gives way to this one, from the same coverage.
    const prev = this.change;
    let t = 0;
    if (prev) {
      t = prev.t < 0.5 ? prev.t : 1 - prev.t;
      prev.done();
    }
    return new Promise((done) => {
      this.change = { look: this.reducedMotion ? 'film' : look, t, ms, time: 0, swap, done };
    });
  }

  /** Stops a scene change: its swap is dropped and the effect clears from where it is. */
  cancelTransition(): void {
    const c = this.change;
    if (!c) return;
    c.swap = null;
    // The same coverage, now on its way out.
    if (c.t < 0.5) c.t = 1 - c.t;
  }

  /** Whether a scene change is under way (tests). */
  get changing(): boolean {
    return this.change !== null;
  }

  private stepTransition(dt: number): void {
    const c = this.change;
    if (!c) return;
    // A slow frame (the swap builds a whole island) must not skip the change.
    const step = Math.min(dt, 40);
    c.time += step / 1000;
    const before = c.t;
    c.t = Math.min(1, c.t + step / c.ms);
    if (before < 0.5 && c.t >= 0.5) {
      c.t = 0.5;
      const swap = c.swap;
      c.swap = null;
      swap?.();
    }
    if (c.t >= 1) {
      this.change = null;
      c.done();
    }
  }

  /** Marks cells to play (the lesson): a clear, slow pulse at their rim. Null clears them. */
  setHints(cells: readonly number[] | null): void {
    if (!cells || !this.board) {
      this.hints = null;
      return;
    }
    this.hints = new Uint8Array(this.board.cellCount);
    for (const c of cells) this.hints[c] = 1;
  }

  /** Stops (true) or restarts the animation and the ambient motion. */
  setPaused(on: boolean): void {
    this.paused = on;
  }

  /** Puts the keyboard cursor on a cell (-1 removes it); it is marked like a hovered cell. */
  setCursor(cell: number): void {
    this.cursor = cell;
    this.setHover(cell);
  }

  private setTargets(cells: readonly number[] | null): void {
    if (!cells || !this.board) {
      this.targets = null;
      return;
    }
    const board = this.board;
    this.targets = new Uint8Array(board.cellCount);
    for (const c of cells) this.targets[c] = 1;
    // The targets keep their colour while the rest of the world is muted. When every cell is
    // a target (Pulverize) none does: the whole island bright under a muted sky read as acid
    // and hid the cell under the pointer, the one that matters.
    const data = new Uint8Array(board.width * board.depth);
    let alive = 0;
    for (let c = 0; c < board.cellCount; c++) alive += this.view.alive[c] ?? 0;
    if (cells.length < alive) {
      for (const c of cells)
        data[(board.z[c] as number) * board.width + (board.x[c] as number)] = 255;
    }
    this.gradeMask?.dispose();
    const mask = new THREE.DataTexture(data, board.width, board.depth, THREE.RedFormat);
    mask.needsUpdate = true;
    this.gradeMask = mask;
    worldUniforms.uGradeMask.value = mask;
    worldUniforms.uGradeGrid.value.set(0, 0, board.width, board.depth);
  }

  /** Animation speed multiplier. 0 means instant. */
  setSpeed(speed: number): void {
    this.speed = Math.max(0, speed);
  }

  /** Speeds up the rest of the move being shown (fast-forward). */
  fastForward(factor = 4): void {
    if (this.animating) this.boost = Math.max(this.boost, factor);
  }

  /** Calmer animation: no trembling, spinning, trails or fireworks. */
  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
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
    this.cue({ kind: 'refuse' });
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

  /** What every cell shows now (tests compare it with the engine state). */
  shown(): ShownCell[] {
    const board = this.board;
    if (!board) return [];
    const out: ShownCell[] = [];
    const outlets = new Int32Array(board.cellCount);
    const alive = this.view.alive;
    for (let j = 0; j < this.chevronMatrices.length; j++) {
      const from = this.chevronLinks[j * 2] as number;
      const to = this.chevronLinks[j * 2 + 1] as number;
      if (alive[from] === 1 && alive[to] === 1) outlets[from] = (outlets[from] as number) + 1;
    }
    for (let c = 0; c < board.cellCount; c++) {
      const label = this.labels[c];
      const labelled = label && label.style.display !== 'none' ? Number(label.textContent) : null;
      const k = this.view.spell[c] as number;
      out.push({
        count: labelled ?? (this.shownOrbs[c] as number),
        orbs: this.shownOrbs[c] as number,
        owner: this.shownOwner[c] as number,
        alive: alive[c] === 1,
        spell: k >= 0 && alive[c] ? (SPELLS[k] as SpellKind) : null,
        outlets: outlets[c] as number,
        full: this.shownFull[c] === 1,
      });
    }
    return out;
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

  /**
   * The look of the scene now (debug, tests): the world's saturation, the
   * charge of a chain reaction, its shake, the notches drawn large, the
   * strength of a spell's magic, the target whose effect is previewed and,
   * for a Pulverize, the cell whose column falls in the preview and how far.
   */
  get look(): {
    saturation: number;
    heat: number;
    shake: number;
    emphasised: number;
    magic: number;
    preview: number;
    tension: number;
    turnGlow: number;
    sinking: number;
    drop: number;
  } {
    return {
      saturation: worldUniforms.uGrade.value.x,
      tension: this.tension,
      turnGlow: this.turnGlow,
      heat: this.heat,
      shake: this.reducedMotion ? 0 : this.trauma,
      emphasised: this.emphasised,
      magic: worldUniforms.uAim.value.x,
      preview: this.previewCell(),
      sinking: this.sinking?.cell ?? -1,
      drop: this.sink.drop,
    };
  }

  /**
   * The target whose effect is previewed: the one pressed, or else the one
   * under the pointer or the keyboard cursor; -1 when none.
   */
  private previewCell(): number {
    const targets = this.targets;
    if (!targets || this.over) return -1;
    if (this.pressed >= 0) return targets[this.pressed] ? this.pressed : -1;
    return this.hovered >= 0 && targets[this.hovered] ? this.hovered : -1;
  }

  /** The cells marked on the terrain as hovered and pressed, or -1 (debug, tests). */
  get pointerMarks(): { hovered: number; pressed: number; cursor: number } {
    return { hovered: this.hovered, pressed: this.pressed, cursor: this.cursor };
  }

  /** Screen points of every cell still on the map, for keyboard moves (CSS pixels, canvas space). */
  cellScreenPoints(): ({ x: number; y: number } | null)[] {
    const n = this.board?.cellCount ?? 0;
    const out: ({ x: number; y: number } | null)[] = [];
    for (let c = 0; c < n; c++) out.push(this.view.alive[c] ? this.cellScreenPoint(c) : null);
    return out;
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
    this.post.configure(QUALITY[tier].bloom);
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
    this.cancelTransition();
    this.change?.done();
    this.change = null;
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
    this.world.dispose();
    this.orbs.dispose();
    this.flightOrbs.dispose();
    this.fxAir.dispose();
    this.fxGround.dispose();
    this.debris.dispose();
    this.tokens.dispose();
    this.gradeMask?.dispose();
    worldUniforms.uGrade.value.set(1, 0);
    this.post.dispose();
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

  /** Where the orbs of a cell float: the middle of the cell, at orb height. */
  private orbCentre(cell: number): THREE.Vector3 {
    return this.cellTop(cell).add(new THREE.Vector3(0, HOVER + ORB_RADIUS, 0));
  }

  /** Pawn-side pieces of the board: picking columns, marks, chevrons. */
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
    // After the cell marks, so the wash of light on a hovered cell never covers them.
    chevrons.renderOrder = 6;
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
          new THREE.Vector3(x + dx * 0.38, top + 0.003, z + dz * 0.38),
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
  }

  /**
   * Hides the notches of `cell` and those pointing at it (-1 shows them again):
   * a Pulverize previewed there shows the outlets the cells around would lose.
   */
  private previewCut(cell: number): void {
    if (cell === this.cut) return;
    this.cut = cell;
    this.paintChevrons();
  }

  /** Hides the chevrons of pulverized cells and those pointing at them (and the cut, if any). */
  private paintChevrons(): void {
    const chevrons = this.chevrons;
    if (!chevrons) return;
    const alive = this.view.alive;
    for (let j = 0; j < this.chevronMatrices.length; j++) {
      const from = this.chevronLinks[j * 2] as number;
      const to = this.chevronLinks[j * 2 + 1] as number;
      const show = alive[from] === 1 && alive[to] === 1 && from !== this.cut && to !== this.cut;
      chevrons.setMatrixAt(j, show ? (this.chevronMatrices[j] as THREE.Matrix4) : ZERO);
    }
    chevrons.instanceMatrix.needsUpdate = true;
    // Every notch is back to its size: the emphasis is drawn again on the next frame.
    this.emphasised = -1;
  }

  /** The colour a cell's owner shows now: blending through a capture, frosted by a lost turn. */
  private ownerColour(cell: number, owner: number, out: THREE.Color): THREE.Color {
    out.copy(this.playerColors[owner] as THREE.Color);
    const f = this.flip[cell] as number;
    const from = this.flipFrom[cell] as number;
    if (f > 0 && from >= 0) {
      // From the old colour through a flash of white to the new one.
      const t = 1 - f;
      const old = this.playerColors[from] as THREE.Color;
      // A quick, clean change of hue: never through white or a pastel that could be read
      // as another player's colour.
      out.copy(TMP.copy(old).lerp(out, smoothstep(0.0, 0.3, t)));
    }
    const frost = this.frozen[owner] ?? 0;
    if (frost > 0) out.lerp(this.marks.frost, 0.75 * Math.min(1, frost * 1.6));
    return out;
  }

  /** Marks on the cell tops: owners, full cells, hover, the pressed cell, targets, spells. */
  private paintMarks(now: number): void {
    const board = this.board;
    const overlay = this.overlay;
    if (!board || !overlay) return;
    const { owner } = this.view;
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);
    const colour = new THREE.Color();
    const turnColour = this.playerColors[this.turnPlayer] ?? null;
    // The turn ripple: a band of light running out from the middle of the island over the
    // new player's cells, leaving a soft glow behind that fades.
    const front = (1 - this.turnGlow) * 1.5 - 0.2;
    let fullCells = 0;
    let aliveCells = 0;
    for (let c = 0; c < board.cellCount; c++) {
      if (!this.view.alive[c]) {
        overlay.hide(c);
        continue;
      }
      aliveCells++;
      // A Pulverize previewed: the marks leave with the column as it falls away.
      if (c === this.sinking?.cell && this.sink.drop > 0.06) {
        overlay.hide(c);
        continue;
      }
      const o = owner[c] as number;
      const full = !this.over && o >= 0 && this.isFull(c);
      if (full) fullCells++;
      this.shownFull[c] = full ? 1 : 0;
      if (o >= 0) {
        this.ownerColour(c, o, colour);
        // Convert previewed: the border turns towards the colour of the player aiming it.
        if (c === this.previewShown && this.aimSpell === 'convert')
          colour.lerp(
            this.playerColors[this.aimPlayer] ?? colour,
            smoothstep(0, 1, this.previewStrength) * this.convertMix(now / 1000),
          );
        overlay.emblem(c, colour, o, full ? 1 : 0, 1);
        overlay.frame(c, null);
      } else {
        overlay.emblem(c, null, 0, 0);
        overlay.frame(c, null);
      }
      // The keyboard cursor: a crisp dark frame like the interface's focus ring, clear on any ground.
      if (c === this.cursor) overlay.frame(c, CURSOR, 1);
      const f = this.flash[c] as number;
      if (f > 0) overlay.glow(c, this.marks.refuse, 0.7 * f, 2);
      else if (c === this.pressed) overlay.glow(c, this.marks.hover, 0.95, 5);
      // The target under the pointer: a rim in the spell's hue, light enough to let its preview show.
      else if (this.targets?.[c] && c === this.hovered)
        overlay.glow(c, this.spellTints[this.aimSpell], 0.5, 2);
      // Targets glow at the rim, so a board where every cell is a target stays readable.
      // The muted world already sets the targets apart by their colour: a faint rim is enough.
      else if (this.targets?.[c]) overlay.glow(c, this.marks.target, 0.1 + 0.12 * pulse, 1);
      else if (c === this.hovered) overlay.glow(c, this.marks.hover, 0.75, 5);
      else if (this.hints?.[c]) overlay.glow(c, this.marks.target, 0.7 + 0.3 * pulse, 1);
      else if (turnColour && o === this.turnPlayer && this.turnGlow > 0.01) {
        const r = (this.cellReach[c] as number) - front;
        const band = this.reducedMotion ? 0.5 : Math.exp(-(r * r) / 0.035);
        overlay.glow(c, turnColour, this.turnGlow * (0.35 + 0.75 * band), 1);
      } else overlay.glow(c, null, 0);
      const spell = (this.view.spell[c] as number) >= 0;
      overlay.sigil(c, spell ? this.marks.spell : null, 0.85 * (1 - (this.spellPops[c] as number)));
    }
    overlay.commit();
    // The tension: from about one cell in twenty one pawn from bursting, up to one in three.
    // Not behind the menus, and not once the match is won.
    const share = aliveCells > 0 ? fullCells / aliveCells : 0;
    this.tensionTarget = this.attract || this.over ? 0 : smoothstep(0.05, 0.32, share);
    const chevrons = this.chevrons;
    if (chevrons?.instanceColor) {
      // Not while a spell is aimed: no pawn is placed then.
      const focus = this.targets ? -1 : this.pressed >= 0 ? this.pressed : this.hovered;
      const grey = new THREE.Color();
      for (let j = 0; j < this.chevronMatrices.length; j++) {
        const from = this.chevronLinks[j * 2] as number;
        const marked = (owner[from] as number) >= 0;
        // The cell under the pointer shows clearly where its pawns would fly.
        const k = from === focus ? 0.22 : marked ? 0.62 : 0.86;
        chevrons.setColorAt(j, grey.setRGB(k, k, k));
      }
      chevrons.instanceColor.needsUpdate = true;
      this.emphasise(focus, now);
      // Pulverize previewed: the outlets lost with the cell disappear.
      const cut =
        this.targets === null
          ? this.cut
          : this.aimSpell === 'pulverize' && this.previewStrength > 0.3
            ? this.previewShown
            : -1;
      this.previewCut(cut);
    }
  }

  /**
   * Draws the outlet notches of `cell` large, pushed out towards the edge and
   * nudging outwards, the way its pawns would fly if it burst; the notches of
   * the cell emphasised before go back to their size.
   */
  private emphasise(cell: number, now: number): void {
    const chevrons = this.chevrons;
    const board = this.board;
    if (!chevrons || !board) return;
    const previous = this.emphasised;
    this.emphasised = cell;
    if (previous === cell && (cell < 0 || this.reducedMotion)) return;
    const alive = this.view.alive;
    const restore = (c: number) => {
      for (let j = board.outletStart[c] as number; j < (board.outletStart[c + 1] as number); j++) {
        const show = alive[c] === 1 && alive[board.outlets[j] as number] === 1;
        chevrons.setMatrixAt(j, show ? (this.chevronMatrices[j] as THREE.Matrix4) : ZERO);
      }
    };
    if (previous >= 0 && previous !== cell) restore(previous);
    if (cell >= 0) {
      const nudge = this.reducedMotion ? 0 : 0.025 * (0.5 + 0.5 * Math.sin(now / 190));
      const x = board.x[cell] as number;
      const z = board.z[cell] as number;
      const top = this.cellTopY(cell) + 0.004;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      // Long and narrow, reaching over the edge into the neighbour: an arrow, not a corner bracket.
      const big = new THREE.Vector3(1.3, 1, 2.6);
      for (
        let j = board.outletStart[cell] as number;
        j < (board.outletStart[cell + 1] as number);
        j++
      ) {
        const t = board.outlets[j] as number;
        if (alive[cell] !== 1 || alive[t] !== 1) continue;
        const dx = (board.x[t] as number) - x;
        const dz = (board.z[t] as number) - z;
        q.setFromAxisAngle(UP, Math.atan2(-dx, -dz));
        const r = 0.36 + nudge;
        chevrons.setMatrixAt(j, m.compose(TMPV.set(x + dx * r, top, z + dz * r), q, big));
      }
    }
    chevrons.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------- animation

  private cue(cue: Cue): void {
    this.opts.onCue?.(cue);
  }

  /** Effects are shown only while animating at a speed a viewer can follow. */
  private get showEffects(): boolean {
    return this.speed > 0;
  }

  private rand(): number {
    this.fxSeed = (Math.imul(this.fxSeed, 1664525) + 1013904223) >>> 0;
    return this.fxSeed / 4294967296;
  }

  private buildSteps(events: readonly MatchEvent[]): Step[] {
    const steps: Step[] = [];
    // The view as it will be when each step plays, to know owners and counts in advance.
    const sim = copyView(this.view);
    let i = 0;
    while (i < events.length) {
      const e = events[i] as MatchEvent;
      if (e.type === 'placed') {
        applyEvent(sim, e);
        const to = this.orbCentre(e.cell);
        const offset = (LAYOUTS[Math.min(e.count, MAX_SHOWN)] ?? [])[
          Math.min(e.count, MAX_SHOWN) - 1
        ];
        if (offset) to.add(new THREE.Vector3(offset[0], offset[1], offset[2]));
        steps.push({
          duration: 300,
          begin: () => this.cue({ kind: 'place', player: e.player }),
          flights: [
            {
              from: to.clone().add(new THREE.Vector3(0, 1.8, 0)),
              to,
              arc: 0,
              player: e.player,
              drop: true,
            },
          ],
          end: () => {
            applyEvent(this.view, e);
            this.pops[e.cell] = 1;
            this.landing(e.cell, e.player, 0.55);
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
          i++;
        }
        const bursts = group.filter((g) => g.type === 'burst');
        const rest = group.filter((g) => g.type !== 'burst');
        // Where each eliminated player lost their last cell, for the moment of elimination.
        const lastCell = new Map<number, number>();
        for (const g of group) {
          if (g.type === 'captured' && g.from >= 0) lastCell.set(g.from, g.cell);
        }
        for (const g of group) applyEvent(sim, g);
        const flights: Flight[] = [];
        let player = -1;
        for (const b of bursts) {
          if (b.type !== 'burst') continue;
          player = b.player;
          const source = this.orbCentre(b.cell).add(new THREE.Vector3(0, 0.12, 0));
          for (const t of b.targets) {
            // Land above the stack, so an arriving orb never passes through the orbs at rest.
            const to = this.orbCentre(t).add(new THREE.Vector3(0, 0.3, 0));
            // Leave from the side facing the target, so the orbs fan out at once.
            const dir = new THREE.Vector3(to.x - source.x, 0, to.z - source.z).normalize();
            const from = source.clone().addScaledVector(dir, 0.18);
            flights.push({
              from,
              to,
              arc: 0.9 + Math.max(0, from.y - to.y) * 0.12,
              groundFrom: this.cellTopY(b.cell),
              groundTo: this.cellTopY(t),
              player: b.player,
              trail: true,
            });
          }
        }
        const captured = rest.filter((g) => g.type === 'captured').length;
        // Waves speed up as the chain grows, so long chains keep moving.
        const duration = Math.max(110, 460 * 0.9 ** (wave - 1));
        steps.push({
          duration,
          begin: () => {
            for (const b of bursts) {
              if (b.type !== 'burst') continue;
              applyEvent(this.view, b);
              this.burstEffect(b.cell, b.player, wave);
            }
            this.cue({ kind: 'burst', wave, cells: bursts.length, player });
            this.chargeChain(wave, bursts, player);
          },
          flights,
          end: () => {
            for (const g of rest) {
              if (g.type === 'captured' && g.from >= 0) {
                this.flipFrom[g.cell] = g.from;
                this.flip[g.cell] = 1;
              }
              applyEvent(this.view, g);
              if (g.type === 'transferred') {
                this.pops[g.to] = 1;
                this.landing(g.to, g.player, 0.4);
              }
            }
            this.cue({ kind: 'land', wave, captured });
            for (const g of rest) {
              if (g.type === 'eliminated') {
                this.eliminationEffect(g.player, lastCell.get(g.player) ?? -1);
                this.cue({ kind: 'eliminated', player: g.player });
              }
            }
          },
        });
      } else if (e.type === 'chainCut') {
        // The pawns lost by the cut rise and fade away.
        const flights: Flight[] = [];
        let lost = 0;
        for (const { cell, removed } of e.cells) {
          lost += removed;
          const from = this.orbCentre(cell).add(new THREE.Vector3(0, 0.1, 0));
          const owner = sim.owner[cell] as number;
          for (let r = 0; r < Math.min(removed, 6); r++) {
            const to = from.clone().add(new THREE.Vector3((r - 1) * 0.16, 1.5 + r * 0.1, 0));
            flights.push({ from, to, arc: 0, player: owner, vanish: true });
          }
        }
        applyEvent(sim, e);
        steps.push({
          duration: 900,
          begin: () => {
            applyEvent(this.view, e);
            this.cue({ kind: 'chainCut', lost });
          },
          flights,
          end: () => {
            for (const { cell } of e.cells) this.pops[cell] = 1;
          },
        });
        i++;
      } else if (e.type === 'spellSpawned') {
        applyEvent(sim, e);
        steps.push({
          duration: 420,
          begin: () => {
            applyEvent(this.view, e);
            this.spellPops[e.cell] = 1;
            this.sparkle(e.cell, this.marks.spell, 10, 0.95);
            this.cue({ kind: 'spellSpawn', spell: e.spell });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'spellLost' || e.type === 'spellActivated') {
        applyEvent(sim, e);
        const claimed = e.type === 'spellActivated';
        const how = claimed ? 'claimed' : e.reason;
        steps.push({
          duration: claimed ? 380 : e.reason === 'expired' ? 360 : 0,
          begin: () => {
            if (this.showEffects) this.leaving.push({ cell: e.cell, spell: e.spell, how, age: 0 });
            if (claimed) {
              this.sparkle(e.cell, this.playerColors[e.player] as THREE.Color, 14, 0.95);
              this.cue({ kind: 'spellClaim', spell: e.spell });
            } else this.cue({ kind: 'spellLost' });
            applyEvent(this.view, e);
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'targetRequested' || e.type === 'targetChosen') {
        const chosen = e.type === 'targetChosen';
        const targets = chosen ? null : e.targets;
        steps.push({
          duration: chosen ? 260 : 0,
          begin: () => {
            if (e.type === 'targetRequested') {
              this.aimSpell = e.spell;
              this.aimPlayer = e.player;
            }
            this.setTargets(targets);
            // A Pulverize previewed on another cell than the one chosen gives its notches back.
            if (e.type === 'targetRequested' || this.cut !== e.cell) this.previewCut(-1);
            if (e.type === 'targetChosen') {
              this.flash[e.cell] = 0;
              this.implode(e.cell);
            } else this.cue({ kind: 'aim', spell: e.spell });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'pawnRemoved') {
        // The removed pawn rises and fades away.
        const owner = sim.owner[e.cell] as number;
        applyEvent(sim, e);
        const from = this.orbCentre(e.cell).add(new THREE.Vector3(0, 0.1, 0));
        steps.push({
          duration: 700,
          begin: () => {
            applyEvent(this.view, e);
            this.sparkle(e.cell, this.playerColors[owner] as THREE.Color, 10, 1.4);
            this.cue({ kind: 'remove' });
          },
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
          duration: 640,
          begin: () => {
            this.swirl(e.cell, e.to);
            this.flipFrom[e.cell] = e.from;
            this.flip[e.cell] = 1;
            applyEvent(this.view, e);
            this.pops[e.cell] = 1;
            this.cue({ kind: 'convert', player: e.to });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'pulverized') {
        // The block breaks up and falls away; its pawns fade as they go.
        applyEvent(sim, e);
        const from = this.orbCentre(e.cell);
        const flights: Flight[] = [];
        for (let r = 0; r < Math.min(e.pawns, 6); r++) {
          const to = from.clone().add(new THREE.Vector3((r - 1) * 0.16, -1.6, 0));
          flights.push({ from, to, arc: 0.3, player: e.owner, vanish: true });
        }
        steps.push({
          duration: 1050,
          crumbling: e.cell,
          begin: () => {
            applyEvent(this.view, e);
            this.startCrumble(e.cell);
            this.cue({ kind: 'pulverize' });
          },
          flights,
          end: () => {
            this.removeCrumble();
            this.paintChevrons();
            this.shadowDirty = true;
          },
        });
        i++;
      } else if (e.type === 'turnSkipped') {
        steps.push({
          duration: e.reason === 'spell' ? 760 : 420,
          begin: () => {
            if (this.showEffects) this.frozen[e.player] = 1;
            this.frostEffect(e.player);
            this.cue({ kind: 'skip', player: e.player });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'eliminated') {
        // An elimination outside a chain reaction (a spell took the last pawns).
        steps.push({
          duration: 700,
          begin: () => {
            this.eliminationEffect(e.player, -1);
            this.cue({ kind: 'eliminated', player: e.player });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'won') {
        steps.push({
          duration: 1300,
          begin: () => {
            // The match is over: full-cell frames no longer mean anything.
            this.over = true;
            this.winner = e.player;
            // The celebration has its own light: the charge of the last chain gives way to it.
            this.heat = 0;
            this.trauma = 0;
            this.pulse = 0;
            this.victoryEffect(e.player);
            this.cue({ kind: 'victory', player: e.player });
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else if (e.type === 'turn') {
        // The turn passes: the new player's cells light up.
        const player = e.player;
        steps.push({
          duration: 0,
          begin: () => {
            this.turnPlayer = player;
            this.turnGlow = 1;
          },
          flights: [],
          end: () => {},
        });
        i++;
      } else {
        // timedOut, spellFizzled: nothing to show on the board.
        i++;
      }
    }
    return steps;
  }

  // ---------------------------------------------------------------- effects

  /**
   * A long chain reaction charges the scene: from the fourth wave on, the
   * world's colours grow richer, the orbs glow more, and each wave gives the
   * view a short shake, stronger the longer the chain and the more cells burst
   * at once. Short chains are left as they are.
   */
  private chargeChain(wave: number, bursts: readonly MatchEvent[], player: number): void {
    if (!this.showEffects || !this.board) return;
    const long = smoothstep(3, 12, wave);
    if (long <= 0) return;
    const cells = bursts.length;
    this.heat = Math.max(this.heat, long);
    this.trauma = Math.max(this.trauma, long * Math.min(1, 0.45 + cells / 10));
    // The wave's ring leaves from the middle of its bursts, on screen.
    const mid = new THREE.Vector3();
    for (const b of bursts) if (b.type === 'burst') mid.add(this.orbCentre(b.cell));
    mid.multiplyScalar(1 / Math.max(1, cells)).project(this.rig.camera);
    this.pulseCentre.set((mid.x + 1) / 2, (mid.y + 1) / 2);
    this.pulse = long * Math.min(1, 0.55 + cells / 8);
    this.pulseAge = 0;
    const colour = this.playerColors[player];
    if (colour) this.chainTint.copy(normalised(colour));
  }

  /** A burst: a flash of the player's light, a shockwave on the ground and sparks. */
  private burstEffect(cell: number, player: number, wave: number): void {
    if (!this.showEffects || !this.board) return;
    const c = this.orbCentre(cell);
    const colour = this.playerColors[player] as THREE.Color;
    const hue = normalised(colour);
    const top = this.cellTopY(cell);
    this.fxAir.spawn({
      kind: 'glow',
      x: c.x,
      y: c.y,
      z: c.z,
      size: 0.55,
      sizeEnd: 1.1,
      colour: hue,
      intensity: 1.1,
      alpha: 0.55,
      life: 0.24,
    });
    this.fxGround.spawn({
      kind: 'ring',
      x: c.x,
      y: top + 0.012,
      z: c.z,
      size: 0.35,
      sizeEnd: 1.6,
      colour: hue,
      intensity: 1.5,
      alpha: 1,
      life: 0.5,
    });
    if (this.reducedMotion) return;
    const sparks = wave > 12 ? 4 : 7;
    for (let k = 0; k < sparks; k++) {
      const a = this.rand() * Math.PI * 2;
      const sp = 1.4 + this.rand() * 1.6;
      this.fxAir.spawn({
        kind: 'spark',
        x: c.x,
        y: c.y,
        z: c.z,
        vx: Math.cos(a) * sp,
        vy: 1.2 + this.rand() * 1.8,
        vz: Math.sin(a) * sp,
        gravity: 7,
        drag: 0.2,
        size: 0.13,
        sizeEnd: 0.04,
        colour: hue,
        intensity: 2.4,
        alpha: 1,
        life: 0.45 + this.rand() * 0.2,
      });
    }
  }

  /** Pawns landing on a cell: a small ring of their light. */
  private landing(cell: number, player: number, size: number): void {
    if (!this.showEffects || !this.board) return;
    const top = this.cellTop(cell);
    this.fxGround.spawn({
      kind: 'ring',
      x: top.x,
      y: top.y + 0.012,
      z: top.z,
      size: 0.2,
      sizeEnd: size + 0.4,
      colour: normalised(this.playerColors[player] as THREE.Color),
      intensity: 1.1,
      alpha: 0.75,
      life: 0.32,
    });
  }

  /** A few motes rising from a cell (spells appearing, claimed or taking a pawn). */
  private sparkle(cell: number, colour: THREE.Color, count: number, intensity: number): void {
    if (!this.showEffects || !this.board || this.reducedMotion) return;
    const top = this.cellTop(cell);
    for (let k = 0; k < count; k++) {
      const a = this.rand() * Math.PI * 2;
      const r = 0.15 + this.rand() * 0.3;
      this.fxAir.spawn({
        kind: 'spark',
        x: top.x + Math.cos(a) * r,
        y: top.y + 0.2 + this.rand() * 0.5,
        z: top.z + Math.sin(a) * r,
        vy: 0.6 + this.rand() * 0.8,
        drag: 0.4,
        size: 0.06,
        sizeEnd: 0.0,
        colour,
        intensity,
        alpha: 0.9,
        life: 0.55 + this.rand() * 0.35,
        delay: this.rand() * 0.15,
      });
    }
  }

  /** A spell's aim lands: a ring closing in on the target. */
  private implode(cell: number): void {
    if (!this.showEffects || !this.board) return;
    const top = this.cellTop(cell);
    this.fxGround.spawn({
      kind: 'ring',
      x: top.x,
      y: top.y + 0.014,
      z: top.z,
      size: 1.5,
      sizeEnd: 0.15,
      colour: this.marks.target,
      intensity: 1,
      alpha: 0.4,
      alphaEnd: 1,
      life: 0.26,
    });
  }

  /** Convert: motes of the new owner's light spiral in to the cell. */
  private swirl(cell: number, player: number): void {
    if (!this.showEffects || !this.board) return;
    const c = this.orbCentre(cell);
    const hue = normalised(this.playerColors[player] as THREE.Color);
    const count = this.reducedMotion ? 0 : 16;
    for (let k = 0; k < count; k++) {
      this.fxAir.spawn({
        kind: 'spark',
        x: c.x,
        y: c.y + 0.5,
        z: c.z,
        size: 0.08,
        sizeEnd: 0.03,
        colour: hue,
        intensity: 2,
        alpha: 1,
        alphaEnd: 0.6,
        life: 0.5,
        delay: (k % 8) * 0.02,
        orbit: { r0: 0.62, r1: 0.05, spin: 1.1, angle: (k / count) * Math.PI * 2, y1: c.y },
      });
    }
    this.fxGround.spawn({
      kind: 'ring',
      x: c.x,
      y: this.cellTopY(cell) + 0.012,
      z: c.z,
      size: 1.3,
      sizeEnd: 0.3,
      colour: hue,
      intensity: 1.3,
      alpha: 0.3,
      alphaEnd: 1,
      life: 0.5,
    });
  }

  /** Skip: a cold ring passes over each of the player's cells. */
  private frostEffect(player: number): void {
    if (!this.showEffects || !this.board) return;
    for (let c = 0; c < this.board.cellCount; c++) {
      if (this.view.owner[c] !== player || !this.view.alive[c]) continue;
      const top = this.cellTop(c);
      this.fxGround.spawn({
        kind: 'ring',
        x: top.x,
        y: top.y + 0.012,
        z: top.z,
        size: 0.3,
        sizeEnd: 1.0,
        colour: this.marks.frost,
        intensity: 1,
        alpha: 0.9,
        life: 0.6,
      });
    }
  }

  /** A player is out: a ring of their colour spreads from their last cell across the island. */
  private eliminationEffect(player: number, cell: number): void {
    if (!this.showEffects || !this.board) return;
    const at = cell >= 0 ? this.cellTop(cell) : this.world.centre.clone();
    const hue = normalised(this.playerColors[player] as THREE.Color);
    for (let k = 0; k < 2; k++) {
      this.fxGround.spawn({
        kind: 'ring',
        x: at.x,
        y: at.y + 0.02,
        z: at.z,
        size: 0.4,
        sizeEnd: Math.min(this.world.radius * 2.2, 9),
        colour: hue,
        intensity: 1,
        alpha: 0.8,
        life: 1.0,
        delay: k * 0.16,
      });
    }
  }

  /** Victory: the winner's light shoots up from their cells and bursts over the island. */
  private victoryEffect(player: number): void {
    if (!this.showEffects || !this.board) return;
    const hue = normalised(this.playerColors[player] as THREE.Color);
    const cells: number[] = [];
    for (let c = 0; c < this.board.cellCount; c++) {
      if (this.view.owner[c] === player && this.view.alive[c]) cells.push(c);
    }
    if (cells.length === 0) return;
    // Every owned cell sends up a ring of light.
    for (const c of cells) this.landing(c, player, 0.9);
    if (this.reducedMotion) return;
    const rockets = 10;
    for (let k = 0; k < rockets; k++) {
      const cell = cells[Math.floor(this.rand() * cells.length)] as number;
      const p = this.orbCentre(cell);
      const delay = 0.1 + k * 0.2;
      const vy = 4.4 + this.rand() * 0.8;
      const rise = 0.5;
      this.fxAir.spawn({
        kind: 'spark',
        x: p.x,
        y: p.y,
        z: p.z,
        vy,
        gravity: 5,
        size: 0.3,
        sizeEnd: 0.18,
        colour: hue,
        intensity: 2.6,
        alpha: 1,
        alphaEnd: 0.8,
        life: rise,
        delay,
      });
      const apex = p.y + vy * rise - 2.5 * rise * rise;
      this.fxAir.spawn({
        kind: 'glow',
        x: p.x,
        y: apex,
        z: p.z,
        size: 0.5,
        sizeEnd: 1.3,
        colour: hue,
        intensity: 1.4,
        alpha: 0.7,
        life: 0.35,
        delay: delay + rise,
      });
      for (let s = 0; s < 24; s++) {
        const a = this.rand() * Math.PI * 2;
        const b = Math.acos(2 * this.rand() - 1);
        const sp = 2.2 + this.rand() * 1.2;
        this.fxAir.spawn({
          kind: 'spark',
          x: p.x,
          y: apex,
          z: p.z,
          vx: Math.sin(b) * Math.cos(a) * sp,
          vy: Math.cos(b) * sp,
          vz: Math.sin(b) * Math.sin(a) * sp,
          gravity: 1.6,
          drag: 0.35,
          size: 0.22,
          sizeEnd: 0.08,
          colour: hue,
          intensity: 1.5,
          alpha: 1,
          alphaEnd: 0,
          life: 1.3 + this.rand() * 0.5,
          delay: delay + rise,
        });
      }
    }
  }

  /** The pulverized cell's block leaves the island, breaks up and falls into the clouds. */
  private startCrumble(cell: number): void {
    this.removeCrumble();
    const mesh = this.world.columnOf(cell);
    this.world.setAlive(this.view.alive);
    this.shadowDirty = true;
    const board = this.board;
    if (board && this.showEffects) {
      const x = board.x[cell] as number;
      const z = board.z[cell] as number;
      const top = this.cellTopY(cell);
      const bottom = Math.max(this.world.cellBottom(cell), top - 2.5);
      const p = this.palette;
      this.debris.shatter(
        x,
        z,
        top,
        bottom,
        new THREE.Color(p.grass.high),
        [
          new THREE.Color(p.cliff.light),
          new THREE.Color(p.cliff.dark),
          new THREE.Color(p.cliff.under),
        ],
        () => this.rand(),
        this.reducedMotion ? 6 : 16,
      );
      const dust = new THREE.Color(p.cliff.light).lerp(WHITE, 0.35);
      for (let k = 0; k < (this.reducedMotion ? 3 : 9); k++) {
        const a = this.rand() * Math.PI * 2;
        this.fxAir.spawn({
          kind: 'dust',
          x: x + Math.cos(a) * 0.35,
          y: top - this.rand() * 0.6,
          z: z + Math.sin(a) * 0.35,
          vx: Math.cos(a) * 0.5,
          vy: 0.25,
          vz: Math.sin(a) * 0.5,
          drag: 0.3,
          size: 0.45,
          sizeEnd: 1.1,
          colour: dust,
          alpha: 0.75,
          life: 0.9 + this.rand() * 0.3,
        });
      }
    }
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
    // A short shudder, then the column drops and narrows as it breaks up.
    const shudder = t < 0.18 && !this.reducedMotion ? Math.sin(t * 160) * 0.03 : 0;
    const fall = Math.max(0, t - 0.15) / 0.85;
    const k = Math.max(0.001, 1 - fall * fall);
    c.mesh.scale.set(0.35 + 0.65 * k, 1, 0.35 + 0.65 * k);
    c.mesh.position.set(
      x * (1 - c.mesh.scale.x) + shudder,
      -fall * fall * 3.4,
      z * (1 - c.mesh.scale.z),
    );
    c.mesh.visible = fall < 0.98;
  }

  /**
   * A Pulverize previewed on the cell under the pointer: its column falls out
   * of the island in a loop, leaving its hole open a moment, and comes back.
   */
  private animateSinking(dt: number): void {
    const board = this.board;
    const cell =
      board &&
      this.targets !== null &&
      !this.over &&
      this.aimSpell === 'pulverize' &&
      this.previewStrength > 0.05
        ? this.previewShown
        : -1;
    this.setSinking(cell);
    const s = this.sinking;
    if (!s || !board) {
      this.sink = NO_SINK;
      return;
    }
    // Real time, like the preview it belongs to; still while the game is paused.
    if (!this.paused) s.clock += dt / 1000;
    const calm = this.reducedMotion;
    this.sink = sinkPose(s.clock, smoothstep(0, 1, this.previewStrength), calm);
    const x = board.x[s.cell] as number;
    const z = board.z[s.cell] as number;
    const k = 1 - 0.55 * this.sink.narrow;
    s.mesh.scale.set(k, 1, k);
    s.mesh.position.set(x * (1 - k) + this.sink.shake, -this.sink.drop, z * (1 - k));
    // The marks on the cell top go down with it (they are hidden once it falls).
    this.overlay?.place(s.cell, x + this.sink.shake, this.cellTopY(s.cell) - this.sink.drop, z);
  }

  /**
   * Takes `cell`'s column out of the island to preview a Pulverize on it (-1
   * puts the column previewed before back). One rebuild of the island either way.
   */
  private setSinking(cell: number): void {
    const old = this.sinking;
    if ((old?.cell ?? -1) === cell) return;
    this.dropSinking();
    const mesh = cell >= 0 ? this.world.columnOf(cell) : null;
    const alive = this.view.alive.slice();
    if (mesh) {
      alive[cell] = 0;
      this.sinking = { cell, mesh, clock: 0 };
      this.scene.add(mesh);
    }
    if (old || mesh) this.world.setAlive(alive);
    this.shadowDirty = true;
  }

  /** Removes the previewed column, if any, without rebuilding the island. */
  private dropSinking(): void {
    const s = this.sinking;
    if (!s) return;
    this.scene.remove(s.mesh);
    s.mesh.geometry.dispose();
    this.sinking = null;
    this.sink = NO_SINK;
    const board = this.board;
    if (board && this.overlay && s.cell < board.cellCount) {
      this.overlay.place(
        s.cell,
        board.x[s.cell] as number,
        this.cellTopY(s.cell),
        board.z[s.cell] as number,
      );
    }
  }

  private clearEffects(): void {
    this.fxAir.clear();
    this.fxGround.clear();
    this.debris.clear();
    this.leaving = [];
    this.flip.fill(0);
    this.frozen.fill(0);
    this.heat = 0;
    this.trauma = 0;
    this.pulse = 0;
    this.pulseAge = 1;
  }

  // ---------------------------------------------------------------- clock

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
    this.removeCrumble();
    this.clearEffects();
    this.pops.fill(0);
    this.spellPops.fill(0);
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
    for (let left = ms; left > 0; left -= 40) this.stepTransition(Math.min(40, left));
  }

  private resolveIdle(): void {
    this.boost = 1;
    const list = this.idleResolvers;
    this.idleResolvers = [];
    for (const r of list) r();
  }

  /** Moves the animation clock by `dt` ms of real time. */
  private advance(dt: number): void {
    if (this.speed === 0) {
      if (this.animating) this.flushSteps();
      return;
    }
    const scaled = dt * this.speed * this.boost;
    let budget = scaled;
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
        a.elapsed = a.step.duration;
        a.step.end();
        this.active = null;
      }
    }
    this.decay(scaled);
    if (!this.animating) {
      if (this.idleResolvers.length > 0) this.resolveIdle();
      // Fast-forward lasts for one move only.
      else this.boost = 1;
    }
  }

  /** Fades the short-lived marks and moves the effects by `ms` of animation time. */
  private decay(ms: number): void {
    const s = ms / 1000;
    this.animTime += s;
    for (let c = 0; c < this.pops.length; c++) {
      this.pops[c] = Math.max(0, (this.pops[c] as number) - ms / 260);
      this.flash[c] = Math.max(0, (this.flash[c] as number) - ms / 400);
      this.spellPops[c] = Math.max(0, (this.spellPops[c] as number) - ms / 420);
      this.flip[c] = Math.max(0, (this.flip[c] as number) - ms / 320);
    }
    for (let p = 0; p < this.frozen.length; p++) {
      this.frozen[p] = Math.max(0, (this.frozen[p] as number) - ms / 1100);
    }
    // The charge holds through a chain (each wave raises it again) and fades once it ends.
    this.heat = Math.max(0, this.heat - ms / 1500);
    this.trauma = Math.max(0, this.trauma - ms / 420);
    this.turnGlow = Math.max(0, this.turnGlow - ms / 1100);
    this.pulseAge = Math.min(1, this.pulseAge + ms / 700);
    if (this.pulseAge >= 1) this.pulse = 0;
    for (const l of this.leaving) l.age += s;
    this.leaving = this.leaving.filter((l) => l.age < 0.6);
    this.fxAir.update(s);
    this.fxGround.update(s);
    this.debris.update(s);
  }

  // ------------------------------------------------------------- per frame

  /** CPU time of recent frames, in ms (performance checks). */
  readonly frameCpu: number[] = [];

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    const started = performance.now();
    const dt = Math.min(100, now - this.lastTime);
    this.lastTime = now;
    const running = !this.manualClock && !this.paused;
    if (running) {
      if (this.animating || this.speed === 0) this.advance(dt);
      else this.decay(dt * Math.max(this.speed, 0.0001));
    }
    if (running) this.stepTransition(dt);
    if (this.ambientFixed === null && running) this.ambient += dt / 1000;
    // The slow turn behind the menus follows the ambient clock, so a still frame stays still.
    if (this.attract && this.spin && this.ambientFixed === null && running && !this.reducedMotion)
      if (this.pointers.size === 0) this.rig.turn((dt / 1000) * ATTRACT_SPIN);
    this.rig.update(dt);
    const cam = this.rig.current;
    const canvas = this.opts.canvas;
    const lightMoved = this.world.update(
      this.ambient,
      cam,
      canvas.clientWidth / Math.max(1, canvas.clientHeight),
    );
    // Orbs cast no shadows (they are lights); only the terrain changing or the light
    // turning needs a new shadow map.
    const moving = this.crumble !== null || this.sinking !== null || this.debris.active > 0;
    const shadows = this.shadowDirty || lightMoved || moving;
    if (shadows) {
      this.renderer.shadowMap.needsUpdate = true;
      // One more refresh after the crumbling ends, for the final shape.
      this.shadowDirty = moving;
    }
    overlayUniforms.uYaw.value = cam.yaw;
    overlayUniforms.uTime.value = this.ambient;
    orbUniforms.uTime.value = this.ambient;
    // Marks pulse with the ambient clock, so a frozen clock gives a still frame.
    const t = this.ambient * 1000;
    this.animateSinking(dt);
    this.paintMarks(t);
    this.animateCrumble();
    this.updateOrbs(this.ambient);
    this.updateSpellTokens(this.ambient);
    this.fxAir.draw();
    this.fxGround.draw();
    this.grade(dt);
    const change = this.change;
    this.post.setTransition(
      change?.look ?? null,
      change ? coverage(change.t) : 0,
      change?.time ?? 0,
    );
    const shaken = this.shake(canvas);
    this.renderer.info.reset();
    this.post.render(this.scene, this.rig.camera);
    const info = this.renderer.info.render;
    if (shadows) {
      this.stats = { calls: info.calls, triangles: info.triangles, tier: this.tier };
      const waiters = this.statsWaiters;
      this.statsWaiters = [];
      for (const w of waiters) w(this.stats);
    }
    this.updateLabels();
    if (shaken) this.shake(canvas, shaken);
    if (!this.tierLocked) {
      const next = this.watch.sample(dt, this.tier, this.animating || shadows);
      if (next) this.setQuality(next, false);
    }
    this.frameCpu.push(performance.now() - started);
    if (this.frameCpu.length > 600) this.frameCpu.splice(0, 300);
    this.frame = requestAnimationFrame(this.tick);
  };

  /**
   * The world's colour grade: muted while a spell is aimed (its targets keep
   * their colour), richer in a long chain reaction, with the glow of the orbs.
   */
  private grade(dt: number): void {
    const aiming = this.targets !== null && !this.over;
    // Real time, so the mute settles even with the animation clock stopped.
    const step = dt / 260;
    this.aimMute = aiming ? Math.min(1, this.aimMute + step) : Math.max(0, this.aimMute - step);
    const mute = smoothstep(0, 1, this.aimMute);
    const heat = smoothstep(0, 1, this.heat);
    // A touch richer only: more would turn the grass acid and hide yellow owners on it.
    worldUniforms.uGrade.value.set((1 - 0.58 * mute) * (1 + 0.1 * heat), 1);
    // The tension eases in and out over a second or two, in real time; a spell being aimed
    // has the world for itself.
    this.tension += (this.tensionTarget - this.tension) * (1 - Math.exp(-dt / 900));
    if (Math.abs(this.tension - this.tensionTarget) < 1e-4) this.tension = this.tensionTarget;
    const tense = smoothstep(0, 1, this.tension) * (1 - mute);
    worldUniforms.uTension.value = tense;
    // The heartbeat quickens with the tension; it follows the ambient clock, so it stops when paused.
    const ambientStep = Math.max(0, this.ambient - this.beatAmbient);
    this.beatAmbient = this.ambient;
    this.beat += Math.min(ambientStep, 0.1) * (0.8 + 0.7 * tense);
    this.post.setTension(tense * (0.88 + 0.12 * this.heartbeat()));
    this.magic(dt, mute);
    this.post.setGlow(1 + 0.2 * heat + 0.1 * tense);
    this.post.setChain({
      heat,
      pulse: this.pulse,
      age: this.pulseAge,
      centre: this.pulseCentre,
      tint: this.chainTint,
      calm: this.reducedMotion,
    });
  }

  /** The heartbeat of a tense board now, 0–1: a strong beat and a softer one after it. */
  private heartbeat(): number {
    const f = this.beat - Math.floor(this.beat);
    const a = Math.exp(-(((f - 0.04) / 0.055) ** 2));
    const b = 0.6 * Math.exp(-(((f - 0.27) / 0.06) ** 2));
    return Math.max(a, b);
  }

  /**
   * The magic of a spell being aimed, as strong as the world is muted: the
   * world takes on the spell's hue and pattern, its aura drifts in from the
   * edges, and the target under the pointer previews the effect.
   */
  private magic(dt: number, mute: number): void {
    const board = this.board;
    const cell = this.previewCell();
    if (cell >= 0) this.previewShown = cell;
    // Real time, like the mute: quick in, so the preview follows the pointer.
    this.previewStrength =
      cell >= 0
        ? Math.min(1, this.previewStrength + dt / 140)
        : Math.max(0, this.previewStrength - dt / 200);
    if (this.previewStrength <= 0) this.previewShown = -1;
    const tint = this.spellTints[this.aimSpell];
    const kind = AIM_PATTERN[this.aimSpell];
    // The magic moves on the ambient clock (it stops when paused) and stands still with reduced motion.
    const time = this.reducedMotion ? 0 : this.ambient;
    const shown = this.previewShown;
    const aim = worldUniforms.uAim.value;
    aim.set(mute, kind, time, smoothstep(0, 1, this.previewStrength));
    worldUniforms.uAimTint.value.copy(tint);
    const square = worldUniforms.uAimCell.value;
    if (board && shown >= 0) square.setX(board.x[shown] as number).setY(board.z[shown] as number);
    else square.setX(-1).setY(-1);
    const canvas = this.renderer.domElement;
    this.post.aura.set(
      mute,
      tint,
      kind,
      time,
      canvas.clientWidth / Math.max(1, canvas.clientHeight),
    );
  }

  /**
   * Shakes the view in a long chain reaction by moving the projection a few
   * pixels, on the animation clock (frame sequences repeat exactly). Called
   * again with the values it returned, it puts the projection back, so picking
   * and the camera rig never see the shake. No shake with reduced motion.
   */
  private shake(
    canvas: HTMLCanvasElement,
    undo?: { x: number; y: number },
  ): { x: number; y: number } | null {
    const e = this.rig.camera.projectionMatrix.elements;
    if (undo) {
      // Back to the values saved, exactly.
      e[12] = undo.x;
      e[13] = undo.y;
      return null;
    }
    if (this.reducedMotion || this.paused || this.trauma <= 0.001) return null;
    const amp = 8.4 * this.trauma * this.trauma;
    const t = this.animTime;
    const px = amp * (Math.sin(t * 61) * 0.6 + Math.sin(t * 97 + 1.3) * 0.4);
    const py = amp * (Math.sin(t * 73 + 2.1) * 0.6 + Math.sin(t * 89 + 0.4) * 0.4);
    const saved = { x: e[12] as number, y: e[13] as number };
    e[12] = saved.x + (2 * px) / Math.max(1, canvas.clientWidth);
    e[13] = saved.y + (2 * py) / Math.max(1, canvas.clientHeight);
    return saved;
  }

  private updateOrbs(seconds: number): void {
    const board = this.board;
    this.orbs.begin();
    this.flightOrbs.begin();
    if (!board) {
      this.orbs.end();
      this.flightOrbs.end();
      this.dropShadows.count = 0;
      return;
    }
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const colour = new THREE.Color();
    const calm = this.reducedMotion;
    const { owner, count } = this.view;
    const tense = worldUniforms.uTension.value;
    const beat = this.heartbeat();
    this.shownOrbs.fill(0);
    this.shownOwner.fill(-1);
    for (let c = 0; c < board.cellCount; c++) {
      const n = count[c] as number;
      const o = owner[c] as number;
      if (n <= 0 || o < 0 || !this.view.alive[c]) continue;
      const shown = Math.min(n, MAX_SHOWN);
      const layout = LAYOUTS[shown] as ReadonlyArray<readonly [number, number, number]>;
      const centre = this.orbCentre(c);
      // Pulverize previewed: the pawns fall with the column, drawing in and fading as it crumbles.
      const sunk = c === this.sinking?.cell ? this.sink : NO_SINK;
      centre.y -= sunk.drop;
      centre.x += sunk.shake;
      const gather = 1 - 0.55 * sunk.narrow;
      const fade = 1 - smoothstep(0.25, 0.85, sunk.narrow);
      const full = !this.over && this.isFull(c);
      this.ownerColour(c, o, colour);
      const frost = this.frozen[o] ?? 0;
      // The cluster turns slowly; a full cell spins faster, trembles and throbs.
      const spin = calm ? 0 : seconds * (full ? 1.6 : 0.3) + c * 1.7;
      const cos = Math.cos(spin);
      const sin = Math.sin(spin);
      const bob = calm ? 0 : 0.018 * Math.sin(seconds * 1.7 + c * 0.9);
      // Under tension the full cells give up their own rhythm and throb together, to one heartbeat.
      const throb = full ? mix(0.5 + 0.5 * Math.sin(seconds * 7.5 + c), beat, tense) : 0;
      const pop = 1 + 0.32 * (this.pops[c] as number);
      const victory = this.winner === o ? 0.04 * Math.sin(seconds * 3 + c) : 0;
      let glow = 1 + (full ? 0.06 + 0.16 * throb : 0) + victory;
      glow *= 1 - 0.45 * Math.min(1, frost * 1.6);
      const size = pop * (full && !calm ? 1 + 0.05 * throb : 1);
      // The effect of the spell aimed, previewed on the target under the pointer.
      const preview = c === this.previewShown ? smoothstep(0, 1, this.previewStrength) : 0;
      const spell = this.aimSpell;
      if (preview > 0 && spell === 'convert') {
        colour.lerp(
          this.playerColors[this.aimPlayer] ?? colour,
          preview * this.convertMix(seconds),
        );
      }
      if (sunk !== NO_SINK) glow *= 1 - 0.4 * sunk.narrow;
      for (let k = 0; k < layout.length; k++) {
        const [ox, oy, oz] = layout[k] as readonly [number, number, number];
        let x = ox * cos - oz * sin;
        let z = ox * sin + oz * cos;
        if (full && !calm) {
          x += 0.016 * Math.sin(seconds * 37 + k * 2.1 + c);
          z += 0.016 * Math.sin(seconds * 41 + k * 1.3 + c * 0.7);
        }
        let y = oy + bob;
        let orbSize = size * fade;
        const orbGlow = glow;
        if (sunk !== NO_SINK) {
          x *= gather;
          z *= gather;
          // Each pawn rattles on its own while the column shudders.
          if (!calm) {
            x += sunk.shake * 0.6 * Math.sin(k * 2.3 + c);
            y += Math.abs(sunk.shake) * 0.5 * Math.sin(seconds * 53 + k * 1.9);
          }
        }
        if (orbSize < 0.02) continue;
        // Remove: the top orb drifts up out of the cluster, paling and shrinking like a pawn
        // taken away (lost pawns fade to white as they go).
        let orbColour = colour;
        if (preview > 0 && spell === 'remove' && k === layout.length - 1) {
          const breathe = calm ? 0.5 : 0.5 + 0.5 * Math.sin(seconds * 2.6);
          y += preview * (0.3 + 0.12 * breathe);
          orbSize *= 1 - preview * (0.2 + 0.12 * breathe);
          orbColour = TMP.copy(colour).lerp(WHITE, preview * (0.35 + 0.2 * breathe));
        }
        pos.set(centre.x + x, centre.y + y, centre.z + z);
        scale.set(orbSize, orbSize, orbSize);
        m.compose(pos, q, scale);
        this.orbs.add(m, orbColour, orbGlow);
      }
      this.shownOrbs[c] = shown;
      this.shownOwner[c] = o;
    }
    this.orbs.end();

    let d = 0;
    const a = this.active;
    if (a) {
      const raw = a.step.duration > 0 ? a.elapsed / a.step.duration : 1;
      for (const fl of a.step.flights) {
        if (d >= 1024) break;
        const t = this.flightPoint(fl, raw, pos);
        if (t < 0) continue;
        const base = this.playerColors[fl.player] as THREE.Color;
        const vanish = fl.vanish ? Math.max(0.001, Math.min(1, (1 - t) / 0.45)) : 1;
        // Lost pawns fade to white as they go, so they never read as a pawn in play.
        colour.copy(base);
        scale.setScalar(fl.vanish ? vanish : 1.12);
        m.compose(pos, q, scale);
        this.flightOrbs.add(m, colour, fl.vanish ? 1 - 0.3 * t : 1.25);
        if (fl.trail && !calm) {
          // A comet's tail of light behind the orb.
          const hue = normalised(base);
          for (let k = 1; k <= 5; k++) {
            if (this.flightPoint(fl, raw - k * 0.04, TMPV) < 0) break;
            this.fxAir.stamp({
              kind: 'glow',
              x: TMPV.x,
              y: TMPV.y,
              z: TMPV.z,
              size: ORB_RADIUS * (3.2 - k * 0.42),
              colour: hue,
              intensity: 1.15,
              alpha: 0.55 - k * 0.09,
              life: 1,
            });
          }
        }
        if (fl.groundFrom === undefined || fl.groundTo === undefined) continue;
        // The spot on the ground below the orb.
        const ground = t < 0.5 ? fl.groundFrom : fl.groundTo;
        m.makeTranslation(pos.x, ground + 0.006, pos.z);
        this.dropShadows.setMatrixAt(d++, m);
      }
    }
    this.flightOrbs.end();
    this.dropShadows.count = d;
    this.dropShadows.instanceMatrix.needsUpdate = true;
  }

  /**
   * How far a Convert preview has turned the target's colour (0–1): the aiming
   * player's most of the time, flicking back to the owner's now and then. It
   * never rests half way: a blend of two players' colours reads as a third.
   */
  private convertMix(seconds: number): number {
    if (this.reducedMotion) return 1;
    return 1 - smoothstep(0.7, 0.92, Math.sin(seconds * 2.4));
  }

  /**
   * Where a flight is at step progress `raw` (0–1). Returns its eased progress,
   * or -1 before it starts.
   */
  private flightPoint(fl: Flight, raw: number, out: THREE.Vector3): number {
    if (raw < 0) return -1;
    const r = Math.min(1, raw);
    if (fl.drop) {
      // Falls like a dropped stone: slow at first, fastest when it lands.
      const t = r * r;
      out.lerpVectors(fl.from, fl.to, t);
      return t;
    }
    const t = easeInOut(r);
    out.lerpVectors(fl.from, fl.to, t);
    const arc = this.reducedMotion ? fl.arc * 0.4 : fl.arc;
    out.y += Math.sin(Math.PI * t) * arc;
    return t;
  }

  /** One more pawn would burst the cell. */
  private isFull(c: number): boolean {
    const cap = this.view.capacity[c] as number;
    if (cap <= 0 || this.view.owner[c] === -1) return false;
    return (this.view.count[c] as number) >= limitFor(cap, this.threshold);
  }

  private spellTop(c: number, seconds: number): THREE.Vector3 {
    const bob = this.reducedMotion ? 0 : 0.05 * Math.sin(seconds * 2.4 + c * 1.7);
    return this.cellTop(c).add(new THREE.Vector3(0, 0.82 + bob, 0));
  }

  private updateSpellTokens(seconds: number): void {
    const board = this.board;
    this.tokens.begin();
    if (!board) {
      this.tokens.end();
      return;
    }
    for (let c = 0; c < board.cellCount; c++) {
      const k = this.view.spell[c] as number;
      if (k < 0 || !this.view.alive[c]) continue;
      const grow = 1 - (this.spellPops[c] as number);
      const p = this.spellTop(c, seconds);
      // Arrives from above.
      p.y += (1 - easeOut(grow)) * 1.2;
      this.tokens.add(
        p.x,
        p.y,
        p.z,
        TOKEN_SIZE * Math.max(0.001, 0.6 + 0.4 * grow),
        SPELLS[k] as SpellKind,
        grow,
      );
    }
    for (const l of this.leaving) {
      const t = Math.min(1, l.age / 0.5);
      const p = this.spellTop(l.cell, seconds);
      let size = TOKEN_SIZE;
      let fade = 1 - t;
      if (l.how === 'claimed') {
        p.y += easeOut(t) * 0.9;
        size *= 1 + 0.4 * t;
      } else if (l.how === 'expired') {
        size *= 1 - 0.6 * t;
        fade = 1 - t;
      } else {
        p.y -= t * t * 3;
      }
      this.tokens.add(p.x, p.y, p.z, size, l.spell, Math.max(0, fade));
    }
    this.tokens.end();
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
      if (n < LABEL_FROM || !this.view.alive[c]) {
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
        .add(new THREE.Vector3(0, 0.78, 0))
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
    this.post.setSize(w, h);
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
    this.cursor = -1;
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
    if (e.pointerType === 'mouse') this.setHover(this.cursor);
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
/** The keyboard cursor's ring: the interface ink. */
const CURSOR = new THREE.Color('#22302c');
const TMP = new THREE.Color();
const TMPV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** A column in its place. */
const NO_SINK: SinkPose = { drop: 0, narrow: 0, shake: 0 };

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** A colour scaled so its brightest channel is 1: effects glow equally for every player. */
function normalised(c: THREE.Color): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 1e-3);
  return new THREE.Color(c.r / m, c.g / m, c.b / m);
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

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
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

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
