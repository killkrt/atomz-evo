/**
 * Design tokens shared by the 3D scene and the interface: the world palette
 * and its lighting (fixed in M3), the player colours (final in M4) and the
 * interface colours. `applyCssTokens` hands them to the interface as CSS
 * variables, so world and interface draw from one source.
 */

import { PLAYER_SYMBOLS, type PlayerSymbol } from '../render/symbols.ts';
import type { WorldPalette } from '../render/world/palette.ts';

/**
 * The six player colours (final in M4). Chosen so that every pair stays apart
 * for normal vision and under simulated protanopia, deuteranopia and tritanopia
 * (`palette.test.ts` holds them to it), and none sinks into the grass, stone,
 * cliffs or water. Each player also has a symbol, the second cue for anyone who
 * still cannot tell two colours apart.
 */
export const playerColors: readonly string[] = [
  '#ff4d26', // red
  '#58a8ff', // blue
  '#ffd23f', // yellow
  '#3fe8d4', // aqua: a green would sink into the grass
  '#8b5cff', // violet
  '#b83db0', // magenta
];

/** The symbol of each seat, in the same order as the colours. */
export const playerSymbols: readonly PlayerSymbol[] = PLAYER_SYMBOLS;

export const world: WorldPalette = {
  grass: { low: '#93b545', high: '#a9c454', lip: '#76a03c' },
  cliff: { light: '#dcaa9c', dark: '#c28e86', under: '#a58b96' },
  stone: { light: '#ead8c2', dark: '#d2b9a0' },
  water: { shallow: '#6cc5cf', deep: '#3f9db4', foam: '#dff4ef' },
  foliage: {
    conifer: '#3f6e3a',
    coniferTip: '#6c9a45',
    trunk: '#7a5a45',
    bush: '#6f9a3c',
    bushTop: '#94b84a',
  },
  sky: {
    top: '#7fa89e',
    horizon: '#cfdccf',
    haze: '#b9cfc4',
    cloud: '#f6f2e9',
    cloudShade: '#c9d5cc',
    bird: '#f4f1ea',
  },
  light: {
    sun: '#fff1de',
    sunIntensity: 1.7,
    sunDirection: [-0.45, 1, 0.75],
    skyFill: '#eef5ee',
    groundFill: '#d3b0a6',
    fillIntensity: 2.0,
    shadow: 0.5,
  },
  marks: {
    hover: '#fff1c8',
    target: '#f7f4ea',
    refuse: '#8a8f94',
    spell: '#fff6e2',
    frost: '#a9b8c6',
  },
  spells: {
    skip: '#ffd98a',
    // Moonlight: a pawn fading out.
    remove: '#a6e4ff',
    // Lilac: the pawns change allegiance.
    convert: '#d2a8ff',
    // Embers: the ground cracks open.
    pulverize: '#ffa66b',
  },
};

/**
 * Interface colours (M5 design system). The panels pick up the sky so they sit
 * in the world; text is a deep green-grey ink. Nothing in the interface glows:
 * the orbs are the only bright element on screen.
 */
export const ui = {
  ink: '#22302c',
  inkSoft: '#56665f',
  inkFaint: '#7d8a84',
  panel: 'rgb(250 252 248 / 0.74)',
  panelStrong: 'rgb(252 253 250 / 0.92)',
  surface: '#ffffff',
  line: 'rgb(34 48 44 / 0.1)',
  lineStrong: 'rgb(34 48 44 / 0.18)',
  accent: '#22302c',
  accentHover: '#2f3d38',
  accentInk: '#ffffff',
  /** The turn timer's last seconds. */
  danger: '#d8403f',
  /** The shade under dialogs. */
  scrim: 'rgb(28 40 36 / 0.28)',
  /** The dark field of the match report, and its inks. */
  night: '#101917',
  nightRaised: 'rgb(233 240 234 / 0.035)',
  nightInk: '#e9f0ea',
  nightSoft: '#a3b4ac',
  nightFaint: '#74867e',
  nightLine: 'rgb(233 240 234 / 0.09)',
} as const;

/** Writes the tokens the interface uses as CSS variables on the document root. */
export function applyCssTokens(root: HTMLElement = document.documentElement): void {
  const vars: Record<string, string> = {
    '--color-ink': ui.ink,
    '--color-ink-soft': ui.inkSoft,
    '--color-ink-faint': ui.inkFaint,
    '--color-panel': ui.panel,
    '--color-panel-strong': ui.panelStrong,
    '--color-surface': ui.surface,
    '--color-line': ui.line,
    '--color-line-strong': ui.lineStrong,
    '--color-accent': ui.accent,
    '--color-accent-hover': ui.accentHover,
    '--color-accent-ink': ui.accentInk,
    '--color-danger': ui.danger,
    '--color-scrim': ui.scrim,
    '--color-night': ui.night,
    '--color-night-raised': ui.nightRaised,
    '--color-night-ink': ui.nightInk,
    '--color-night-soft': ui.nightSoft,
    '--color-night-faint': ui.nightFaint,
    '--color-night-line': ui.nightLine,
    '--sky-top': world.sky.top,
    '--sky-horizon': world.sky.horizon,
  };
  for (const [spell, c] of Object.entries(world.spells)) vars[`--spell-${spell}`] = c;
  playerColors.forEach((c, i) => {
    vars[`--player-${i + 1}`] = c;
  });
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
