/**
 * Shape of the world palette and lighting the renderer is built from. The
 * values live with the other design tokens in `app/palette.ts`, which also
 * hands them to the interface as CSS variables.
 */

import type { SpellKind } from '../../engine/index.ts';

export interface WorldPalette {
  readonly grass: {
    /** Top of a grass cell, low and high levels (blended by height). */
    readonly low: string;
    readonly high: string;
    /** Moss that drips over the top of the cliffs. */
    readonly lip: string;
  };
  readonly cliff: {
    /** Dusty pink and terracotta courses of the cliffs, light and dark. */
    readonly light: string;
    readonly dark: string;
    /** The rocky underside, deep below the island. */
    readonly under: string;
  };
  readonly stone: {
    /** Sand-stone paving and ruins. */
    readonly light: string;
    readonly dark: string;
  };
  readonly water: {
    readonly shallow: string;
    readonly deep: string;
    readonly foam: string;
  };
  readonly foliage: {
    readonly conifer: string;
    readonly coniferTip: string;
    readonly trunk: string;
    readonly bush: string;
    readonly bushTop: string;
  };
  readonly sky: {
    readonly top: string;
    readonly horizon: string;
    /** What distant things fade into. */
    readonly haze: string;
    readonly cloud: string;
    readonly cloudShade: string;
    readonly bird: string;
  };
  readonly light: {
    readonly sun: string;
    readonly sunIntensity: number;
    /** Direction the sunlight comes from (towards the sun), world axes. */
    readonly sunDirection: readonly [number, number, number];
    readonly skyFill: string;
    readonly groundFill: string;
    readonly fillIntensity: number;
    /** Darkness of cast shadows, 0 (none) to 1. */
    readonly shadow: number;
  };
  readonly marks: {
    /** Hover and selection on a cell top. */
    readonly hover: string;
    /** Cells a spell can be aimed at. */
    readonly target: string;
    /** A cell that cannot be played, flashed briefly. */
    readonly refuse: string;
    /** The sigil of a spell waiting on a cell. */
    readonly spell: string;
    /** Orbs of a player who loses a turn, frozen for a moment. */
    readonly frost: string;
  };
  /**
   * The hue of each spell's magic while it is aimed: the world, the edges of
   * the view and the interface take it on, so each spell has a mood of its own.
   * Pale, so they never compete with the orbs or read as a player's colour.
   */
  readonly spells: Readonly<Record<SpellKind, string>>;
}
