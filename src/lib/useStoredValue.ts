"use client";

import { useSyncExternalStore } from "react";

/**
 * A localStorage string, reactive within the tab to writes made with
 * `writeStoredValue` below - plain localStorage writes raise no event in
 * their own tab, only in others. Null on the server and until a client
 * snapshot is taken, so a component reading this never disagrees with its
 * own first-render markup during hydration (H331).
 */
const listeners = new Map<string, Set<() => void>>();

function subscribe(key: string) {
  return (onStoreChange: () => void) => {
    const set = listeners.get(key) ?? new Set<() => void>();
    set.add(onStoreChange);
    listeners.set(key, set);
    return () => set.delete(onStoreChange);
  };
}

const serverSnapshot = () => null;

export function useStoredValue(key: string): string | null {
  return useSyncExternalStore(subscribe(key), () => window.localStorage.getItem(key), serverSnapshot);
}

export function writeStoredValue(key: string, value: string) {
  window.localStorage.setItem(key, value);
  listeners.get(key)?.forEach((fn) => fn());
}
