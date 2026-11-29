/**
 * Engine benchmark: random moves on a 6×6 flat map with events off, under the
 * default rules (spells on, so spell targets count as moves too).
 * Budget (development plan §2): at least 100,000 moves per second on one core.
 * Exits with an error when the budget is not met.
 *
 * Then the AI's network: full evaluations per second on a Citadel position, and
 * choices rated per second with the incremental pass. Its budget is relative to
 * the engine's rate measured just above, so it holds as tightly on a slow CI
 * runner as on the development machine: one evaluation may cost at most 225
 * engine moves (about 10,000 evaluations a second on the Apple M4).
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

// The AI's network (M6): full evaluations of a mid-game Citadel position for the
// default network, and the incremental evaluations that rate a turn's choices.
{
  const MOVES_PER_EVALUATION = 225;
  const NET_BUDGET = Math.round(rate / MOVES_PER_EVALUATION);
  const { Encoder } = await import('../src/ai/encode.ts');
  const { initParams, Net } = await import('../src/ai/net.ts');
  const { defaultSettings } = await import('../src/ai/profile.ts');
  const { Rater } = await import('../src/ai/player.ts');
  const { createBot } = await import('../src/bots/index.ts');
  const { gameRules } = await import('../src/engine/index.ts');
  const { citadel } = await import('../src/maps/index.ts');
  const cb = boardFromMap(citadel);
  const s = createMatch(cb, 2, 3, gameRules(2));
  const bots = [createBot('greedy', 1), createBot('greedy', 2)];
  while (s.turn < 40) applyMove(s, (bots[s.current] as (typeof bots)[number]).choose(s), null);
  const net = new Net(defaultSettings.shape, initParams(defaultSettings.shape, 1));
  const enc = new Encoder();
  const time = (ms: number, f: () => number): number => {
    let n = 0;
    const t = performance.now();
    while (performance.now() - t < ms) n += f();
    return n / ((performance.now() - t) / 1000);
  };
  const full = () => {
    for (let i = 0; i < 50; i++) net.forward(enc.encode(s, i & 1));
    return 50;
  };
  time(300, full);
  const evals = Math.round(time(1500, full));
  const rater = new Rater(net);
  const turn = () => rater.rate(s);
  time(300, turn);
  const choices = Math.round(time(1500, turn));
  console.log(
    `network: ${evals.toLocaleString('en')} evaluations/s on Citadel, ${choices.toLocaleString('en')} choices rated/s (budget ${NET_BUDGET.toLocaleString('en')} evaluations/s: one per ${MOVES_PER_EVALUATION} engine moves)`,
  );
  if (evals < NET_BUDGET) {
    console.error('network benchmark below budget');
    process.exit(1);
  }
}
