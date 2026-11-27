/**
 * Match parameters: the burst threshold and how spells appear (concept §3.1,
 * §4 and the open questions). A match keeps its rules from start to end.
 */

/** The spells, in a fixed order; the state stores a spell as its index here. */
export const SPELLS = ['skip', 'remove', 'pulverize', 'convert'] as const;
export type SpellKind = (typeof SPELLS)[number];

export const SKIP = 0;
export const REMOVE = 1;
export const PULVERIZE = 2;
export const CONVERT = 3;
export const NO_SPELL = -1;

/** Spells that need the player to choose a target cell. */
export function needsTarget(spell: number): boolean {
  return spell === REMOVE || spell === PULVERIZE || spell === CONVERT;
}

/**
 * When a cell bursts:
 * - `over`: when its pawns exceed its number of outlets (a cell with 4 outlets bursts at 5);
 * - `at`: as soon as its pawns equal its number of outlets (it bursts at 4 and empties).
 */
export type BurstThreshold = 'over' | 'at';

/**
 * How a match is won (concept §3.6): `classic`, the last player standing; `points`,
 * also the first player to capture as many enemy pawns as the island holds.
 */
export type MatchMode = 'classic' | 'points';
export const MATCH_MODES: readonly MatchMode[] = ['classic', 'points'];

export interface MatchRules {
  readonly threshold: BurstThreshold;
  /**
   * Average number of turns between two spells appearing; each gap is drawn
   * between half and one and a half times this. 0 switches spells off.
   */
  readonly spellInterval: number;
  /** Turns a spell stays on the map before it vanishes; 0 keeps it until someone claims it. */
  readonly spellLifetime: number;
  /** Most spells on the map at once; a spell due while the map is full does not appear. */
  readonly maxSpells: number;
  /** Whether Skip can appear while only two players are left in the match. */
  readonly skipWithTwo: boolean;
  /**
   * Turns after which spells come twice as often, and so on: the mean gap
   * halves every `spellRamp` turns (never below one turn). 0 keeps it fixed.
   */
  readonly spellRamp: number;
  /** Classic, or points: the first to the island's target of captured enemy pawns wins too. */
  readonly mode: MatchMode;
}

export const defaultRules: MatchRules = {
  threshold: 'over',
  spellInterval: 8,
  spellLifetime: 0,
  maxSpells: 3,
  skipWithTwo: true,
  spellRamp: 0,
  mode: 'classic',
};

/** Rounds a spell stays on the map, and turns after which spells come twice as often (M2 review). */
export const SPELL_LIFETIME_ROUNDS = 3;
export const SPELL_RAMP_TURNS = 60;

/**
 * The game's rules for a match of `players` (decided at the M2 review): a cell
 * bursts above its outlets, spells appear every 8 turns on average, vanish after
 * three rounds and come twice as often every 60 turns; Skip stays with two players.
 */
export function gameRules(players: number, patch: Partial<MatchRules> = {}): MatchRules {
  return {
    ...defaultRules,
    spellLifetime: SPELL_LIFETIME_ROUNDS * players,
    spellRamp: SPELL_RAMP_TURNS,
    ...patch,
  };
}

/** The core rules of M1: no spells. */
export const coreRules: MatchRules = { ...defaultRules, spellInterval: 0 };

export function validateRules(r: MatchRules): void {
  if (r.threshold !== 'over' && r.threshold !== 'at') throw new Error('Unknown burst threshold');
  if (r.mode !== 'classic' && r.mode !== 'points') throw new Error('Unknown match mode');
  for (const [name, v] of [
    ['spellInterval', r.spellInterval],
    ['spellLifetime', r.spellLifetime],
    ['maxSpells', r.maxSpells],
    ['spellRamp', r.spellRamp],
  ] as const) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`Invalid ${name} ${v}`);
  }
  if (r.spellInterval > 0 && r.maxSpells < 1) throw new Error('Spells are on but maxSpells is 0');
}
