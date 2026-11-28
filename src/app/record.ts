/**
 * What the match summary and the match report show, kept from the events of
 * every move (concept §3.7): each player's captured pawns after every turn, the
 * spells they claimed and when they were knocked out, and for the report the
 * board after every turn (cells and pawns each player holds, cells one pawn from
 * bursting), every chain reaction and where cells burst. The engine state stays
 * a fixed size; the history lives here.
 */

import { type MatchEvent, type MatchState, SPELLS, type SpellKind } from '../engine/index.ts';

/** What the board looked like after a turn, read from the match state. */
export interface BoardSnapshot {
  /** Cells each player owns. */
  readonly cells: readonly number[];
  /** Pawns each player has on the map. */
  readonly pawns: readonly number[];
  /** Cells one pawn away from bursting, of every owner. */
  readonly unstable: number;
  /** Cells still on the map. */
  readonly alive: number;
}

/** One turn's chain reaction, for the report: who set it off and how far it went. */
export interface ChainEntry {
  /** The turn it was played in, counted from 1. */
  readonly turn: number;
  readonly player: number;
  /** Cells that burst, counting a cell once for every time it burst. */
  readonly bursts: number;
  /** Waves of the chain. */
  readonly waves: number;
  /** Enemy pawns it captured. */
  readonly captured: number;
}

export class MatchRecord {
  readonly players: number;
  readonly captured: number[];
  /** Captured pawns of every player after each turn; entry 0 is the start of the match. */
  readonly history: number[][];
  readonly claims: number[];
  /** Spells each player claimed, by kind. */
  readonly claimsByKind: Record<SpellKind, number>[];
  /** Turn on which each player was eliminated, or -1. */
  readonly outOnTurn: number[];
  /** The board after each turn, entry 0 the start; filled when the state is given. */
  readonly boards: BoardSnapshot[] = [];
  /** Every move that set off a chain reaction, in order. */
  readonly chains: ChainEntry[] = [];
  /** Bursts set off by each player (their cells bursting, in their chains or not). */
  readonly bursts: number[];
  /** How many times each cell burst. */
  heat: Int32Array;
  /** Cells pulverized, and pawns lost when endless chains were cut. */
  pulverized = 0;
  lostToCuts = 0;
  /** Turns played when the record was last given a move: the next move is turn `last + 1`. */
  private last = 0;

  constructor(players: number, cells = 0, start?: MatchState) {
    this.players = players;
    this.captured = new Array<number>(players).fill(0);
    this.claims = new Array<number>(players).fill(0);
    this.claimsByKind = Array.from(
      { length: players },
      () => Object.fromEntries(SPELLS.map((k) => [k, 0])) as Record<SpellKind, number>,
    );
    this.outOnTurn = new Array<number>(players).fill(-1);
    this.bursts = new Array<number>(players).fill(0);
    this.heat = new Int32Array(cells);
    if (start) {
      for (let p = 0; p < players; p++) this.captured[p] = start.captured[p] as number;
      this.last = start.turn;
    }
    this.history = [this.captured.slice()];
    if (start) {
      this.boards[0] = snapshot(start);
      if (start.turn > 0) this.apply([], start.turn, start);
    }
  }

  /**
   * Takes in the events of one choice; `turn` is the match's turn count after
   * it, `state` the match after it (for the board after the turn).
   */
  apply(events: readonly MatchEvent[], turn: number, state?: MatchState): void {
    const played = this.last + 1;
    let mover = -1;
    let waves = 0;
    let bursts = 0;
    let captured = 0;
    for (const e of events) {
      if (e.type === 'captured' && e.from >= 0) {
        this.add(e.to, e.pawns);
        captured += e.pawns;
      } else if (e.type === 'converted') {
        this.add(e.to, e.pawns);
        captured += e.pawns;
      } else if (e.type === 'spellActivated') {
        this.claims[e.player] = (this.claims[e.player] ?? 0) + 1;
        const kinds = this.claimsByKind[e.player];
        if (kinds) kinds[e.spell] += 1;
      } else if (e.type === 'eliminated') this.outOnTurn[e.player] = turn;
      else if (e.type === 'placed' || e.type === 'targetChosen') mover = e.player;
      else if (e.type === 'wave') waves = Math.max(waves, e.index);
      else if (e.type === 'burst') {
        bursts++;
        this.bursts[e.player] = (this.bursts[e.player] ?? 0) + 1;
        if (e.cell < this.heat.length) this.heat[e.cell] = (this.heat[e.cell] as number) + 1;
      } else if (e.type === 'pulverized') this.pulverized++;
      else if (e.type === 'chainCut') for (const c of e.cells) this.lostToCuts += c.removed;
    }
    if (bursts > 0 && mover >= 0) {
      // A spell aimed after a placement is the same turn: its chain joins the placement's.
      const prev = this.chains.at(-1);
      if (prev && prev.turn === played && prev.player === mover) {
        this.chains[this.chains.length - 1] = {
          turn: played,
          player: mover,
          bursts: prev.bursts + bursts,
          waves: Math.max(prev.waves, waves),
          captured: prev.captured + captured,
        };
      } else this.chains.push({ turn: played, player: mover, bursts, waves, captured });
    }
    this.last = turn;
    // A choice that leaves a spell to aim does not end the turn: its entry is written again.
    this.history[turn] = this.captured.slice();
    this.history.length = turn + 1;
    for (let t = 1; t < turn; t++) this.history[t] ??= (this.history[t - 1] as number[]).slice();
    if (state) {
      this.boards[turn] = snapshot(state);
      this.boards.length = turn + 1;
      for (let t = 1; t < turn; t++) this.boards[t] ??= this.boards[t - 1] as BoardSnapshot;
    }
  }

  /** The longest chain reaction of each player: most waves, and most bursts. */
  best(player: number): { waves: number; bursts: number } {
    let waves = 0;
    let bursts = 0;
    for (const c of this.chains) {
      if (c.player !== player) continue;
      waves = Math.max(waves, c.waves);
      bursts = Math.max(bursts, c.bursts);
    }
    return { waves, bursts };
  }

  private add(player: number, pawns: number): void {
    this.captured[player] = (this.captured[player] ?? 0) + pawns;
  }
}

/** The board of a match now: cells and pawns per player, and the cells about to burst. */
export function snapshot(s: MatchState): BoardSnapshot {
  const cells = new Array<number>(s.playerCount).fill(0);
  let unstable = 0;
  let alive = 0;
  for (let c = 0; c < s.board.cellCount; c++) {
    if (!s.alive[c]) continue;
    alive++;
    const o = s.owner[c] as number;
    if (o < 0) continue;
    cells[o] = (cells[o] ?? 0) + 1;
    if ((s.capacity[c] as number) > 0 && (s.count[c] as number) >= (s.limit[c] as number))
      unstable++;
  }
  return { cells, pawns: Array.from(s.pawns), unstable, alive };
}
