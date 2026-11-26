/**
 * Every piece of interface text. English only (development plan §2).
 * Map names are map data and live with the maps.
 */

export const strings = {
  gameTitle: 'A-Tom',
  tagline: 'Chain reactions on floating islands',
  setupHeading: 'New match',
  playersLabel: 'Players',
  mapLabel: 'Map',
  startMatch: 'Start match',
  restart: 'Restart',
  newMatch: 'New match',
  playAgain: 'Play again',
  playerName: (index: number) => `Player ${index + 1}`,
  toPlay: 'to play',
  out: 'Out',
  wins: (name: string) => `${name} wins`,
  afterTurns: (turns: number) => `after ${turns} ${turns === 1 ? 'turn' : 'turns'}`,
  turnNumber: (turn: number) => `Turn ${turn}`,
  controlsHintTouch: 'Tap a cell to place · drag to rotate and tilt · pinch to zoom',
  controlsHintMouse: 'Click a cell to place · drag to rotate and tilt · scroll to zoom',
  chainReaction: 'Chain reaction',
  playerShort: (index: number) => `P${index + 1}`,
  chainCut: (lost: number) =>
    `Endless chain stopped · ${lost} ${lost === 1 ? 'pawn' : 'pawns'} lost`,
  playersInMatch: 'Players in this match',
  webglMissing: 'This browser cannot display the 3D board (WebGL 2 is not available).',
} as const;
