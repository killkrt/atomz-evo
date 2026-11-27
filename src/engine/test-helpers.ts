/** Helpers shared by the engine tests. Not used by the game. */

import { type Board, createBoard } from './board.ts';
import type { MatchEvent } from './events.ts';
import { applyMove, legalMoves, type MatchState } from './match.ts';
import { nextInt, type RandomSource, seedState } from './rng.ts';

/** Builds a board from rows of height digits, `.` for no cell. */
export function board(...rows: string[]): Board {
  const width = (rows[0] as string).length;
  const heights = rows.flatMap((r) => [...r].map((ch) => (ch === '.' ? null : Number(ch))));
  return createBoard({ width, depth: rows.length, heights });
}

export function totalPawns(s: MatchState): number {
  let t = 0;
  for (const k of s.count) t += k;
  return t;
}

/**
 * Plays random legal moves until the match ends or `maxMoves` is reached. The
 * moves are drawn from a generator of their own, seeded from the match, so the
 * match state itself only changes through the moves.
 */
export function playRandom(
  s: MatchState,
  maxMoves: number,
  onMove?: (cell: number, events: MatchEvent[] | null) => void,
  withEvents = false,
): number[] {
  const moves: number[] = [];
  const buf = new Int32Array(s.board.cellCount);
  const random: RandomSource = { rng: seedState(s.rng) };
  while (s.winner < 0 && moves.length < maxMoves) {
    const n = legalMoves(s, buf);
    if (n === 0) throw new Error('No legal move for a player still in the match');
    const cell = buf[nextInt(random, n)] as number;
    const events: MatchEvent[] | null = withEvents ? [] : null;
    applyMove(s, cell, events);
    moves.push(cell);
    onMove?.(cell, events);
  }
  return moves;
}

/**
 * Change in the number of pawns on the map that the events of one move account
 * for: +1 for a placement, minus the pawns a cut, a Remove or a Pulverize take away.
 */
export function pawnDelta(events: readonly MatchEvent[]): number {
  let d = 0;
  for (const e of events) {
    if (e.type === 'placed') d++;
    else if (e.type === 'chainCut') for (const c of e.cells) d -= c.removed;
    else if (e.type === 'pawnRemoved') d--;
    else if (e.type === 'pulverized') d -= e.pawns;
  }
  return d;
}
