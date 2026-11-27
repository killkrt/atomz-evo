/** Scripted matches for the end-to-end tests, computed with the engine itself. */

import { botSeed, createBot } from '../../src/bots/index.ts';
import {
  applyMove,
  cloneMatch,
  coreRules,
  createMatch,
  defaultRules,
  legalMoves,
  nextInt,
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
 * default rules ends soonest when seat 1 follows the debug interface's greedy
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
    const s = createMatch(board, 2, seed, defaultRules);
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
