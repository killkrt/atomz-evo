/**
 * Cues: what the board animation is showing right now, announced at the moment
 * it is shown. Sound follows these, so it stays in step with the picture. Every
 * cue comes from an engine event (development plan: rendering, sound and
 * animation are driven only by engine events).
 */

import type { SpellKind } from '../engine/index.ts';

export type Cue =
  | { readonly kind: 'place'; readonly player: number }
  /** A wave of bursts. `wave` counts from 1; `cells` is how many cells burst in it. */
  | {
      readonly kind: 'burst';
      readonly wave: number;
      readonly cells: number;
      readonly player: number;
    }
  /** Pawns landed at the end of a wave; `captured` cells changed owner. */
  | { readonly kind: 'land'; readonly wave: number; readonly captured: number }
  | { readonly kind: 'chainCut'; readonly lost: number }
  | { readonly kind: 'spellSpawn'; readonly spell: SpellKind }
  | { readonly kind: 'spellClaim'; readonly spell: SpellKind }
  | { readonly kind: 'spellLost' }
  /** The player is asked to aim a spell. */
  | { readonly kind: 'aim'; readonly spell: SpellKind }
  | { readonly kind: 'skip'; readonly player: number }
  | { readonly kind: 'remove' }
  | { readonly kind: 'convert'; readonly player: number }
  | { readonly kind: 'pulverize' }
  | { readonly kind: 'eliminated'; readonly player: number }
  | { readonly kind: 'victory'; readonly player: number }
  /** A tap on a cell that cannot be played. */
  | { readonly kind: 'refuse' };

export type CueKind = Cue['kind'];
