"use client";

/**
 * Keeping the home-screen app fresh (BUG-009). When the app comes back to the front or the signal
 * comes back, the page data is loaded again. Never while someone is drawing, typing or uploading:
 * then it waits until they finish.
 */
import { useEffect, useRef } from "react";

const holds = new Set<symbol>();
const freeListeners = new Set<() => void>();

/** Say "not now" while this is true, for example while drawing or naming a mark. */
export function useHoldRefresh(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const id = Symbol("hold");
    holds.add(id);
    return () => {
      holds.delete(id);
      if (!holds.size) freeListeners.forEach((f) => f());
    };
  }, [active]);
}

export const isHeld = () => holds.size > 0;

export function onFree(fn: () => void) {
  freeListeners.add(fn);
  return () => { freeListeners.delete(fn); };
}

/** Sent after fresh page data has been asked for, so parts that load their own data (photos, documents) do it again. */
export const REFRESH_EVENT = "kb:refresh";

export function useOnRefresh(fn: () => void) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  useEffect(() => {
    const on = () => cb.current();
    window.addEventListener(REFRESH_EVENT, on);
    return () => window.removeEventListener(REFRESH_EVENT, on);
  }, []);
}
