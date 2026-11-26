/**
 * What the board shows, rebuilt only from engine events. The renderer keeps
 * one of these and never reads the engine state while animating.
 */

import type { MatchEvent } from '../engine/index.ts';

export interface BoardView {
  readonly owner: Int8Array;
  readonly count: Int32Array;
}

export function emptyView(cellCount: number): BoardView {
  return { owner: new Int8Array(cellCount).fill(-1), count: new Int32Array(cellCount) };
}

export function copyView(v: BoardView): BoardView {
  return { owner: v.owner.slice(), count: v.count.slice() };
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
      break;
    case 'captured':
      view.owner[e.cell] = e.to;
      break;
    case 'transferred':
      view.owner[e.to] = e.player;
      view.count[e.to] = e.count;
      break;
    case 'chainCut':
      for (const { cell, removed } of e.cells)
        view.count[cell] = (view.count[cell] as number) - removed;
      break;
    case 'wave':
    case 'eliminated':
    case 'won':
    case 'turn':
      break;
  }
}
