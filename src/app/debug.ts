/**
 * Debug interface on `window.__atom`, development builds only. End-to-end
 * tests and the screenshot script use it to reach a situation deterministically.
 */

import { legalMoves, type PositionSpec } from '../engine/index.ts';
import { testMaps } from '../maps/index.ts';
import type { CameraPose, GreyboxRenderer } from '../render/greybox.ts';
import { controller } from './controller.ts';
import { type MatchSetup, useHud } from './store.ts';

export interface DebugApi {
  readonly maps: readonly string[];
  newMatch(setup: MatchSetup & { seed?: number }): void;
  loadPosition(mapId: string, spec: PositionSpec): void;
  state(): DebugSnapshot | null;
  legalMoves(): number[];
  play(cell: number): Promise<boolean>;
  idle(): Promise<void>;
  busy(): boolean;
  cellScreenPoint(cell: number): { x: number; y: number } | null;
  setSpeed(speed: number): void;
  /** Stops the animation clock (true) so that `stepAnimation` alone moves it. */
  setManualClock(manual: boolean): void;
  stepAnimation(ms: number): Promise<void>;
  camera(): CameraPose | null;
  setCamera(pose: Partial<CameraPose>): void;
  lastEvents(): unknown[];
}

export interface DebugSnapshot {
  mapId: string;
  playerCount: number;
  owner: number[];
  count: number[];
  capacity: number[];
  height: number[];
  x: number[];
  z: number[];
  current: number;
  turn: number;
  winner: number;
  eliminated: boolean[];
}

export function installDebug(getRenderer: () => GreyboxRenderer | null): void {
  const api: DebugApi = {
    maps: testMaps.map((m) => m.id),
    newMatch: ({ seed, ...setup }) => {
      useHud.setState({ setup });
      controller.start(setup, seed);
    },
    loadPosition: (mapId, spec) => controller.load(mapId, spec),
    state: () => {
      const s = controller.match;
      if (!s) return null;
      return {
        mapId: useHud.getState().setup.mapId,
        playerCount: s.playerCount,
        owner: Array.from(s.owner),
        count: Array.from(s.count),
        capacity: Array.from(s.board.capacity),
        height: Array.from(s.board.height),
        x: Array.from(s.board.x),
        z: Array.from(s.board.z),
        current: s.current,
        turn: s.turn,
        winner: s.winner,
        eliminated: Array.from(s.eliminated, (e) => e === 1),
      };
    },
    legalMoves: () => {
      const s = controller.match;
      if (!s) return [];
      const buf = new Int32Array(s.board.cellCount);
      return Array.from(buf.subarray(0, legalMoves(s, buf)));
    },
    play: (cell) => controller.play(cell),
    idle: async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      while (controller.isBusy) await (getRenderer()?.idle() ?? Promise.resolve());
      while (getRenderer()?.settled === false) await frame();
      await frame();
    },
    busy: () => controller.isBusy,
    cellScreenPoint: (cell) => getRenderer()?.cellScreenPoint(cell) ?? null,
    setSpeed: (speed) => getRenderer()?.setSpeed(speed),
    setManualClock: (manual) => getRenderer()?.setManualClock(manual),
    stepAnimation: async (ms) => {
      getRenderer()?.stepAnimation(ms);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    },
    camera: () => getRenderer()?.getCamera() ?? null,
    setCamera: (pose) => getRenderer()?.setCamera(pose),
    lastEvents: () => [...controller.events],
  };
  window.__atom = api;
}

declare global {
  interface Window {
    __atom: DebugApi;
  }
}
