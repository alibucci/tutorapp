"use client";

import { useSyncExternalStore } from "react";

const MINUTE = 60_000;

function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
}

/** The current minute: stable between renders, so React can compare snapshots. */
const minute = () => Math.floor(Date.now() / MINUTE) * MINUTE;

/**
 * The tutor's own clock, to the minute, or null while rendering on the
 * server: the server runs in another time zone, so "today" and "good
 * morning" are only decided in the browser.
 */
export function useClientNow(): Date | null {
  const ms = useSyncExternalStore<number | null>(subscribe, minute, () => null);
  return ms === null ? null : new Date(ms);
}
