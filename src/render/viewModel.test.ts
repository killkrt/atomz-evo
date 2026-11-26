import { describe, expect, it } from 'vitest';
import { createMatch, type MatchEvent } from '../engine/index.ts';
import { playRandom } from '../engine/test-helpers.ts';
import { boardFromMap, testMaps } from '../maps/index.ts';
import { applyEvent, emptyView } from './viewModel.ts';

describe('board view from events', () => {
  it('matches the engine state exactly after every move', () => {
    for (const map of testMaps) {
      const board = boardFromMap(map);
      for (let seed = 0; seed < 40; seed++) {
        const s = createMatch(board, 2 + (seed % 5), seed);
        const view = emptyView(board.cellCount);
        playRandom(
          s,
          3000,
          (_cell, events) => {
            for (const e of events as MatchEvent[]) applyEvent(view, e);
            expect(Array.from(view.owner)).toEqual(Array.from(s.owner));
            expect(Array.from(view.count)).toEqual(Array.from(s.count));
          },
          true,
        );
      }
    }
  });
});
