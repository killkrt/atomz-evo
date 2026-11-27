import { describe, expect, it } from 'vitest';
import {
  applyMove,
  cloneMatch,
  coreRules,
  createMatch,
  createPosition,
  defaultRules,
  gameRules,
  isLegal,
} from '../engine/index.ts';
import { board } from '../engine/test-helpers.ts';
import { boardFromMap, curatedIslands } from '../maps/index.ts';
import { type BotKind, botSeed, createBot } from './index.ts';

function playOut(kinds: BotKind[], mapIndex: number, seed: number): number {
  const b = boardFromMap(curatedIslands[mapIndex % curatedIslands.length] as never);
  const s = createMatch(b, kinds.length, seed, {
    ...defaultRules,
    spellLifetime: 6,
    spellRamp: 60,
  });
  const bots = kinds.map((k, seat) => createBot(k, botSeed(seed, seat)));
  while (s.winner < 0 && s.turn < 1500) {
    const cell = (bots[s.current] as ReturnType<typeof createBot>).choose(s);
    expect(isLegal(s, cell)).toBe(true);
    applyMove(s, cell, null);
  }
  return s.winner;
}

describe('reference bots', () => {
  it('always choose a legal cell, targets included, and leave the state untouched', () => {
    for (const kind of ['random', 'greedy'] as const) {
      const bot = createBot(kind, 1);
      const s = createPosition(board('111', '111'), {
        playerCount: 2,
        cells: [
          { cell: 0, owner: 0, count: 1 },
          { cell: 5, owner: 1, count: 2 },
        ],
        pending: 'convert',
      });
      const before = cloneMatch(s);
      const cell = bot.choose(s);
      expect(cell).toBe(5);
      expect(s).toEqual(before);
    }
  });

  it('are reproducible from their seed', () => {
    const b = boardFromMap(curatedIslands[0] as never);
    for (const kind of ['random', 'greedy'] as const) {
      const run = () => {
        const s = createMatch(b, 2, 9, coreRules);
        const bots = [0, 1].map((seat) => createBot(kind, botSeed(9, seat)));
        const moves: number[] = [];
        for (let i = 0; i < 60 && s.winner < 0; i++) {
          const c = (bots[s.current] as ReturnType<typeof createBot>).choose(s);
          moves.push(c);
          applyMove(s, c, null);
        }
        return moves;
      };
      expect(run()).toEqual(run());
    }
  });

  it('greedy takes a capture when one is there, and aims Convert at the biggest stack', () => {
    const bot = createBot('greedy', 3);
    // Player 1 can burst cell 1 into the opponent's cells.
    const s = createPosition(board('1111'), {
      playerCount: 2,
      rules: coreRules,
      cells: [
        { cell: 1, owner: 0, count: 2 },
        { cell: 2, owner: 1, count: 2 },
        { cell: 3, owner: 1, count: 1 },
      ],
    });
    expect(bot.choose(s)).toBe(1);
    const t = createPosition(board('1.1.1'), {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
        { cell: 2, owner: 1, count: 4 },
      ],
      pending: 'convert',
    });
    expect(bot.choose(t)).toBe(2);
  });

  it('greedy beats random clearly', () => {
    let greedyWins = 0;
    let decided = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const greedySeat = seed % 2;
      const kinds: BotKind[] = greedySeat === 0 ? ['greedy', 'random'] : ['random', 'greedy'];
      const w = playOut(kinds, seed, seed);
      if (w < 0) continue;
      decided++;
      if (w === greedySeat) greedyWins++;
    }
    expect(decided).toBeGreaterThan(18);
    expect(greedyWins / decided).toBeGreaterThan(0.75);
  });

  // The interface plays one whole bot match in the end-to-end tests; the other islands are
  // played here, with the game's own rules and no browser.
  it('a match against a bot ends in a victory on every curated island', () => {
    for (const map of curatedIslands) {
      const b = boardFromMap(map);
      for (let seed = 1; seed <= 8; seed++) {
        const s = createMatch(b, 2, seed, gameRules(2));
        const bots = [createBot('greedy', botSeed(seed, 0)), createBot('random', botSeed(seed, 1))];
        while (s.winner < 0 && s.turn < 1500) {
          const cell = (bots[s.current] as ReturnType<typeof createBot>).choose(s);
          expect(isLegal(s, cell)).toBe(true);
          applyMove(s, cell, null);
        }
        expect(s.winner, `${map.name}, seed ${seed}: no winner after ${s.turn} turns`).not.toBe(-1);
      }
    }
  });
});
