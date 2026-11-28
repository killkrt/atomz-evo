import { describe, expect, it } from 'vitest';
import { initParams } from '../ai/net.ts';
import { defaultSettings } from '../ai/profile.ts';
import { readWeights, saveWeights } from './aiSeats.ts';
import { parseSave } from './autosave.ts';
import { aiSeat, isSeatKind, parseAiSeat } from './store.ts';

describe('seats', () => {
  it('name a built-in level or an AI and its step', () => {
    expect(isSeatKind('level3')).toBe(true);
    expect(isSeatKind('level6')).toBe(false);
    expect(parseAiSeat(aiSeat('ai-abc_1', 7))).toEqual({ id: 'ai-abc_1', step: 7 });
    expect(parseAiSeat('ai:../x@1')).toBeNull();
    expect(isSeatKind('ai:x@')).toBe(false);
    expect(isSeatKind('robot')).toBe(false);
  });

  it('keep their weights in the autosave, and old saves still read', () => {
    const shape = defaultSettings.shape;
    const w = {
      name: 'Fern',
      step: 4,
      rating: 1200,
      shape,
      params: initParams(shape, 3) as Float32Array,
    };
    const back = readWeights(JSON.parse(JSON.stringify(saveWeights(w))));
    expect(back?.name).toBe('Fern');
    expect(Array.from(back?.params ?? [])).toEqual(Array.from(w.params));
    expect(readWeights({ ...saveWeights(w), params: 'AAAA' })).toBeNull();
    const setup = {
      mapId: 'citadel',
      islandSeed: 1,
      seats: ['human', 'level2'],
      timer: 0,
      spells: 'normal',
      mode: 'classic',
    };
    const base = { setup, seed: 1, moves: [3, 4], islandName: 'Citadel', turn: 2, savedAt: 1 };
    expect(parseSave({ ...base, version: 2, ais: [null, saveWeights(w)] })).not.toBeNull();
    expect(
      parseSave({ ...base, version: 1, setup: { ...setup, seats: ['human', 'greedy'] } }),
    ).not.toBeNull();
    expect(parseSave({ ...base, version: 2, ais: [null] })).toBeNull();
    expect(parseSave({ ...base, version: 3 })).toBeNull();
  });
});
