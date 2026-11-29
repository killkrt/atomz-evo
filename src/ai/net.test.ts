import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyMove,
  cloneMatch,
  createBoard,
  createMatch,
  defaultRules,
  legalMoves,
  PULVERIZE,
} from '../engine/index.ts';
import { playRandom } from '../engine/test-helpers.ts';
import { Encoder, netShape } from './encode.ts';
import { adamStep, createAdam, defaultAdam, initParams, Net, paramCount } from './net.ts';

const boardArb = fc
  .record({
    width: fc.integer({ min: 2, max: 6 }),
    depth: fc.integer({ min: 1, max: 6 }),
    seed: fc.integer({ min: 0, max: 1e9 }),
  })
  .chain(({ width, depth }) =>
    fc
      .array(fc.option(fc.integer({ min: 0, max: 3 }), { freq: 5 }), {
        minLength: width * depth,
        maxLength: width * depth,
      })
      .filter((h) => h.filter((v) => v !== null).length >= 2)
      .map((heights) => createBoard({ width, depth, heights })),
  );

/** A position somewhere in a random match, with spells and some cells pulverized. */
function positionArb() {
  return fc
    .record({
      board: boardArb,
      seed: fc.integer({ min: 0, max: 1e9 }),
      moves: fc.integer({ min: 0, max: 30 }),
      players: fc.integer({ min: 2, max: 4 }),
      dead: fc.array(fc.nat(), { maxLength: 3 }),
    })
    .filter((r) => r.board.cellCount >= r.players)
    .map(({ board, seed, moves, players, dead }) => {
      const s = createMatch(board, players, seed, { ...defaultRules, spellInterval: 3 });
      playRandom(s, moves);
      for (const d of dead) {
        const c = d % board.cellCount;
        // Pulverize by hand: the cell is gone, and the encoding must ignore it.
        if (s.owner[c] === -1) s.alive[c] = 0;
      }
      return s;
    });
}

describe('network', () => {
  it('backpropagation matches numeric differences', () => {
    fc.assert(
      fc.property(positionArb(), fc.integer({ min: 0, max: 1e6 }), (s, wseed) => {
        const shape = netShape(5, 2, 4);
        const params = initParams(shape, wseed, new Float64Array(paramCount(shape)));
        // Biases off zero so that some units sit on either side of the kink.
        for (let i = 0; i < params.length; i++)
          params[i] = (params[i] as number) + 0.01 * Math.sin(i * 7.3);
        const net = new Net(shape, params);
        const enc = new Encoder();
        const input = enc.encode(s, s.current);
        net.forward(input);
        const grad = new Float64Array(params.length);
        net.backward(1, grad);
        const eps = 1e-6;
        let checked = 0;
        const mid = net.forward(input);
        for (let i = 0; i < params.length; i += 3) {
          const keep = params[i] as number;
          params[i] = keep + eps;
          const up = net.forward(input);
          params[i] = keep - eps;
          const down = net.forward(input);
          params[i] = keep;
          // A weight that puts a unit on a ReLU kink within ±eps has no derivative.
          // The kink is detected at the tolerance of the comparison below: a
          // smaller jump of slope passes it anyway, a larger one would fail it.
          if (Math.abs((up - mid) / eps - (mid - down) / eps) > 5e-5) continue;
          expect(grad[i]).toBeCloseTo((up - down) / (2 * eps), 4);
          checked++;
        }
        expect(checked).toBeGreaterThan(params.length / 4);
      }),
      { numRuns: 60 },
    );
  });

  it('a cell without links and a pulverized cell are handled', () => {
    // One cell on its own (no neighbours), one at the bottom of a pit, and a removed cell.
    const board = createBoard({ width: 5, depth: 1, heights: [0, null, 2, 1, 0] });
    const s = createMatch(board, 2, 1, defaultRules);
    s.owner[0] = 0;
    s.count[0] = 2;
    s.pawns[0] = 2;
    s.alive[3] = 0;
    const shape = netShape(4, 3, 4);
    const net = new Net(shape, initParams(shape, 5, new Float64Array(paramCount(shape))));
    const v = net.forward(new Encoder().encode(s, 0));
    expect(Number.isFinite(v)).toBe(true);
    const grad = new Float64Array(paramCount(shape));
    net.backward(1, grad);
    for (const g of grad) expect(Number.isFinite(g)).toBe(true);
    expect(PULVERIZE).toBe(2);
  });

  it('Adam lowers a simple loss', () => {
    const board = createBoard({ width: 3, depth: 3, heights: [0, 0, 0, 0, 1, 0, 0, 0, 0] });
    const s = createMatch(board, 2, 1, defaultRules);
    playRandom(s, 5);
    const shape = netShape(6, 2, 6);
    const net = new Net(shape, initParams(shape, 3));
    const input = new Encoder().encode(s, 0);
    const adam = createAdam(paramCount(shape));
    const target = 2.5;
    const loss = () => (net.forward(input) - target) ** 2;
    const before = loss();
    for (let i = 0; i < 200; i++) {
      const grad = new Float64Array(paramCount(shape));
      const out = net.forward(input);
      net.backward(2 * (out - target), grad);
      adamStep(net.params, grad, adam, { ...defaultAdam, rate: 0.01 });
    }
    expect(loss()).toBeLessThan(before * 0.01);
  });
});

describe('incremental evaluation', () => {
  it('gives exactly the full evaluation of every choice', () => {
    fc.assert(
      fc.property(positionArb(), fc.integer({ min: 0, max: 1e6 }), (s, wseed) => {
        if (s.winner >= 0) return;
        const shape = netShape(6, 3, 5);
        const net = new Net(shape, initParams(shape, wseed));
        const full = new Net(shape, net.params);
        const enc = new Encoder();
        const buf = new Int32Array(s.board.cellCount);
        const k = legalMoves(s, buf);
        let ref = false;
        for (let i = 0; i < k; i++) {
          const c = cloneMatch(s);
          applyMove(c, buf[i] as number, null);
          if (c.winner >= 0) continue;
          const input = enc.encode(c, s.current);
          const want = full.forward(input);
          const got = ref ? net.forwardDelta(input) : net.setReference(input);
          ref = true;
          expect(Object.is(got, want)).toBe(true);
        }
      }),
      { numRuns: 150 },
    );
  });
});
