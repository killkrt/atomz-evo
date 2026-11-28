import { describe, expect, it } from 'vitest';
import { botSeed, createBot } from '../bots/index.ts';
import { applyMove, createMatch, gameRules, type MatchEvent } from '../engine/index.ts';
import { findMap, loadIsland } from '../maps/index.ts';
import { MatchRecord, snapshot } from './record.ts';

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

  it('keeps the board after every turn, every chain and where cells burst, as the engine has them', () => {
    const island = loadIsland(findMap('lattice') as NonNullable<ReturnType<typeof findMap>>);
    const s = createMatch(island.board, 3, 5, gameRules(3, { spellInterval: 4 }));
    const bots = [0, 1, 2].map((seat) => createBot('greedy', botSeed(5, seat)));
    const record = new MatchRecord(3, island.board.cellCount, s);
    let bursts = 0;
    let chains = 0;
    let lastTurn = -1;
    while (s.winner < 0 && s.turn < 300) {
      const events: MatchEvent[] = [];
      const before = s.turn;
      const pendingBefore = s.pending >= 0;
      applyMove(s, (bots[s.current] as ReturnType<typeof createBot>).choose(s), events);
      record.apply(events, s.turn, s);
      const n = events.filter((e) => e.type === 'burst').length;
      bursts += n;
      // A spell aimed after a placement belongs to the placement's turn.
      if (n > 0 && !(pendingBefore && lastTurn === before + 1)) chains++;
      if (n > 0) lastTurn = before + 1;
      expect(record.boards.length).toBe(s.turn + 1);
      expect(record.boards[s.turn]).toEqual(snapshot(s));
      let cells = 0;
      for (let c = 0; c < s.board.cellCount; c++)
        if (s.alive[c] && (s.owner[c] as number) >= 0) cells++;
      expect(record.boards[s.turn]?.cells.reduce((a, b) => a + b, 0)).toBe(cells);
    }
    expect(record.bursts.reduce((a, b) => a + b, 0)).toBe(bursts);
    expect(record.heat.reduce((a, b) => a + b, 0)).toBe(bursts);
    expect(record.chains.length).toBe(chains);
    for (let i = 1; i < record.chains.length; i++)
      expect(record.chains[i]?.turn).toBeGreaterThan(record.chains[i - 1]?.turn ?? 0);
    for (const c of record.chains) {
      expect(c.turn).toBeGreaterThan(0);
      expect(c.turn).toBeLessThanOrEqual(s.turn);
      expect(c.waves).toBeGreaterThan(0);
    }
    const kinds = record.claimsByKind.map((k) => Object.values(k).reduce((a, b) => a + b, 0));
    expect(kinds).toEqual(record.claims);
  });
});
