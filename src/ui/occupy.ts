/**
 * Interface panels report the screen space they cover, so the camera can frame
 * the island in the space that is left.
 */

import { type RefObject, useLayoutEffect } from 'react';
import { create } from 'zustand';
import type { Insets } from '../render/renderer.ts';

type Side = 'top' | 'bottom' | 'right' | 'auto';

const entries = new Map<symbol, { side: Exclude<Side, 'auto'>; size: number }>();

export const useInsets = create<Insets>(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));

function publish(): void {
  // A little breathing room around the island on every side.
  const insets: Insets = { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
  for (const { side, size } of entries.values()) insets[side] = Math.max(insets[side], size);
  useInsets.setState(insets, true);
}

const MARGIN = 16;
const EDGE = 28;

/** Marks the element as covering the screen from one side. `auto` picks right or bottom. */
export function useOccupy(ref: RefObject<HTMLElement | null>, side: Side): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const id = Symbol();
    const update = () => {
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const s = side === 'auto' ? (r.left > vw * 0.45 ? 'right' : 'bottom') : side;
      const size = s === 'top' ? r.bottom : s === 'bottom' ? vh - r.top : vw - r.left;
      entries.set(id, { side: s, size: Math.max(0, size + MARGIN) });
      publish();
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      entries.delete(id);
      publish();
    };
  }, [ref, side]);
}
