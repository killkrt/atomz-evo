import { describe, expect, it } from 'vitest';
import { botSeed, createBot } from '../bots/index.ts';
import { applyMove, createMatch, gameRules, type MatchEvent } from '../engine/index.ts';
import { findMap, loadIsland } from '../maps/index.ts';
import { MatchRecord } from './record.ts';

describe('match record', () => {
  it('follows the engine count of captured pawns turn by turn, in both modes', () => {
    for (const mode of ['classic', 'points'] as const) {
      const island = loadIsland(findMap('citadel') as NonNullable<ReturnType<typeof findMap>>);
      const s = createMatch(island.board, 3, 11, gameRules(3, { mode, spellInterval: 4 }));
      const bots = [0, 1, 2].map((seat) => createBot('greedy', botSeed(11, seat)));
      const record = new MatchRecord(3);
      while (s.winner < 0 && s.turn < 400) {
        const events: MatchEvent[] = [];
        applyMove(s, (bots[s.current] as ReturnType<typeof createBot>).choose(s), events);
        record.apply(events, s.turn);
        expect(record.captured).toEqual(Array.from(s.captured));
        expect(record.history.length).toBe(s.turn + 1);
        expect(record.history[s.turn]).toEqual(Array.from(s.captured));
        for (let p = 0; p < 3; p++)
          if (s.eliminated[p]) expect(record.outOnTurn[p]).toBeGreaterThan(0);
      }
      // Every entry is a count that never goes down.
      for (let t = 1; t < record.history.length; t++)
        for (let p = 0; p < 3; p++)
          expect(record.history[t]?.[p]).toBeGreaterThanOrEqual(record.history[t - 1]?.[p] ?? 0);
    }
  });
});
