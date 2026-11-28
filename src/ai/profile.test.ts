import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { netShape } from './encode.ts';
import {
  addStep,
  defaultSettings,
  fromBase64,
  keepSteps,
  newProfile,
  nextCheckpoint,
  type Profile,
  pickLevels,
  profileFromFile,
  profileToFile,
  type Step,
  toBase64,
} from './profile.ts';

const small = { ...defaultSettings, shape: netShape(4, 1, 3) };

function step(number: number, vsRandom = 1, size = 1): Step {
  return {
    number,
    matches: number * 100,
    seconds: number,
    rating: number * 10,
    vsRandom,
    vsGreedy: 0.5,
    params: new Float32Array(size).fill(number),
  };
}

describe('base64', () => {
  it('round-trips any bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
        expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
      }),
    );
  });
});

describe('profile file', () => {
  function randomProfile(seed: number): Profile {
    const p = newProfile(`id-${seed}`, `AI ${seed}`, seed, small);
    for (let i = 0; i < p.params.length; i++) p.params[i] = Math.sin(seed + i);
    p.adam.t = seed % 50;
    for (let i = 0; i < p.adam.m.length; i++) {
      p.adam.m[i] = Math.cos(i * seed) * 1e-3;
      p.adam.v[i] = (Math.sin(i + seed) + 1) * 1e-6;
    }
    p.round = seed % 1000;
    p.seconds = seed / 7;
    p.history = [
      { matches: 0, seconds: 0, vsRandom: 0.5, vsGreedy: 0, vsStep: -1, rating: 10, step: 0 },
      { matches: 256, seconds: 3.5, vsRandom: 1, vsGreedy: 0.3, vsStep: 0.9, rating: 500, step: 1 },
    ];
    addStep(p, { ...step(0, 0.8, p.params.length) });
    addStep(p, { ...step(1, 1, p.params.length) });
    return p;
  }

  it('round-trips every field', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e6 }), (seed) => {
        const p = randomProfile(seed);
        const text = profileToFile(p);
        const q = profileFromFile(text);
        expect(profileToFile(q)).toBe(text);
        expect(Array.from(q.params)).toEqual(Array.from(p.params));
        expect(Array.from(q.adam.v)).toEqual(Array.from(p.adam.v));
        expect(q.steps.map((s) => s.number)).toEqual([0, 1]);
      }),
      { numRuns: 30 },
    );
  });

  it('refuses broken and hostile files', () => {
    const good = JSON.parse(profileToFile(randomProfile(3)));
    const bad = (patch: (o: Record<string, unknown>) => void) => {
      const o = structuredClone(good);
      patch(o);
      return () => profileFromFile(JSON.stringify(o));
    };
    expect(() => profileFromFile('not json')).toThrow();
    expect(() => profileFromFile('x'.repeat(40_000_001))).toThrow();
    expect(bad((o) => (o.format = 2))).toThrow(/format/);
    expect(bad((o) => (o.kind = 'something'))).toThrow();
    expect(bad((o) => (o.params = `${o.params}AAAA`))).toThrow();
    expect(bad((o) => (o.params = (o.params as string).slice(4)))).toThrow();
    expect(bad((o) => (o.params = '!!!!'))).toThrow();
    expect(bad((o) => (o.round = -1))).toThrow();
    expect(bad((o) => (o.round = 1.5))).toThrow();
    expect(bad((o) => (o.seconds = 'a'))).toThrow();
    expect(bad((o) => (o.id = '../../etc'))).toThrow();
    expect(
      bad((o) => ((o.settings as { shape: { hidden: number } }).shape.hidden = 1000)),
    ).toThrow();
    expect(
      bad((o) => ((o.settings as { shape: { features: number } }).shape.features = 3)),
    ).toThrow();
    expect(bad((o) => ((o.history as unknown[])[0] = { matches: Number.NaN }))).toThrow();
    expect(
      bad(
        (o) =>
          ((o.steps as { number: number }[])[1] = {
            ...(o.steps as object[])[0],
            number: 0,
          } as never),
      ),
    ).toThrow();
    // A weight that is not a finite number.
    const nan = new Float32Array(randomProfile(3).params.length).fill(Number.NaN);
    expect(bad((o) => (o.params = toBase64(new Uint8Array(nan.buffer))))).toThrow(/bad number/);
    // A control character in the name is removed, not kept.
    expect(profileFromFile(JSON.stringify({ ...good, name: 'A\u0007B' })).name).toBe('AB');
  });
});

describe('steps of strength', () => {
  it('keeps five: the lowest, the latest and three spread between', () => {
    let steps: Step[] = [];
    let lowest = -1;
    for (let n = 0; n <= 40; n++) {
      // The untrained start and the first two do not yet beat random three times in four.
      const s = step(n, n < 3 ? 0.5 : 0.9);
      if (lowest < 0 && s.vsRandom >= 0.75) lowest = n;
      steps = keepSteps([...steps, s], lowest, false);
      expect(steps.length).toBeLessThanOrEqual(5);
      expect(steps[steps.length - 1]?.number).toBe(n);
      expect(steps[0]?.number).toBe(Math.max(0, lowest));
    }
    const nums = steps.map((s) => s.number);
    expect(nums[0]).toBe(3);
    expect(nums[4]).toBe(40);
    // Gaps stay within a factor of each other: an even spread, not the last five.
    const gaps = nums.slice(1).map((v, i) => v - (nums[i] as number));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(3 * Math.min(...gaps));
  });

  it('keeps every step on request', () => {
    const all = keepSteps(
      [0, 1, 2, 3, 4, 5, 6, 7].map((n) => step(n)),
      0,
      true,
    );
    expect(all).toHaveLength(8);
  });

  it('picks the built-in levels exactly evenly from a whole chain', () => {
    const chain = Array.from({ length: 41 }, (_, n) => step(n));
    expect(pickLevels(chain, 0).map((s) => s.number)).toEqual([0, 10, 20, 30, 40]);
    expect(pickLevels(chain, 8).map((s) => s.number)).toEqual([8, 16, 24, 32, 40]);
  });

  it('places checkpoints at fixed match counts', () => {
    const plan = { first: 256, every: 2048 };
    const seen: number[] = [];
    let m = 0;
    for (let i = 0; i < 8; i++) {
      m = nextCheckpoint(plan, m);
      seen.push(m);
    }
    expect(seen).toEqual([256, 512, 1024, 2048, 4096, 6144, 8192, 10240]);
  });
});
