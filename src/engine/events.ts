/**
 * Events produced by a move. Rendering, sound and the match log are driven
 * only by these. Every event carries the resulting values it affects, so a
 * consumer never has to recompute rules.
 */

import type { SpellKind } from './rules.ts';

/** How a match was won. */
export type WinReason = 'last' | 'points';

export type MatchEvent =
  /** A player placed one pawn. `count` is the cell's pawn count afterwards. */
  | {
      readonly type: 'placed';
      readonly cell: number;
      readonly player: number;
      readonly count: number;
    }
  /** The turn timer ran out: the placement or target that follows was drawn at random. */
  | { readonly type: 'timedOut'; readonly player: number }
  /** A wave of the chain reaction begins. `cells` burst in this wave, in resolution order. */
  | { readonly type: 'wave'; readonly index: number; readonly cells: readonly number[] }
  /**
   * A cell bursts. `remaining` is its pawn count after sending one pawn to each
   * outlet; when it is 0 the cell is empty and no longer owned.
   */
  | {
      readonly type: 'burst';
      readonly wave: number;
      readonly cell: number;
      readonly player: number;
      readonly targets: readonly number[];
      readonly remaining: number;
    }
  /** One pawn moved from a bursting cell to an outlet. `count` is the target's count afterwards. */
  | {
      readonly type: 'transferred';
      readonly wave: number;
      readonly from: number;
      readonly to: number;
      readonly player: number;
      readonly count: number;
    }
  /** A cell changed owner because it received a pawn. `from` is -1 for an empty cell. */
  | {
      readonly type: 'captured';
      readonly wave: number;
      readonly cell: number;
      readonly from: number;
      readonly to: number;
      /** Pawns that were already on the cell and changed owner with it. */
      readonly pawns: number;
    }
  /**
   * An endless chain reaction was cut: it reached a position it had already
   * been in. Each overloaded cell drops back to the most it can hold at rest;
   * a cell left with no pawns is empty.
   */
  | {
      readonly type: 'chainCut';
      readonly wave: number;
      readonly cells: readonly { readonly cell: number; readonly removed: number }[];
    }
  /** A spell appeared on a cell. */
  | { readonly type: 'spellSpawned'; readonly cell: number; readonly spell: SpellKind }
  /** A spell left the map without being used: it expired, or its cell was pulverized. */
  | {
      readonly type: 'spellLost';
      readonly cell: number;
      readonly spell: SpellKind;
      readonly reason: 'expired' | 'destroyed';
    }
  /** A player placed a pawn on a spell and claimed it. */
  | {
      readonly type: 'spellActivated';
      readonly cell: number;
      readonly spell: SpellKind;
      readonly player: number;
    }
  /** The player must now choose a target for the spell among `targets`. */
  | {
      readonly type: 'targetRequested';
      readonly player: number;
      readonly spell: SpellKind;
      readonly targets: readonly number[];
    }
  /** The player chose the target of a spell. */
  | {
      readonly type: 'targetChosen';
      readonly player: number;
      readonly spell: SpellKind;
      readonly cell: number;
    }
  /** The spell had no possible target and was used up without effect. */
  | { readonly type: 'spellFizzled'; readonly player: number; readonly spell: SpellKind }
  /** Remove: one pawn taken off a cell. `count` is what is left; 0 leaves the cell empty. */
  | {
      readonly type: 'pawnRemoved';
      readonly cell: number;
      readonly player: number;
      readonly count: number;
    }
  /** Convert: every pawn on the cell changed owner. */
  | {
      readonly type: 'converted';
      readonly cell: number;
      readonly from: number;
      readonly to: number;
      readonly pawns: number;
    }
  /**
   * Pulverize: the cell is gone for good, with its pawns. `capacity` lists the
   * cells that lost it as an outlet, with their new number of outlets.
   */
  | {
      readonly type: 'pulverized';
      readonly cell: number;
      readonly owner: number;
      readonly pawns: number;
      readonly capacity: readonly { readonly cell: number; readonly capacity: number }[];
    }
  /** A player lost a turn: to a Skip, or because no cell was left for them to play. */
  | { readonly type: 'turnSkipped'; readonly player: number; readonly reason: 'spell' | 'noMove' }
  /** `wave` is 0 when the elimination did not happen inside a chain reaction. */
  | { readonly type: 'eliminated'; readonly player: number; readonly wave: number }
  /**
   * The match is won: `last`, the only player left in the match; `points`, the
   * first to the island's target in the points mode. `points` holds every
   * player's points (enemy pawns captured) at that moment.
   */
  | {
      readonly type: 'won';
      readonly player: number;
      readonly reason: WinReason;
      readonly points: readonly number[];
    }
  /** It is now `player`'s turn. `turn` counts turns played in the match. */
  | { readonly type: 'turn'; readonly player: number; readonly turn: number };

export type MatchEventType = MatchEvent['type'];
