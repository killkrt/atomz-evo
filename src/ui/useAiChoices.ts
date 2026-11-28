import { useEffect, useState } from 'react';
import { loadBuiltin } from '../app/aiSeats.ts';
import { type AiSummary, listAis } from '../app/ais.ts';

/** What the seats of the match setup can choose among: the built-in levels and the player's AIs. */
export interface AiChoices {
  /** Rating of each built-in level, 1 to 5 (empty until read). */
  readonly levels: readonly number[];
  readonly ais: readonly AiSummary[];
  /** Whether the player's AIs have been read. */
  readonly ready: boolean;
}

export function useAiChoices(): AiChoices {
  const [choices, setChoices] = useState<AiChoices>({ levels: [], ais: [], ready: false });
  useEffect(() => {
    let live = true;
    void Promise.all([loadBuiltin().catch(() => null), listAis()]).then(([b, ais]) => {
      if (!live) return;
      setChoices({ levels: b ? b.steps.map((s) => s.rating) : [], ais, ready: true });
    });
    return () => {
      live = false;
    };
  }, []);
  return choices;
}
