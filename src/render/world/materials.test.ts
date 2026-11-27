import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_LINE, shadowTint } from './materials.ts';

describe('world materials', () => {
  it('find the sun shadow line they rewrite in three.js', () => {
    // If three.js changes the chunk, cast shadows would silently lose their tint.
    expect(THREE.ShaderChunk.lights_fragment_begin).toContain(SHADOW_LINE);
  });

  it('tint shadows cooler and darker as the palette asks', () => {
    expect(shadowTint(0).getHex()).toBe(0xffffff);
    const t = shadowTint(0.42);
    expect(t.b).toBeGreaterThan(t.r);
    expect(t.r).toBeLessThan(1);
  });
});
