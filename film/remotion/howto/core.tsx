// The core video, C0-C12. Every product pixel is recorded footage from the
// live site (demo account), captured at true 2x; see notes/howto and
// raw/<take>/events.json. Clip times are found by event label, so a retake
// only needs its take name changed here.
import { Audio } from "@remotion/media";
import React from "react";
import { AbsoluteFill, interpolate, Sequence, staticFile } from "remotion";
import { BrandField, C, clamp, Logo, soft, UI, useT } from "./brand";
import { EVENTS } from "./events.gen";
import { Chapter, chapterLen, ChapterView, Clip, clipStart, Cover, FPS, Glow, Reveal, TITLE } from "./kit";
import { Soundtrack, Span } from "./soundtrack";
import { VO_SECONDS } from "./vo-durations";

export const TAKES = {
  c12: "hd-c1c2-take4",
  c34: "hd-c3c4-take1",
  review: "hd-review-take1",
  c7: "hd-review-c7-take3",
  c10: "hd-c10-take1",
  send: "h-c8-send-hd2",
  play: "h-c9-play-hd2",
  results: "h-c8-results-c11-home-hd2",
};

const has = (take: string) => Boolean(EVENTS[take]);
/** Time of a labelled moment in a take (n-th match). */
const at = (take: string, label: string | RegExp, n = 0) => {
  const hits = EVENTS[take]?.events.filter((e) => (typeof label === "string" ? e.label === label : label.test(e.label))) ?? [];
  if (!hits[n]) throw new Error(`No "${label}" in ${take}`);
  return hits[n].t;
};
/** A pointer stop on a labelled hover/click, at the real coordinates. */
const pt = (take: string, label: string, click = false, n = 0) => {
  const e = EVENTS[take].events.filter((x) => x.label === label)[n];
  if (!e) throw new Error(`No "${label}" in ${take}`);
  const x = e.x ?? (e.rect ? e.rect.x + e.rect.w / 2 : 800);
  const y = e.y ?? (e.rect ? e.rect.y + e.rect.h / 2 : 450);
  return { t: e.t, x, y, click };
};
/** Hover then click on the same control. */
const press = (take: string, label: string, n = 0) => [pt(take, `hover:${label}`, false, n), pt(take, `click:${label}`, true, n)];

// ---------------------------------------------------------------- C0 / C12
const Opening: React.FC = () => {
  const t = useT();
  const line = interpolate(t, [0.3, 1.3], [0, 1], { ...clamp, easing: soft });
  const logo = interpolate(t, [1.4, 2.4], [0, 1], { ...clamp, easing: soft });
  const out = interpolate(t, [4.2, 5], [1, 0], clamp);
  const zoom = interpolate(t, [3.6, 5], [1, 1.25], { ...clamp, easing: soft });
  return (
    <AbsoluteFill style={{ opacity: out, scale: String(zoom) }}>
      <BrandField>
        <div style={{ textAlign: "center", fontFamily: UI }}>
          <div style={{ fontSize: 96, fontWeight: 800, color: "#fff", letterSpacing: -2.5, opacity: line, translate: `0px ${(1 - line) * 30}px` }}>
            Your lesson, remembered.
          </div>
          <div style={{ marginTop: 70, display: "flex", justifyContent: "center", opacity: logo, translate: `0px ${(1 - logo) * 14}px` }}>
            <Logo size={80} />
          </div>
        </div>
      </BrandField>
    </AbsoluteFill>
  );
};

const Close: React.FC = () => {
  const t = useT();
  const a = interpolate(t, [0, 0.8], [0, 1], { ...clamp, easing: soft });
  const b = interpolate(t, [0.9, 1.8], [0, 1], { ...clamp, easing: soft });
  return (
    <BrandField>
      <div style={{ textAlign: "center", fontFamily: UI }}>
        <div style={{ display: "flex", justifyContent: "center", opacity: a, scale: String(0.94 + 0.06 * a) }}>
          <Logo size={110} />
        </div>
        <div style={{ marginTop: 56, fontSize: 52, fontWeight: 700, color: "#fff", letterSpacing: -1, opacity: b, translate: `0px ${(1 - b) * 16}px` }}>
          Make every lesson count.
        </div>
      </div>
    </BrandField>
  );
};

// ---------------------------------------------------------------- chapters
function chapters(): Chapter[] {
  const out: Chapter[] = [];
  const A = TAKES.c12, B = TAKES.c34, R = TAKES.review, P = TAKES.c10;

  // C1 - Sign in and your account
  if (has(A)) out.push({
    id: "C1", title: "Sign in and your account",
    vo: { file: "vo/C1.wav", at: 0.4 },
    line: { text: "Sign in. Change your password once.", from: 0.6 },
    clips: [
      {
        take: A, from: at(A, "hover:field:Email or username") - 0.9, to: at(A, "click:Sign in") + 0.3, rate: 2,
        cam: [{ at: 0, r: { x: 560, y: 150, w: 480, h: 500 }, pad: 1.25, dy: 80 }],
        pointer: [...press(A, "field:Email or username"), ...press(A, "field:Password"), pt(A, "hover:Show"), ...press(A, "Sign in")],
      },
      {
        take: A, from: at(A, "account") + 0.1, to: at(A, "still:c1-account") + 0.1, rate: 1.3,
        cam: [
          { at: 0, r: { x: 260, y: 70, w: 700, h: 560 }, pad: 1.05 },
          { at: 1.6, r: { x: 272, y: 188, w: 416, h: 419 }, pad: 1.15, dy: 50 },
        ],
        layers: <Glow r={{ x: 293, y: 542, w: 154, h: 44 }} from={2.4} to={4.1} />,
        pointer: [...press(A, "field:Current password"), { t: at(A, "still:c1-account"), x: 380, y: 560 }],
      },
    ],
  });

  // C2 - Add a student
  if (has(A)) out.push({
    id: "C2", title: "Add a student",
    vo: { file: "vo/C2.wav", at: 0.3 },
    line: { text: "Tell it who they are, once.", from: 0.5, to: 11.5, pos: "right" },
    tip: { text: "Describe what they love, not only their age.", from: 12, to: 17.6 },
    clips: [
      {
        take: A, from: at(A, "c2-start"), to: at(A, "add-student-page") - 0.2, rate: 1.5,
        cam: [{ at: 0, r: { x: 260, y: 560, w: 1080, h: 340 }, pad: 1.0 }],
        pointer: [{ t: at(A, "c2-start") + 0.2, x: 700, y: 700 }, ...press(A, "Add student tile")],
      },
      {
        take: A, from: at(A, "add-student-page") + 0.2, to: at(A, "scroll:About them"), rate: 2.2,
        cam: [{ at: 0, r: { x: 270, y: 90, w: 600, h: 420 }, pad: 1.08 }],
        pointer: [...press(A, "field:Name"), ...press(A, "field:Age"), ...press(A, "English level"), ...press(A, "Goal")],
      },
      {
        take: A, from: at(A, "hover:field:About them") - 0.3, to: at(A, "still:c2-form"), rate: 1.5,
        cam: [
          { at: 0, r: { x: 290, y: 395, w: 540, h: 110 }, pad: 1.25 },
          { at: 3.2, r: { x: 280, y: 380, w: 560, h: 420 }, pad: 1.05 },
        ],
        layers: <Glow r={{ x: 293, y: 400, w: 534, h: 99 }} from={0.3} to={2.9} />,
        pointer: [...press(A, "field:About them")],
      },
      {
        take: A, from: at(A, "look-line") - 1.6, to: at(A, "still:c2-alex"), rate: 1,
        cam: [
          { at: 0, r: { x: 272, y: 80, w: 640, h: 420 }, pad: 1.05 },
          { at: 1.8, r: { x: 289, y: 432, w: 598, h: 64 }, pad: 1.3 },
        ],
        layers: (
          <>
            <Glow r={{ x: 289, y: 118, w: 598, h: 100 }} from={0.3} to={1.8} />
            <Glow r={{ x: 289, y: 431, w: 598, h: 64 }} from={2.0} to={4.8} />
          </>
        ),
      },
    ],
  });

  // C3 - New lesson and recording
  if (has(B)) out.push({
    id: "C3", title: "New lesson and recording",
    vo: { file: "vo/C3.wav", at: 0.3 },
    line: { text: "Teach as you always do.", from: 4.6, to: 9.6, pos: "right" },
    tip: { text: "Say the mistake out loud: 'Not goed. Went.'", from: 9.9, to: 16.8 },
    clips: [
      {
        take: B, from: at(B, "hover:New lesson") - 0.2, to: at(B, "click:Set up the mic") + 0.4, rate: 2.6,
        cam: [
          { at: 0, r: { x: 260, y: 80, w: 540, h: 500 }, pad: 1.05 },
          { at: 3.3, r: { x: 260, y: 470, w: 540, h: 420 }, pad: 1.05 },
        ],
        layers: <Glow r={{ x: 272, y: 750, w: 512, h: 60 }} from={3.4} to={4.6} />,
        pointer: [...press(B, "New lesson"), ...press(B, "Student"), ...press(B, "field:Lesson"), { t: at(B, "setting-online"), x: 460, y: 772 }, ...press(B, "Set up the mic")],
      },
      {
        take: B, from: at(B, "say:check") - 0.6, to: at(B, "click:Start lesson") + 0.4, rate: 1.4,
        cam: [{ at: 0, r: { x: 272, y: 280, w: 1056, h: 360 }, pad: 1.05 }],
        layers: <Glow r={{ x: 293, y: 395, w: 1014, h: 40 }} from={0.4} to={3.4} />,
        pointer: [{ t: at(B, "say:check") + 1, x: 700, y: 560 }, ...press(B, "Start lesson")],
      },
      {
        take: B, from: at(B, "click:Start lesson") + 0.5, to: at(B, "clock-check") - 1, rate: 8.8,
        faster: Math.round(at(B, "clock-check") - at(B, "click:Start lesson")),
        cam: [{ at: 0, r: { x: 272, y: 650, w: 760, h: 250 }, pad: 1.02 }],
      },
      {
        take: B, from: at(B, "clock-check") - 1, to: at(B, "clock-check") + 1.2, rate: 1,
        cam: [{ at: 0, r: { x: 272, y: 760, w: 760, h: 130 }, pad: 1.1 }],
        layers: <Glow r={{ x: 282, y: 838, w: 680, h: 22 }} from={0.2} to={2.2} color={C.warn} />,
      },
      {
        take: B, from: at(B, "hover:Finish & review") - 0.2, to: at(B, "debrief-page") - 0.3, rate: 1.1,
        cam: [{ at: 0, r: { x: 272, y: 400, w: 1056, h: 340 }, pad: 1.05 }],
        pointer: [...press(B, "Finish & review"), ...press(B, "confirm Finish & review")],
      },
    ],
  });

  // the tutor's own voice, mid-lesson, under the tip "Say the mistake out loud"
  if (has(B)) { const c3 = out[out.length - 1]; c3.tutor = [{ file: "vo/T3.wav", at: clipStart(c3.clips, 2) + 0.4 }]; }

  // C4 - The debrief
  if (has(B)) out.push({
    id: "C4", title: "The debrief",
    vo: { file: "vo/C4.wav", at: 0.3 },
    line: { text: "One minute, in your words.", from: 0.4, to: 6, pos: "right" },
    tip: { text: "Short answers are fine. Name the exact mistake.", from: 6.6, to: 12.8 },
    clips: [
      {
        take: B, from: at(B, "debrief-page") + 0.2, to: at(B, "click:Start debrief") + 0.6, rate: 1.2,
        cam: [{ at: 0, r: { x: 272, y: 90, w: 1056, h: 520 }, pad: 1.05 }],
        pointer: [{ t: at(B, "debrief-page") + 0.6, x: 600, y: 420 }, ...press(B, "Start debrief")],
      },
      {
        take: B, from: at(B, "prompt:1") - 0.1, to: at(B, "prompt:2"), rate: 1.6,
        cam: [{ at: 0, r: { x: 272, y: 300, w: 1056, h: 480 }, pad: 1.03 }],
        pointer: [{ t: at(B, "prompt:1") + 3.5, x: 900, y: 650 }, ...press(B, "Next prompt 1")],
      },
      {
        take: B, from: at(B, "prompt:2"), to: at(B, "click:Finish") + 0.4, rate: 9,
        faster: Math.round(at(B, "click:Finish") - at(B, "prompt:2")),
        cam: [{ at: 0, r: { x: 272, y: 300, w: 1056, h: 480 }, pad: 1.03 }],
      },
      {
        // the answers, with the tutor's one fix ("go ed" -> "goed")
        take: B, from: at(B, "type:struggled fix") - 0.4, to: at(B, "still:c4-answers") + 0.5, rate: 1,
        cam: [{ at: 0, r: { x: 272, y: 300, w: 1056, h: 560 }, pad: 1.02 }],
        layers: <Glow r={{ x: 272, y: 401, w: 1056, h: 99 }} from={0.2} to={2.1} color={C.warn} />,
      },
    ],
  });

  // the tutor says the answer while the fixed line is on screen
  if (has(B)) { const c4 = out[out.length - 1]; c4.tutor = [{ file: "vo/T4.wav", at: clipStart(c4.clips, 3) + 0.3 }]; }

  // C5 - The summary
  if (has(R)) {
    const done = at(R, "writing-done");
    const reveal = [
      { x: 288, y: 436, w: 568, h: 86 },
      { x: 288, y: 532, w: 568, h: 80 },
      { x: 288, y: 622, w: 568, h: 124 },
      { x: 288, y: 756, w: 568, h: 80 },
    ];
    out.push({
      id: "C5", title: "The summary",
      vo: { file: "vo/C5.wav", at: 3.2 },
      line: { text: "What was hard, in their own words.", from: 5.5, pos: "right" },
      clips: [
        {
          take: R, from: at(R, "summary-step") - 1, to: at(R, "writing-start") + 0.3, rate: 1,
          cam: [{ at: 0, r: { x: 272, y: 280, w: 620, h: 300 }, pad: 1.05 }],
          pointer: [...press(R, "Regenerate")],
        },
        {
          take: R, from: at(R, "writing-start") + 0.3, to: done, rate: 5.5,
          faster: Math.round(done - at(R, "writing-start")),
          cam: [{ at: 0, r: { x: 272, y: 360, w: 620, h: 300 }, pad: 1.05 }],
          layers: <Cover r={{ x: 892, y: 330, w: 720, h: 600 }} />,
        },
        {
          // finished summary, its sections revealed one at a time (held still frame)
          take: R, from: done + 0.3, to: done + 4.6, rate: 0.33,
          cam: [
            { at: 0, r: { x: 272, y: 370, w: 1018, h: 530 }, pad: 1.02 },
            { at: 4.8, r: { x: 290, y: 622, w: 566, h: 124 }, pad: 1.2, dy: 40 },
            { at: 8.4, r: { x: 290, y: 756, w: 566, h: 80 }, pad: 1.35, dy: 40 },
            { at: 11.4, r: { x: 272, y: 370, w: 1018, h: 530 }, pad: 1.02 },
          ],
          layers: (
            <>
              <Cover r={{ x: 892, y: 330, w: 720, h: 600 }} />
              {reveal.map((r, i) => <Reveal key={i} r={r} at={0.4 + i * 0.75} />)}
              <Glow r={{ x: 292, y: 669, w: 560, h: 72 }} from={5} to={8} color={C.warn} />
              <Glow r={{ x: 292, y: 800, w: 500, h: 32 }} from={8.6} to={11.2} />
              <Glow r={{ x: 779, y: 373, w: 93, h: 36 }} from={11.8} to={13.4} />
            </>
          ),
        },
      ],
    });
  }

  // C6 - Topics
  if (has(R)) out.push({
    id: "C6", title: "Topics",
    vo: { file: "vo/C6.wav", at: 0.3 },
    line: { text: "You decide what changes.", from: 6.8, pos: "right" },
    clips: [
      {
        take: R, from: at(R, "scroll:Topics") + 2.4, to: at(R, "click:Suggest changes") + 0.4, rate: 1,
        cam: [{ at: 0, r: { x: 272, y: 540, w: 600, h: 160 }, pad: 1.15 }],
        pointer: [...press(R, "Suggest changes")],
      },
      {
        take: R, from: at(R, "click:Suggest changes") + 0.4, to: at(R, "topics-listed"), rate: 7,
        faster: Math.round(at(R, "topics-listed") - at(R, "click:Suggest changes")),
        cam: [{ at: 0, r: { x: 272, y: 540, w: 600, h: 160 }, pad: 1.15 }],
      },
      {
        take: R, from: at(R, "topics-listed"), to: at(R, "applied") + 1.6, rate: 1.5,
        cam: [
          { at: 0, r: { x: 272, y: 540, w: 600, h: 340 }, pad: 1.05 },
          { at: 1.9, r: { x: 272, y: 160, w: 600, h: 620 }, pad: 1.02 },
          { at: 4.6, r: { x: 272, y: 440, w: 600, h: 340 }, pad: 1.05 },
          { at: 6.0, r: { x: 272, y: 530, w: 600, h: 120 }, pad: 1.3 },
        ],
        layers: <Cover r={{ x: 892, y: 56, w: 720, h: 860 }} />,
        pointer: [...press(R, "untick one"), ...press(R, "Apply changes")],
      },
    ],
  });

  // C7 - Build the homework
  const G = TAKES.c7;
  if (has(G)) {
    const leftCover = <Cover r={{ x: 0, y: 56, w: 892, h: 900 }} />;
    out.push({
      id: "C7", title: "Build the homework",
      vo: { file: "vo/C7.wav", at: 0.3 },
      line: { text: "Homework made for them.", from: 21.2, pos: "right" },
      tip: { text: "Write the tip the way you'd say it to the child.", from: 9.2, to: 13.4 },
      clips: [
        {
          take: G, from: at(G, "scroll:Homework") + 2.4, to: at(G, "click:Build games") + 0.4, rate: 1,
          cam: [{ at: 0, r: { x: 905, y: 80, w: 430, h: 340 }, pad: 1.05 }],
          layers: leftCover,
          pointer: [...press(G, "Build games")],
        },
        {
          take: G, from: at(G, "click:Build games") + 0.4, to: at(G, "build-done:1"), rate: 22,
          faster: Math.round(at(G, "build-done:1") - at(G, "click:Build games")),
          cam: [{ at: 0, r: { x: 905, y: 80, w: 430, h: 340 }, pad: 1.05 }],
          layers: leftCover,
        },
        {
          // three games, from today's mistakes
          take: G, from: at(G, "build-done:1"), to: at(G, "scroll:tip") - 0.1, rate: 1,
          cam: [{ at: 0, r: { x: 905, y: 80, w: 430, h: 360 }, pad: 1.05 }],
          layers: (
            <>
              {leftCover}
              <Glow r={{ x: 933, y: 191, w: 374, h: 64 }} from={0.3} to={1.4} />
              <Glow r={{ x: 933, y: 264, w: 374, h: 64 }} from={1.2} to={2.3} />
              <Glow r={{ x: 933, y: 337, w: 374, h: 64 }} from={2.1} to={3.4} />
            </>
          ),
        },
        {
          // the tip, in the child's words: one edit
          take: G, from: at(G, "scroll:tip") + 2.5, to: at(G, "tip-after") + 0.1, rate: 1.2,
          cam: [{ at: 0, r: { x: 905, y: 380, w: 430, h: 180 }, pad: 1.1 }],
          layers: leftCover,
          pointer: [...press(G, "field:Tip")],
        },
        {
          // the student's own theme, then Preview
          take: G, from: at(G, "how-alex") - 1.2, to: at(G, "click:Preview") + 0.7, rate: 1,
          cam: [{ at: 0, r: { x: 905, y: 400, w: 430, h: 320 }, pad: 1.08 }],
          layers: (
            <>
              {leftCover}
              <Glow r={{ x: 930, y: 446, w: 254, h: 42 }} from={0.8} to={2.6} />
            </>
          ),
          pointer: [...press(G, "Preview")],
        },
        {
          // what Alex will see: the start card in Superhero City
          take: G, from: at(G, "follow:preview") + 0.4, to: at(G, "click:preview start") + 0.5, rate: 1,
          cam: [{ at: 0, r: { x: 560, y: 40, w: 480, h: 400 }, pad: 1.05 }],
          pointer: [...press(G, "preview start")],
        },
        {
          take: G, from: at(G, "click:preview start") + 1.2, to: at(G, "follow:main") - 0.2, rate: 1,
          cam: [{ at: 0, r: { x: 560, y: 130, w: 480, h: 400 }, pad: 1.05 }],
        },
      ],
    });
  }

  // C8 - Send and see results (send, then - after C9's play - the results)
  const S = TAKES.send, W = TAKES.results, Y = TAKES.play;
  if (has(S) && has(W)) {
    const leftCover = <Cover r={{ x: 0, y: 0, w: 892, h: 900 }} />;
    out.push({
      id: "C8", title: "Send and see results",
      vo: { file: "vo/C8.wav", at: 0.3 },
      line: { text: "You see how it went.", from: 5.4 },
      tip: { text: "A low score? Use it to plan the next lesson.", from: 7.4, to: 12.6 },
      clips: [
        {
          take: S, from: at(S, "status-before") - 1.0, to: at(S, "still:c8-sent"), rate: 1,
          cam: [
            { at: 0, r: { x: 905, y: 600, w: 430, h: 280 }, pad: 1.08 },
            { at: 2.9, r: { x: 905, y: 70, w: 430, h: 240 }, pad: 1.1 },
          ],
          layers: (
            <>
              {leftCover}
              <Glow r={{ x: 1232, y: 88, w: 100, h: 28 }} from={3.6} to={5.2} />
            </>
          ),
          pointer: [...press(S, "Send to Alex")],
        },
        {
          // when Alex has finished: handed in, a score per game, every answer
          take: W, from: at(W, "handed-in") - 0.6, to: at(W, "still:c8-answers") + 1.8, rate: 1,
          cam: [
            { at: 0, r: { x: 905, y: 70, w: 430, h: 380 }, pad: 1.06 },
            { at: 2.6, r: { x: 905, y: 180, w: 430, h: 440 }, pad: 1.04 },
          ],
          layers: (
            <>
              {leftCover}
              <Glow r={{ x: 1252, y: 88, w: 80, h: 28 }} from={0.4} to={1.9} />
              <Glow r={{ x: 940, y: 315, w: 352, h: 46 }} from={3.4} to={5.8} color={C.warn} />
            </>
          ),
          pointer: [...press(W, "See the answers")],
        },
      ],
    });
  }

  // C9 - The student's side: Alex plays on their own link
  if (has(Y)) out.push({
    id: "C9", title: "The student's side",
    vo: { file: "vo/C9.wav", at: 0.2 },
    line: { text: "Practice made for them.", from: 0.4, pos: "right" },
    clips: [
      {
        take: Y, from: at(Y, "start-card") - 0.4, to: at(Y, "click:go: power up") + 0.5, rate: 2.6,
        cam: [{ at: 0, r: { x: 560, y: 40, w: 480, h: 420 }, pad: 1.05 }],
        pointer: [...press(Y, "go: power up")],
      },
      {
        take: Y, from: at(Y, "click:go: power up") + 1.6, to: at(Y, "click:round next") - 0.2, rate: 2,
        cam: [{ at: 0, r: { x: 560, y: 40, w: 480, h: 560 }, pad: 1.03 }],
        pointer: [...press(Y, "choose pick")],
      },
      {
        take: Y, from: at(Y, "hover:tile iron") - 0.6, to: at(Y, "click:build submit") + 2.4, rate: 5,
        cam: [{ at: 0, r: { x: 560, y: 40, w: 480, h: 560 }, pad: 1.03 }],
      },
      {
        // the real completion screen
        take: Y, from: at(Y, "played") - 0.6, to: at(Y, "still:c9-end"), rate: 2,
        cam: [{ at: 0, r: { x: 455, y: 20, w: 380, h: 360 }, pad: 1.05 }],
      },
    ],
  });

  // C11 - Your home screen
  if (has(W)) out.push({
    id: "C11", title: "Your home screen",
    vo: { file: "vo/C11.wav", at: 0.3 },
    line: { text: "Always know what is next.", from: 4.6 },
    clips: [
      {
        take: W, from: at(W, "home") + 0.2, to: W ? EVENTS[W].duration - 0.1 : 0, rate: 0.75,
        cam: [
          { at: 0, r: { x: 272, y: 180, w: 1056, h: 420 }, pad: 1.03 },
          { at: 4.2, r: { x: 272, y: 250, w: 1056, h: 260 }, pad: 1.05 },
          { at: 7.4, r: { x: 272, y: 300, w: 1056, h: 420 }, pad: 1.03 },
        ],
        layers: (
          <>
            <Glow r={{ x: 272, y: 218, w: 1056, h: 166 }} from={0.6} to={3.2} />
            <Glow r={{ x: 272, y: 312, w: 1056, h: 76 }} from={6.6} to={9.6} />
          </>
        ),
      },
    ],
  });

  // C10 - Message to the parent
  if (has(P)) out.push({
    id: "C10", title: "Message to the parent",
    vo: { file: "vo/C10.wav", at: 0.3 },
    line: { text: "You always send it yourself.", from: 9 },
    clips: [
      {
        take: P, from: at(P, "parent-card") + 0.4, to: at(P, "click:Save and translate") + 0.3, rate: 2,
        cam: [
          { at: 0, r: { x: 905, y: 350, w: 430, h: 420 }, pad: 1.05 },
          { at: 2.6, r: { x: 905, y: 400, w: 430, h: 420 }, pad: 1.05 },
        ],
        pointer: [...press(P, "English · edit"), ...press(P, "Edit"), ...press(P, "field:parent message"), ...press(P, "Save and translate")],
      },
      {
        take: P, from: at(P, "click:Save and translate") + 0.3, to: at(P, "translated"), rate: 7,
        faster: Math.round(at(P, "translated") - at(P, "click:Save and translate")),
        cam: [{ at: 0, r: { x: 905, y: 360, w: 430, h: 440 }, pad: 1.05 }],
      },
      {
        take: P, from: at(P, "translated"), to: at(P, "still:c10-parent"), rate: 1.6,
        cam: [{ at: 0, r: { x: 905, y: 340, w: 430, h: 440 }, pad: 1.05 }],
        pointer: [...press(P, "中文 · WeChat"), ...press(P, "Copy for WeChat")],
      },
    ],
  });

  return out.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

export const CORE: Chapter[] = chapters();
export const OPEN_S = 5;
export const CLOSE_S = 5;
/** Length of public/music.mp3 ("Void Edge"), so the fade ends before the track does. */
const MUSIC_S = 192.2;

const layout = () => {
  let t = OPEN_S;
  const items = CORE.map((ch) => {
    const start = t;
    t += chapterLen(ch);
    return { ch, start };
  });
  return { items, closeAt: t, total: t + CLOSE_S };
};

export const coreFrames = () => Math.round(layout().total * FPS);

export const HowToCore: React.FC = () => {
  const { items, closeAt } = layout();
  const voice: Span[] = items.flatMap(({ ch, start }) =>
    ch.vo ? [{ from: start + TITLE + ch.vo.at, to: start + TITLE + ch.vo.at + (VO_SECONDS[ch.id] ?? 6) }] : [],
  );
  for (const { ch, start } of items)
    for (const v of ch.tutor ?? []) {
      const id = v.file.replace(/^vo\/|\.\w+$/g, "");
      voice.push({ from: start + TITLE + v.at, to: start + TITLE + v.at + (VO_SECONDS[id] ?? 3) });
    }
  voice.push({ from: closeAt + 0.8, to: closeAt + 0.8 + VO_SECONDS.C12 });
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Sequence durationInFrames={OPEN_S * FPS} name="C0 Opening">
        <Opening />
      </Sequence>
      {items.map(({ ch, start }) => (
        <Sequence key={ch.id} from={Math.round(start * FPS)} durationInFrames={Math.round(chapterLen(ch) * FPS)} name={`${ch.id} ${ch.title}`}>
          <ChapterView ch={ch} />
        </Sequence>
      ))}
      <Sequence from={Math.round(closeAt * FPS)} durationInFrames={CLOSE_S * FPS} name="C12 Close">
        <Close />
        <Sequence from={Math.round(0.8 * FPS)}>
          <Audio src={staticFile("vo/C12.wav")} volume={0.89} />
        </Sequence>
      </Sequence>
      {/* Music: gone before the close, so the logo and its line land in silence. */}
      <Soundtrack voice={voice} openEnd={OPEN_S} fadeOutAt={Math.min(closeAt - 6, MUSIC_S - 6)} fadeOutLen={6} />
    </AbsoluteFill>
  );
};

export type { Clip };
