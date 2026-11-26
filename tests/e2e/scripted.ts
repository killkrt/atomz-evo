/** Scripted matches for the end-to-end tests, computed with the engine itself. */

import { applyMove, cloneMatch, createMatch, legalMoves, nextInt } from '../../src/engine/index.ts';
import { boardFromMap, findMap } from '../../src/maps/index.ts';

/**
 * A complete match: player 1 plays greedily (most own pawns after the move),
 * the others play seeded random moves. Returns every move up to victory.
 */
export function scriptedMatch(
  mapId: string,
  players: number,
  seed: number,
): { moves: number[]; winner: number } {
  const map = findMap(mapId);
  if (!map) throw new Error(`Unknown map ${mapId}`);
  const board = boardFromMap(map);
  const s = createMatch(board, players, seed);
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
