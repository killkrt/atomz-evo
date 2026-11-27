import { describe, expect, it } from 'vitest';
import { cellAt, outletsOf } from './board.ts';
import type { MatchEvent } from './events.ts';
import { applyMove, createMatch, createPosition, isLegal, legalMoves } from './match.ts';
import { coreRules } from './rules.ts';
import { board, totalPawns } from './test-helpers.ts';

describe('board', () => {
  it('gives flat cells one outlet per side-by-side neighbour', () => {
    const b = board('111', '111', '111');
    expect(Array.from(b.capacity)).toEqual([2, 3, 2, 3, 4, 3, 2, 3, 2]);
  });

  it('never links uphill, links downhill whatever the drop', () => {
    const b = board('31');
    expect(outletsOf(b, 0)).toEqual([1]);
    expect(outletsOf(b, 1)).toEqual([]);
  });

  it('gives a pit surrounded by higher ground no outlets', () => {
    const b = board('.2.', '212', '.2.');
    const pit = cellAt(b, 1, 1);
    expect(b.capacity[pit]).toBe(0);
    expect(b.capacity[cellAt(b, 1, 0)]).toBe(1);
  });

  it('ignores grid positions without a cell and diagonals', () => {
    const b = board('1.', '.1');
    expect(b.cellCount).toBe(2);
    expect(Array.from(b.capacity)).toEqual([0, 0]);
  });
});

describe('placement', () => {
  it('allows empty and own cells only', () => {
    const b = board('111');
    const s = createMatch(b, 2, 1, coreRules);
    applyMove(s, 0, null);
    expect(s.current).toBe(1);
    expect(isLegal(s, 0)).toBe(false);
    expect(isLegal(s, 1)).toBe(true);
    expect(() => applyMove(s, 0, null)).toThrow();
    applyMove(s, 2, null);
    expect(isLegal(s, 0)).toBe(true);
    const out = new Int32Array(3);
    expect(Array.from(out.subarray(0, legalMoves(s, out)))).toEqual([0, 1]);
  });

  it('rejects cells that do not exist', () => {
    const s = createMatch(board('11'), 2, 1, coreRules);
    expect(() => applyMove(s, 2, null)).toThrow();
    expect(() => applyMove(s, -1, null)).toThrow();
    expect(() => applyMove(s, 0.5, null)).toThrow();
  });
});

describe('bursts', () => {
  it('bursts only when pawns exceed capacity, sends one per outlet and keeps the rest', () => {
    const b = board('111', '111', '111');
    const centre = 4;
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: centre, owner: 0, count: 4 },
        { cell: 0, owner: 1, count: 1 },
      ],
    });
    const events: MatchEvent[] = [];
    applyMove(s, centre, events);
    expect(s.count[centre]).toBe(1);
    expect(s.owner[centre]).toBe(0);
    for (const t of outletsOf(b, centre)) {
      expect(s.owner[t]).toBe(0);
      expect(s.count[t]).toBe(1);
    }
    expect(events.filter((e) => e.type === 'burst')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'transferred')).toHaveLength(4);
  });

  it('does not burst at capacity', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [{ cell: 1, owner: 1, count: 1 }],
      played: [1],
    });
    expect(applyMove(s, 0, null)).toBe(0);
    expect(applyMove(s, 1, null)).toBe(0);
    expect(s.count[1]).toBe(2);
    expect(s.owner[2]).toBe(-1);
  });

  it('captures a cell together with all the pawns on it', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
        { cell: 2, owner: 2, count: 1 },
      ],
    });
    const events: MatchEvent[] = [];
    applyMove(s, 0, events);
    expect(s.owner[1]).toBe(0);
    expect(s.count[1]).toBe(2);
    expect(s.pawns[0]).toBe(3);
    expect(s.pawns[1]).toBe(0);
    expect(events).toContainEqual({ type: 'captured', wave: 1, cell: 1, from: 1, to: 0, pawns: 1 });
    expect(events).toContainEqual({ type: 'eliminated', player: 1, wave: 1 });
  });

  it('chains through overloaded neighbours wave by wave', () => {
    const b = board('1111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 0, count: 2 },
        { cell: 2, owner: 0, count: 2 },
        { cell: 3, owner: 1, count: 1 },
      ],
    });
    const events: MatchEvent[] = [];
    applyMove(s, 0, events);
    const waves = events
      .filter((e) => e.type === 'wave')
      .map((e) => (e.type === 'wave' ? e.cells : []));
    expect(waves).toEqual([[0], [1], [0, 2]]);
    expect(s.winner).toBe(0);
  });

  it('lets a cell that holds more than it can send burst again in the next wave', () => {
    // Cell 1 is high with a single outlet and holds more pawns than it can send at once.
    // Cell 2 stands apart, so the opponent there is never reached.
    const b = board('12.1');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 1, owner: 0, count: 3 },
        { cell: 2, owner: 1, count: 1 },
      ],
    });
    const events: MatchEvent[] = [];
    const waves = applyMove(s, 1, events);
    expect(waves).toBe(3);
    expect(events.filter((e) => e.type === 'transferred')).toHaveLength(3);
    expect(s.count[1]).toBe(1);
    expect(s.count[0]).toBe(3);
    expect(s.owner[0]).toBe(0);
  });

  it('never bursts a cell without outlets', () => {
    const b = board('1.1');
    const s = createMatch(b, 2, 1, coreRules);
    let waves = 0;
    for (let i = 0; i < 20; i++) waves += applyMove(s, s.current === 0 ? 0 : 1, null);
    expect(waves).toBe(0);
    expect(s.count[0]).toBe(10);
    expect(s.count[1]).toBe(10);
  });
});

describe('elimination and victory', () => {
  it('stops the chain as soon as one player is left', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 2 },
      ],
    });
    const events: MatchEvent[] = [];
    const waves = applyMove(s, 0, events);
    expect(waves).toBe(1);
    // Cell 1 is now overloaded (3 on capacity 2) but the chain has stopped.
    expect(s.count[1]).toBe(3);
    expect(s.winner).toBe(0);
    expect(events.at(-1)).toMatchObject({ type: 'won', player: 0, reason: 'last' });
    expect(isLegal(s, 2)).toBe(false);
  });

  it('does not eliminate a player before their first turn', () => {
    const b = board('1111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
      played: [0, 1],
    });
    applyMove(s, 0, null);
    expect(s.eliminated[1]).toBe(1);
    expect(s.eliminated[2]).toBe(0);
    expect(s.winner).toBe(-1);
    expect(s.current).toBe(2);
  });

  it('skips eliminated players in turn order', () => {
    const b = board('11111');
    const s = createPosition(b, {
      playerCount: 3,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
        { cell: 4, owner: 2, count: 1 },
      ],
    });
    applyMove(s, 0, null);
    expect(s.eliminated[1]).toBe(1);
    expect(s.current).toBe(2);
    applyMove(s, 4, null);
    expect(s.current).toBe(0);
  });

  it('accepts no move once the match is won', () => {
    const b = board('111');
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 1, owner: 1, count: 1 },
      ],
    });
    applyMove(s, 0, null);
    expect(s.winner).toBe(0);
    expect(() => applyMove(s, 2, null)).toThrow();
    expect(legalMoves(s, new Int32Array(3))).toBe(0);
  });
});

describe('endless chains', () => {
  it('cuts a chain that returns to an earlier position and drops the excess', () => {
    // A closed basin floor of two cells, each the other's only outlet.
    const b = board('2222', '2112', '2222');
    const left = cellAt(b, 1, 1);
    const right = cellAt(b, 2, 1);
    expect(b.capacity[left]).toBe(1);
    const s = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: left, owner: 0, count: 1 },
        { cell: right, owner: 0, count: 1 },
        { cell: 0, owner: 1, count: 1 },
      ],
    });
    const before = totalPawns(s);
    const events: MatchEvent[] = [];
    applyMove(s, left, events);
    const cut = events.find((e) => e.type === 'chainCut');
    expect(cut).toBeDefined();
    expect(s.count[left]).toBe(1);
    expect(s.count[right]).toBe(1);
    expect(totalPawns(s)).toBe(before);
    expect(s.pawns[0]).toBe(2);
    expect(s.winner).toBe(-1);
    expect(s.current).toBe(1);
  });
});
