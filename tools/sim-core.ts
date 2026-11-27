/**
 * One bot match for the balance lab, and what it reports. Shared by the lab
 * (`tools/sim.ts`) and its workers.
 */

import { type BotKind, botSeed, createBot } from '../src/bots/index.ts';
import {
  applyMove,
  createMatch,
  type MatchEvent,
  type MatchRules,
  SPELLS,
  type SpellKind,
  WON_ON_POINTS,
} from '../src/engine/index.ts';
import { findMap, generateIsland, loadIsland } from '../src/maps/index.ts';

export interface MatchConfig {
  /** A map id, or `random` for a new random island every match. */
  readonly map: string;
  readonly players: number;
  readonly rules: MatchRules;
  /** One bot per seat. */
  readonly bots: readonly BotKind[];
  /** Turns after which the match counts as not resolved. */
  readonly turnLimit: number;
}

export interface MatchResult {
  /** Winner, or -1 when the turn limit was reached. */
  readonly winner: number;
  readonly turns: number;
  readonly spawned: number;
  readonly expired: number;
  /** Per spell: how often it was claimed, and how often the player who claimed it went on to win. */
  readonly claimed: Record<SpellKind, number>;
  readonly claimedByWinner: Record<SpellKind, number>;
  /** Pawns lost to cut endless chains. */
  readonly cutPawns: number;
  /** The match was won on points (points mode). */
  readonly onPoints: boolean;
}

const boards = new Map<string, ReturnType<typeof loadIsland>['board']>();

function boardFor(map: string, players: number, seed: number) {
  if (map === 'random') return loadIsland(generateIsland(seed, players)).board;
  let b = boards.get(map);
  if (!b) {
    const def = findMap(map);
    if (!def) throw new Error(`Unknown map ${map}`);
    b = loadIsland(def).board;
    boards.set(map, b);
  }
  return b;
}

function zeros(): Record<SpellKind, number> {
  return Object.fromEntries(SPELLS.map((k) => [k, 0])) as Record<SpellKind, number>;
}

export function runMatch(config: MatchConfig, seed: number): MatchResult {
  const board = boardFor(config.map, config.players, seed);
  const s = createMatch(board, config.players, seed, config.rules);
  const bots = config.bots.map((kind, seat) => createBot(kind, botSeed(seed, seat)));
  const claims: { spell: SpellKind; player: number }[] = [];
  let spawned = 0;
  let expired = 0;
  let cutPawns = 0;
  const events: MatchEvent[] = [];
  while (s.winner < 0 && s.turn < config.turnLimit) {
    const bot = bots[s.current];
    if (!bot) throw new Error('No bot for the seat');
    events.length = 0;
    applyMove(s, bot.choose(s), events);
    for (const e of events) {
      if (e.type === 'spellSpawned') spawned++;
      else if (e.type === 'spellLost' && e.reason === 'expired') expired++;
      else if (e.type === 'spellActivated') claims.push({ spell: e.spell, player: e.player });
      else if (e.type === 'chainCut') for (const c of e.cells) cutPawns += c.removed;
    }
  }
  const claimed = zeros();
  const claimedByWinner = zeros();
  for (const c of claims) {
    claimed[c.spell]++;
    if (c.player === s.winner) claimedByWinner[c.spell]++;
  }
  return {
    winner: s.winner,
    turns: s.turn,
    spawned,
    expired,
    claimed,
    claimedByWinner,
    cutPawns,
    onPoints: s.winReason === WON_ON_POINTS,
  };
}
