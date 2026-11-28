/**
 * Local storage of the game (development plan: persistence is local, IndexedDB
 * through `idb`): the player's settings and the autosave of the match in progress.
 * Every access fails quietly: without storage (private mode, blocked) the game
 * still runs, it only forgets.
 */

import { type IDBPDatabase, openDB } from 'idb';

// The game was first called A-Tom: the database keeps that name, so saves and settings survive.
const DB = 'a-tom';
const VERSION = 3;
export const SETTINGS_STORE = 'settings';
export const SAVES_STORE = 'saves';
/** The player's AIs (version 3, M6). */
export const AIS_STORE = 'ais';

let db: Promise<IDBPDatabase> | null = null;

function open(): Promise<IDBPDatabase> {
  db ??= openDB(DB, VERSION, {
    upgrade(d) {
      if (!d.objectStoreNames.contains(SETTINGS_STORE)) d.createObjectStore(SETTINGS_STORE);
      if (!d.objectStoreNames.contains(SAVES_STORE)) d.createObjectStore(SAVES_STORE);
      if (!d.objectStoreNames.contains(AIS_STORE)) d.createObjectStore(AIS_STORE);
    },
  });
  return db;
}

export async function readValue(store: string, key: string): Promise<unknown> {
  try {
    return await (await open()).get(store, key);
  } catch {
    return undefined;
  }
}

export async function readAll(store: string): Promise<unknown[]> {
  try {
    return await (await open()).getAll(store);
  } catch {
    return [];
  }
}

export async function writeValue(store: string, key: string, value: unknown): Promise<void> {
  try {
    await (await open()).put(store, value, key);
  } catch {
    // Storage unavailable or full: nothing is kept.
  }
}

export async function deleteValue(store: string, key: string): Promise<void> {
  try {
    await (await open()).delete(store, key);
  } catch {
    // Nothing to delete.
  }
}
