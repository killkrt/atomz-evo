import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createBoard } from './board.ts';
import type { MatchEvent } from './events.ts';
import {
  applyMove,
  cloneMatch,
  copyMatchInto,
  createMatch,
  type MatchState,
  WON_LAST,
} from './match.ts';
import { coreRules, type MatchRules } from './rules.ts';
import { pawnDelta, playRandom, totalPawns } from './test-helpers.ts';

/** Random boards: up to 7×7, heights 0–3, some grid positions without a cell. */
const boardArb = fc
  .record({
    width: fc.integer({ min: 1, max: 7 }),
    depth: fc.integer({ min: 1, max: 7 }),
  })
  .chain(({ width, depth }) =>
    fc
      .array(fc.option(fc.integer({ min: 0, max: 3 }), { freq: 6 }), {
        minLength: width * depth,
        maxLength: width * depth,
      })
      .map((heights) => createBoard({ width, depth, heights })),
  )
  .filter((b) => b.cellCount >= 2);

/** Any rules: either threshold, spells off or as often as every turn, short or endless lifetimes. */
const rulesArb: fc.Arbitrary<MatchRules> = fc.record({
  threshold: fc.constantFrom('over' as const, 'at' as const),
  spellInterval: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 12 })),
  spellLifetime: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 20 })),
  maxSpells: fc.integer({ min: 1, max: 6 }),
  skipWithTwo: fc.boolean(),
  spellRamp: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 60 })),
  mode: fc.constantFrom('classic' as const, 'points' as const),
});

const setupArb = boardArb.chain((board) =>
  fc.record({
    board: fc.constant(board),
    players: fc.integer({ min: 2, max: Math.min(6, board.cellCount) }),
    seed: fc.integer(),
    rules: fc.oneof(fc.constant(coreRules), rulesArb),
  }),
);

function checkRestInvariants(s: MatchState): void {
  const { board, owner, count, pawns } = s;
  const byPlayer = new Array<number>(s.playerCount).fill(0);
  for (let c = 0; c < board.cellCount; c++) {
    const o = owner[c] as number;
    const k = count[c] as number;
    expect(k >= 0).toBe(true);
    expect(o === -1).toBe(k === 0);
    if (o >= 0) byPlayer[o] = (byPlayer[o] as number) + k;
    // At rest no cell is over its limit (the stop at victory is the exception).
    if (s.winner < 0) expect(k <= (s.limit[c] as number)).toBe(true);
    if (!s.alive[c]) expect(k).toBe(0);
  }
  expect(Array.from(pawns)).toEqual(byPlayer);
  // Capacity follows the cells still on the map; spells sit only on cells that exist.
  let spells = 0;
  for (let c = 0; c < board.cellCount; c++) {
    let cap = 0;
    for (let j = board.outletStart[c] as number; j < (board.outletStart[c + 1] as number); j++)
      if (s.alive[board.outlets[j] as number]) cap++;
    if (s.alive[c]) expect(s.capacity[c]).toBe(cap);
    if ((s.spell[c] as number) >= 0) {
      spells++;
      expect(s.alive[c]).toBe(1);
    }
  }
  expect(s.spellsOnMap).toBe(spells);
  expect(spells <= s.rules.maxSpells).toBe(true);
  if (s.pending >= 0) expect(s.winner).toBe(-1);
  let alive = 0;
  for (let p = 0; p < s.playerCount; p++) {
    if (s.eliminated[p]) expect(pawns[p]).toBe(0);
    else alive++;
  }
  expect(alive >= 1).toBe(true);
  if (s.winner >= 0 && s.winReason === WON_LAST) expect(alive).toBe(1);
  else if (s.winner >= 0) {
    // Won on points: only in the points mode, by a player in the match at the target.
    expect(s.rules.mode).toBe('points');
    expect(s.eliminated[s.winner]).toBe(0);
    expect((s.captured[s.winner] as number) >= s.target).toBe(true);
  } else {
    expect(s.eliminated[s.current]).toBe(0);
    // Nobody still in a points match is at the target while it runs.
    if (s.rules.mode === 'points')
      for (let p = 0; p < s.playerCount; p++)
        if (!s.eliminated[p]) expect((s.captured[p] as number) < s.target).toBe(true);
  }
}

describe('engine properties', () => {
  it('a placement adds one pawn; only cuts and spells take pawns away, bursts never', () => {
    fc.assert(
      fc.property(setupArb, ({ board, players, seed, rules }) => {
        const s = createMatch(board, players, seed, rules);
        let total = 0;
        playRandom(
          s,
          400,
          (_cell, events) => {
            total += pawnDelta(events ?? []);
            expect(totalPawns(s)).toBe(total);
            checkRestInvariants(s);
          },
          true,
        );
      }),
      { numRuns: 300 },
    );
  });

  it('captured pawns follow the events and never go down', () => {
    fc.assert(
      fc.property(setupArb, ({ board, players, seed, rules }) => {
        const s = createMatch(board, players, seed, rules);
        const fromEvents = new Array<number>(players).fill(0);
        let before = Array.from(s.captured);
        playRandom(
          s,
          400,
          (_cell, events) => {
            for (const e of events ?? []) {
              if (e.type === 'captured' && e.from >= 0)
                fromEvents[e.to] = (fromEvents[e.to] as number) + e.pawns;
              else if (e.type === 'converted')
                fromEvents[e.to] = (fromEvents[e.to] as number) + e.pawns;
            }
            const now = Array.from(s.captured);
            expect(now).toEqual(fromEvents);
            for (let p = 0; p < players; p++)
              expect((now[p] as number) >= (before[p] as number)).toBe(true);
            before = now;
          },
          true,
        );
      }),
      { numRuns: 200 },
    );
  });

  it('the same seed and moves always give the same result', () => {
    fc.assert(
      fc.property(setupArb, ({ board, players, seed, rules }) => {
        const a = createMatch(board, players, seed, rules);
        const eventsA: MatchEvent[][] = [];
        const moves = playRandom(a, 300, (_c, e) => eventsA.push(e ?? []), true);
        const b = createMatch(board, players, seed, rules);
        const eventsB: MatchEvent[][] = [];
        for (const m of moves) {
          const e: MatchEvent[] = [];
          applyMove(b, m, e);
          eventsB.push(e);
        }
        expect(stateOf(b)).toEqual(stateOf(a));
        expect(eventsB).toEqual(eventsA);
        // Replaying with events switched off reaches the same state too.
        const c = createMatch(board, players, seed, rules);
        for (const m of moves) applyMove(c, m, null);
        expect(stateOf(c)).toEqual(stateOf(a));
        // And the same seed draws the same random moves.
        const d = createMatch(board, players, seed, rules);
        expect(playRandom(d, 300)).toEqual(moves);
      }),
      { numRuns: 200 },
    );
  });

  it('every chain reaction ends', () => {
    // Long random matches, including boards with closed basins where a chain could loop forever.
    fc.assert(
      fc.property(setupArb, ({ board, players, seed, rules }) => {
        const s = createMatch(board, players, seed, rules);
        playRandom(
          s,
          2000,
          (_c, events) => {
            const waves = (events ?? []).filter((e) => e.type === 'wave').length;
            expect(waves).toBeLessThan(100_000);
          },
          true,
        );
      }),
      { numRuns: 200 },
    );
  });

  it('cloning gives an independent copy', () => {
    const board = createBoard({ width: 3, depth: 3, heights: new Array(9).fill(1) });
    const s = createMatch(board, 2, 7);
    applyMove(s, 4, null);
    const copy = cloneMatch(s);
    applyMove(copy, 0, null);
    expect(s.owner[0]).toBe(-1);
    expect(copy.owner[0]).toBe(1);
    // copyMatchInto brings a used copy back to the original exactly.
    copyMatchInto(copy, s);
    expect(stateOf(copy)).toEqual(stateOf(s));
  });
});

function stateOf(s: MatchState) {
  return {
    owner: Array.from(s.owner),
    count: Array.from(s.count),
    pawns: Array.from(s.pawns),
    played: Array.from(s.played),
    eliminated: Array.from(s.eliminated),
    current: s.current,
    turn: s.turn,
    winner: s.winner,
    rng: s.rng,
    alive: Array.from(s.alive),
    capacity: Array.from(s.capacity),
    limit: Array.from(s.limit),
    spell: Array.from(s.spell),
    spellTurn: Array.from(s.spellTurn),
    pending: s.pending,
    spellsOnMap: s.spellsOnMap,
    spellCountdown: s.spellCountdown,
    captured: Array.from(s.captured),
    winReason: s.winReason,
  };
}
