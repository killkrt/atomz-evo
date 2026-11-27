/** Interface state. The match itself lives in the controller; this is what the HUD shows. */

import { create } from 'zustand';
import type { BotKind } from '../bots/index.ts';
import type { BurstThreshold, SpellKind } from '../engine/index.ts';

export type Phase = 'setup' | 'playing' | 'over';

/** Who plays a seat. */
export type SeatKind = 'human' | BotKind;

export type SpellSetting = 'off' | 'rare' | 'normal' | 'frequent';

/**
 * How spells last: `stay` until someone claims them (the concept's rule), or
 * `expire` after three rounds while coming more often as the match goes on
 * (the remedy for long matches that the balance lab backs).
 */
export type SpellPacing = 'stay' | 'expire';

/** The map choice: a curated island id, or `random` for a generated one. */
export const RANDOM_CHOICE = 'random';

export interface MatchSetup {
  /** A curated island id, or `random`. */
  readonly mapId: string;
  /** Seed of the random island, when `mapId` is `random`. */
  readonly islandSeed: number;
  /** One entry per seat, seat 1 first. Its length is the number of players. */
  readonly seats: readonly SeatKind[];
  /** Seconds per turn; 0 switches the timer off. */
  readonly timer: number;
  readonly threshold: BurstThreshold;
  readonly spells: SpellSetting;
  readonly pacing: SpellPacing;
}

export interface HudState {
  phase: Phase;
  setup: MatchSetup;
  /** Seats of the match in progress. */
  seats: readonly SeatKind[];
  /** Name of the island being played or previewed. */
  islandName: string;
  current: number;
  eliminated: readonly boolean[];
  winner: number;
  turn: number;
  busy: boolean;
  /** A chain reaction is being shown. */
  chain: boolean;
  /** A bot is choosing its move. */
  thinking: boolean;
  /** The spell the current player must aim now, or null. */
  pending: SpellKind | null;
  /** When the turn timer runs out (performance.now() time), or null. */
  deadline: number | null;
  /** A short message about the last move, or null. */
  notice: string | null;
}

export const defaultSetup: MatchSetup = {
  mapId: 'citadel',
  islandSeed: 1,
  seats: ['human', 'greedy'],
  timer: 0,
  threshold: 'over',
  spells: 'normal',
  pacing: 'stay',
};

export const useHud = create<HudState>(() => ({
  phase: 'setup',
  setup: defaultSetup,
  seats: defaultSetup.seats,
  islandName: '',
  current: 0,
  eliminated: [],
  winner: -1,
  turn: 0,
  busy: false,
  chain: false,
  thinking: false,
  pending: null,
  deadline: null,
  notice: null,
}));
