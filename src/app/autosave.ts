/**
 * Autosave of the match in progress (M5). A match is kept as its setup, its
 * seed and the list of choices made, which replay it exactly: the engine is
 * deterministic and the bots draw from generators of their own, seeded from the
 * match. Saved after every move, removed when the match ends.
 */

import { MATCH_MODES, MAX_PLAYERS, MIN_PLAYERS } from '../engine/index.ts';
import type { SavedWeights } from './aiSeats.ts';
import { deleteValue, readValue, SAVES_STORE, writeValue } from './storage.ts';
import { isSeatKind, type MatchSetup, type SavedSummary, type SpellSetting } from './store.ts';

/** A choice: the cell played, or TIMED_OUT when the turn timer chose for the player. */
export const TIMED_OUT = -1;

/**
 * Version 2 (M6) adds the weights of every AI seat, copied when the match
 * started; version 1 saves, from before AI seats, still load.
 */
export interface SavedMatch {
  readonly version: 1 | 2;
  readonly setup: MatchSetup;
  readonly seed: number;
  readonly moves: readonly number[];
  readonly islandName: string;
  readonly turn: number;
  readonly savedAt: number;
  /** The weights of each AI seat, null for the other seats (version 2). */
  readonly ais?: readonly (SavedWeights | null)[];
}

const KEY = 'current';
const SPELLS: readonly SpellSetting[] = ['off', 'rare', 'normal', 'frequent'];

export function saveMatch(match: SavedMatch): Promise<void> {
  return writeValue(SAVES_STORE, KEY, match);
}

export function clearSavedMatch(): Promise<void> {
  return deleteValue(SAVES_STORE, KEY);
}

export async function loadSavedMatch(): Promise<SavedMatch | null> {
  return parseSave(await readValue(SAVES_STORE, KEY));
}

export function summaryOf(m: SavedMatch): SavedSummary {
  return {
    islandName: m.islandName,
    players: m.setup.seats.length,
    turn: m.turn,
    mode: m.setup.mode,
    savedAt: m.savedAt,
  };
}

/** A saved match, checked field by field; anything else (an old or broken save) is null. */
export function parseSave(v: unknown): SavedMatch | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const setup = o.setup as Record<string, unknown> | undefined;
  if ((o.version !== 1 && o.version !== 2) || !setup || typeof setup !== 'object') return null;
  const seats = setup.seats;
  const ok =
    typeof setup.mapId === 'string' &&
    Number.isInteger(setup.islandSeed) &&
    Array.isArray(seats) &&
    seats.length >= MIN_PLAYERS &&
    seats.length <= MAX_PLAYERS &&
    seats.every((k) => isSeatKind(k)) &&
    (o.ais === undefined || (Array.isArray(o.ais) && o.ais.length === seats.length)) &&
    Number.isInteger(setup.timer) &&
    (setup.timer as number) >= 0 &&
    SPELLS.includes(setup.spells as SpellSetting) &&
    MATCH_MODES.includes(setup.mode as MatchSetup['mode']) &&
    Number.isInteger(o.seed) &&
    Array.isArray(o.moves) &&
    o.moves.every((m) => Number.isInteger(m) && (m as number) >= TIMED_OUT) &&
    typeof o.islandName === 'string' &&
    Number.isInteger(o.turn) &&
    typeof o.savedAt === 'number';
  return ok ? (v as SavedMatch) : null;
}
