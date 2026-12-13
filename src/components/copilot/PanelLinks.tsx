"use client";

import { useEffect } from "react";

/**
 * Inside the side panel, a link to anywhere but the panel itself - a lesson
 * the copilot changed, the plan - opens in the whole tab, not squeezed into
 * the panel. Caught before the app's own link handling, so it never runs.
 */
export function PanelLinks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/copilot-panel")) return;
      if (window.top === window.self) return;
      event.preventDefault();
      event.stopPropagation();
      window.top!.location.href = url.href;
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
