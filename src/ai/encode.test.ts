import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { botSeed, createBot } from '../bots/index.ts';
import {
  applyMove,
  type Board,
  cloneMatch,
  createBoard,
  createMatch,
  gameRules,
  legalMoves,
  type MatchState,
  NO_SPELL,
} from '../engine/index.ts';
import { playRandom } from '../engine/test-helpers.ts';
import {
  curatedIslands,
  generateIsland,
  loadIsland,
  REGULAR_RELIEFS,
  REGULAR_SHAPES,
  regularIsland,
} from '../maps/index.ts';
import { Encoder, netShape } from './encode.ts';
import { initParams, Net, paramCount } from './net.ts';
import { AiPlayer } from './player.ts';

const shape = netShape(8, 2, 8);

function rated(net: Net, s: MatchState, player: number): number {
  return net.forward(new Encoder().encode(s, player));
}

function freshNet(seed: number): Net {
  const p = initParams(shape, seed, new Float64Array(paramCount(shape)));
  // Off-zero biases, so that every input has some effect.
  for (let i = 0; i < p.length; i++) p[i] = (p[i] as number) + 0.05 * Math.cos(i);
  return new Net(shape, p);
}

const heightsArb = fc
  .record({ width: fc.integer({ min: 2, max: 6 }), depth: fc.integer({ min: 2, max: 6 }) })
  .chain(({ width, depth }) =>
    fc
      .array(fc.option(fc.integer({ min: 0, max: 3 }), { freq: 6 }), {
        minLength: width * depth,
        maxLength: width * depth,
      })
      .filter((h) => h.filter((v) => v !== null).length >= 4)
      .map((heights) => ({ width, depth, heights })),
  );

/** A position some way into a random match, with spells. */
function positionOn(board: Board, players: number, seed: number, moves: number): MatchState {
  const s = createMatch(board, players, seed, gameRules(players, { spellInterval: 3 }));
  playRandom(s, moves);
  return s;
}

describe('encoding', () => {
  it('is unchanged when players are relabelled', () => {
    fc.assert(
      fc.property(
        heightsArb,
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 2, max: 4 }),
        fc.integer({ min: 0, max: 1e6 }),
        (layout, seed, moves, players, wseed) => {
          const board = createBoard(layout);
          if (board.cellCount < players) return;
          const s = positionOn(board, players, seed, moves);
          // A rotation of the player numbers.
          const perm = (q: number) => (q < 0 ? q : (q + 1) % players);
          const t = cloneMatch(s);
          for (let c = 0; c < board.cellCount; c++) t.owner[c] = perm(s.owner[c] as number);
          for (let q = 0; q < players; q++) {
            const r = perm(q);
            t.pawns[r] = s.pawns[q] as number;
            t.played[r] = s.played[q] as number;
            t.eliminated[r] = s.eliminated[q] as number;
            t.captured[r] = s.captured[q] as number;
          }
          t.current = perm(s.current);
          t.winner = perm(s.winner);
          const net = freshNet(wseed);
          for (let q = 0; q < players; q++)
            expect(rated(net, t, perm(q))).toBeCloseTo(rated(net, s, q), 9);
        },
      ),
      { numRuns: 80 },
    );
  });

  it('is unchanged when the island is mirrored or turned', () => {
    fc.assert(
      fc.property(
        heightsArb,
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 1e6 }),
        fc.constantFrom('mirror', 'turn'),
        (layout, seed, moves, wseed, how) => {
          const { width, depth, heights } = layout;
          const board = createBoard(layout);
          const s = positionOn(board, 2, seed, moves);
          // The transformed layout and where each grid position goes.
          const W2 = how === 'turn' ? depth : width;
          const D2 = how === 'turn' ? width : depth;
          const at = (x: number, z: number) =>
            how === 'mirror' ? z * W2 + (width - 1 - x) : x * W2 + (depth - 1 - z);
          const h2 = new Array<number | null>(W2 * D2).fill(null);
          for (let z = 0; z < depth; z++)
            for (let x = 0; x < width; x++) h2[at(x, z)] = heights[z * width + x] ?? null;
          const board2 = createBoard({ width: W2, depth: D2, heights: h2 });
          const t = createMatch(board2, 2, seed, s.rules);
          const map = new Int32Array(board.cellCount);
          for (let c = 0; c < board.cellCount; c++)
            map[c] = board2.gridIndex[at(board.x[c] as number, board.z[c] as number)] as number;
          for (let c = 0; c < board.cellCount; c++) {
            const d = map[c] as number;
            t.owner[d] = s.owner[c] as number;
            t.count[d] = s.count[c] as number;
            t.alive[d] = s.alive[c] as number;
            t.capacity[d] = s.capacity[c] as number;
            t.limit[d] = s.limit[c] as number;
            t.spell[d] = s.spell[c] as number;
            t.spellTurn[d] = s.spellTurn[c] as number;
          }
          t.pawns.set(s.pawns);
          t.played.set(s.played);
          t.eliminated.set(s.eliminated);
          t.captured.set(s.captured);
          t.current = s.current;
          t.turn = s.turn;
          t.winner = s.winner;
          t.pending = s.pending;
          const net = freshNet(wseed);
          for (let q = 0; q < 2; q++) expect(rated(net, t, q)).toBeCloseTo(rated(net, s, q), 9);
        },
      ),
      { numRuns: 80 },
    );
  });

  it('does not see the spell that appears at the end of the simulated turn', () => {
    const board = loadIsland(curatedIslands[0] as (typeof curatedIslands)[number]).board;
    const buf = new Int32Array(board.cellCount);
    let checked = 0;
    for (let seed = 0; seed < 300 && checked < 20; seed++) {
      const s = createMatch(board, 2, seed, gameRules(2, { spellInterval: 2 }));
      playRandom(s, 6);
      if (s.winner >= 0) continue;
      const k = legalMoves(s, buf);
      for (let i = 0; i < k; i++) {
        const after = cloneMatch(s);
        applyMove(after, buf[i] as number, null);
        if (after.spellsOnMap <= s.spellsOnMap || after.pending !== NO_SPELL) continue;
        // The same position without the new spell.
        const without = cloneMatch(after);
        for (let c = 0; c < board.cellCount; c++)
          if (without.spell[c] !== NO_SPELL && without.spellTurn[c] === without.turn) {
            without.spell[c] = NO_SPELL;
            without.spellsOnMap--;
          }
        const a = new Encoder().encode(after, s.current);
        const b = new Encoder().encode(without, s.current);
        expect(Array.from(a.x)).toEqual(Array.from(b.x));
        expect(Array.from(a.g)).toEqual(Array.from(b.g));
        checked++;
        break;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('gives a pulverized cell no influence', () => {
    fc.assert(
      fc.property(
        heightsArb,
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 30 }),
        fc.nat(),
        fc.integer({ min: 0, max: 1e6 }),
        (layout, seed, moves, pick, wseed) => {
          const board = createBoard(layout);
          const s = positionOn(board, 2, seed, moves);
          const c = pick % board.cellCount;
          if (s.owner[c] !== -1) return;
          s.alive[c] = 0;
          const t = cloneMatch(s);
          // Whatever is left in the arrays of a cell that is gone is ignored.
          t.count[c] = 7;
          t.spell[c] = 2;
          t.capacity[c] = 3;
          const net = freshNet(wseed);
          expect(rated(net, t, 0)).toBe(rated(net, s, 0));
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('the untrained AI', () => {
  it('plays whole legal matches on curated, random and regular islands, 2 to 6 players, both modes', () => {
    const params = initParams(shape, 9);
    const maps = [
      ...curatedIslands,
      generateIsland(4, 3),
      generateIsland(11, 6),
      regularIsland({
        shape: REGULAR_SHAPES[4],
        width: 8,
        depth: 8,
        thickness: 2,
        relief: REGULAR_RELIEFS[1],
        levels: 3,
      }),
      regularIsland({
        shape: 'cross',
        width: 7,
        depth: 9,
        thickness: 3,
        relief: 'basin',
        levels: 2,
      }),
    ];
    let k = 0;
    for (const map of maps) {
      const board = loadIsland(map).board;
      const players = map.minPlayers + (k % (map.maxPlayers - map.minPlayers + 1));
      const mode = k % 2 === 0 ? 'classic' : 'points';
      const s = createMatch(board, players, k, gameRules(players, { mode }));
      const seats = Array.from({ length: players }, (_, seat) =>
        seat === 1 ? createBot('greedy', botSeed(k, seat)) : new AiPlayer(shape, params, k),
      );
      while (s.winner < 0 && s.turn < 400)
        applyMove(s, (seats[s.current] as AiPlayer).choose(s), null);
      expect(s.turn).toBeGreaterThan(players);
      k++;
    }
  });
});
