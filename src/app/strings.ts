/**
 * Every piece of interface text. English only (development plan §2).
 * Map names and descriptions are map data and live with the maps.
 */

import type { SpellKind } from '../engine/index.ts';
import type { AnimationSpeed } from './settings.ts';
import type { SeatKind, SpellSetting } from './store.ts';

const spellNames: Record<SpellKind, string> = {
  skip: 'Skip',
  remove: 'Remove',
  pulverize: 'Pulverize',
  convert: 'Convert',
};

export const strings = {
  gameTitle: 'A-Tom',
  tagline: 'Chain reactions on floating islands',
  setupHeading: 'New match',
  playersLabel: 'Players',
  seatsLabel: 'Seats',
  mapLabel: 'Island',
  timerLabel: 'Turn timer',
  spellsLabel: 'Spells',
  spellsHint: {
    off: 'No spells appear.',
    rare: 'A spell every 16 turns or so. Each vanishes after three rounds, and they come more often as the match goes on.',
    normal:
      'A spell every 8 turns or so. Each vanishes after three rounds, and they come more often as the match goes on.',
    frequent:
      'A spell every 4 turns or so. Each vanishes after three rounds, and they come more often as the match goes on.',
  } as Record<SpellSetting, string>,
  startMatch: 'Start match',
  restart: 'Restart',
  resetView: 'Reset view',
  newMatch: 'New match',
  playAgain: 'Play again',
  randomIsland: 'Random island',
  newIsland: 'New island',
  randomIslandInfo: (name: string) => `${name} · a new island every time you ask`,
  playerName: (index: number) => `Player ${index + 1}`,
  seatLabel: (index: number) => `Seat ${index + 1}`,
  seatKinds: { human: 'Human', random: 'Random bot', greedy: 'Greedy bot' } as Record<
    SeatKind,
    string
  >,
  seatKindsShort: { human: 'Human', random: 'Random', greedy: 'Greedy' } as Record<
    SeatKind,
    string
  >,
  botTag: 'Bot',
  timerOff: 'Off',
  timerSeconds: (s: number) => `${s} s`,
  spellSettings: { off: 'Off', rare: 'Rare', normal: 'Normal', frequent: 'Frequent' } as Record<
    SpellSetting,
    string
  >,
  toPlay: 'to play',
  thinking: 'is thinking',
  out: 'Out',
  wins: (name: string) => `${name} wins`,
  afterTurns: (turns: number) => `after ${turns} ${turns === 1 ? 'turn' : 'turns'}`,
  turnNumber: (turn: number) => `Turn ${turn}`,
  secondsLeft: (s: number) => `${s}s`,
  controlsHintTouch: 'Tap a cell to place · drag to rotate and tilt · pinch to zoom and move',
  controlsHintMouse:
    'Click a cell to place · drag to rotate and tilt · scroll to zoom · right-drag to move',
  chainReaction: 'Chain reaction',
  playerShort: (index: number) => `P${index + 1}`,
  chainCut: (lost: number) =>
    `Endless chain stopped · ${lost} ${lost === 1 ? 'pawn' : 'pawns'} lost`,
  playersInMatch: 'Players in this match',
  webglMissing: 'This browser cannot display the 3D board (WebGL 2 is not available).',
  spellName: (spell: SpellKind) => spellNames[spell],
  spellLabels: spellNames,
  spellEffect: {
    skip: 'The next player loses their turn.',
    remove: 'Choose a cell: one pawn is taken off it.',
    pulverize: 'Choose a cell: it is destroyed for good, with its pawns.',
    convert: 'Choose an opponent’s cell: all its pawns become yours.',
  } as Record<SpellKind, string>,
  aimPrompt: (spell: SpellKind) => `Aim ${spellNames[spell]}`,
  spellClaimed: (player: string, spell: SpellKind) => `${player} claimed ${spellNames[spell]}`,
  spellFizzled: (spell: SpellKind) => `${spellNames[spell]} had no target and was lost`,
  turnSkippedSpell: (player: string) => `${player} loses a turn`,
  turnSkippedNoMove: (player: string) => `${player} has no cell to play and passes`,
  timedOut: (player: string) => `Time ran out · a pawn was placed for ${player}`,
  playerOut: (player: string) => `${player} is out`,
  fastForward: 'Fast-forward',
  settings: 'Settings',
  closeSettings: 'Close settings',
  animationLabel: 'Animation',
  animationSpeeds: { slow: 'Slow', normal: 'Normal', fast: 'Fast' } as Record<
    AnimationSpeed,
    string
  >,
  reducedMotion: 'Reduced motion',
  reducedMotionHint: 'No trembling, spinning, trails or fireworks.',
  soundLabel: 'Sound',
  soundOn: 'Sound on',
  volume: 'Volume',
} as const;
