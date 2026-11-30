// Brand pieces for the how-to video: the app's own font (Figtree, copied from
// the app's build), colours from the app's globals.css, and the "A" mark as
// the app header draws it. Cards are editorial, not product UI.
import React from "react";
import { AbsoluteFill, cancelRender, continueRender, delayRender, Easing, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const C = {
  bg: "#f5f6f8",
  surface: "#ffffff",
  ink: "#12151b",
  muted: "#5b6270",
  line: "#e4e7ec",
  accent: "#0f7b63",
  accentDeep: "#0a5c4a",
  accentSoft: "#e7f4ef",
  warn: "#9a4a06",
};
export const UI = 'Figtree, "SF Pro Display", -apple-system, sans-serif';

const handle = delayRender("Figtree");
const face = new FontFace("Figtree", `url(${staticFile("fonts/figtree.woff2")}) format("woff2")`, { weight: "300 900" });
face.load().then((f) => { document.fonts.add(f); continueRender(handle); }).catch((e) => cancelRender(e));

export const soft = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const useT = () => useCurrentFrame() / useVideoConfig().fps;

/** The name as text only (no mark), as the user asked for every card. */
export const Logo: React.FC<{ size?: number; onDark?: boolean }> = ({ size = 96, onDark = true }) => (
  <div style={{ fontFamily: UI, fontSize: size * 1.0, fontWeight: 800, letterSpacing: -size * 0.035, lineHeight: 1, color: onDark ? "#fff" : C.ink }}>
    aloudli
  </div>
);

/** Deep accent field with a slow light, for the opening and the close. */
export const BrandField: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const t = useT();
  const x = 50 + Math.sin(t * 0.35) * 8, y = 38 + Math.cos(t * 0.3) * 6;
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1200px 800px at ${x}% ${y}%, #17977a 0%, ${C.accent} 38%, ${C.accentDeep} 100%)`,
        alignItems: "center", justifyContent: "center",
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

/** 2 s chapter card: the same design for every chapter. */
export const TitleCard: React.FC<{ id: string; title: string; dur?: number }> = ({ id, title, dur = 2 }) => {
  const t = useT();
  const inP = interpolate(t, [0, 0.55], [0, 1], { ...clamp, easing: soft });
  const out = interpolate(t, [dur - 0.35, dur], [1, 0], clamp);
  const bar = interpolate(t, [0.2, 0.9], [0, 1], { ...clamp, easing: soft });
  return (
    <AbsoluteFill style={{ background: C.bg, justifyContent: "center", paddingLeft: 200, fontFamily: UI, opacity: out }}>
      <div style={{ opacity: inP, translate: `0px ${(1 - inP) * 18}px` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <Logo size={44} onDark={false} />
          <div style={{ width: 2, height: 40, background: C.line }} />
          <div style={{ fontSize: 34, fontWeight: 700, color: C.accent, letterSpacing: 1 }}>{id}</div>
        </div>
        <div style={{ fontSize: 92, fontWeight: 800, color: C.ink, letterSpacing: -2.2, marginTop: 34, lineHeight: 1.05 }}>{title}</div>
        <div style={{ height: 8, width: 220 * bar, background: C.accent, borderRadius: 4, marginTop: 34 }} />
      </div>
    </AbsoluteFill>
  );
};

/** 2 s end card for a standalone chapter: what comes next. */
export const EndCard: React.FC<{ next?: string; dur?: number }> = ({ next, dur = 2 }) => {
  const t = useT();
  const o = interpolate(t, [0, 0.4, dur - 0.3, dur], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center", fontFamily: UI, opacity: o }}>
      <Logo size={64} onDark={false} />
      {next && (
        <div style={{ marginTop: 40, fontSize: 34, color: C.muted, fontWeight: 600 }}>
          Next: <span style={{ color: C.ink }}>{next}</span>
        </div>
      )}
    </AbsoluteFill>
  );
};

/** The one short line of on-screen text for a chapter. */
export type LinePos = "left" | "right";
export const Line: React.FC<{ text: string; from: number; to: number; pos?: LinePos }> = ({ text, from, to, pos = "left" }) => {
  const t = useT();
  const o = interpolate(t, [from, from + 0.6, to - 0.5, to], [0, 1, 1, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", ...(pos === "left" ? { left: 96 } : { right: 96 }), bottom: 72, padding: "18px 28px", borderRadius: 16,
        background: "rgba(255,255,255,0.95)", boxShadow: "0 18px 50px rgba(18,21,27,0.16), 0 0 0 1px rgba(18,21,27,0.06)",
        fontFamily: UI, fontSize: 40, fontWeight: 700, letterSpacing: -0.6, color: C.ink,
        opacity: o, translate: `0px ${(1 - o) * 16}px`,
      }}
    >
      {text}
    </div>
  );
};

/** A tutor tip, small and calm, top-left. */
export const Tip: React.FC<{ text: string; from: number; to: number }> = ({ text, from, to }) => {
  const t = useT();
  const o = interpolate(t, [from, from + 0.5, to - 0.4, to], [0, 1, 1, 0], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: 96, top: 72, maxWidth: 820, padding: "16px 24px", borderRadius: 14,
        background: C.accentSoft, color: C.accentDeep, fontFamily: UI, fontSize: 28, fontWeight: 600, lineHeight: 1.35,
        boxShadow: "0 0 0 1px rgba(15,123,99,0.18)", opacity: o, translate: `0px ${(1 - o) * -10}px`,
      }}
    >
      <span style={{ fontWeight: 800 }}>Tip · </span>{text}
    </div>
  );
};

/** Says a real wait was shortened - the video never claims it is instant. */
export const Faster: React.FC<{ real: number; from: number; to: number }> = ({ real, from, to }) => {
  const t = useT();
  const o = interpolate(t, [from, from + 0.3, to - 0.3, to], [0, 1, 1, 0], clamp);
  return (
    <div
      style={{
        position: "absolute", right: 64, top: 56, padding: "10px 20px", borderRadius: 999,
        background: "rgba(18,21,27,0.72)", color: "#fff", fontFamily: UI, fontSize: 26, fontWeight: 600, opacity: o,
      }}
    >
      ⏩ sped up · real wait {Math.round(real)} s
    </div>
  );
};
