"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ResourceFormat } from "@/lib/types";

type DocChunk = { page?: number; section?: string; text: string };

/** Largest text file shown whole; past it, the start and a note. */
const TEXT_MAX = 400_000;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/**
 * The resource itself, in the page (FF-007). Bytes come from the resource's
 * own download route with the tutor's cookie - no public URL, no outside
 * viewer. A PDF is drawn on a canvas by pdf.js: no script, form or link in
 * it runs. A picture is an <img>. A text file is shown as
 * text, never as HTML. Anything that cannot be shown says so and offers the
 * download.
 */
export function ResourceViewer({
  id,
  format,
  pages,
  title,
  docText,
}: {
  id: string;
  format: ResourceFormat;
  pages: number;
  title: string;
  /** A Word file's text as already read on upload, when there is any. */
  docText?: DocChunk[];
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(2);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen?.();
  };
  const zoomBy = (d: number) => setZoom((z) => Math.min(ZOOMS.length - 1, Math.max(0, z + d)));
  const file = `/api/resources/${id}/file`;
  const zoomable = format === "pdf" || format === "image";
  const tools = (spread: boolean) => (
    <span className={`flex items-center gap-1${spread ? " w-full justify-between" : ""}`}>
      <span className="flex items-center gap-1">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => zoomBy(-1)} disabled={zoom === 0} aria-label="Zoom out">
          &minus;
        </button>
        <span className="t-small v2-viewer-zoom" aria-live="polite">
          {Math.round(ZOOMS[zoom] * 100)}%
        </span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => zoomBy(1)} disabled={zoom === ZOOMS.length - 1} aria-label="Zoom in">
          +
        </button>
      </span>
      <button type="button" className="btn btn-quiet btn-sm" onClick={toggleFull}>
        {full ? "Exit full screen" : "Full screen"}
      </button>
    </span>
  );

  return (
    <section
      ref={frame}
      className={`v2-viewer${full ? " is-full" : ""}`}
      aria-label={`${title}, preview`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!zoomable) return;
        if (e.key === "+" || e.key === "=") zoomBy(1);
        if (e.key === "-") zoomBy(-1);
      }}
    >
      {format === "image" && (
        <div className="v2-viewer-bar" role="toolbar" aria-label="View">
          {tools(true)}
        </div>
      )}
      {format === "pdf" ? (
        <PdfView file={file} pages={pages} scale={ZOOMS[zoom]} tools={tools(false)} />
      ) : format === "image" ? (
        <div className="v2-viewer-stage">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={file} alt={title} style={{ width: `${ZOOMS[zoom] * 100}%`, maxWidth: "none" }} />
        </div>
      ) : format === "text" ? (
        <TextView file={file} />
      ) : (
        <DocView chunks={docText} file={file} />
      )}
    </section>
  );
}

function Fallback({ file, why }: { file: string; why: string }) {
  return (
    <div className="v2-viewer-empty" role="status">
      <p className="t-body">{why}</p>
      <a className="btn btn-soft btn-sm" href={file}>
        Download it instead
      </a>
    </div>
  );
}

type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> };
type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: Record<string, unknown>) => { promise: Promise<void>; cancel: () => void };
};

function PdfView({ file, pages, scale, tools }: { file: string; pages: number; scale: number; tools: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const total = doc?.numPages ?? pages;

  useEffect(() => {
    let live = true;
    let opened: PdfDoc | null = null;
    (async () => {
      try {
        const res = await fetch(file, { credentials: "same-origin" });
        if (!res.ok) throw new Error(String(res.status));
        const bytes = new Uint8Array(await res.arrayBuffer());
        const { getDocumentProxy } = await import("unpdf");
        // Only the display layer of pdf.js: no scripting sandbox and no form
        // layer are loaded, so a PDF's own JavaScript never runs.
        opened = (await getDocumentProxy(bytes, { enableXfa: false })) as unknown as PdfDoc;
        if (live) setDoc(opened);
      } catch (e) {
        console.error("[viewer] pdf", e);
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
      void opened?.destroy();
    };
  }, [file]);

  // 100% is the page as wide as the space for it (no wider than a sheet reads
  // well), so it fits a phone and a desktop alike; zoom is relative to that.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !canvas.current || !width) return;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;
    let live = true;
    (async () => {
      try {
        const p = await doc.getPage(page);
        if (!live || !canvas.current) return;
        const ratio = window.devicePixelRatio || 1;
        const fit = Math.min(width - 24, 860) / p.getViewport({ scale: 1 }).width;
        const view = p.getViewport({ scale: Math.max(0.1, fit * scale) });
        const c = canvas.current;
        c.width = Math.floor(view.width * ratio);
        c.height = Math.floor(view.height * ratio);
        c.style.width = `${Math.floor(view.width)}px`;
        c.style.height = `${Math.floor(view.height)}px`;
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("no canvas");
        task = p.render({
          canvas: c,
          canvasContext: ctx,
          viewport: view,
          ...(ratio !== 1 && { transform: [ratio, 0, 0, ratio, 0, 0] }),
        });
        await task.promise;
      } catch (e) {
        if ((e as { name?: string })?.name === "RenderingCancelledException") return;
        console.error("[viewer] page", e);
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, page, scale, width]);

  const go = useCallback((n: number) => setPage(Math.min(Math.max(1, n), Math.max(1, total))), [total]);

  if (failed) return <Fallback file={file} why="This PDF could not be shown here. It may be damaged or protected." />;
  return (
    <div
      className="stack-sm"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
        if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      }}
    >
      <div className="v2-viewer-bar" role="toolbar" aria-label="Pages and view">
        <span className="flex items-center gap-2">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page">
            &larr;
          </button>
          <label className="t-small flex items-center gap-2 whitespace-nowrap">
            Page
            <input
              type="number"
              min={1}
              max={Math.max(1, total)}
              value={page}
              onChange={(e) => go(Number(e.target.value) || 1)}
              className="field w-16"
              aria-label="Page number"
            />
            of {total || "…"}
          </label>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => go(page + 1)} disabled={page >= total} aria-label="Next page">
            &rarr;
          </button>
        </span>
        {tools}
      </div>
      <div ref={stage} className="v2-viewer-stage" tabIndex={0} aria-label={`Page ${page} of ${total}`}>
        {!doc && <p className="t-small t-muted">Opening…</p>}
        <canvas ref={canvas} hidden={!doc} />
      </div>
    </div>
  );
}

function TextView({ file }: { file: string }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(file, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => live && setText(t))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file]);
  if (failed) return <Fallback file={file} why="This file could not be opened here." />;
  if (text === null) return <p className="t-small t-muted">Opening…</p>;
  return (
    <div className="stack-sm">
      {text.length > TEXT_MAX && <p className="note note-quiet t-small">A long file: the start is shown. Download it for the rest.</p>}
      {/* Text, never HTML: React escapes every character. */}
      <pre className="v2-viewer-text">{text.slice(0, TEXT_MAX)}</pre>
    </div>
  );
}

function DocView({ chunks, file }: { chunks?: DocChunk[]; file: string }) {
  if (!chunks?.length) {
    return <Fallback file={file} why="A Word file cannot be shown page by page here, and no text could be read from this one." />;
  }
  return (
    <div className="stack-sm">
      <p className="note note-quiet t-small">
        A Word file cannot be shown page by page here. Below is its text as read when it was added: the layout, pictures
        and tables&rsquo; look are in the download.
      </p>
      <div className="v2-viewer-text stack-sm">
        {chunks.map((c, i) => (
          <div key={i}>
            {c.section && (i === 0 || chunks[i - 1].section !== c.section) && <p className="font-semibold">{c.section}</p>}
            <p className="whitespace-pre-wrap">{c.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
