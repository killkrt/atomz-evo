/**
 * Interface panels report the screen space they cover, so the camera can frame
 * the island in the space that is left.
 */

import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';
import { create } from 'zustand';
import type { Insets } from '../render/renderer.ts';

type Edge = 'top' | 'bottom' | 'right' | 'left';
/** `auto` picks the side the element sits against: right or left on wide screens, else bottom. */
type Side = Edge | 'auto';

const entries = new Map<symbol, { side: Edge; size: number }>();

export const useInsets = create<Insets>(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));

function publish(): void {
  // A little breathing room around the island on every side.
  const insets: Insets = { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
  for (const { side, size } of entries.values()) insets[side] = Math.max(insets[side], size);
  useInsets.setState(insets, true);
}

const MARGIN = 16;
const EDGE = 28;

/**
 * The element's box in the page, from its layout alone: transforms (the screen
 * transitions) do not move it, so the framing does not follow an animation.
 */
function layoutBox(el: HTMLElement): { left: number; top: number; width: number; height: number } {
  let left = 0;
  let top = 0;
  let node: HTMLElement | null = el;
  while (node) {
    left += node.offsetLeft;
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { left, top, width: el.offsetWidth, height: el.offsetHeight };
}

/** Marks the element as covering the screen from one side. */
export function useOccupy(ref: RefObject<HTMLElement | null>, side: Side): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const id = Symbol();
    const update = () => {
      const r = layoutBox(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (r.width === 0 || r.height === 0) {
        entries.delete(id);
        publish();
        return;
      }
      let s: Edge;
      if (side !== 'auto') s = side;
      else if (r.width < vw * 0.6 && r.left > vw * 0.4) s = 'right';
      else if (r.width < vw * 0.6 && r.left + r.width < vw * 0.6) s = 'left';
      else s = 'bottom';
      const size =
        s === 'top'
          ? r.top + r.height
          : s === 'bottom'
            ? vh - r.top
            : s === 'right'
              ? vw - r.left
              : r.left + r.width;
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

const WIDE = '(min-width: 1024px)';

/** Whether the screen is wide enough for side panels (the `lg` breakpoint). */
export function useWide(): boolean {
  const [wide, setWide] = useState(
    () => typeof matchMedia === 'function' && matchMedia(WIDE).matches,
  );
  useEffect(() => {
    const m = matchMedia(WIDE);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}
