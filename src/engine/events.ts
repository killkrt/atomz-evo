/**
 * Events produced by a move. Rendering, sound and the match log are driven
 * only by these. Every event carries the resulting values it affects, so a
 * consumer never has to recompute rules.
 */

export type MatchEvent =
  /** A player placed one pawn. `count` is the cell's pawn count afterwards. */
  | {
      readonly type: 'placed';
      readonly cell: number;
      readonly player: number;
      readonly count: number;
    }
  /** A wave of the chain reaction begins. `cells` burst in this wave, in resolution order. */
  | { readonly type: 'wave'; readonly index: number; readonly cells: readonly number[] }
  /** A cell bursts. `remaining` is its pawn count after sending one pawn to each outlet. */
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
   * been in. Each overloaded cell drops back to its capacity.
   */
  | {
      readonly type: 'chainCut';
      readonly wave: number;
      readonly cells: readonly { readonly cell: number; readonly removed: number }[];
    }
  | { readonly type: 'eliminated'; readonly player: number; readonly wave: number }
  | { readonly type: 'won'; readonly player: number }
  /** It is now `player`'s turn. `turn` counts moves played in the match. */
  | { readonly type: 'turn'; readonly player: number; readonly turn: number };

export type MatchEventType = MatchEvent['type'];
