import { useSyncExternalStore } from 'react';

/**
 * Full screen through the Fullscreen API, on the whole page. Desktop browsers,
 * Android and iPadOS have it; iPhone browsers do not (Apple allows it only for
 * videos), so there `supported` is false and the settings offer nothing.
 * Older iPadOS Safari has only the prefixed names.
 */
interface WebkitDocument {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}
interface WebkitElement {
  webkitRequestFullscreen?: () => void;
}

const doc = (): Document & WebkitDocument => document as Document & WebkitDocument;

export function fullscreenSupported(): boolean {
  const d = doc();
  return d.fullscreenEnabled === true || d.webkitFullscreenEnabled === true;
}

function isFullscreen(): boolean {
  const d = doc();
  return (d.fullscreenElement ?? d.webkitFullscreenElement ?? null) !== null;
}

function subscribe(listener: () => void): () => void {
  document.addEventListener('fullscreenchange', listener);
  document.addEventListener('webkitfullscreenchange', listener);
  return () => {
    document.removeEventListener('fullscreenchange', listener);
    document.removeEventListener('webkitfullscreenchange', listener);
  };
}

/** Enters or leaves full screen; call from a user gesture. */
export function setFullscreen(on: boolean): void {
  if (on === isFullscreen()) return;
  const d = doc();
  if (on) {
    const root = document.documentElement as HTMLElement & WebkitElement;
    if (root.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
    else root.webkitRequestFullscreen?.();
  } else if (d.exitFullscreen) void d.exitFullscreen().catch(() => undefined);
  else d.webkitExitFullscreen?.();
}

/** Whether the page is in full screen now, following the browser (Escape leaves it too). */
export function useFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isFullscreen, () => false);
}
