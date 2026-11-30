// Building blocks for the how-to video. A chapter is a 2 s title card, then
// clips of real footage under a camera, with narration on top. Clip times
// are seconds in the take's master.mp4; the camera and pointer work in the
// footage's own CSS px (1600x900), so overlays sit exactly on the real UI.
import { Audio, Video } from "@remotion/media";
import React from "react";
import { AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { BASE, camAt, Key, place, Rect, toScreen, VIEW } from "../camera";
import { C, clamp, Faster, Line, LinePos, soft, TitleCard, Tip, UI } from "./brand";
import { ODD } from "./odd-frames.gen";

export const FPS = 30;
export const TITLE = 2;

export type Overlay = (local: number) => React.ReactNode;
export type Clip = {
  take: string;
  from: number; // source seconds
  to: number;
  rate?: number;
  cam: Key[]; // at = local seconds within the clip
  /** Footage-space overlays (glow, reveal); drawn under the camera. */
  layers?: React.ReactNode;
  /** Real pointer path from events.json, in source seconds. */
  pointer?: { t: number; x: number; y: number; click?: boolean }[];
  /** Shows "sped up · real wait N s". */
  faster?: number;
  fadeIn?: number;
};

/**
 * Keeps a clip clear of the moments a full-page screenshot disturbed the page
 * (see odd-frames.gen.ts): one near the end ends the clip just before it, one
 * near the start begins it just after (plus the scroll that follows).
 */
export function safe(c: Clip): Clip {
  let { from, to } = c;
  for (const [a, b] of ODD[c.take] ?? []) {
    if (b <= from || a >= to) continue;
    if (to - a <= 1.5) to = Math.min(to, a - 0.05);
    else if (b - from <= 1.5) from = Math.max(from, b + 0.4);
    else if (typeof console !== "undefined") console.warn(`mid-clip disturbance ${c.take} ${a}-${b} in ${c.from}-${c.to}`);
  }
  return from === c.from && to === c.to ? c : { ...c, from, to };
}

export const clipLen = (c: Clip) => { const k = safe(c); return (k.to - k.from) / (k.rate ?? 1); };

const footage = (take: string) => `footage/${take}.mp4`;

/** A soft ring around a real element (footage space). */
export const Glow: React.FC<{ r: Rect; from: number; to?: number; color?: string }> = ({ r, from, to = 999, color = C.accent }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.5, to - 0.4, to], [0, 1, 1, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x - 6, top: r.y - 6, width: r.w + 12, height: r.h + 12, borderRadius: 14,
        opacity: o, boxShadow: `0 0 0 2.5px ${color}, 0 0 30px 8px ${color}44`,
      }}
    />
  );
};

/** Dims all but one rect (footage space). */
export const Focus: React.FC<{ r: Rect; from: number; to?: number }> = ({ r, from, to = 999 }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.6, to - 0.5, to], [0, 0.55, 0.55, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x - 10, top: r.y - 10, width: r.w + 20, height: r.h + 20, borderRadius: 16,
        boxShadow: `0 0 0 4000px rgba(245,246,248,${o})`,
      }}
    />
  );
};

/** Hides a real section until its moment, then lifts away (footage space). */
export const Reveal: React.FC<{ r: Rect; at: number; color?: string }> = ({ r, at, color = "#ffffff" }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const p = interpolate(t, [at, at + 0.7], [0, 1], { ...clamp, easing: soft });
  return <div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, background: color, opacity: 1 - p }} />;
};

/** Covers part of the page (footage space), e.g. a column that is not this step. */
export const Cover: React.FC<{ r: Rect; color?: string }> = ({ r, color = C.bg }) => (
  <div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, background: color }} />
);

const Pointer: React.FC<{ clip: Clip }> = ({ clip }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const rate = clip.rate ?? 1;
  const pts = (clip.pointer ?? []).map((p) => ({ ...p, at: (p.t - clip.from) / rate }));
  if (!pts.length) return null;
  const times = pts.map((p) => p.at);
  const ease = Easing.bezier(0.45, 0, 0.2, 1);
  const x = pts.length > 1 ? interpolate(t, times, pts.map((p) => p.x), { ...clamp, easing: ease }) : pts[0].x;
  const y = pts.length > 1 ? interpolate(t, times, pts.map((p) => p.y), { ...clamp, easing: ease }) : pts[0].y;
  const pt = toScreen(camAt(clip.cam, t), x, y);
  const clicks = pts.filter((p) => p.click).map((p) => p.at);
  const last = clicks.filter((c) => c <= t).pop();
  const ring = last === undefined ? 1 : interpolate(t, [last, last + 0.55], [0, 1], clamp);
  const press = clicks.some((c) => t > c - 0.1 && t < c + 0.15) ? 0.86 : 1;
  const appear = interpolate(t, [times[0] - 0.4, times[0]], [0, 1], clamp);
  return (
    <>
      {last !== undefined && ring < 1 && (
        <div
          style={{
            position: "absolute", left: pt.x - 32, top: pt.y - 32, width: 64, height: 64, borderRadius: 32,
            border: `3px solid ${C.accent}`, opacity: 1 - ring, scale: String(0.35 + ring),
          }}
        />
      )}
      <svg
        width={36} height={36} viewBox="0 0 24 24"
        style={{ position: "absolute", left: pt.x - 5, top: pt.y - 3, opacity: appear, scale: String(press), filter: "drop-shadow(0 3px 5px rgba(0,0,0,.28))" }}
      >
        <path d="M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.4 20.3 L11.4 13.7 L17.5 13.7 Z" fill="#111" stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </>
  );
};

const ClipView: React.FC<{ clip: Clip }> = ({ clip: raw }) => {
  const clip = safe(raw);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const { tx, ty, s } = place(camAt(clip.cam, t));
  const fade = interpolate(t, [0, clip.fadeIn ?? 0.25], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: "hidden", opacity: fade }}>
      <div
        style={{
          position: "absolute", width: VIEW.w, height: VIEW.h, transformOrigin: "0 0",
          transform: `scale(${BASE}) translate(${tx}px, ${ty}px) scale(${s})`,
        }}
      >
        <Video
          src={staticFile(footage(clip.take))}
          trimBefore={Math.round(clip.from * fps)}
          playbackRate={clip.rate ?? 1}
          muted
          // Decoded at the master's full 2x size and scaled down here, so the
          // camera never enlarges a 1600-px picture: text stays sharp.
          style={{ width: VIEW.w * 2, height: VIEW.h * 2, transformOrigin: "0 0", transform: "scale(0.5)" }}
        />
        {clip.layers}
      </div>
      <Pointer clip={clip} />
      {clip.faster && <Faster real={clip.faster} from={0.15} to={clipLen(clip) - 0.1} />}
    </AbsoluteFill>
  );
};

/** Clips one after another. */
export const Clips: React.FC<{ clips: Clip[] }> = ({ clips }) => {
  let at = 0;
  return (
    <>
      {clips.map((c, i) => {
        const from = Math.round(at * FPS);
        const dur = Math.round(clipLen(c) * FPS);
        at += clipLen(c);
        return (
          <Sequence key={i} from={from} durationInFrames={dur} name={`${c.take} ${c.from}-${c.to}`}>
            <ClipView clip={c} />
          </Sequence>
        );
      })}
    </>
  );
};

export type Chapter = {
  id: string;
  title: string;
  clips: Clip[];
  line?: { text: string; from: number; to?: number; pos?: LinePos }; // body seconds
  tip?: { text: string; from: number; to: number };
  vo?: { file: string; at: number }; // body seconds
  tutor?: { file: string; at: number }[]; // the tutor's own voice in the lesson, body seconds
  extra?: React.ReactNode; // screen-space overlays over the body
};

/** Body seconds where clip i starts. */
export const clipStart = (clips: Clip[], i: number) => clips.slice(0, i).reduce((s, x) => s + clipLen(x), 0);
export const bodyLen = (c: Chapter) => c.clips.reduce((s, x) => s + clipLen(x), 0);
export const chapterLen = (c: Chapter) => TITLE + bodyLen(c);

export const ChapterView: React.FC<{ ch: Chapter; title?: boolean }> = ({ ch, title = true }) => {
  const head = title ? TITLE : 0;
  const body = bodyLen(ch);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {title && (
        <Sequence durationInFrames={Math.round(TITLE * FPS)} name="title card">
          <TitleCard id={ch.id} title={ch.title} dur={TITLE} />
        </Sequence>
      )}
      <Sequence from={Math.round(head * FPS)} durationInFrames={Math.round(body * FPS)} name="body">
        <Clips clips={ch.clips} />
        {ch.extra}
        {ch.line && <Line text={ch.line.text} from={ch.line.from} to={ch.line.to ?? body - 0.1} pos={ch.line.pos} />}
        {ch.tip && <Tip text={ch.tip.text} from={ch.tip.from} to={ch.tip.to} />}
        {ch.vo && (
          <Sequence from={Math.round(ch.vo.at * FPS)} name="voice">
            <Audio src={staticFile(ch.vo.file)} volume={0.89} />
          </Sequence>
        )}
        {ch.tutor?.map((v, i) => (
          <Sequence key={v.file + i} from={Math.round(v.at * FPS)} name="tutor voice">
            <Audio src={staticFile(v.file)} volume={0.8} />
          </Sequence>
        ))}
      </Sequence>
    </AbsoluteFill>
  );
};

/** For rough checks: chapter id and clip, bottom-left. */
export const Slate: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ position: "absolute", left: 20, bottom: 14, fontFamily: UI, fontSize: 16, color: "rgba(18,21,27,0.4)" }}>{text}</div>
);
