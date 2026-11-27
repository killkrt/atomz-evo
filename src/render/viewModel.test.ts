import { describe, expect, it } from 'vitest';
import { createMatch, defaultRules, type MatchEvent, type MatchRules } from '../engine/index.ts';
import { playRandom } from '../engine/test-helpers.ts';
import { boardFromMap, curatedIslands, testMaps } from '../maps/index.ts';
import { applyEvent, type BoardView, emptyView } from './viewModel.ts';

const variants: MatchRules[] = [
  { ...defaultRules, spellInterval: 0 },
  { ...defaultRules, spellInterval: 3, maxSpells: 4 },
  { ...defaultRules, threshold: 'at', spellInterval: 5, spellLifetime: 6 },
];

describe('board view from events', () => {
  it('matches the engine state exactly after every move, spells and Pulverize included', () => {
    for (const map of [...testMaps, ...curatedIslands]) {
      const board = boardFromMap(map);
      for (let seed = 0; seed < 24; seed++) {
        const rules = variants[seed % variants.length] as MatchRules;
        const s = createMatch(board, 2 + (seed % 3), seed, rules);
        const view: BoardView = emptyView(board.capacity);
        playRandom(
          s,
          1500,
          (_cell, events) => {
            for (const e of events as MatchEvent[]) applyEvent(view, e);
            expect(Array.from(view.owner)).toEqual(Array.from(s.owner));
            expect(Array.from(view.count)).toEqual(Array.from(s.count));
            expect(Array.from(view.capacity)).toEqual(Array.from(s.capacity));
            expect(Array.from(view.alive)).toEqual(Array.from(s.alive));
            expect(Array.from(view.spell)).toEqual(Array.from(s.spell));
          },
          true,
        );
      }
    }
  });
});
