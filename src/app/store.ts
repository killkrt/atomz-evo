/** Interface state. The match itself lives in the controller; this is what the screens show. */

import { create } from 'zustand';
import type { BotKind } from '../bots/index.ts';
import type { MatchMode, SpellKind, WinReason } from '../engine/index.ts';
import { defaultRegular, type RegularParams } from '../maps/index.ts';

/**
 * The screen on show. `match` covers the whole match, its end and its summary
 * included; `lesson` is the interactive how-to-play.
 */
export type Screen = 'title' | 'setup' | 'maps' | 'match' | 'lesson' | 'lab' | 'training';

/** Where the match on show stands. */
export type Phase = 'playing' | 'over';

/** One of the built-in AI's five levels of difficulty (M6). */
export type LevelSeat = 'level1' | 'level2' | 'level3' | 'level4' | 'level5';
export const LEVEL_SEATS: readonly LevelSeat[] = ['level1', 'level2', 'level3', 'level4', 'level5'];
/** One of the player's AIs, at one of its steps: `ai:<id>@<step>`. */
export type AiSeat = `ai:${string}`;

/** Who plays a seat: a human, a reference bot, a built-in level or one of the player's AIs. */
export type SeatKind = 'human' | BotKind | LevelSeat | AiSeat;

export function isLevelSeat(k: string): k is LevelSeat {
  return (LEVEL_SEATS as readonly string[]).includes(k);
}

export function aiSeat(id: string, step: number): AiSeat {
  return `ai:${id}@${step}`;
}

/** The AI and step of a seat of the player's AIs, or null. */
export function parseAiSeat(k: string): { id: string; step: number } | null {
  const m = /^ai:([A-Za-z0-9_-]{1,64})@(\d{1,9})$/.exec(k);
  return m ? { id: m[1] as string, step: Number(m[2]) } : null;
}

/** Whether a seat kind is one the game knows. */
export function isSeatKind(k: unknown): k is SeatKind {
  return (
    typeof k === 'string' &&
    (k === 'human' || k === 'random' || k === 'greedy' || isLevelSeat(k) || parseAiSeat(k) !== null)
  );
}

export type SpellSetting = 'off' | 'rare' | 'normal' | 'frequent';

/** The map choice: a curated island id, `random` for a generated one, or a regular island's id. */
export const RANDOM_CHOICE = 'random';

export interface MatchSetup {
  /** A curated island id, `random`, or the id of a regular island (`regular-…`). */
  readonly mapId: string;
  /** Seed of the random island, when `mapId` is `random`. */
  readonly islandSeed: number;
  /** One entry per seat, seat 1 first. Its length is the number of players. */
  readonly seats: readonly SeatKind[];
  /** Seconds per turn; 0 switches the timer off. */
  readonly timer: number;
  readonly spells: SpellSetting;
  readonly mode: MatchMode;
}

/** A spell on the map, for the spell tray. */
export interface SpellOnMap {
  readonly cell: number;
  readonly spell: SpellKind;
  /** Turns left before it vanishes, or null when it stays until claimed. */
  readonly turnsLeft: number | null;
}

/** What the title screen says about the match that can be resumed. */
export interface SavedSummary {
  readonly islandName: string;
  readonly players: number;
  readonly turn: number;
  readonly mode: MatchMode;
  readonly savedAt: number;
}

export interface HudState {
  screen: Screen;
  phase: Phase;
  setup: MatchSetup;
  /** Seats of the match in progress. */
  seats: readonly SeatKind[];
  /** For each AI seat with weights, the AI's name and its step (or level); null for the others. */
  seatNames: readonly ({ readonly name: string; readonly step: number } | null)[];
  /** Name of the island being played or previewed. */
  islandName: string;
  mode: MatchMode;
  current: number;
  eliminated: readonly boolean[];
  /** Turn on which each player was eliminated, or -1. */
  outOnTurn: readonly number[];
  winner: number;
  winReason: WinReason | null;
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
  /** Seconds the turn timer gives, 0 when it is off. */
  timerSeconds: number;
  /** A short message about the last move, or null. `key` changes with every new one. */
  notice: { readonly text: string; readonly key: number } | null;
  /** Enemy pawns each player has captured: the points of the points mode. */
  points: readonly number[];
  /** The points that win a points-mode match. */
  target: number;
  /** Captured pawns of every player after each turn, the start included (match summary). */
  history: readonly (readonly number[])[];
  /** Pawns each player has on the map. */
  pawns: readonly number[];
  /** Spells each player has claimed. */
  claims: readonly number[];
  spells: readonly SpellOnMap[];
  /** A human takes over from another human: the hand-over cue. `key` changes each time. */
  handover: { readonly player: number; readonly key: number } | null;
  /** The match is paused: its timers and its animation wait. */
  paused: boolean;
  /**
   * The match report is open: full screen, over the board. During a match the
   * bots and the turn timer wait while it is open; the board behind keeps moving.
   */
  reportOpen: boolean;
  /** Changes whenever the match record does, so the report draws it again. */
  recordVersion: number;
  settingsOpen: boolean;
  /** The match that can be resumed from the title screen, or null. */
  saved: SavedSummary | null;
  /**
   * The regular island the map browser is set to, as the player set it: it
   * keeps a choice the island cannot take now (levels on a ring too thin for
   * them), so that it comes back when the island can.
   */
  regular: RegularParams;
}

export const defaultSetup: MatchSetup = {
  mapId: 'citadel',
  islandSeed: 1,
  seats: ['human', 'greedy'],
  timer: 0,
  spells: 'normal',
  mode: 'classic',
};

export const useHud = create<HudState>(() => ({
  screen: 'title',
  phase: 'playing',
  setup: defaultSetup,
  seats: defaultSetup.seats,
  seatNames: [],
  islandName: '',
  mode: 'classic',
  current: 0,
  eliminated: [],
  outOnTurn: [],
  winner: -1,
  winReason: null,
  turn: 0,
  busy: false,
  chain: false,
  thinking: false,
  pending: null,
  deadline: null,
  timerSeconds: 0,
  notice: null,
  points: [],
  target: 0,
  history: [],
  pawns: [],
  claims: [],
  spells: [],
  handover: null,
  paused: false,
  reportOpen: false,
  recordVersion: 0,
  settingsOpen: false,
  saved: null,
  regular: defaultRegular,
}));
