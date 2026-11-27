import { describe, expect, it } from 'vitest';
import { nextCell } from './boardKeys.ts';

describe('keyboard moves over the board', () => {
  // A 3 × 3 grid on screen, 100 px apart; cell 4 in the middle, cell 7 gone.
  const points = Array.from({ length: 9 }, (_, c) =>
    c === 7 ? null : { x: (c % 3) * 100, y: Math.floor(c / 3) * 100 },
  );

  it('starts on the cell nearest the middle', () => {
    expect(nextCell(points, -1, 0, 0)).toBe(4);
  });

  it('moves to the nearest cell in the direction pressed', () => {
    expect(nextCell(points, 4, 1, 0)).toBe(5);
    expect(nextCell(points, 4, -1, 0)).toBe(3);
    expect(nextCell(points, 4, 0, -1)).toBe(1);
    // Straight down is gone: the move goes to a cell further off to the side.
    expect([6, 8]).toContain(nextCell(points, 4, 0, 1));
  });

  it('stays put at the edge', () => {
    expect(nextCell(points, 5, 1, 0)).toBe(5);
    expect(nextCell(points, 0, 0, -1)).toBe(0);
  });
});
