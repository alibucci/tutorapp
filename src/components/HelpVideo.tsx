"use client";

import { useRef, useState } from "react";
import { clock } from "@/lib/help";
import { useStoredValue, writeStoredValue } from "@/lib/useStoredValue";

/**
 * A how-to film. Until Play is pressed it is only a picture (some browsers
 * skip a video's poster when nothing is preloaded, so the poster is a plain
 * image): opening the Help page costs one small image per film, never the
 * films. Chapters, when given, start the film at their moment.
 */
export function HelpVideo({
  src,
  poster,
  title,
  chapters,
  srcCn,
  posterCn,
}: {
  title: string;
  chapters?: { id: string; title: string; at: number }[];
  /** No EN cut yet (H318 §1: Статус Preview, not published here) - CN-only. */
  src?: string;
  poster?: string;
  /** A Mandarin cut of the same film (H318 §5). Its own toggle, next to Play - not a UI locale. */
  srcCn?: string;
  posterCn?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const startAt = useRef(0);
  const hasToggle = Boolean(src) && Boolean(srcCn);
  /** No EN cut at all (H331): says so, since the film plays without the EN/CN toggle to flag it. */
  const cnOnly = !src && Boolean(srcCn);
  // null on the server and until mounted; `lang` then falls back to the same
  // answer the server gave, so hydration never disagrees with it (H331).
  const storedLang = useStoredValue("help-video-lang");
  const lang: "en" | "cn" = src && srcCn && storedLang === "cn" ? "cn" : src ? "en" : "cn";
  const playing = lang === "cn" && srcCn ? { src: srcCn, poster: posterCn ?? poster } : { src: src!, poster: poster! };

  function setLangAndRemember(l: "en" | "cn") {
    setStarted(false);
    writeStoredValue("help-video-lang", l);
  }

  function play(at?: number) {
    if (at !== undefined) startAt.current = at;
    const v = ref.current;
    if (!started || !v) {
      setStarted(true);
      return;
    }
    if (at !== undefined) v.currentTime = at;
    void v.play().catch(() => {});
    v.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-3">
      <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius)] border border-line bg-sunken">
        {started ? (
          <video
            key={playing.src}
            ref={ref}
            src={playing.src}
            controls
            autoPlay
            playsInline
            preload="metadata"
            aria-label={title}
            onLoadedMetadata={(e) => {
              if (startAt.current) e.currentTarget.currentTime = startAt.current;
            }}
            className="h-full w-full"
          />
        ) : (
          <button type="button" onClick={() => play()} className="group block h-full w-full" aria-label={`Play: ${title}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a private poster served by Caddy, already sized */}
            <img src={playing.poster} alt="" loading="lazy" className="h-full w-full object-cover" />
            {/* Bottom-left, so it never covers the film's title on the picture. */}
            <span className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-accent py-2 pl-3 pr-4 font-semibold text-white shadow-lg transition-transform group-hover:scale-105">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                <path d="M8 5v14l11-7z" fill="currentColor" />
              </svg>
              Play
            </span>
          </button>
        )}
        {cnOnly && (
          <span className="v2-pill absolute left-3 top-3" title="No English cut of this film yet">
            中文 only
          </span>
        )}
        {hasToggle && (
          <div className="absolute right-3 top-3 flex overflow-hidden rounded-full border border-line bg-[var(--surface)] text-xs shadow">
            <button
              type="button"
              onClick={() => setLangAndRemember("en")}
              aria-pressed={lang === "en"}
              className={`px-3 py-1.5 font-semibold ${lang === "en" ? "bg-accent text-white" : ""}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLangAndRemember("cn")}
              aria-pressed={lang === "cn"}
              className={`px-3 py-1.5 font-semibold ${lang === "cn" ? "bg-accent text-white" : ""}`}
            >
              中文
            </button>
          </div>
        )}
      </div>
      {chapters && (
        <ol className="grid gap-1 sm:grid-cols-2">
          {chapters.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => play(c.at)}
                className="flex w-full items-baseline gap-3 rounded-[var(--radius)] px-2 py-1.5 text-left hover:bg-sunken"
              >
                <span className="font-mono t-small t-muted">{clock(c.at)}</span>
                <span className="t-small">
                  <span className="t-muted">{c.id}</span> {c.title}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
