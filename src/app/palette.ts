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
    shadow: 0.42,
  },
  marks: {
    hover: '#fffbea',
    target: '#f4d27a',
    refuse: '#8a8f94',
    spell: '#fff6e2',
    frost: '#a9b8c6',
  },
};

/** Interface colours. The panels pick up the sky so they sit in the world. */
export const ui = {
  ink: '#22302c',
  inkSoft: '#56665f',
  panel: 'rgb(250 252 248 / 0.72)',
  panelStrong: 'rgb(252 253 250 / 0.9)',
  line: 'rgb(34 48 44 / 0.1)',
  accent: '#22302c',
} as const;

/** Writes the tokens the interface uses as CSS variables on the document root. */
export function applyCssTokens(root: HTMLElement = document.documentElement): void {
  const vars: Record<string, string> = {
    '--color-ink': ui.ink,
    '--color-ink-soft': ui.inkSoft,
    '--color-panel': ui.panel,
    '--color-panel-strong': ui.panelStrong,
    '--color-line': ui.line,
    '--color-accent': ui.accent,
    '--sky-top': world.sky.top,
    '--sky-horizon': world.sky.horizon,
  };
  playerColors.forEach((c, i) => {
    vars[`--player-${i + 1}`] = c;
  });
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
