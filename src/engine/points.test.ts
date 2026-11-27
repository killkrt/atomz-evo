/** Points mode and the count of captured pawns (concept §3.6 and §3.7). */

import { describe, expect, it } from 'vitest';
import type { MatchEvent } from './events.ts';
import {
  applyMove,
  createMatch,
  createPosition,
  type MatchState,
  pointsTarget,
  WON_LAST,
  WON_ON_POINTS,
  winReason,
} from './match.ts';
import { coreRules, type MatchRules } from './rules.ts';
import { board, playRandom } from './test-helpers.ts';

const points: MatchRules = { ...coreRules, mode: 'points' };

function play(s: MatchState, cell: number): MatchEvent[] {
  const events: MatchEvent[] = [];
  applyMove(s, cell, events);
  return events;
}

describe('captured pawns', () => {
  it('counts the pawns already on an enemy cell that a burst takes, not the arriving pawn', () => {
    // 3×3 flat: the centre (4 outlets) holds 4 of player 0's pawns; player 1 holds 2 and 3 pawns
    // on two of its outlets, and an empty outlet scores nothing.
    const s = createPosition(board('111', '111', '111'), {
      playerCount: 2,
      cells: [
        { cell: 4, owner: 0, count: 4 },
        { cell: 1, owner: 1, count: 2 },
        { cell: 3, owner: 1, count: 1 },
        { cell: 8, owner: 1, count: 1 },
      ],
    });
    play(s, 4);
    // Cells 1 (2 pawns) and 3 (1 pawn) are taken: 3 points. Cells 5 and 7 were empty.
    expect(Array.from(s.captured)).toEqual([3, 0]);
  });

  it('counts converted pawns, and nothing for Remove or Pulverize', () => {
    const b = board('111', '111', '111');
    const convert = createPosition(b, {
      playerCount: 2,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 8, owner: 1, count: 2 },
      ],
      pending: 'convert',
    });
    play(convert, 8);
    expect(Array.from(convert.captured)).toEqual([2, 0]);

    for (const spell of ['remove', 'pulverize'] as const) {
      const s = createPosition(b, {
        playerCount: 2,
        cells: [
          { cell: 0, owner: 0, count: 1 },
          { cell: 8, owner: 1, count: 2 },
        ],
        pending: spell,
      });
      play(s, 8);
      expect(Array.from(s.captured)).toEqual([0, 0]);
    }
  });

  it('is kept in the classic mode too, and never lost', () => {
    const s = createMatch(board('1111', '1111', '1111'), 3, 5, coreRules);
    let best = [0, 0, 0];
    playRandom(s, 300, () => {
      const now = Array.from(s.captured);
      for (let p = 0; p < 3; p++) expect(now[p]).toBeGreaterThanOrEqual(best[p] as number);
      best = now;
    });
    expect(best.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});

describe('points target', () => {
  it('is the total capacity of the island', () => {
    // A 3×3 flat board: 4 corners with 2 outlets, 4 edges with 3, the centre with 4.
    const b = board('111', '111', '111');
    expect(pointsTarget(b)).toBe(4 * 2 + 4 * 3 + 4);
    expect(createMatch(b, 2, 1, points).target).toBe(24);
    // Higher ground sends down but not up: a cell on a step has one more outlet than the one below.
    expect(pointsTarget(board('21'))).toBe(1);
  });

  it('stays the same when Pulverize shrinks the map', () => {
    const s = createPosition(board('111', '111', '111'), {
      playerCount: 2,
      rules: points,
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 8, owner: 1, count: 1 },
      ],
      pending: 'pulverize',
    });
    play(s, 4);
    expect(s.target).toBe(24);
  });
});

describe('victory on points', () => {
  /** A 3×3 flat board where player 0's centre bursts onto four cells of player 1. */
  function nearTarget(rules: MatchRules, captured: number[]): MatchState {
    return createPosition(board('111', '111', '111'), {
      playerCount: 2,
      rules,
      captured,
      cells: [
        { cell: 4, owner: 0, count: 4 },
        { cell: 1, owner: 1, count: 1 },
        { cell: 3, owner: 1, count: 1 },
        { cell: 5, owner: 1, count: 1 },
        { cell: 7, owner: 1, count: 1 },
        { cell: 0, owner: 1, count: 2 },
      ],
    });
  }

  it('ends the match at the end of the wave in which the target is reached', () => {
    const s = nearTarget(points, [21, 0]);
    const events = play(s, 4);
    expect(s.winner).toBe(0);
    expect(winReason(s)).toBe('points');
    expect(s.winReason).toBe(WON_ON_POINTS);
    // The whole wave was completed: all four outlets were captured.
    expect(s.captured[0]).toBe(25);
    expect(events.at(-1)).toEqual({ type: 'won', player: 0, reason: 'points', points: [25, 0] });
    // Player 1 still has pawns: this is not a win by elimination.
    expect(s.pawns[1]).toBeGreaterThan(0);
    expect(s.eliminated[1]).toBe(0);
  });

  it('does not stop a chain or end the match below the target', () => {
    const s = nearTarget(points, [19, 0]);
    play(s, 4);
    expect(s.captured[0]).toBe(23);
    expect(s.winner).toBe(-1);
  });

  it('never happens in the classic mode', () => {
    const s = nearTarget(coreRules, [21, 0]);
    play(s, 4);
    expect(s.captured[0]).toBe(25);
    expect(s.winner).toBe(-1);
  });

  it('is checked after a spell effect: Convert can reach the target', () => {
    const s = createPosition(board('111', '111', '111'), {
      playerCount: 3,
      rules: points,
      captured: [22, 0, 0],
      cells: [
        { cell: 0, owner: 0, count: 1 },
        { cell: 8, owner: 1, count: 2 },
        { cell: 6, owner: 2, count: 1 },
      ],
      pending: 'convert',
    });
    const events = play(s, 8);
    expect(s.winner).toBe(0);
    expect(winReason(s)).toBe('points');
    expect(events.at(-1)).toMatchObject({ type: 'won', reason: 'points' });
  });

  it('when several players pass the target in one wave, the one with more points wins', () => {
    // A strip of seven cells. Player 0 holds cell 2 and player 1 cell 4, two pawns each (two
    // outlets). Pulverizing cell 3 leaves both with one outlet, so both burst in the same wave,
    // in turn order from the aimer: player 0 takes cell 1 (1 pawn of player 1), player 1 takes
    // cell 5 (2 pawns of player 0). The target is 1 + 5 × 2 + 1 = 12.
    const make = (captured: number[]) =>
      createPosition(board('1111111'), {
        playerCount: 2,
        rules: points,
        captured,
        current: 0,
        cells: [
          { cell: 1, owner: 1, count: 1 },
          { cell: 2, owner: 0, count: 2 },
          { cell: 4, owner: 1, count: 2 },
          { cell: 5, owner: 0, count: 2 },
        ],
        pending: 'pulverize',
      });
    const neither = make([10, 9]);
    expect(neither.target).toBe(12);
    play(neither, 3);
    expect(Array.from(neither.captured)).toEqual([11, 11]);
    expect(neither.winner).toBe(-1);

    // Both reach 12: a tie, so the first of them in turn order from the aimer wins.
    const tie = make([11, 10]);
    play(tie, 3);
    expect(Array.from(tie.captured)).toEqual([12, 12]);
    expect(tie.winner).toBe(0);
    expect(winReason(tie)).toBe('points');

    const ahead = make([11, 11]);
    play(ahead, 3);
    expect(Array.from(ahead.captured)).toEqual([12, 13]);
    expect(ahead.winner).toBe(1);
  });

  it('a player eliminated in the same wave cannot win on points', () => {
    // Player 1's only cell is taken in the wave in which player 0 also reaches the target:
    // with one player left, the win is by elimination.
    const s = createPosition(board('111', '111', '111'), {
      playerCount: 2,
      rules: points,
      captured: [23, 0],
      cells: [
        { cell: 4, owner: 0, count: 4 },
        { cell: 1, owner: 1, count: 1 },
      ],
    });
    play(s, 4);
    expect(s.winner).toBe(0);
    expect(s.winReason).toBe(WON_LAST);
  });

  it('random points matches end, mostly on points, and the winner holds the target', () => {
    let onPoints = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = createMatch(board('2211', '2111', '1110', '1100'), 3, seed, {
        ...points,
        spellInterval: 6,
      });
      playRandom(s, 3000);
      expect(s.winner).toBeGreaterThanOrEqual(0);
      if (s.winReason === WON_ON_POINTS) {
        onPoints++;
        expect(s.captured[s.winner]).toBeGreaterThanOrEqual(s.target);
      }
    }
    expect(onPoints).toBeGreaterThan(0);
  });
});
