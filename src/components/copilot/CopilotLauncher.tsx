"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const SIZES = [
  { id: "expanded", label: "Expanded" },
  { id: "wide", label: "Wide" },
  { id: "full", label: "Full" },
] as const;
type Size = (typeof SIZES)[number]["id"];

/**
 * The copilot beside the page (UI/UX V2, prototype 15, requirement 15): a
 * launcher that opens a side panel on this page's student - Expanded (about
 * 42% of the screen), Wide (about 58%) or Full. The panel is the same copilot
 * as /copilot, in a frame of its own, so closing it, resizing it or opening it
 * again keeps the chat and anything half-typed. Never shown to a student: it
 * lives only on the tutor's pages.
 */
export function CopilotLauncher({ studentId, name }: { studentId: string; name: string }) {
  const [open, setOpen] = useState(false);
  // Mounted on first open and kept, so the conversation survives a close.
  const [mounted, setMounted] = useState(false);
  const [size, setSize] = useState<Size>("expanded");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // On the body, not inside the page: a page that animates in would
  // otherwise pin a fixed panel to itself instead of the screen.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // The body exists only in the browser; this runs once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHost(document.body);
  }, []);
  if (!host) return null;

  return createPortal(
    <div className="ui-v2">
      {!open && (
        <button
          type="button"
          className="v2-cp-launch"
          onClick={() => {
            setMounted(true);
            setOpen(true);
          }}
          aria-label={`Ask the copilot about ${name}`}
        >
          <span aria-hidden>✦</span> Copilot
        </button>
      )}
      {mounted && (
        <aside className={`v2-cp-panel v2-cp-panel-${size}`} hidden={!open} aria-label="Copilot">
          <div className="v2-cp-panel-bar">
            <span className="t-small font-semibold mr-auto">Copilot · {name}</span>
            <div className="v2-seg" role="group" aria-label="Panel size">
              {SIZES.map((s) => (
                <button key={s.id} type="button" aria-pressed={size === s.id} onClick={() => setSize(s.id)}>
                  {s.label}
                </button>
              ))}
            </div>
            <a href={`/copilot?student=${encodeURIComponent(studentId)}`} className="btn btn-quiet btn-sm">
              Full page
            </a>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(false)} aria-label="Close the copilot">
              Close
            </button>
          </div>
          <iframe
            src={`/copilot-panel?student=${encodeURIComponent(studentId)}`}
            title={`Copilot about ${name}`}
            className="v2-cp-panel-frame"
          />
        </aside>
      )}
    </div>,
    host,
  );
}
