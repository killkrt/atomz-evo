/**
 * Every piece of interface text. English only (development plan §2).
 * Map names and descriptions are map data and live with the maps.
 */

import type { MatchMode, SpellKind, WinReason } from '../engine/index.ts';
import type { RegularRelief, RegularShape } from '../maps/index.ts';
import type { LessonStepId } from './lesson.ts';
import type { AnimationSpeed, QualitySetting } from './settings.ts';
import type { SeatKind, SpellSetting } from './store.ts';

const spellNames: Record<SpellKind, string> = {
  skip: 'Skip',
  remove: 'Remove',
  pulverize: 'Pulverize',
  convert: 'Convert',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A time trained: seconds, minutes or hours and minutes. */
function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const strings = {
  gameTitle: 'Atomz Evo',
  tagline: 'Chain reactions on floating islands',
  versionTag: (version: string) => `v${version}`,
  versionLabel: (version: string) => `Version ${version}`,

  // Title screen
  continueMatch: 'Continue',
  continueInfo: (island: string, players: number, turn: number, mode: MatchMode) =>
    `${island} · ${players} players · turn ${turn + 1}${mode === 'points' ? ' · points' : ''}`,
  newMatch: 'New match',
  howToPlay: 'How to play',
  settings: 'Settings',
  mainMenu: 'Main menu',

  // Match setup
  setupHeading: 'New match',
  back: 'Back',
  modeLabel: 'Mode',
  modes: { classic: 'Classic', points: 'Points' } as Record<MatchMode, string>,
  modeHint: {
    classic: 'The last player with pawns on the island wins.',
    points: 'Last one standing wins, or the first to capture the island’s target in enemy pawns.',
  } as Record<MatchMode, string>,
  playersLabel: 'Players',
  seatsLabel: 'Seats',
  mapLabel: 'Island',
  changeIsland: 'Change',
  chooseIsland: 'Choose an island',
  rulesLabel: 'Rules',
  timerLabel: 'Turn timer',
  spellsLabel: 'Spells',
  spellsHint: {
    off: 'No spells appear.',
    rare: 'A spell about every 16 turns, more often later. Each lasts three rounds.',
    normal: 'A spell about every 8 turns, more often later. Each lasts three rounds.',
    frequent: 'A spell about every 4 turns, more often later. Each lasts three rounds.',
  } as Record<SpellSetting, string>,
  startMatch: 'Start match',
  playerName: (index: number) => `Player ${index + 1}`,
  seatLabel: (index: number) => `Seat ${index + 1}`,
  seatGroups: { human: 'Human', bot: 'Bot', ai: 'AI' } as Record<'human' | 'bot' | 'ai', string>,
  seatGroupLabel: (index: number) => `Who plays seat ${index + 1}`,
  botKinds: { random: 'Random', greedy: 'Greedy' } as Record<'random' | 'greedy', string>,
  botHint: {
    random: 'Plays any cell',
    greedy: 'Takes what it can',
  } as Record<'random' | 'greedy', string>,
  botLabel: (index: number) => `Bot of seat ${index + 1}`,
  aiLabel: (index: number) => `AI of seat ${index + 1}`,
  stepLabel: (index: number) => `Step of seat ${index + 1}`,
  levelName: (n: number) => `Level ${n}`,
  levelsGroup: 'Built-in',
  yourAis: 'Your AIs',
  stepName: (n: number) => `Step ${n}`,
  latestStep: (n: number) => `Step ${n} · latest`,
  noAisYet: 'Train an AI of your own in the AI lab.',
  seatName: (kind: SeatKind, ai: { name: string; step: number } | null): string => {
    if (kind === 'human') return 'Human';
    if (kind === 'random') return 'Random bot';
    if (kind === 'greedy') return 'Greedy bot';
    if (kind.startsWith('level')) return `Level ${kind.slice(5)}`;
    return ai ? `${ai.name} · step ${ai.step}` : 'AI';
  },
  rating: (r: number) => `Rating ${Math.round(r)}`,
  ratingShort: (r: number) => `${Math.round(r)}`,
  duration,
  timerOff: 'Off',
  timerSeconds: (s: number) => `${s} s`,
  spellSettings: { off: 'Off', rare: 'Rare', normal: 'Normal', frequent: 'Frequent' } as Record<
    SpellSetting,
    string
  >,

  // Map browser
  mapsHeading: 'Islands',
  randomIsland: 'Random island',
  randomIslandIdea: 'A new island drawn for every match, with one summit and three levels or more.',
  newIsland: 'New island',
  regularIsland: 'Regular island',
  regularIslandIdea: 'A shape you build: its size, and flat or in steps.',
  regularHeading: 'Regular island',
  shapeLabel: 'Shape',
  shapes: {
    rectangle: 'Rectangle',
    oval: 'Oval',
    diamond: 'Diamond',
    cross: 'Cross',
    ring: 'Ring',
  } as Record<RegularShape, string>,
  reliefLabel: 'Relief',
  reliefs: {
    flat: 'Flat',
    pyramid: 'Pyramid',
    terraces: 'Terraces',
    basin: 'Basin',
  } as Record<RegularRelief, string>,
  reliefHint: {
    flat: 'One level: pawns flow every way.',
    pyramid: 'Steps rising to the middle: the top rains pawns on the slopes.',
    terraces: 'Steps along the island, each pouring onto the one below.',
    basin: 'Steps sinking to the middle: nothing climbs out of the floor.',
  } as Record<RegularRelief, string>,
  widthLabel: 'Width',
  depthLabel: 'Depth',
  thicknessLabel: { cross: 'Arms', ring: 'Walls' } as Record<'cross' | 'ring', string>,
  levelsLabel: 'Levels',
  stallRisk:
    'On an island this large and steep, classic matches can stall. Points matches always end.',
  playersRange: (min: number, max: number) => `${min}–${max} players`,
  cellsCount: (n: number) => plural(n, 'cell', 'cells'),
  targetPoints: (n: number) => `${n} points to win`,
  notForPlayers: (n: number) => `Not for ${n} players`,
  useIsland: 'Use this island',

  // Match
  resetView: 'Reset view',
  pause: 'Pause',
  paused: 'Paused',
  resume: 'Resume',
  restart: 'Restart',
  quitToMenu: 'Main menu',
  quitHint: 'The match is saved. Continue it from the main menu.',
  botTag: 'Bot',
  aiTag: 'AI',
  aiMissing: 'An AI of this match is no longer here.',
  aiFailed: 'The AI could not choose a move.',

  // AI lab (M6)
  aiLab: 'AI lab',
  labHeading: 'AI lab',
  labIntro: 'Create an AI, watch it learn by playing itself, then play against it.',
  newAi: 'New AI',
  importAi: 'Import',
  exportAi: 'Export',
  renameAi: 'Rename',
  deleteAi: 'Delete',
  trainAi: 'Train',
  aiName: 'Name',
  aiNamePlaceholder: 'My AI',
  create: 'Create',
  save: 'Save',
  cancel: 'Cancel',
  noAis: 'No AI yet. Create one and train it: it starts clueless and learns as it plays.',
  aiCard: (matches: number, seconds: number) =>
    `${matches.toLocaleString('en')} matches · ${duration(seconds)} trained`,
  untrained: 'Untrained',
  stepsKept: (steps: readonly number[]) =>
    steps.length === 0 ? 'No steps yet' : `Steps ${steps.join(', ')}`,
  deleteHeading: (name: string) => `Delete ${name}?`,
  deleteBody: 'Its training and its steps are lost. Export it first to keep a copy.',
  renameHeading: 'Rename AI',
  importClashHeading: (name: string) => `${name} is already here`,
  importClashBody: 'The file holds an AI you already have. Replace it with the file, or keep both.',
  replace: 'Replace',
  keepBoth: 'Keep both',
  importFailed: 'That file is not an AI of this game.',
  imported: (name: string) => `${name} imported`,
  exported: (name: string) => `${name} exported`,
  aiMenu: (name: string) => `Actions for ${name}`,

  // Training (M6)
  trainingHeading: (name: string) => `Training ${name}`,
  startTraining: 'Start training',
  resumeTraining: 'Resume',
  pauseTraining: 'Pause',
  pausingTraining: 'Pausing…',
  watchSpeed: 'Speed',
  speedValue: (v: number) => {
    if (!Number.isFinite(v)) return 'Max';
    // Halves below 4×, whole numbers above.
    const shown = v < 4 ? Math.round(v * 2) / 2 : Math.round(v);
    return `${shown}×`;
  },
  matchesPlayed: 'Matches',
  timeTrained: 'Time trained',
  perMinute: (n: number) => `${Math.round(n).toLocaleString('en')} a minute`,
  vsRandom: 'Beats random',
  vsGreedy: 'Beats greedy',
  strengthCurve: 'Strength',
  strengthDescription: (points: string) => `Rating at each checkpoint: ${points}`,
  curveEmpty: 'The curve starts at the first checkpoint.',
  stepsHeading: 'Steps',
  stepsHint:
    'A new step each time the AI clearly beats the last one. Five are kept, from easy to hard.',
  newStepTitle: 'New step reached',
  latestTag: 'latest',
  measuring: 'Measuring strength…',
  watching: (island: string, players: number) => `${island} · ${players} players`,
  waitingMatch: 'The AI’s matches appear here as it trains.',
  workers: (n: number) => `${n} threads`,
  toPlay: 'to play',
  thinking: 'is thinking',
  out: 'Out',
  turnNumber: (turn: number) => `Turn ${turn}`,
  secondsLeft: (s: number) => `${s}s`,
  timeLeft: (s: number) => `${s} seconds left`,
  controlsHintTouch: 'Tap a cell to place · drag to turn · pinch to zoom',
  controlsHintMouse: 'Click a cell to place · drag to turn · scroll to zoom · right-drag to move',
  chainReaction: 'Chain reaction',
  playerShort: (index: number) => `P${index + 1}`,
  chainCut: (lost: number) => `Endless chain stopped · ${plural(lost, 'pawn', 'pawns')} lost`,
  playersInMatch: 'Players in this match',
  showScores: 'Scores over the turns',
  scoresTitle: (mode: MatchMode, target: number) =>
    mode === 'points' ? `Points over the turns · ${target} to win` : 'Enemy pawns captured',
  scoresDescription: (rows: string) => `Enemy pawns captured so far: ${rows}.`,
  pointsOf: (points: number, target: number) => `${points} of ${target} points`,
  pointsShort: (points: number, target: number) => `${points}/${target}`,
  yourTurn: 'Your turn',
  handoverTo: (name: string) => `Pass to ${name}`,
  boardLabel: 'Island board',
  boardHelp:
    'Arrow keys move between cells, Enter or Space places a pawn, Escape pauses the match.',
  cellLabel: (x: number, z: number) => `Cell ${x + 1}, ${z + 1}`,
  webglMissing: 'This browser cannot display the 3D board (WebGL 2 is not available).',

  // Spells
  spellName: (spell: SpellKind) => spellNames[spell],
  spellEffect: {
    skip: 'The next player loses their turn.',
    remove: 'Choose a cell: one pawn is taken off it.',
    pulverize: 'Choose a cell: it is destroyed for good, with its pawns.',
    convert: 'Choose an opponent’s cell: all its pawns become yours.',
  } as Record<SpellKind, string>,
  spellRule: {
    skip: 'The next player loses a turn.',
    remove: 'Take one pawn off any cell.',
    pulverize: 'Destroy any cell for good.',
    convert: 'Take an opponent’s cell, pawns and all.',
  } as Record<SpellKind, string>,
  spellsOnBoard: 'Spells on the island',
  spellTurnsLeft: (n: number) => `vanishes in ${plural(n, 'turn', 'turns')}`,
  spellHide: (spell: SpellKind) => `Got it: fold ${spellNames[spell]} away`,
  spellShow: (spell: SpellKind) => `Show ${spellNames[spell]}`,
  aimPrompt: (spell: SpellKind) => `Aim ${spellNames[spell]}`,
  spellActive: 'Spell active',
  spellClaimed: (player: string, spell: SpellKind) => `${player} claimed ${spellNames[spell]}`,
  spellFizzled: (spell: SpellKind) => `${spellNames[spell]} had no target and was lost`,
  turnSkippedSpell: (player: string) => `${player} loses a turn`,
  turnSkippedNoMove: (player: string) => `${player} has no cell to play and passes`,
  timedOut: (player: string) => `Time ran out · a pawn was placed for ${player}`,
  playerOut: (player: string) => `${player} is out`,
  fastForward: 'Fast-forward',

  // Victory and summary
  wins: (name: string) => `${name} wins`,
  winReason: {
    last: 'Last one standing',
    points: 'Won on points',
  } as Record<WinReason, string>,
  afterTurns: (turns: number) => `after ${plural(turns, 'turn', 'turns')}`,
  summaryHeading: 'Match summary',
  capturedChartTitle: 'Enemy pawns captured',
  capturedChartAxis: 'Turn',
  chartTarget: (n: number) => `Target ${n}`,
  chartDescription: (rows: string) => `Enemy pawns captured by the end of the match: ${rows}.`,
  columnPlayer: 'Player',
  columnResult: 'Result',
  columnCaptured: 'Captured',
  columnPawns: 'Pawns left',
  columnSpells: 'Spells',
  resultWinner: 'Winner',
  resultOut: (turn: number) => `Out on turn ${turn}`,
  resultIn: 'Still in',
  playAgain: 'Play again',

  // Match report (infographics)
  report: {
    open: 'Match report',
    close: 'Back to the match',
    closeOver: 'Show the board',
    kicker: 'Match report',
    live: 'Live',
    final: 'Final',
    heading: (island: string) => island,
    meta: (turn: number, players: number, mode: MatchMode) =>
      `Turn ${turn} · ${players} players · ${mode === 'points' ? 'points' : 'classic'}`,
    toPlay: (name: string) => `${name} to play`,
    figures: {
      turns: 'Turns played',
      bursts: 'Bursts',
      longest: 'Longest chain',
      largest: 'Largest chain',
      captured: 'Pawns captured',
      spells: 'Spells claimed',
    },
    waves: (n: number) => plural(n, 'wave', 'waves'),
    burstsOf: (n: number) => plural(n, 'burst', 'bursts'),
    onTurn: (turn: number, name: string) => `turn ${turn} · ${name}`,
    none: 'none yet',
    territory: 'Territory',
    territoryNote: 'Share of the island each player holds, turn by turn.',
    territoryLabel: (rows: string) => `Cells held at the turn shown: ${rows}.`,
    neutral: 'Empty',
    captured: 'Captured pawns',
    capturedNote: 'Enemy pawns taken by bursts and Convert. Never lost.',
    chains: 'Chain reactions',
    chainsNote: 'Every move that set off bursts: the taller, the more cells burst.',
    chainsLabel: (n: number, best: number) =>
      `${plural(n, 'chain reaction', 'chain reactions')}; the largest had ${plural(best, 'burst', 'bursts')}.`,
    instability: 'Instability',
    instabilityNote: 'Cells one pawn away from bursting, as a share of the island.',
    instabilityLabel: (now: number, peak: number) =>
      `${now}% of the cells are one pawn from bursting; the peak was ${peak}%.`,
    peak: (pct: number, turn: number) => `Peak ${pct}% · turn ${turn}`,
    heat: 'Hot spots',
    heatNote: 'Where cells burst most often.',
    allTurns: 'All turns',
    heatLabel: (max: number) =>
      max > 0
        ? `The hottest cell burst ${plural(max, 'time', 'times')}.`
        : 'No cell has burst yet.',
    heatScale: { cold: 'Never', hot: (n: number) => `${n}×` },
    players: 'Players',
    columnCells: 'Cells',
    columnBursts: 'Bursts',
    columnBest: 'Best chain',
    turnAxis: 'Turn',
    cursor: (turn: number) => `Turn ${turn}`,
    pulverized: (n: number) => plural(n, 'cell pulverized', 'cells pulverized'),
    lost: (n: number) => `${plural(n, 'pawn', 'pawns')} lost to endless chains`,
  },
  showBoard: 'Show the board',
  showSummary: 'Summary',

  // Settings
  closeSettings: 'Close settings',
  close: 'Close',
  animationLabel: 'Animation',
  animationSpeeds: { slow: 'Slow', normal: 'Normal', fast: 'Fast' } as Record<
    AnimationSpeed,
    string
  >,
  reducedMotion: 'Reduced motion',
  reducedMotionHint: 'No trembling, spinning, trails or fireworks.',
  soundLabel: 'Sound',
  soundOn: 'Sound on',
  musicVolume: 'Music',
  musicPause: 'Pause the music',
  musicPlay: 'Play the music',
  musicNext: 'Next track',
  musicNowPlaying: 'Now playing',
  musicSilent: 'No music playing',
  effectsVolume: 'Effects',
  soundButton: 'Sound and music',
  graphicsLabel: 'Graphics',
  qualities: { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' } as Record<
    QualitySetting,
    string
  >,
  qualityHint: 'Auto lowers the detail by itself when the frame rate drops.',
  fullscreen: 'Full screen',

  // Lesson
  lessonHeading: 'How to play',
  lessonStep: (i: number, n: number) => `${i} of ${n}`,
  lessonNext: 'Next',
  lessonFinish: 'Finish',
  lessonRetry: 'Try again',
  lessonExit: 'Leave the lesson',
  lessonWell: 'Well done.',
  lessonSteps: {
    place: {
      title: 'Place a pawn',
      body: 'On your turn you place one pawn, on an empty cell or one of your own. Tap any cell. Trees, ruins and water are not cells.',
      after: 'That cell is yours now: it shows your colour.',
    },
    burst: {
      title: 'Full cells burst',
      body: 'The notches on a cell show where its pawns can go. A cell holds one pawn per notch; this one has four and holds four. Add a fifth.',
      after: 'It burst: one pawn went out through each notch, and the rest stayed.',
    },
    capture: {
      title: 'Bursts capture',
      body: 'A pawn that lands on an opponent’s cell takes the cell, with every pawn already on it. Burst your cell into blue.',
      after: 'Both blue cells are yours, with all their pawns.',
    },
    downhill: {
      title: 'Pawns never climb',
      body: 'Pawns go to cells at the same height or lower, never higher. High ground rains on the cells below and cannot be taken from them.',
      after: 'Your pawns fell to the lower cells. Blue cannot send them back up.',
    },
    chain: {
      title: 'Chain reactions',
      body: 'A cell that a burst fills up bursts in turn. One pawn can sweep across the island. Set it off.',
      after: 'One pawn, several bursts. That is the heart of the game.',
    },
    spell: {
      title: 'Spells',
      body: 'Spells appear on the island. Place a pawn on one to claim it, then aim it. This one is Convert.',
      aim: 'Now choose a blue cell: its pawns become yours.',
      after: 'Spells are the only way into a fortress of high ground.',
    },
    win: {
      title: 'Winning',
      body: 'A player with no pawns left is out; the last one standing wins. In the points mode you can also win by capturing as many enemy pawns as the island holds. Finish blue off.',
      after: 'You win. You know everything you need to play.',
    },
  } as Record<LessonStepId, { title: string; body: string; after: string; aim?: string }>,
} as const;
