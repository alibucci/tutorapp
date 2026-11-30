// The 85-second demo film (script v1.1, 14 Nov 2026). Ten scenes at fixed
// lengths. Every product pixel is recorded footage or a recorded still from the
// live demo account (the how-to takes, plus d-d3mia-take1 for Mia's preview).
// Editorial layers only: captions, glows, cards, the callback, the logo.
import { Audio } from "@remotion/media";
import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile } from "remotion";
import { camAt, Key, OUT, Rect, toScreen } from "../camera";
import { BrandField, C, clamp, Line, Logo, soft, UI, useT } from "../howto/brand";
import { EVENTS } from "../howto/events.gen";
import { Clip, clipLen, Clips, Cover, FPS, Glow, Reveal, safe } from "../howto/kit";
import { Soundtrack, Span } from "../howto/soundtrack";
import { VO } from "./vo.gen";

// ------------------------------------------------------------ helpers
const at = (take: string, label: string, n = 0) => {
  const hits = EVENTS[take]?.events.filter((e) => e.label === label) ?? [];
  if (!hits[n]) throw new Error(`No "${label}" in ${take}`);
  return hits[n].t;
};
const pt = (take: string, label: string, click = false, n = 0) => {
  const e = EVENTS[take].events.filter((x) => x.label === label)[n];
  if (!e) throw new Error(`No "${label}" in ${take}`);
  const x = e.x ?? (e.rect ? e.rect.x + e.rect.w / 2 : 800);
  const y = e.y ?? (e.rect ? e.rect.y + e.rect.h / 2 : 450);
  return { t: e.t, x, y, click };
};
const press = (take: string, label: string, n = 0) => [pt(take, `hover:${label}`, false, n), pt(take, `click:${label}`, true, n)];
const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** An accent underline that draws across a phrase (footage space). */
const Mark: React.FC<{ r: Rect; from: number }> = ({ r, from }) => {
  const t = useT();
  const p = interpolate(t, [from, from + 0.6], [0, 1], { ...clamp, easing: soft });
  return (
    <div
      style={{
        position: "absolute", left: r.x - 3, top: r.y, width: (r.w + 6) * p, height: r.h, borderRadius: 4,
        background: "rgba(15,123,99,0.16)", borderBottom: `2.5px solid ${C.accent}`,
      }}
    />
  );
};

/** Sets the last clip's rate so the clips fill exactly `dur` seconds. */
function fill(clips: Clip[], dur: number, name = ""): Clip[] {
  let head = clips.slice(0, -1);
  const last = safe(clips[clips.length - 1]);
  const natural = clipLen(last);
  let used = head.reduce((s, c) => s + clipLen(c), 0);
  // the last clip keeps at least 70% of its natural length; the others speed up if needed
  const room = Math.max(0.7 * natural, 1);
  if (used > dur - room) {
    const k = used / (dur - room);
    head = head.map((c) => ({ ...c, rate: (c.rate ?? 1) * k }));
    used = head.reduce((s, c) => s + clipLen(c), 0);
  }
  const left = dur - used;
  const out = [...head, { ...last, rate: (last.to - last.from) / left }];
  if (typeof console !== "undefined")
    console.log(`[fill] ${name} ` + out.map((c) => `${clipLen(c).toFixed(2)}s@${(c.rate ?? 1).toFixed(2)}x`).join(" + ") + ` (last natural ${natural.toFixed(2)})`);
  return out;
}
/** Local start (s) of clip i. */
const startOf = (clips: Clip[], i: number) => clips.slice(0, i).reduce((s, c) => s + clipLen(c), 0);

/** A rect of a recorded still (CSS px; the PNG is 2x), shown `k` times. */
const Crop: React.FC<{ src: string; r: Rect; k: number; style?: React.CSSProperties }> = ({ src, r, k, style }) => (
  <div style={{ position: "relative", width: r.w * k, height: r.h * k, overflow: "hidden", ...style }}>
    <Img src={staticFile(src)} style={{ position: "absolute", left: -r.x * k, top: -r.y * k, width: 1600 * k }} />
  </div>
);

const Voice: React.FC<{ id: string; at: number }> = ({ id, at: from }) => (
  <Sequence from={Math.round(from * FPS)} name={`voice ${id}`}>
    <Audio src={staticFile(VO[id].file)} trimBefore={Math.round(VO[id].skip * FPS)} volume={0.89} />
  </Sequence>
);

const TAKE = {
  c12: "hd-c1c2-take4",
  c34: "hd-c3c4-take1",
  review: "hd-review-take1",
  c7: "hd-review-c7-take3",
  send: "h-c8-send-hd2",
  play: "h-c9-play-hd2",
  results: "h-c8-results-c11-home-hd2",
};

// ------------------------------------------------------------ scene lengths
export const SCENES = [
  { id: "S1", len: 5 },
  { id: "S2", len: 9 },
  { id: "S3", len: 10 },
  { id: "S4", len: 9 },
  { id: "S5", len: 7 },
  { id: "S6", len: 12 },
  { id: "S7", len: 15 },
  { id: "S8", len: 9 },
  { id: "S9", len: 5 },
  { id: "S10", len: 4 },
] as const;
const startAt = (id: string) => SCENES.slice(0, SCENES.findIndex((s) => s.id === id)).reduce((s, x) => s + x.len, 0);
export const DEMO_FRAMES = SCENES.reduce((s, x) => s + x.len, 0) * FPS;

// Narration: scene and second within it.
const LINES: { id: string; scene: string; at: number }[] = [
  { id: "D2", scene: "S2", at: 0.4 },
  { id: "D3", scene: "S3", at: 0.4 },
  { id: "D4", scene: "S4", at: 0.3 },
  { id: "D5", scene: "S5", at: 0.3 },
  { id: "D6", scene: "S6", at: 1.2 },
  { id: "D7", scene: "S7", at: 0.5 },
  { id: "D8", scene: "S8", at: 0.4 },
  { id: "D9", scene: "S9", at: 0.4 },
  { id: "D10", scene: "S10", at: 0.6 },
];

// ------------------------------------------------------------ S1 opening
const Opening: React.FC = () => {
  const t = useT();
  const a = interpolate(t, [0.2, 1.0], [0, 1], { ...clamp, easing: soft });
  const b = interpolate(t, [1.3, 2.1], [0, 1], { ...clamp, easing: soft });
  const logo = interpolate(t, [2.3, 3.0], [0, 1], { ...clamp, easing: soft });
  const drift = interpolate(t, [0, 4], [0, -14], clamp);
  // step into the product: the real home screen grows out of the centre
  const step = interpolate(t, [3.7, 5], [0, 1], { ...clamp, easing: Easing.bezier(0.5, 0, 0.2, 1) });
  return (
    <AbsoluteFill>
      <BrandField>
        <div style={{ textAlign: "center", fontFamily: UI, translate: `0px ${drift}px`, opacity: 1 - step, scale: String(1 + step * 0.4) }}>
          <div style={{ fontSize: 84, fontWeight: 800, color: "#fff", letterSpacing: -2.2, opacity: a, translate: `0px ${(1 - a) * 24}px` }}>
            Every student learns differently.
          </div>
          <div style={{ fontSize: 60, fontWeight: 600, color: "rgba(255,255,255,0.85)", letterSpacing: -1.2, marginTop: 26, opacity: b, translate: `0px ${(1 - b) * 20}px` }}>
            Remembering how is the hard part.
          </div>
          <div style={{ marginTop: 64, display: "flex", justifyContent: "center", opacity: logo }}>
            <Logo size={64} />
          </div>
        </div>
      </BrandField>
      <AbsoluteFill style={{ opacity: step, scale: String(0.55 + 0.45 * step), borderRadius: 24 * (1 - step), overflow: "hidden", background: C.bg }}>
        <Img src={staticFile("stills/demo/home.png")} style={{ width: OUT.w }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ S2 describe the student
function s2(): Clip[] {
  const A = TAKE.c12;
  return fill([
    {
      take: A, from: at(A, "add-student-page") + 0.2, to: at(A, "scroll:About them"), rate: 4.6,
      cam: [{ at: 0, r: R(270, 160, 600, 220), pad: 1.05 }],
      pointer: [...press(A, "field:Name"), ...press(A, "field:Age"), ...press(A, "English level"), ...press(A, "Goal")],
    },
    {
      take: A, from: at(A, "hover:field:About them") - 0.2, to: at(A, "still:c2-form") - 0.2, rate: 1.7,
      cam: [
        { at: 0, r: R(289, 380, 560, 130), pad: 1.15 },
      ],
      layers: (
        <>
          <Glow r={R(293, 400, 534, 99)} from={0.2} to={3.4} />
          <Mark r={R(380, 411, 200, 25)} from={2.3} />
        </>
      ),
      pointer: [...press(A, "field:About them")],
    },
    {
      take: A, from: at(A, "look-line") - 1.2, to: at(A, "still:c2-alex") - 0.2, rate: 1.4,
      cam: [
        { at: 0, r: R(289, 100, 598, 140), pad: 1.2 },
        { at: 1.6, r: R(289, 425, 598, 70), pad: 1.25 },
      ],
      layers: <Glow r={R(289, 431, 598, 64)} from={1.6} to={9} />,
    },
  ], 9, "S2");
}

// ------------------------------------------------------------ S3 different learners
type Learner = { page: string; dy: number; hw: string; hwR: Rect; hwFrom: number };
const LEARNERS: Learner[] = [
  // Mia, 6: short tasks, a game look (Rabbit garden dance), preview of her first task
  { page: "stills/demo/mia-page.png", dy: 0, hw: "stills/demo/mia-task.png", hwR: R(576, 150, 448, 362), hwFrom: 1.0 },
  // Leo, 11: plain, no game; games from "loves basketball"
  { page: "stills/demo/leo-page.png", dy: -36, hw: "stills/demo/leo-games.png", hwR: R(912, 160, 432, 262), hwFrom: 1.0 },
  // Sam (and Lin), adults, goal Accent: the pronunciation result the app returned
  { page: "stills/demo/sam-page.png", dy: 0, hw: "stills/demo/sam-score.png", hwR: R(576, 272, 448, 262), hwFrom: 1.0 },
];
const CARD_W = 520;
const LearnerCard: React.FC<{ l: Learner; i: number; t0: number }> = ({ l, i, t0 }) => {
  const t = useT() - t0;
  const inP = interpolate(t, [0, 0.8], [0, 1], { ...clamp, easing: soft });
  const hw = interpolate(t, [l.hwFrom, l.hwFrom + 0.7], [0, 1], { ...clamp, easing: soft });
  const k = CARD_W / 598;
  const kh = CARD_W / l.hwR.w;
  const src = (y: number) => y + l.dy;
  return (
    <div
      style={{
        position: "absolute", left: 120 + i * (CARD_W + 50), top: 96, width: CARD_W + 32, padding: 16, borderRadius: 26,
        background: "#fff", boxShadow: "0 24px 70px rgba(18,21,27,0.14), 0 0 0 1px rgba(18,21,27,0.06)",
        opacity: inP, translate: `${(1 - inP) * 260}px 0px`,
      }}
    >
      <Crop src={l.page} r={R(268, src(146), 440, 76)} k={k} />
      <Crop src={l.page} r={R(289, src(390), 598, 78)} k={k} style={{ marginTop: 4 }} />
      <Crop src={l.page} r={R(289, src(486), 598, 76)} k={k} style={{ marginTop: 4 }} />
      <Crop src={l.page} r={R(289, src(830), 598, 62)} k={k} style={{ marginTop: 4, borderRadius: 10 }} />
      <div style={{ marginTop: 16, borderRadius: 16, overflow: "hidden", opacity: hw, translate: `0px ${(1 - hw) * 20}px`, boxShadow: "0 0 0 1px rgba(18,21,27,0.08)" }}>
        <Crop src={l.hw} r={l.hwR} k={kh} />
      </div>
    </div>
  );
};
const Learners: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    {LEARNERS.map((l, i) => <LearnerCard key={i} l={l} i={i} t0={0.3 + i * 2.6} />)}
    <Line text="Same tutor. Different learners." from={8.0} to={9.9} pos="right" />
  </AbsoluteFill>
);

// ------------------------------------------------------------ S4 capture the lesson
function s4(): Clip[] {
  const B = TAKE.c34;
  return fill([
    {
      take: B, from: at(B, "hover:New lesson") - 0.2, to: at(B, "click:Set up the mic") + 0.4, rate: 3.6,
      cam: [
        { at: 0, r: R(260, 80, 540, 500), pad: 1.05 },
        { at: 2.4, r: R(260, 470, 540, 420), pad: 1.05 },
      ],
      layers: <Glow r={R(272, 750, 512, 60)} from={2.4} to={3.4} />,
      pointer: [...press(B, "New lesson"), ...press(B, "Student"), ...press(B, "field:Lesson"), { t: at(B, "setting-online"), x: 460, y: 772 }, ...press(B, "Set up the mic")],
    },
    {
      // recording: waveform, the live line, the clock running (sped up)
      take: B, from: at(B, "click:Start lesson") + 0.5, to: at(B, "clock-check") - 1, rate: 10,
      faster: Math.round(at(B, "clock-check") - at(B, "click:Start lesson")),
      cam: [{ at: 0, r: R(272, 650, 760, 250), pad: 1.02 }],
    },
    {
      take: B, from: at(B, "hover:Finish & review") - 0.2, to: at(B, "debrief-page") - 0.3, rate: 1.2,
      cam: [{ at: 0, r: R(272, 400, 1056, 340), pad: 1.05 }],
      pointer: [...press(B, "Finish & review"), ...press(B, "confirm Finish & review")],
    },
  ], 9, "S4");
}

// ------------------------------------------------------------ S5 debrief
function s5(): Clip[] {
  const B = TAKE.c34;
  return fill([
    {
      take: B, from: at(B, "prompt:1") - 0.1, to: at(B, "prompt:2") + 1.2, rate: 2.6,
      cam: [{ at: 0, r: R(272, 300, 1056, 480), pad: 1.03 }],
    },
    {
      take: B, from: at(B, "prompt:2") + 1.2, to: at(B, "type:struggled fix") - 0.4, rate: 14,
      faster: Math.round(at(B, "click:Finish") - at(B, "prompt:2")),
      cam: [{ at: 0, r: R(272, 300, 1056, 480), pad: 1.03 }],
    },
    {
      // the answers, with "goed" in the tutor's own words
      take: B, from: at(B, "type:struggled fix") - 0.4, to: at(B, "still:c4-answers") + 0.5, rate: 1,
      cam: [{ at: 0, r: R(272, 380, 1056, 140), pad: 1.1 }],
      layers: <Glow r={R(272, 401, 1056, 99)} from={0.3} to={9} color={C.warn} />,
    },
  ], 7, "S5");
}

// ------------------------------------------------------------ S6 summary
function s6(): Clip[] {
  const Rv = TAKE.review;
  const done = at(Rv, "writing-done");
  const reveal = [R(288, 436, 568, 86), R(288, 532, 568, 80), R(288, 622, 568, 124), R(288, 756, 568, 80)];
  return fill([
    {
      take: Rv, from: at(Rv, "writing-start") + 0.3, to: done, rate: 7,
      faster: Math.round(done - at(Rv, "writing-start")),
      cam: [{ at: 0, r: R(272, 360, 620, 300), pad: 1.05 }],
      layers: <Cover r={R(892, 330, 720, 600)} />,
    },
    {
      // finished summary, revealed a section at a time, then Struggled, then Next lesson
      take: Rv, from: done + 0.3, to: done + 4.6, rate: 0.4,
      cam: [
        { at: 0, r: R(272, 370, 620, 530), pad: 1.02 },
        { at: 4.4, r: R(290, 622, 566, 124), pad: 1.2, dy: 40 },
        { at: 7.4, r: R(290, 756, 566, 80), pad: 1.35, dy: 40 },
      ],
      layers: (
        <>
          <Cover r={R(892, 330, 720, 600)} />
          {reveal.map((r, i) => <Reveal key={i} r={r} at={0.3 + i * 0.7} />)}
          <Glow r={R(292, 669, 560, 72)} from={4.4} to={7.2} color={C.warn} />
          <Glow r={R(292, 800, 500, 32)} from={7.6} to={12} />
        </>
      ),
    },
  ], 12, "S6");
}

// ------------------------------------------------------------ S7 homework (the key scene)
const S7_CHIP_CAM: Key[] = [{ at: 0, r: R(905, 400, 430, 320), pad: 1.08 }];
const S7_CHIP = R(930, 446, 254, 42); // "Superhero City (theirs)" in footage px
function s7(): Clip[] {
  const G = TAKE.c7, S = TAKE.send;
  const leftCover = <Cover r={R(0, 56, 892, 900)} />;
  return fill([
    {
      take: G, from: at(G, "scroll:Homework") + 2.4, to: at(G, "click:Build games") + 0.4, rate: 1.2,
      cam: [{ at: 0, r: R(905, 80, 430, 340), pad: 1.05 }],
      layers: leftCover,
      pointer: [...press(G, "Build games")],
    },
    {
      take: G, from: at(G, "click:Build games") + 0.4, to: at(G, "build-done:1"), rate: 34,
      faster: Math.round(at(G, "build-done:1") - at(G, "click:Build games")),
      cam: [{ at: 0, r: R(905, 80, 430, 340), pad: 1.05 }],
      layers: leftCover,
    },
    {
      // three games, from today's mistakes
      take: G, from: at(G, "build-done:1"), to: at(G, "scroll:tip") - 0.1, rate: 1.1,
      cam: [{ at: 0, r: R(905, 80, 430, 360), pad: 1.05 }],
      layers: (
        <>
          {leftCover}
          <Glow r={R(933, 191, 374, 64)} from={0.1} to={1.2} />
          <Glow r={R(933, 264, 374, 64)} from={0.9} to={2.0} />
          <Glow r={R(933, 337, 374, 64)} from={1.7} to={2.9} />
        </>
      ),
    },
    {
      // the tip, in the child's words
      take: G, from: at(G, "scroll:tip") + 2.5, to: at(G, "tip-after") + 0.1, rate: 1.6,
      cam: [{ at: 0, r: R(905, 380, 430, 180), pad: 1.1 }],
      layers: leftCover,
      pointer: [...press(G, "field:Tip")],
    },
    {
      // the student's own theme (the callback lands here), then Preview
      take: G, from: at(G, "how-alex") - 1.2, to: at(G, "click:Preview") + 0.5, rate: 0.75,
      cam: S7_CHIP_CAM,
      layers: <>{leftCover}</>,
      pointer: [...press(G, "Preview")],
    },
    {
      take: G, from: at(G, "click:preview start") + 1.2, to: at(G, "follow:main") - 0.2, rate: 1,
      cam: [{ at: 0, r: R(560, 130, 480, 400), pad: 1.05 }],
    },
    {
      take: S, from: at(S, "status-before") - 1.0, to: at(S, "still:c8-sent"), rate: 1,
      cam: [
        { at: 0, r: R(905, 600, 430, 280), pad: 1.08 },
        { at: 2.4, r: R(905, 70, 430, 240), pad: 1.1 },
      ],
      layers: (
        <>
          <Cover r={R(0, 0, 892, 900)} />
          <Glow r={R(1232, 88, 100, 28)} from={2.9} to={9} />
        </>
      ),
      pointer: [...press(S, "Send to Alex")],
    },
  ], 15, "S7");
}

/**
 * The callback: the real "About them" line from Alex's profile (a crop of the
 * recorded still) lifts out, "Avengers and superheroes" is marked, and it
 * flies into the real theme chip.
 */
const ABOUT = R(289, 482, 598, 130); // footage px in alex-page.png (full page)
const MARK = R(374, 521, 202, 26);
const Callback: React.FC<{ start: number; chip: Rect }> = ({ start, chip }) => {
  const t = useT() - start;
  if (t < 0 || t > 3.2) return null;
  const k = 1.4;
  const appear = interpolate(t, [0, 0.45], [0, 1], { ...clamp, easing: soft });
  const marked = interpolate(t, [0.45, 1.0], [0, 1], { ...clamp, easing: soft });
  const fly = interpolate(t, [1.4, 2.3], [0, 1], { ...clamp, easing: Easing.bezier(0.6, 0, 0.2, 1) });
  const gone = interpolate(t, [2.15, 2.4], [1, 0], clamp);
  const land = interpolate(t, [2.2, 2.5, 3.2], [0, 1, 0], clamp);
  const w = ABOUT.w * k, h = ABOUT.h * k;
  const sx = OUT.w / 2, sy = 760;
  const cx = interpolate(fly, [0, 1], [sx, chip.x + chip.w / 2]);
  const cy = interpolate(fly, [0, 1], [sy, chip.y + chip.h / 2]);
  const sc = interpolate(fly, [0, 1], [1, Math.min(chip.w / w, 0.4)]);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: `rgba(245,246,248,${0.6 * appear * gone})` }} />
      <div
        style={{
          position: "absolute", left: cx - w / 2, top: cy - h / 2, width: w, height: h, borderRadius: 18, overflow: "hidden",
          background: "#fff", opacity: appear * gone, scale: String(sc * (0.96 + 0.04 * appear)),
          boxShadow: "0 30px 80px rgba(18,21,27,0.25), 0 0 0 1px rgba(18,21,27,0.08)",
        }}
      >
        <div style={{ position: "absolute", left: -ABOUT.x * k, top: -ABOUT.y * k, width: 1600 * k }}>
          <Img src={staticFile("stills/demo/alex-page.png")} style={{ width: "100%" }} />
          <div
            style={{
              position: "absolute", left: (MARK.x - 4) * k, top: (MARK.y - 2) * k, height: (MARK.h + 4) * k,
              width: (MARK.w + 8) * k * marked, background: "rgba(15,123,99,0.2)", borderRadius: 6, borderBottom: `3px solid ${C.accent}`,
            }}
          />
        </div>
      </div>
      <div
        style={{
          position: "absolute", left: chip.x - 8, top: chip.y - 8, width: chip.w + 16, height: chip.h + 16,
          borderRadius: 14, opacity: land, boxShadow: `0 0 0 3px ${C.accent}, 0 0 40px 10px ${C.accent}66`,
        }}
      />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ S8 the student's side
function s8(): Clip[] {
  const Y = TAKE.play;
  return fill([
    {
      take: Y, from: at(Y, "start-card") - 0.2, to: at(Y, "click:go: power up") + 0.5, rate: 3.2,
      cam: [{ at: 0, r: R(560, 40, 480, 420), pad: 1.05 }],
      pointer: [...press(Y, "go: power up")],
    },
    {
      take: Y, from: at(Y, "click:go: power up") + 1.6, to: at(Y, "click:round next") - 0.2, rate: 2,
      cam: [{ at: 0, r: R(560, 40, 480, 560), pad: 1.03 }],
      pointer: [...press(Y, "choose pick")],
    },
    {
      take: Y, from: at(Y, "hover:tile iron") - 0.6, to: at(Y, "click:build submit") + 2.4, rate: 5,
      cam: [{ at: 0, r: R(560, 40, 480, 560), pad: 1.03 }],
    },
    {
      // the real completion screen
      take: Y, from: at(Y, "played") - 0.6, to: at(Y, "still:c9-end"), rate: 1.4,
      cam: [{ at: 0, r: R(455, 20, 380, 360), pad: 1.05 }],
    },
  ], 9, "S8");
}

// ------------------------------------------------------------ S9 the tutor stays informed
// The real email the app sent when Alex finished (user's Gmail screenshot,
// public/stills/demo/email-raw.png, 3024x1964). Only the message itself is
// shown: no mail-app logo, sidebar, labels, avatar or address.
const EMAIL = R(536, 320, 1204, 760); // px of the screenshot
const SCORE = R(696, 664, 240, 44); // "15 of 18 right"
const EmailCard: React.FC = () => {
  const t = useT();
  const W = 1150, k = W / EMAIL.w;
  const inP = interpolate(t, [0, 0.6], [0, 1], { ...clamp, easing: soft });
  const z = interpolate(t, [0.6, 2.6], [1, 1.06], clamp);
  const g = interpolate(t, [0.9, 1.3], [0, 1], { ...clamp, easing: soft });
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          position: "relative", width: W, height: EMAIL.h * k, marginTop: -70, borderRadius: 22, overflow: "hidden", background: "#fff",
          boxShadow: "0 30px 90px rgba(18,21,27,0.18), 0 0 0 1px rgba(18,21,27,0.07)",
          opacity: inP, translate: `0px ${(1 - inP) * -120}px`, scale: String(z * (0.96 + 0.04 * inP)),
        }}
      >
        <Img src={staticFile("stills/demo/email-raw.png")} style={{ position: "absolute", left: -EMAIL.x * k, top: -EMAIL.y * k, width: 3024 * k }} />
        <div
          style={{
            position: "absolute", left: (SCORE.x - EMAIL.x) * k - 8, top: (SCORE.y - EMAIL.y) * k - 6, width: SCORE.w * k + 16, height: SCORE.h * k + 12,
            borderRadius: 10, opacity: g, boxShadow: `0 0 0 2.5px ${C.accent}, 0 0 26px 6px ${C.accent}44`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

/** The real home screen (recorded still): "Alex finished the homework", zoomed in. */
const HomeRow: React.FC = () => {
  const t = useT();
  const z = interpolate(t, [0, 2.4], [1.25, 1.45], { ...clamp, easing: soft });
  const fade = interpolate(t, [0, 0.25], [0, 1], clamp);
  const row = R(272, 443, 1056, 67); // CSS px of the still
  const k = OUT.w / 1600; // still width -> frame width
  const cx = (row.x + row.w / 2) * k, cy = (row.y + row.h / 2) * k;
  const g = interpolate(t, [0.3, 0.8], [0, 1], { ...clamp, easing: soft });
  return (
    <AbsoluteFill style={{ background: C.bg, opacity: fade, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: OUT.w, transformOrigin: "0 0", transform: `translate(${OUT.w / 2 - cx * z}px, ${OUT.h / 2 - 60 - cy * z}px) scale(${z})` }}>
        <Img src={staticFile("stills/demo/home.png")} style={{ width: OUT.w, display: "block" }} />
        <div
          style={{
            position: "absolute", left: row.x * k - 6, top: row.y * k - 6, width: row.w * k + 12, height: row.h * k + 12, borderRadius: 14,
            opacity: g, boxShadow: `0 0 0 2.5px ${C.accent}, 0 0 30px 8px ${C.accent}44`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ S10 close
const Close: React.FC = () => {
  const t = useT();
  const in0 = interpolate(t, [0, 0.5], [0, 1], clamp);
  const a = interpolate(t, [0.2, 1.0], [0, 1], { ...clamp, easing: soft });
  const b = interpolate(t, [0.9, 1.7], [0, 1], { ...clamp, easing: soft });
  return (
    <AbsoluteFill style={{ opacity: in0 }}>
      <BrandField>
        <div style={{ textAlign: "center", fontFamily: UI }}>
          <div style={{ display: "flex", justifyContent: "center", opacity: a, scale: String(0.94 + 0.06 * a) }}>
            <Logo size={120} />
          </div>
          <div style={{ marginTop: 52, fontSize: 52, fontWeight: 700, color: "#fff", letterSpacing: -1, opacity: b, translate: `0px ${(1 - b) * 16}px` }}>
            Make every lesson count.
          </div>
        </div>
      </BrandField>
    </AbsoluteFill>
  );
};

/** Draft marker while any narration is still the Mac voice. */
const DraftMark: React.FC = () =>
  Object.values(VO).some((v) => v.draft) ? (
    <div style={{ position: "absolute", left: 20, top: 14, fontFamily: UI, fontSize: 18, fontWeight: 700, color: "rgba(154,74,6,0.75)" }}>
      DRAFT · placeholder voice
    </div>
  ) : null;

// ------------------------------------------------------------ the film
const ClipScene: React.FC<{ clips: Clip[]; line?: { text: string; from: number; to?: number; pos?: "left" | "right" }; len: number; children?: React.ReactNode }> = ({
  clips, line, len, children,
}) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Clips clips={clips} />
    {children}
    {line && <Line text={line.text} from={line.from} to={line.to ?? len - 0.15} pos={line.pos} />}
  </AbsoluteFill>
);

export const DemoFilm: React.FC = () => {
  const c2 = s2(), c4 = s4(), c5 = s5(), c6 = s6(), c7 = s7(), c8 = s8();
  // where the theme chip sits on screen during S7's theme clip
  const iChip = 4;
  const chipCam = camAt(S7_CHIP_CAM, 0);
  const p0 = toScreen(chipCam, S7_CHIP.x, S7_CHIP.y), p1 = toScreen(chipCam, S7_CHIP.x + S7_CHIP.w, S7_CHIP.y + S7_CHIP.h);
  const chip = { x: p0.x, y: p0.y, w: p1.x - p0.x, h: p1.y - p0.y };
  const body: Record<string, React.ReactNode> = {
    S1: <Opening />,
    S2: <ClipScene clips={c2} len={9} line={{ text: "Tell it who they are, once.", from: 0.6, pos: "right" }} />,
    S3: <Learners />,
    S4: <ClipScene clips={c4} len={9} line={{ text: "Online or in the room.", from: 0.6, pos: "right" }} />,
    S5: <ClipScene clips={c5} len={7} line={{ text: "One minute, in your words.", from: 0.5, pos: "right" }} />,
    S6: <ClipScene clips={c6} len={12} line={{ text: "What was hard, in their own words.", from: 4.6, pos: "right" }} />,
    S7: (
      <ClipScene clips={c7} len={15} line={{ text: "Homework made for them.", from: startOf(c7, 5), pos: "left" }}>
        <Callback start={startOf(c7, iChip) + 0.1} chip={chip} />
      </ClipScene>
    ),
    S8: <ClipScene clips={c8} len={9} line={{ text: "Practice made for them.", from: 0.5, pos: "right" }} />,
    S9: (
      <AbsoluteFill style={{ background: C.bg }}>
        <EmailCard />
        <Sequence from={Math.round(2.6 * FPS)}>
          <HomeRow />
        </Sequence>
        <Line text="You see how it went." from={0.5} to={4.85} />
      </AbsoluteFill>
    ),
    S10: <Close />,
  };
  const voice: Span[] = LINES.map((l) => ({ from: startAt(l.scene) + l.at, to: startAt(l.scene) + l.at + VO[l.id].seconds }));
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {SCENES.map((s) => (
        <Sequence key={s.id} from={Math.round(startAt(s.id) * FPS)} durationInFrames={s.len * FPS} name={s.id}>
          {body[s.id]}
          {LINES.filter((l) => l.scene === s.id).map((l) => <Voice key={l.id} id={l.id} at={l.at} />)}
        </Sequence>
      ))}
      <Soundtrack voice={voice} openEnd={5} fadeOutAt={startAt("S10") + 0.5} fadeOutLen={3.4} />
      <DraftMark />
    </AbsoluteFill>
  );
};
