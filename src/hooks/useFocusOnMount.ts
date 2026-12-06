"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Moves keyboard and screen-reader focus to an element when it appears
 * (F15-T04).
 *
 * The homework game swaps one screen for the next under the child: the
 * button they pressed is gone or disabled, so focus would fall back to the
 * top of the page and a screen reader would say nothing about what changed.
 * Focusing the new question's title, or the "Yes!" / "Not quite" that
 * answers a tap, reads it out and puts the next Tab on the next control.
 *
 * Give the element `tabIndex={-1}`: focusable from code, not a Tab stop.
 * `enabled` false leaves focus alone - for a screen that is there when the
 * page first loads, where moving focus would only be a surprise.
 */
export function useFocusOnMount<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T>(null);
  // Before other effects, so a screen that also tidies focus sees it placed.
  useLayoutEffect(() => {
    if (enabled) ref.current?.focus();
    // Only when it appears: a later re-render must not pull focus back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

