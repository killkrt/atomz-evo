import { describe, expect, it } from 'vitest';
import { regularIsland } from '../maps/index.ts';
import {
  Coordinator,
  type Job,
  type JobContext,
  type JobResult,
  JobRunner,
  LocalPool,
  type Pool,
} from './coordinator.ts';
import { boardOf, curriculumMatch } from './curriculum.ts';
import { netShape } from './encode.ts';
import { type EvalTask, evalMatch } from './evaluate.ts';
import {
  defaultSettings,
  newProfile,
  type Profile,
  type ProfileSettings,
  profileFromFile,
  profileToFile,
} from './profile.ts';

/** A tiny training on small two-player islands: seconds, not minutes. */
const tiny: ProfileSettings = {
  ...defaultSettings,
  shape: netShape(6, 1, 6),
  roundSize: 6,
  mix: {
    ...defaultSettings.mix,
    small: 1,
    curated: 0,
    random: 0,
    smallMax: 5,
    players: [1, 0, 0, 0, 0],
    points: 0,
  },
  checkpoints: { first: 1_000_000, every: 1_000_000 },
};
const size = { bots: 2, step: 2 };

/** Runs a batch on three runners, handing jobs out in a scrambled order. */
class ScrambledPool implements Pool {
  readonly size = 3;
  private readonly runners = [new JobRunner(), new JobRunner(), new JobRunner()];
  async run(ctx: JobContext, jobs: readonly Job[]): Promise<JobResult[]> {
    const out: JobResult[] = new Array(jobs.length);
    const order = jobs.map((_, i) => i).sort((a, b) => ((a * 7919) % 13) - ((b * 7919) % 13));
    order.forEach((i, k) => {
      out[i] = (this.runners[k % 3] as JobRunner).run(jobs[i] as Job, ctx);
    });
    return out;
  }
}

async function trainFor(p: Profile, pool: Pool, rounds: number): Promise<void> {
  const c = new Coordinator(p, pool, () => 0, size);
  while (p.round < rounds) await c.step();
}

describe('training', () => {
  it('gives the same weights bit for bit from the same seed, on any number of threads', async () => {
    const a = newProfile('a', 'A', 7, tiny);
    const b = newProfile('b', 'B', 7, tiny);
    await trainFor(a, new LocalPool(), 5);
    await trainFor(b, new ScrambledPool(), 5);
    expect(Array.from(b.params)).toEqual(Array.from(a.params));
    expect(Array.from(b.adam.m)).toEqual(Array.from(a.adam.m));
  });

  it('continued from its file, ends with the same weights as one run', async () => {
    const one = newProfile('a', 'A', 11, tiny);
    await trainFor(one, new LocalPool(), 6);
    const part = newProfile('a', 'A', 11, tiny);
    await trainFor(part, new LocalPool(), 3);
    const resumed = profileFromFile(profileToFile(part));
    await trainFor(resumed, new LocalPool(), 6);
    expect(Array.from(resumed.params)).toEqual(Array.from(one.params));
  });

  it('records a checkpoint and the untrained start as step 0', async () => {
    const p = newProfile('a', 'A', 3, tiny);
    const c = new Coordinator(p, new LocalPool(), () => 0, size);
    const r = await c.step();
    expect(r.kind).toBe('checkpoint');
    expect(p.history).toHaveLength(1);
    expect(p.steps.map((s) => s.number)).toEqual([0]);
  });

  it('measures more often with a smaller spacing, and never less often than the plan', () => {
    const settings = { ...tiny, checkpoints: { first: 4, every: 16 } };
    const p = newProfile('a', 'A', 5, settings);
    p.history.push({
      matches: 16,
      seconds: 0,
      vsRandom: 0,
      vsGreedy: 0,
      vsStep: -1,
      rating: 0,
      step: -1,
    });
    p.round = 4; // 24 matches: past 16 + 8, short of 16 + 16
    expect(new Coordinator(p, new LocalPool(), () => 0, size).checkpointDue()).toBe(false);
    expect(new Coordinator(p, new LocalPool(), () => 0, size, 8).checkpointDue()).toBe(true);
    expect(new Coordinator(p, new LocalPool(), () => 0, size, 64).checkpointDue()).toBe(false);
  });

  it('learns: after seconds of self-play it beats its untrained start', async () => {
    const settings: ProfileSettings = { ...tiny, roundSize: 8 };
    const p = newProfile('a', 'A', 5, settings);
    const start = p.params.slice();
    await trainFor(p, new LocalPool(), 60);
    // Two-player matches on a small island it has not trained on, both seats.
    const map = regularIsland({
      shape: 'oval',
      width: 6,
      depth: 6,
      thickness: 2,
      relief: 'pyramid',
      levels: 2,
    });
    let wins = 0;
    const games = 40;
    for (let k = 0; k < games; k++) {
      const task: EvalTask = { mapId: map.id, seed: 1000 + k, seat: k % 2, opponent: 'step' };
      wins += evalMatch(task, settings.shape, p.params, start).won;
    }
    expect(wins / games).toBeGreaterThanOrEqual(0.7);
  });

  it('draws its matches from the curriculum by seed and number', () => {
    const a = curriculumMatch(5, 17);
    expect(curriculumMatch(5, 17)).toEqual(a);
    expect(boardOf(a.mapId).cellCount).toBeGreaterThanOrEqual(a.players);
    const kinds = new Set<string>();
    for (let i = 0; i < 400; i++) kinds.add(curriculumMatch(5, i).mapId.split('-')[0] as string);
    expect(kinds.has('regular')).toBe(true);
    expect(kinds.has('random')).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });
});
