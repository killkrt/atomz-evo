import { describe, expect, it } from 'vitest';
import { FrameWatch, QUALITY } from './quality.ts';

describe('quality tiers', () => {
  it('each tier is lighter than the one above it', () => {
    const { high, medium, low } = QUALITY;
    for (const [a, b] of [
      [high, medium],
      [medium, low],
    ] as const) {
      expect(b.pixelRatio).toBeLessThan(a.pixelRatio);
      expect(b.shadowMapSize).toBeLessThan(a.shadowMapSize);
      expect(b.clouds).toBeLessThan(a.clouds);
      expect(b.islets).toBeLessThan(a.islets);
    }
  });

  it('steps down a tier when frames stay below 45 per second', () => {
    const watch = new FrameWatch();
    let next = null;
    for (let t = 0; t < 2100 && !next; t += 30) next = watch.sample(30, 'high', false);
    expect(next).toBe('medium');
  });

  it('keeps the tier at 60 frames per second, and ignores busy frames', () => {
    const watch = new FrameWatch();
    for (let t = 0; t < 5000; t += 16) expect(watch.sample(16, 'high', false)).toBeNull();
    for (let t = 0; t < 5000; t += 50) expect(watch.sample(50, 'high', true)).toBeNull();
  });

  it('never steps below the lowest tier', () => {
    const watch = new FrameWatch();
    for (let t = 0; t < 5000; t += 40) expect(watch.sample(40, 'low', false)).toBeNull();
  });
});
