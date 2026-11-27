/**
 * What the board shows, rebuilt only from engine events. The renderer keeps
 * one of these and never reads the engine state while animating.
 */

import { type MatchEvent, NO_SPELL, SPELLS } from '../engine/index.ts';

export interface BoardView {
  readonly owner: Int8Array;
  readonly count: Int32Array;
  /** Outlets each cell has now. */
  readonly capacity: Int32Array;
  /** 1 while the cell is on the map. */
  readonly alive: Uint8Array;
  /** Spell on each cell (index into SPELLS), or -1. */
  readonly spell: Int8Array;
}

export function emptyView(capacity: Int32Array): BoardView {
  const n = capacity.length;
  return {
    owner: new Int8Array(n).fill(-1),
    count: new Int32Array(n),
    capacity: capacity.slice(),
    alive: new Uint8Array(n).fill(1),
    spell: new Int8Array(n).fill(NO_SPELL),
  };
}

export function copyView(v: BoardView): BoardView {
  return {
    owner: v.owner.slice(),
    count: v.count.slice(),
    capacity: v.capacity.slice(),
    alive: v.alive.slice(),
    spell: v.spell.slice(),
  };
}

/** Applies one event to the view, in place. */
export function applyEvent(view: BoardView, e: MatchEvent): void {
  switch (e.type) {
    case 'placed':
      view.owner[e.cell] = e.player;
      view.count[e.cell] = e.count;
      break;
    case 'burst':
      view.count[e.cell] = e.remaining;
      if (e.remaining === 0) view.owner[e.cell] = -1;
      break;
    case 'captured':
      view.owner[e.cell] = e.to;
      break;
    case 'transferred':
      view.owner[e.to] = e.player;
      view.count[e.to] = e.count;
      break;
    case 'chainCut':
      for (const { cell, removed } of e.cells) {
        const k = (view.count[cell] as number) - removed;
        view.count[cell] = k;
        if (k === 0) view.owner[cell] = -1;
      }
      break;
    case 'spellSpawned':
      view.spell[e.cell] = SPELLS.indexOf(e.spell);
      break;
    case 'spellLost':
    case 'spellActivated':
      view.spell[e.cell] = NO_SPELL;
      break;
    case 'pawnRemoved':
      view.count[e.cell] = e.count;
      if (e.count === 0) view.owner[e.cell] = -1;
      break;
    case 'converted':
      view.owner[e.cell] = e.to;
      break;
    case 'pulverized':
      view.owner[e.cell] = -1;
      view.count[e.cell] = 0;
      view.alive[e.cell] = 0;
      view.spell[e.cell] = NO_SPELL;
      for (const { cell, capacity } of e.capacity) view.capacity[cell] = capacity;
      break;
    case 'wave':
    case 'timedOut':
    case 'targetRequested':
    case 'targetChosen':
    case 'spellFizzled':
    case 'turnSkipped':
    case 'eliminated':
    case 'won':
    case 'turn':
      break;
    default: {
      const never: never = e;
      throw new Error(`Unhandled event ${JSON.stringify(never)}`);
    }
  }
}

/** The view of a match state, for showing a position at once. */
export function viewOfState(s: {
  owner: Int8Array;
  count: Int32Array;
  capacity: Int32Array;
  alive: Uint8Array;
  spell: Int8Array;
}): BoardView {
  return copyView(s);
}
