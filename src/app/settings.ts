/**
 * Player settings: animation speed, reduced motion, volume and mute. Kept in
 * IndexedDB (development plan: persistence is local, through `idb`), so they
 * survive a reload. Reduced motion starts from the system preference until the
 * player sets it.
 */

import { type IDBPDatabase, openDB } from 'idb';
import { create } from 'zustand';

export type AnimationSpeed = 'slow' | 'normal' | 'fast';

/** Multiplier of the animation clock for each speed setting. */
export const SPEED_FACTOR: Readonly<Record<AnimationSpeed, number>> = {
  slow: 0.6,
  normal: 1,
  fast: 1.8,
};

export interface Settings {
  speed: AnimationSpeed;
  reducedMotion: boolean;
  /** 0 to 1. */
  volume: number;
  muted: boolean;
}

function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const defaultSettings = (): Settings => ({
  speed: 'normal',
  reducedMotion: systemReducedMotion(),
  volume: 0.7,
  muted: false,
});

export const useSettings = create<Settings>(() => defaultSettings());

const DB = 'a-tom';
const STORE = 'settings';
const KEY = 'player';

let db: Promise<IDBPDatabase> | null = null;

function open(): Promise<IDBPDatabase> {
  db ??= openDB(DB, 1, {
    upgrade(d) {
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
    },
  });
  return db;
}

function valid(v: unknown): Partial<Settings> {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if (o.speed === 'slow' || o.speed === 'normal' || o.speed === 'fast') out.speed = o.speed;
  if (typeof o.reducedMotion === 'boolean') out.reducedMotion = o.reducedMotion;
  if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) out.volume = o.volume;
  if (typeof o.muted === 'boolean') out.muted = o.muted;
  return out;
}

/** Loads the saved settings, if any, then saves every later change. */
export async function loadSettings(): Promise<void> {
  try {
    const saved = await (await open()).get(STORE, KEY);
    useSettings.setState(valid(saved));
  } catch {
    // Storage unavailable (private mode, blocked): the defaults stay.
  }
  useSettings.subscribe((s) => {
    void open()
      .then((d) => d.put(STORE, { ...s }, KEY))
      .catch(() => {});
  });
}
