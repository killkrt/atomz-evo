/**
 * The player's AIs (M6): kept in the `ais` store of the game's IndexedDB, each
 * as its profile file, the same text an export writes and the headless command
 * reads, beside a short summary for the AI lab's list.
 *
 * Like the rest of the storage, every access fails quietly: without storage the
 * game still runs and only forgets.
 */

import {
  defaultSettings,
  latestStep,
  matchesOf,
  newProfile,
  type Profile,
  type ProfileSettings,
  profileFromFile,
  profileToFile,
} from '../ai/profile.ts';
import { AIS_STORE, deleteValue, readAll, readValue, writeValue } from './storage.ts';

/** What the AI lab lists about an AI without reading its weights. */
export interface AiSummary {
  readonly id: string;
  readonly name: string;
  readonly matches: number;
  readonly seconds: number;
  /** Rating of the latest step, or null before the first checkpoint. */
  readonly rating: number | null;
  /** Steps kept, by place in the chain, with their ratings. */
  readonly steps: readonly { readonly number: number; readonly rating: number }[];
  readonly updatedAt: number;
}

interface StoredAi {
  readonly id: string;
  readonly summary: AiSummary;
  readonly file: string;
}

export function summarize(p: Profile, updatedAt: number): AiSummary {
  return {
    id: p.id,
    name: p.name,
    matches: matchesOf(p),
    seconds: p.seconds,
    rating: latestStep(p)?.rating ?? null,
    steps: p.steps.map((s) => ({ number: s.number, rating: s.rating })),
    updatedAt,
  };
}

/** A new id: the time and a random part, both in base 36. */
export function newAiId(): string {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return `ai-${Date.now().toString(36)}-${(r[0] as number).toString(36)}${(r[1] as number).toString(36)}`;
}

/** A new, untrained AI, saved. */
export async function createAi(
  name: string,
  settings: ProfileSettings = defaultSettings,
): Promise<Profile> {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] as number;
  const p = newProfile(newAiId(), name, seed, settings);
  await saveAi(p);
  return p;
}

export async function saveAi(p: Profile): Promise<void> {
  const stored: StoredAi = { id: p.id, summary: summarize(p, Date.now()), file: profileToFile(p) };
  await writeValue(AIS_STORE, p.id, stored);
}

export async function listAis(): Promise<AiSummary[]> {
  const all = (await readAll(AIS_STORE)) as StoredAi[];
  return all
    .filter((a) => a && typeof a === 'object' && a.summary)
    .map((a) => a.summary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** An AI's whole profile, or null when it is not here (or no longer reads). */
export async function loadAi(id: string): Promise<Profile | null> {
  const v = (await readValue(AIS_STORE, id)) as StoredAi | undefined;
  if (!v || typeof v.file !== 'string') return null;
  try {
    return profileFromFile(v.file);
  } catch {
    return null;
  }
}

/** The file of an AI, as an export writes it. */
export async function aiFile(id: string): Promise<string | null> {
  const v = (await readValue(AIS_STORE, id)) as StoredAi | undefined;
  return v && typeof v.file === 'string' ? v.file : null;
}

export async function renameAi(id: string, name: string): Promise<Profile | null> {
  const p = await loadAi(id);
  if (!p) return null;
  p.name = name;
  const q = profileFromFile(profileToFile(p));
  await saveAi(q);
  return q;
}

export function deleteAi(id: string): Promise<void> {
  return deleteValue(AIS_STORE, id);
}

/**
 * Reads an AI file. Throws with a short reason when it is not a valid AI.
 * `clash` is true when an AI with the same id is already here.
 */
export async function readAiFile(text: string): Promise<{ profile: Profile; clash: boolean }> {
  const profile = profileFromFile(text);
  const clash = (await readValue(AIS_STORE, profile.id)) !== undefined;
  return { profile, clash };
}

/**
 * Imports a profile read from a file: `replace` overwrites the AI with the same
 * id, `keep` keeps it and saves the new one beside it under a new id.
 */
export async function importAi(profile: Profile, how: 'replace' | 'keep'): Promise<Profile> {
  let p = profile;
  if (how === 'keep' && (await readValue(AIS_STORE, p.id)) !== undefined) {
    const copy = JSON.parse(profileToFile(p)) as { id: string };
    copy.id = newAiId();
    p = profileFromFile(JSON.stringify(copy));
  }
  await saveAi(p);
  return p;
}

/** File name for an export: the AI's name, kept to safe characters. */
export function exportName(p: { readonly name: string }): string {
  const base =
    p.name
      .replace(/[^A-Za-z0-9 _-]/g, '')
      .trim()
      .replace(/\s+/g, '-') || 'ai';
  return `${base}.atomz-ai.json`;
}

/** Asks the browser to keep the game's storage, so that AIs are not evicted. */
export async function askPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
