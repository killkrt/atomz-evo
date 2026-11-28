/**
 * Debug interface on `window.__atom`, development builds only. End-to-end
 * tests and the screenshot script use it to reach a situation deterministically.
 */

import { type MusicState, music } from '../audio/music.ts';
import { sound } from '../audio/sound.ts';
import { botSeed, createBot } from '../bots/index.ts';
import {
  cloneMatch,
  legalMoves,
  type MatchRules,
  type PositionSpec,
  SPELLS,
  winReason,
} from '../engine/index.ts';
import { curatedIslands, randomMapId, testMaps } from '../maps/index.ts';
import type {
  BoardRenderer,
  CameraPose,
  FrameStats,
  QualityTier,
  ShownCell,
} from '../render/renderer.ts';
import { controller } from './controller.ts';
import { showStep } from './lesson.ts';
import { defaultSetup, type MatchSetup, type SeatKind, useHud } from './store.ts';

/** A match setup for the debug interface: `players` gives that many human seats. */
export type DebugSetup = Partial<MatchSetup> & { players?: number; seed?: number };

export interface DebugApi {
  readonly maps: readonly string[];
  /** The id of a random island, to pass to `loadPosition`. */
  randomMapId(seed: number, players: number): string;
  newMatch(setup: DebugSetup): void;
  /** Shows the setup panel with this setup chosen. */
  showSetup(setup: DebugSetup): void;
  /** Shows the title screen (with this setup's island, if given). */
  showTitle(setup?: DebugSetup): void;
  /** Shows the map browser with this setup chosen. */
  showMaps(setup: DebugSetup): void;
  /** Runs (true) or holds (false) the title reel: its moves and its scene changes. */
  setTitleReel(on: boolean): void;
  /** Changes the title reel to its next scene now; resolves when the change is over. */
  nextTitleScene(): Promise<void>;
  /** The scene of the title reel on show, and whether a scene change is under way. */
  titleReel(): { scene: number; island: string | null; changing: boolean };
  /** What the music is doing. */
  music(): MusicState;
  /** Starts the lesson at a step (0 is the first). */
  lesson(step: number): void;
  /** The screen on show. */
  screen(): string;
  /** The choices of the match so far, as autosaved. */
  moves(): number[];
  /** Resolves after the next autosave has been written. */
  saved(): Promise<void>;
  loadPosition(mapId: string, spec: PositionSpec, seats?: SeatKind[]): void;
  state(): DebugSnapshot | null;
  legalMoves(): number[];
  /** A human's choice on the current cell (ignored on a bot's turn). */
  play(cell: number): Promise<boolean>;
  /** A choice for whoever is to play, bots included. */
  force(cell: number): Promise<boolean>;
  /** What the greedy bot would play now. */
  suggest(): number;
  idle(): Promise<void>;
  busy(): boolean;
  cellScreenPoint(cell: number): { x: number; y: number } | null;
  setSpeed(speed: number): void;
  setBotDelay(ms: number): void;
  /** The seed of the next match started from the setup panel. */
  setNextSeed(seed: number): void;
  /** Overrides the turn timer length (ms), or restores the setup's with null. */
  setTimerMs(ms: number | null): void;
  /** Stops the animation clock (true) so that `stepAnimation` alone moves it. */
  setManualClock(manual: boolean): void;
  stepAnimation(ms: number): Promise<void>;
  camera(): CameraPose | null;
  setCamera(pose: Partial<CameraPose>): void;
  /** Eases the camera back to the default view. */
  resetCamera(): void;
  /** Fixes a quality tier (no automatic step-down). */
  setQuality(tier: QualityTier): void;
  quality(): QualityTier | null;
  /** The cells the terrain marks as hovered and pressed (-1 for none). */
  pointerMarks(): { hovered: number; pressed: number; cursor: number } | null;
  /**
   * The look of the scene: saturation, chain charge and shake, the notches drawn large,
   * the strength of a spell's magic and the target whose effect is previewed (-1 for none),
   * the tension of the board and the light of the turn just passed (both 0–1).
   */
  look(): {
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
  } | null;
  /** Stops ambient motion at a time in seconds (water, clouds, birds, trees), or restarts it. */
  setAmbientTime(seconds: number | null): void;
  /** Draw calls and triangles of a frame that also draws the shadows. */
  frameStats(): Promise<FrameStats | null>;
  lastEvents(): unknown[];
  /** What every cell of the board shows now. */
  shown(): ShownCell[];
  /** The sounds played so far, oldest first (kept even while audio is locked or muted). */
  sounds(): string[];
  /** Fast-forwards the move being shown. */
  fastForward(): void;
  setReducedMotion(on: boolean): void;
  /** CPU time of the frames drawn since the last call, in ms. */
  frameCpu(): number[];
}

export interface DebugSnapshot {
  mapId: string;
  playerCount: number;
  seats: SeatKind[];
  owner: number[];
  count: number[];
  capacity: number[];
  limit: number[];
  alive: boolean[];
  spell: (string | null)[];
  height: number[];
  x: number[];
  z: number[];
  current: number;
  turn: number;
  winner: number;
  pending: string | null;
  eliminated: boolean[];
  rules: MatchRules;
  captured: number[];
  target: number;
  winReason: string | null;
}

function setupOf(d: DebugSetup): MatchSetup {
  const { players, seed: _seed, ...rest } = d;
  const seats = rest.seats ?? new Array<SeatKind>(players ?? 2).fill('human');
  return { ...defaultSetup, spells: 'off', ...rest, seats };
}

export function installDebug(getRenderer: () => BoardRenderer | null): void {
  const api: DebugApi = {
    maps: [...curatedIslands, ...testMaps].map((m) => m.id),
    randomMapId: (seed, players) => randomMapId(seed, players),
    newMatch: (d) => {
      const setup = setupOf(d);
      useHud.setState({ setup });
      controller.start(setup, d.seed);
    },
    showSetup: (d) => {
      const setup = setupOf(d);
      useHud.setState({ setup });
      controller.showSetup();
    },
    showTitle: (d) => {
      if (d) useHud.setState({ setup: setupOf(d) });
      controller.showTitle();
    },
    showMaps: (d) => {
      useHud.setState({ setup: setupOf(d) });
      controller.showMaps();
    },
    setTitleReel: (on) => {
      controller.reelOn = on;
    },
    nextTitleScene: () => controller.nextTitleScene(),
    titleReel: () => ({
      scene: controller.titleScene,
      island: controller.currentIsland?.map.id ?? null,
      changing: getRenderer()?.changing ?? false,
    }),
    lesson: (step) => showStep(step),
    screen: () => useHud.getState().screen,
    moves: () => [...controller.moves],
    saved: () =>
      new Promise<void>((resolve) => {
        controller.onSaved = () => {
          controller.onSaved = null;
          resolve();
        };
      }),
    loadPosition: (mapId, spec, seats) => controller.load(mapId, spec, seats),
    state: () => {
      const s = controller.match;
      const island = controller.currentIsland;
      if (!s || !island) return null;
      return {
        mapId: island.map.id,
        playerCount: s.playerCount,
        seats: [...controller.seatKinds],
        owner: Array.from(s.owner),
        count: Array.from(s.count),
        capacity: Array.from(s.capacity),
        limit: Array.from(s.limit),
        alive: Array.from(s.alive, (a) => a === 1),
        spell: Array.from(s.spell, (k) => (k >= 0 ? (SPELLS[k] as string) : null)),
        height: Array.from(s.board.height),
        x: Array.from(s.board.x),
        z: Array.from(s.board.z),
        current: s.current,
        turn: s.turn,
        winner: s.winner,
        pending: s.pending >= 0 ? (SPELLS[s.pending] as string) : null,
        eliminated: Array.from(s.eliminated, (e) => e === 1),
        rules: { ...s.rules },
        captured: Array.from(s.captured),
        target: s.target,
        winReason: winReason(s),
      };
    },
    legalMoves: () => {
      const s = controller.match;
      if (!s) return [];
      const buf = new Int32Array(s.board.cellCount);
      return Array.from(buf.subarray(0, legalMoves(s, buf)));
    },
    play: (cell) => controller.play(cell),
    force: (cell) => controller.force(cell),
    suggest: () => {
      const s = controller.match;
      if (!s) return -1;
      return createBot('greedy', botSeed(s.turn, s.current)).choose(cloneMatch(s));
    },
    idle: async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      while (controller.isBusy) await (getRenderer()?.idle() ?? Promise.resolve());
      while (getRenderer()?.settled === false) await frame();
      await frame();
    },
    busy: () => controller.isBusy,
    cellScreenPoint: (cell) => getRenderer()?.cellScreenPoint(cell) ?? null,
    setSpeed: (speed) => controller.setSpeed(speed),
    setBotDelay: (ms) => {
      controller.botDelayMs = ms;
    },
    setNextSeed: (seed) => {
      controller.nextSeed = seed;
    },
    setTimerMs: (ms) => {
      controller.timerMsOverride = ms;
    },
    setManualClock: (manual) => getRenderer()?.setManualClock(manual),
    stepAnimation: async (ms) => {
      getRenderer()?.stepAnimation(ms);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    },
    camera: () => getRenderer()?.getCamera() ?? null,
    setCamera: (pose) => getRenderer()?.setCamera(pose),
    resetCamera: () => getRenderer()?.resetCamera(true),
    setQuality: (tier) => getRenderer()?.setQuality(tier),
    quality: () => getRenderer()?.quality ?? null,
    pointerMarks: () => getRenderer()?.pointerMarks ?? null,
    look: () => getRenderer()?.look ?? null,
    setAmbientTime: (seconds) => getRenderer()?.setAmbientTime(seconds),
    frameStats: async () => (await getRenderer()?.measureFrame()) ?? null,
    lastEvents: () => [...controller.events],
    shown: () => getRenderer()?.shown() ?? [],
    sounds: () => [...sound.log],
    music: () => music.state,
    fastForward: () => controller.fastForward(),
    setReducedMotion: (on) => getRenderer()?.setReducedMotion(on),
    frameCpu: () => {
      const r = getRenderer();
      return r ? r.frameCpu.splice(0, r.frameCpu.length) : [];
    },
  };
  window.__atom = api;
}

declare global {
  interface Window {
    __atom: DebugApi;
  }
}
