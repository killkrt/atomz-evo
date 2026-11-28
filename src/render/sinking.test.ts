import { describe, expect, test } from 'vitest';
import { SINK_CYCLE, SINK_PHASES, sinkPose } from './sinking.ts';

describe('the Pulverize preview loop', () => {
  test('starts in place, falls out of the island, holds, and comes back', () => {
    const start = sinkPose(0, 1, false);
    expect(start.drop).toBe(0);
    expect(start.narrow).toBe(0);
    const fallen = sinkPose(SINK_PHASES.shudder + SINK_PHASES.fall + 0.1, 1, false);
    expect(fallen.drop).toBeGreaterThan(2);
    expect(fallen.narrow).toBe(1);
    const back = sinkPose(SINK_CYCLE - 1e-6, 1, false);
    expect(back.drop).toBeLessThan(0.01);
    expect(back.narrow).toBeLessThan(0.01);
  });

  test('only shakes before it breaks away', () => {
    const shakes = [0.1, 0.2, 0.3, 0.4, 0.5].map((t) => Math.abs(sinkPose(t, 1, false).shake));
    expect(Math.max(...shakes)).toBeGreaterThan(0.005);
    expect(sinkPose(SINK_PHASES.shudder + 0.2, 1, false).shake).toBe(0);
  });

  test('falls steadily: never back up while falling', () => {
    let last = -1;
    for (let t = SINK_PHASES.shudder; t < SINK_PHASES.shudder + SINK_PHASES.fall; t += 0.02) {
      const d = sinkPose(t, 1, false).drop;
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
    }
  });

  test('eases in and out with the preview, and stands still with reduced motion', () => {
    expect(sinkPose(1.6, 0, false)).toEqual({ drop: 0, narrow: 0, shake: 0 });
    const calm = sinkPose(0.3, 1, true);
    expect(calm).toEqual(sinkPose(1.7, 1, true));
    expect(calm.shake).toBe(0);
    expect(calm.drop).toBeGreaterThan(0.5);
  });
});
