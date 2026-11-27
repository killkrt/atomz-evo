/** Scripted matches for the end-to-end tests, computed with the engine itself. */

import { botSeed, createBot } from '../../src/bots/index.ts';
import {
  applyMove,
  cloneMatch,
  coreRules,
  createMatch,
  gameRules,
  legalMoves,
  nextInt,
  WON_ON_POINTS,
} from '../../src/engine/index.ts';
import { boardFromMap, findMap } from '../../src/maps/index.ts';

/**
 * A complete hot-seat match under the core rules: player 1 plays greedily
 * (most own pawns after the move), the others play seeded random moves.
 * Returns every move up to victory.
 */
export function scriptedMatch(
  mapId: string,
  players: number,
  seed: number,
): { moves: number[]; winner: number } {
  const map = findMap(mapId);
  if (!map) throw new Error(`Unknown map ${mapId}`);
  const board = boardFromMap(map);
  const s = createMatch(board, players, seed, coreRules);
  const random = { rng: seed };
  const buf = new Int32Array(board.cellCount);
  const moves: number[] = [];
  while (s.winner < 0) {
    if (moves.length > 2000) throw new Error('Scripted match did not end');
    const n = legalMoves(s, buf);
    let cell = buf[nextInt(random, n)] as number;
    if (s.current === 0) {
      let best = -Infinity;
      for (let i = 0; i < n; i++) {
        const copy = cloneMatch(s);
        applyMove(copy, buf[i] as number, null);
        const score = copy.winner === 0 ? Infinity : (copy.pawns[0] as number);
        if (score > best) {
          best = score;
          cell = buf[i] as number;
        }
      }
    }
    applyMove(s, cell, null);
    moves.push(cell);
  }
  return { moves, winner: s.winner };
}

/**
 * The seed, among the first few hundred, for which a match on `mapId` with the
 * game's rules ends soonest when seat 1 follows the debug interface's greedy
 * suggestion and seat 2 is a random bot. The end-to-end test then plays that
 * match through the real interface, from the setup panel to the victory.
 */
export function quickBotMatchSeed(mapId: string): {
  seed: number;
  turns: number;
  humanMoves: number;
} {
  const map = findMap(mapId);
  if (!map) throw new Error(`Unknown map ${mapId}`);
  const board = boardFromMap(map);
  let best = { seed: -1, turns: Infinity, humanMoves: 0 };
  for (let seed = 1; seed <= 300; seed++) {
    const s = createMatch(board, 2, seed, gameRules(2));
    const bot = createBot('random', botSeed(seed, 1));
    let humanMoves = 0;
    while (s.winner < 0 && s.turn < best.turns && s.turn < 400) {
      if (s.current === 0) {
        humanMoves++;
        applyMove(s, createBot('greedy', botSeed(s.turn, s.current)).choose(cloneMatch(s)), null);
      } else applyMove(s, bot.choose(s), null);
    }
    if (s.winner >= 0 && s.turn < best.turns) best = { seed, turns: s.turn, humanMoves };
  }
  if (best.seed < 0) throw new Error(`No quick bot match on ${mapId}`);
  return best;
}

/**
 * Seeded random moves on `mapId` (core rules) up to a position where one legal
 * move starts a chain of at least `minWaves` waves that does not end the
 * match. Returns the moves that lead there and the cell that starts the chain.
 */
export function longChain(
  mapId: string,
  players: number,
  minWaves: number,
): { moves: number[]; cell: number; waves: number } {
  const map = findMap(mapId);
  if (!map) throw new Error(`Unknown map ${mapId}`);
  const board = boardFromMap(map);
  const buf = new Int32Array(board.cellCount);
  for (let seed = 1; seed < 400; seed++) {
    const s = createMatch(board, players, seed, coreRules);
    const random = { rng: seed * 31 + 7 };
    const moves: number[] = [];
    while (s.winner < 0 && moves.length < 200) {
      const n = legalMoves(s, buf);
      if (moves.length > 30) {
        for (let i = 0; i < n; i++) {
          const copy = cloneMatch(s);
          const waves = applyMove(copy, buf[i] as number, null);
          if (waves >= minWaves && copy.winner < 0) return { moves, cell: buf[i] as number, waves };
        }
      }
      const cell = buf[nextInt(random, n)] as number;
      applyMove(s, cell, null);
      moves.push(cell);
    }
  }
  throw new Error(`No chain of ${minWaves} waves on ${mapId}`);
}

/**
 * The seed, among the first 150, for which a points-mode match on `mapId`
 * ends on points soonest when seat 1 follows the debug interface's greedy
 * suggestion and seat 2 is a greedy bot.
 */
export function quickPointsMatchSeed(mapId: string): { seed: number; turns: number } {
  const map = findMap(mapId);
  if (!map) throw new Error(`Unknown map ${mapId}`);
  const board = boardFromMap(map);
  let best = { seed: -1, turns: Infinity };
  for (let seed = 1; seed <= 150; seed++) {
    const s = createMatch(board, 2, seed, gameRules(2, { mode: 'points' }));
    const bot = createBot('greedy', botSeed(seed, 1));
    while (s.winner < 0 && s.turn < best.turns && s.turn < 400) {
      if (s.current === 0)
        applyMove(s, createBot('greedy', botSeed(s.turn, s.current)).choose(cloneMatch(s)), null);
      else applyMove(s, bot.choose(s), null);
    }
    if (s.winReason === WON_ON_POINTS && s.turn < best.turns) best = { seed, turns: s.turn };
  }
  if (best.seed < 0) throw new Error(`No points match on ${mapId}`);
  return best;
}
