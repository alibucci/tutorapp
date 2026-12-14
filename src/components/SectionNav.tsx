"use client";

import { useEffect, useState } from "react";

/**
 * In-page section links that show which section is on screen (FF-004:
 * the active Settings section must be visibly distinct). The link to the
 * section nearest the top of the viewport carries aria-current.
 */
export function SectionNav({
  sections,
  label,
  className,
}: {
  sections: { id: string; label: string }[];
  label: string;
  className?: string;
}) {
  const [current, setCurrent] = useState(sections[0]?.id ?? "");
  const ids = sections.map((s) => s.id).join(",");

  useEffect(() => {
    const els = ids
      .split(",")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!els.length) return;
    const pick = () => {
      // The last section whose top has passed a line a third of the way down.
      const line = window.innerHeight / 3;
      let on = els[0].id;
      for (const el of els) if (el.getBoundingClientRect().top <= line) on = el.id;
      // Scrolled to the very bottom: the last section, even if it is short.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) on = els[els.length - 1].id;
      setCurrent(on);
    };
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => {
      window.removeEventListener("scroll", pick);
      window.removeEventListener("resize", pick);
    };
  }, [ids]);

  return (
    <nav aria-label={label} className={className}>
      {sections.map((s) => (
        <a key={s.id} href={`#${s.id}`} aria-current={current === s.id ? "true" : undefined} onClick={() => setCurrent(s.id)}>
          {s.label}
        </a>
      ))}
    </nav>
  );
}
