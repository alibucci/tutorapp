import { Video } from "@remotion/media";
import React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { BASE, camAt, Key, OUT, place, Rect, toScreen, VIEW } from "./camera";

export const FONT =
  '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif';
export const INK = "#1c1917";
export const ACCENT = "#11806a";
export const WARM = "#c2620c";
const soft = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * One continuous piece of real footage under a camera. Children are drawn in
 * the footage's own CSS-px space, so highlights sit exactly on the real UI.
 */
export const Shot: React.FC<{
  src: string;
  trimBefore: number; // seconds into the master
  rate?: number;
  keys: Key[];
  move?: number;
  children?: React.ReactNode;
}> = ({ src, trimBefore, rate = 1, keys, move, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { tx, ty, s } = place(camAt(keys, frame / fps, move));
  return (
    <AbsoluteFill style={{ backgroundColor: "#f4f5f7", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          width: VIEW.w,
          height: VIEW.h,
          transformOrigin: "0 0",
          transform: `scale(${BASE}) translate(${tx}px, ${ty}px) scale(${s})`,
        }}
      >
        <Video
          src={staticFile(src)}
          trimBefore={Math.round(trimBefore * fps)}
          playbackRate={rate}
          muted
          style={{ width: VIEW.w, height: VIEW.h }}
        />
        {children}
      </div>
    </AbsoluteFill>
  );
};

/** A soft glow ring around a real element (footage space). */
export const Glow: React.FC<{ r: Rect; from: number; to?: number; color?: string; radius?: number }> = ({
  r, from, to = 99, color = ACCENT, radius = 14,
}) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.5, to - 0.4, to], [0, 1, 1, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x - 6, top: r.y - 6, width: r.w + 12, height: r.h + 12,
        borderRadius: radius, opacity: o,
        boxShadow: `0 0 0 2px ${color}, 0 0 28px 6px ${color}55`,
      }}
    />
  );
};

/** Dims everything except one rect, so the eye has one place to go. */
export const Spotlight: React.FC<{ r: Rect; from: number; to?: number }> = ({ r, from, to = 99 }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.6, to - 0.5, to], [0, 0.5, 0.5, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x - 8, top: r.y - 8, width: r.w + 16, height: r.h + 16,
        borderRadius: 16, boxShadow: `0 0 0 4000px rgba(244,245,247,${o})`,
      }}
    />
  );
};

/** Covers a real section until its moment, then lifts away (footage space). */
export const Reveal: React.FC<{ r: Rect; at: number; color?: string }> = ({ r, at, color = "#ffffff" }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const p = interpolate(t, [at, at + 0.7], [0, 1], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, background: color,
        opacity: 1 - p, translate: `0px ${-14 * p}px`,
      }}
    />
  );
};

/** A pointer that glides to the real click target and presses (screen space). */
export const Pointer: React.FC<{ keys: Key[]; move?: number; path: { at: number; x: number; y: number }[]; clickAt?: number }> = ({
  keys, move, path, clickAt,
}) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const times = path.map((p) => p.at);
  const x = interpolate(t, times, path.map((p) => p.x), { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
  const y = interpolate(t, times, path.map((p) => p.y), { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
  const pt = toScreen(camAt(keys, t, move), x, y);
  const press = clickAt === undefined ? 0 : interpolate(t, [clickAt - 0.08, clickAt, clickAt + 0.18], [0, 1, 0], clamp);
  const ring = clickAt === undefined ? 0 : interpolate(t, [clickAt, clickAt + 0.6], [0, 1], clamp);
  const appear = interpolate(t, [path[0].at - 0.3, path[0].at], [0, 1], clamp);
  return (
    <>
      {clickAt !== undefined && t >= clickAt && (
        <div
          style={{
            position: "absolute", left: pt.x - 30, top: pt.y - 30, width: 60, height: 60, borderRadius: 30,
            border: `3px solid ${ACCENT}`, opacity: 1 - ring, scale: String(0.4 + ring),
          }}
        />
      )}
      <svg
        width={34} height={34} viewBox="0 0 24 24"
        style={{ position: "absolute", left: pt.x - 4, top: pt.y - 3, opacity: appear, scale: String(1 - press * 0.15), filter: "drop-shadow(0 2px 4px rgba(0,0,0,.3))" }}
      >
        <path d="M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.4 20.3 L11.4 13.7 L17.5 13.7 Z" fill="#111" stroke="#fff" strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </>
  );
};

/** The one sentence of on-screen text for a scene. */
export const Caption: React.FC<{ text: string; from: number; to: number }> = ({ text, from, to }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.6, to - 0.5, to], [0, 1, 1, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: 96, bottom: 84, padding: "20px 30px", borderRadius: 18,
        background: "rgba(255,255,255,0.94)", boxShadow: "0 18px 50px rgba(28,25,23,0.16), 0 0 0 1px rgba(28,25,23,0.06)",
        fontFamily: FONT, fontSize: 44, fontWeight: 600, letterSpacing: -0.6, color: INK,
        opacity: o, translate: `0px ${(1 - o) * 16}px`,
      }}
    >
      {text}
    </div>
  );
};

/** Says a real wait was shortened in the edit - never that it is instant. */
export const WaitBadge: React.FC<{ real: number; from: number; to: number }> = ({ real, from, to }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const o = interpolate(t, [from, from + 0.3, to - 0.3, to], [0, 1, 1, 0], clamp);
  return (
    <div
      style={{
        position: "absolute", right: 64, top: 56, padding: "10px 18px", borderRadius: 999,
        background: "rgba(28,25,23,0.72)", color: "#fff", fontFamily: FONT, fontSize: 24, fontWeight: 500, opacity: o,
      }}
    >
      ⏩ real wait {Math.round(real)} s, shortened
    </div>
  );
};

/** Burned-in review note on frames that must not ship. */
export const DraftNote: React.FC<{ text: string }> = ({ text }) => (
  <div
    style={{
      position: "absolute", left: 0, right: 0, top: 0, padding: "12px 24px", background: "rgba(190,18,60,0.92)",
      color: "#fff", fontFamily: FONT, fontSize: 24, fontWeight: 600, textAlign: "center",
    }}
  >
    {text}
  </div>
);

/** Small reviewer label: which scene and take this is. */
export const SceneTag: React.FC<{ text: string }> = ({ text }) => (
  <div
    style={{
      position: "absolute", left: 24, bottom: 20, fontFamily: FONT, fontSize: 18, color: "rgba(28,25,23,0.45)",
    }}
  >
    {text}
  </div>
);

/**
 * The callback: the real "About them" line from Alex's profile (a crop of the
 * recorded still, not re-typed) lifts out, its interest is marked, and it
 * flies into the real theme chip on the homework panel.
 */
export const Callback: React.FC<{
  start: number;
  chip: { x: number; y: number; w: number; h: number }; // screen px
  crop: Rect; // footage px in the profile still
  mark: Rect; // footage px of "Avengers and superheroes" in that still
}> = ({ start, chip, crop, mark }) => {
  const t = useCurrentFrame() / useVideoConfig().fps - start;
  const k = 1.5; // display scale of the crop
  const appear = interpolate(t, [0, 0.5], [0, 1], { ...clamp, easing: soft });
  const marked = interpolate(t, [0.5, 1.1], [0, 1], { ...clamp, easing: soft });
  const fly = interpolate(t, [1.5, 2.4], [0, 1], { ...clamp, easing: Easing.bezier(0.6, 0, 0.2, 1) });
  const gone = interpolate(t, [2.25, 2.5], [1, 0], clamp);
  const land = interpolate(t, [2.3, 2.6, 3.6], [0, 1, 0.6], clamp);
  const w = crop.w * k, h = crop.h * k;
  const startX = (OUT.w - w) / 2, startY = 250;
  const endScale = Math.min(chip.w / w, 0.5);
  const cx = interpolate(fly, [0, 1], [startX + w / 2, chip.x + chip.w / 2]);
  const cy = interpolate(fly, [0, 1], [startY + h / 2, chip.y + chip.h / 2]);
  const sc = interpolate(fly, [0, 1], [1, endScale]);
  if (t < 0) return null;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute", left: cx - w / 2, top: cy - h / 2, width: w, height: h,
          opacity: appear * gone, scale: String(sc * (0.96 + 0.04 * appear)),
          borderRadius: 18, overflow: "hidden", background: "#fff",
          boxShadow: "0 30px 80px rgba(28,25,23,0.25), 0 0 0 1px rgba(28,25,23,0.08)",
        }}
      >
        <div style={{ position: "absolute", left: -crop.x * k, top: -crop.y * k, width: VIEW.w * k, height: VIEW.h * k }}>
          <Img src={staticFile("stills/alex-about-centered.png")} style={{ width: "100%", height: "100%" }} />
          <div
            style={{
              position: "absolute", left: (mark.x - 4) * k, top: (mark.y - 2) * k, height: (mark.h + 4) * k,
              width: (mark.w + 8) * k * marked, background: "rgba(17,128,106,0.22)", borderRadius: 6,
              borderBottom: `3px solid ${ACCENT}`,
            }}
          />
        </div>
      </div>
      <div
        style={{
          position: "absolute", left: chip.x - 8, top: chip.y - 8, width: chip.w + 16, height: chip.h + 16,
          borderRadius: 14, opacity: land, boxShadow: `0 0 0 3px ${ACCENT}, 0 0 40px 10px ${ACCENT}66`,
        }}
      />
    </AbsoluteFill>
  );
};

/** A production slate for a scene that could not be captured honestly. */
export const BlockedSlate: React.FC<{ title: string; lines: string[] }> = ({ title, lines }) => (
  <AbsoluteFill style={{ background: "#1c1917", color: "#fafaf9", fontFamily: FONT, padding: 140, justifyContent: "center" }}>
    <div style={{ fontSize: 30, color: "#f59e0b", fontWeight: 600, letterSpacing: 1 }}>NOT CAPTURED - PRODUCT BLOCKER</div>
    <div style={{ fontSize: 64, fontWeight: 700, marginTop: 18, letterSpacing: -1 }}>{title}</div>
    {lines.map((l, i) => (
      <div key={i} style={{ fontSize: 32, marginTop: i === 0 ? 40 : 14, color: "#d6d3d1", maxWidth: 1500, lineHeight: 1.35 }}>
        {l}
      </div>
    ))}
  </AbsoluteFill>
);
