/**
 * Colours shared by the 3D scene and the interface. Greybox values for M1 and
 * M2; the final palette arrives with the diorama (M3) and the orbs (M4).
 */

export const playerColors: readonly string[] = [
  '#e5484d', // red
  '#3b82f6', // blue
  '#f5b700', // amber
  '#22a861', // green
  '#9b5de5', // violet
  '#ec5fa8', // pink
];

export const greybox = {
  background: '#dfe4e8',
  /** Top colour per height level, from low to high. */
  levels: ['#9aa3ab', '#b3bbc2', '#c9d0d6', '#dce2e7', '#eceff2', '#f4f6f8'],
  side: '#8e979f',
  edge: '#5f6870',
  hover: '#f4f7f9',
  /** Blocks taken by scenery: muted, so playable cells stand out. */
  scenery: { tree: '#7d8c78', bush: '#86947f', ruin: '#a39c8e', water: '#7fa3b0' },
  target: '#f2d27a',
} as const;
