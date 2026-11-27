/**
 * Player settings: animation speed, reduced motion, the volumes of the music
 * and of the sound effects, and mute (of both). Kept in
 * IndexedDB (development plan: persistence is local, through `idb`), so they
 * survive a reload. Reduced motion starts from the system preference until the
 * player sets it.
 */

import { create } from 'zustand';
import type { QualityTier } from '../render/renderer.ts';
import { readValue, SETTINGS_STORE, writeValue } from './storage.ts';

export type AnimationSpeed = 'slow' | 'normal' | 'fast';

/** Multiplier of the animation clock for each speed setting. */
export const SPEED_FACTOR: Readonly<Record<AnimationSpeed, number>> = {
  slow: 0.6,
  normal: 1,
  fast: 1.8,
};

/** `auto` lets the renderer pick the tier from the device and step down when frames are slow. */
export type QualitySetting = 'auto' | QualityTier;
export const QUALITY_SETTINGS: readonly QualitySetting[] = ['auto', 'high', 'medium', 'low'];

export interface Settings {
  speed: AnimationSpeed;
  quality: QualitySetting;
  reducedMotion: boolean;
  /** Volume of the sound effects, 0 to 1. */
  volume: number;
  /** Volume of the music, 0 to 1. */
  musicVolume: number;
  /** Silences the music and the sound effects. */
  muted: boolean;
}

function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const defaultSettings = (): Settings => ({
  speed: 'normal',
  quality: 'auto',
  reducedMotion: systemReducedMotion(),
  volume: 0.7,
  musicVolume: 0.5,
  muted: false,
});

export const useSettings = create<Settings>(() => defaultSettings());

const KEY = 'player';

function valid(v: unknown): Partial<Settings> {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if (o.speed === 'slow' || o.speed === 'normal' || o.speed === 'fast') out.speed = o.speed;
  if (QUALITY_SETTINGS.includes(o.quality as QualitySetting))
    out.quality = o.quality as QualitySetting;
  if (typeof o.reducedMotion === 'boolean') out.reducedMotion = o.reducedMotion;
  if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) out.volume = o.volume;
  if (typeof o.musicVolume === 'number' && o.musicVolume >= 0 && o.musicVolume <= 1)
    out.musicVolume = o.musicVolume;
  if (typeof o.muted === 'boolean') out.muted = o.muted;
  return out;
}

/** Loads the saved settings, if any, then saves every later change. */
export async function loadSettings(): Promise<void> {
  useSettings.setState(valid(await readValue(SETTINGS_STORE, KEY)));
  useSettings.subscribe((s) => void writeValue(SETTINGS_STORE, KEY, { ...s }));
}
