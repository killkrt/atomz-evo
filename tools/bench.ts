/**
 * Engine benchmark: random moves on a 6×6 flat map with events off, under the
 * default rules (spells on, so spell targets count as moves too).
 * Budget (development plan §2): at least 100,000 moves per second on one core.
 * Exits with an error when the budget is not met.
 */

import {
  applyMove,
  createMatch,
  legalMoves,
  nextInt,
  type RandomSource,
} from '../src/engine/index.ts';
import { boardFromMap, flatMap } from '../src/maps/index.ts';

const BUDGET = 100_000;
const DURATION_MS = 2000;

const board = boardFromMap(flatMap);
const buf = new Int32Array(board.cellCount);
const random: RandomSource = { rng: 12345 };

function run(ms: number): { moves: number; matches: number; seconds: number } {
  let moves = 0;
  let matches = 0;
  const start = performance.now();
  let s = createMatch(board, 2, matches);
  while (performance.now() - start < ms) {
    for (let i = 0; i < 1000; i++) {
      if (s.winner >= 0 || s.turn >= 1000) {
        matches++;
        s = createMatch(board, 2 + (matches % 5), matches);
      }
      const n = legalMoves(s, buf);
      applyMove(s, buf[nextInt(random, n)] as number, null);
      moves++;
    }
  }
  return { moves, matches, seconds: (performance.now() - start) / 1000 };
}

run(500); // warm-up
const { moves, matches, seconds } = run(DURATION_MS);
const rate = Math.round(moves / seconds);
console.log(
  `engine: ${rate.toLocaleString('en')} moves/s on 6×6 flat, ${matches} matches (budget ${BUDGET.toLocaleString('en')})`,
);
if (rate < BUDGET) {
  console.error('engine benchmark below budget');
  process.exit(1);
}
