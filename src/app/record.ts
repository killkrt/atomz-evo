/**
 * What the match summary shows, kept from the events of every move (concept
 * §3.7): each player's captured pawns after every turn, the spells they claimed
 * and when they were knocked out. The engine state stays a fixed size; the
 * history lives here.
 */

import type { MatchEvent } from '../engine/index.ts';

export class MatchRecord {
  readonly captured: number[];
  /** Captured pawns of every player after each turn; entry 0 is the start of the match. */
  readonly history: number[][];
  readonly claims: number[];
  /** Turn on which each player was eliminated, or -1. */
  readonly outOnTurn: number[];

  constructor(players: number) {
    this.captured = new Array<number>(players).fill(0);
    this.history = [this.captured.slice()];
    this.claims = new Array<number>(players).fill(0);
    this.outOnTurn = new Array<number>(players).fill(-1);
  }

  /** Takes in the events of one choice; `turn` is the match's turn count after it. */
  apply(events: readonly MatchEvent[], turn: number): void {
    for (const e of events) {
      if (e.type === 'captured' && e.from >= 0) this.add(e.to, e.pawns);
      else if (e.type === 'converted') this.add(e.to, e.pawns);
      else if (e.type === 'spellActivated')
        this.claims[e.player] = (this.claims[e.player] ?? 0) + 1;
      else if (e.type === 'eliminated') this.outOnTurn[e.player] = turn;
    }
    // A choice that leaves a spell to aim does not end the turn: its entry is written again.
    this.history[turn] = this.captured.slice();
    this.history.length = turn + 1;
    for (let t = 1; t < turn; t++) this.history[t] ??= (this.history[t - 1] as number[]).slice();
  }

  private add(player: number, pawns: number): void {
    this.captured[player] = (this.captured[player] ?? 0) + pawns;
  }
}
