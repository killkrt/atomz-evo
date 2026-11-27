/**
 * Quality tiers. The renderer starts on a tier picked from the device (tablets
 * start on medium) and steps down on its own if frames come too slowly, unless
 * a tier was asked for explicitly (`?quality=` in the address, or the debug
 * interface).
 */

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualitySettings {
  /** Highest device pixel ratio rendered. */
  readonly pixelRatio: number;
  readonly shadowMapSize: number;
  /** Softness of shadow edges. */
  readonly shadowRadius: number;
  /** Cloud puffs drifting under the island. */
  readonly clouds: number;
  readonly islets: number;
  readonly birds: number;
  /** The glow around the orbs (an HDR pass); off on the low tier. */
  readonly bloom: { readonly enabled: boolean; readonly strength: number; readonly radius: number };
}

export const QUALITY: Readonly<Record<QualityTier, QualitySettings>> = {
  high: {
    pixelRatio: 2,
    shadowMapSize: 2048,
    shadowRadius: 6,
    clouds: 22,
    islets: 6,
    birds: 7,
    bloom: { enabled: true, strength: 0.55, radius: 0.18 },
  },
  medium: {
    pixelRatio: 1.5,
    shadowMapSize: 1024,
    shadowRadius: 5,
    clouds: 14,
    islets: 4,
    birds: 5,
    bloom: { enabled: true, strength: 0.55, radius: 0.15 },
  },
  low: {
    pixelRatio: 1,
    shadowMapSize: 512,
    shadowRadius: 3,
    clouds: 7,
    islets: 2,
    birds: 3,
    bloom: { enabled: false, strength: 0, radius: 0 },
  },
};

const ORDER: readonly QualityTier[] = ['high', 'medium', 'low'];

export function isQualityTier(v: unknown): v is QualityTier {
  return v === 'high' || v === 'medium' || v === 'low';
}

/** The tier a device starts on. */
export function deviceTier(): QualityTier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4;
  const memory = nav.deviceMemory ?? 8;
  if (cores <= 2 || memory <= 2) return 'low';
  const touchOnly =
    typeof matchMedia === 'function' &&
    matchMedia('(pointer: coarse)').matches &&
    !matchMedia('(any-pointer: fine)').matches;
  if (touchOnly || cores <= 4 || memory <= 4) return 'medium';
  return 'high';
}

/** The tier asked for in the address (`?quality=low`), if any. */
export function requestedTier(): QualityTier | null {
  const q = new URLSearchParams(location.search).get('quality');
  return isQualityTier(q) ? q : null;
}

/**
 * Watches frame times and says when to step down a tier: when the median frame
 * of the last two seconds is slower than 45 frames per second.
 */
export class FrameWatch {
  private samples: number[] = [];
  private elapsed = 0;

  /** Feeds one frame; returns the tier to switch to, or null. */
  sample(dt: number, tier: QualityTier, busy: boolean): QualityTier | null {
    // Frames spent animating a long chain or right after a rebuild say little.
    if (busy || dt > 250) return null;
    this.samples.push(dt);
    this.elapsed += dt;
    if (this.elapsed < 2000) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1] ?? 0;
    this.samples = [];
    this.elapsed = 0;
    if (median <= 1000 / 45) return null;
    const next = ORDER[ORDER.indexOf(tier) + 1];
    return next ?? null;
  }

  reset(): void {
    this.samples = [];
    this.elapsed = 0;
  }
}
