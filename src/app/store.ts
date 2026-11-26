/** Interface state. The match itself lives in the controller; this is what the HUD shows. */

import { create } from 'zustand';

export type Phase = 'setup' | 'playing' | 'over';

export interface MatchSetup {
  readonly mapId: string;
  readonly players: number;
}

export interface HudState {
  phase: Phase;
  setup: MatchSetup;
  current: number;
  eliminated: readonly boolean[];
  winner: number;
  turn: number;
  busy: boolean;
  /** A chain reaction is being shown. */
  chain: boolean;
  /** A short message about the last move, or null. */
  notice: string | null;
}

export const useHud = create<HudState>(() => ({
  phase: 'setup',
  setup: { mapId: 'flat', players: 2 },
  current: 0,
  eliminated: [],
  winner: -1,
  turn: 0,
  busy: false,
  chain: false,
  notice: null,
}));
