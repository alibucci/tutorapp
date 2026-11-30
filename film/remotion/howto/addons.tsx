// Add-on chapters A1-A15: short standalone films with the core's title card,
// end card and sound. Every product pixel is recorded footage from the live
// demo account (raw/a-*); clip times come from each take's events by label.
import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EndCard, UI } from "./brand";
import { EVENTS } from "./events.gen";
import { Chapter, chapterLen, ChapterView, Clip, clipStart, Cover, FPS, Glow, TITLE } from "./kit";
import { Soundtrack } from "./soundtrack";
import { VO_SECONDS } from "./vo-durations";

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
const hover = (take: string, label: string) => [pt(take, `hover:${label}`)];
const R = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/** Hides a secret on screen (footage space), between two local times: an opaque pill of dots. */
const Blur: React.FC<{ r: { x: number; y: number; w: number; h: number }; from: number; to: number }> = ({ r, from, to }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  if (t < from || t > to) return null;
  return (
    <div
      style={{
        position: "absolute", left: r.x - 4, top: r.y - 3, width: r.w + 8, height: r.h + 6, borderRadius: 6,
        background: "#dcebe5", color: "#5b6270", fontFamily: UI, fontSize: 14, letterSpacing: 2,
        display: "flex", alignItems: "center", paddingLeft: 8,
      }}
    >
      ••••••••••••
    </div>
  );
};

/** A full-frame moment between two takes, e.g. the phone going off (footage space). */
const Interlude: React.FC<{ text: string }> = ({ text }) => (
  <>
    <Cover r={R(0, 0, 1600, 900)} color="#14171c" />
    <div style={{ position: "absolute", left: 0, top: 410, width: 1600, textAlign: "center", fontFamily: UI, fontSize: 40, fontWeight: 700, color: "#fff" }}>
      {text}
    </div>
  </>
);

type Addon = Chapter & { endNote?: string };
/** Hides the column that is not this step: lesson page (right column shown) and student page (right column shown). */
const LESSON_LEFT = <Cover r={R(0, 56, 892, 900)} />;
const STUDENT_LEFT = <Cover r={R(0, 56, 924, 900)} />;
const withCover = (cover: React.ReactNode, layers?: React.ReactNode) => <>{cover}{layers}</>;

function addons(): Addon[] {
  const out: Addon[] = [];
  const has = (...t: string[]) => t.every((x) => Boolean(EVENTS[x]));

  // A1 - Group lessons
  {
    const T = "a-a1-take1", S = "a-a1b-take1";
    if (has(T, S)) out.push({
      id: "A1", title: "Group lessons",
      vo: { file: "vo/A1.wav", at: 0.3 },
      line: { text: "One lesson. A summary for each child.", from: 25, pos: "right" },
      tip: { text: "Say each child's name out loud when you speak to them.", from: 12.4, to: 19.5 },
      clips: [
        {
          take: T, from: at(T, "new-lesson-page") + 0.3, to: at(T, "click:Mia") + 1.4, rate: 1,
          cam: [{ at: 0, r: R(262, 290, 540, 290), pad: 1.05 }],
          layers: (
            <>
              <Glow r={R(272, 395, 512, 95)} from={2.1} to={3.9} />
              <Glow r={R(272, 514, 512, 42)} from={4.3} to={5.8} />
            </>
          ),
          pointer: [...press(T, "Group lesson"), ...press(T, "Mia")],
        },
        {
          take: T, from: at(T, "click:Start lesson") + 0.5, to: at(T, "transcript"), rate: 7,
          faster: at(T, "transcript") - at(T, "click:Start lesson"),
          cam: [{ at: 0, r: R(272, 600, 1056, 300), pad: 1.0 }],
        },
        {
          take: T, from: at(T, "debrief-page") + 0.3, to: at(T, "click:Next: Mia") - 1.2, rate: 8,
          faster: at(T, "click:Next: Mia") - at(T, "debrief-page"),
          cam: [{ at: 0, r: R(272, 230, 1056, 520), pad: 1.0 }],
        },
        {
          take: T, from: at(T, "click:Next: Mia") - 1.2, to: at(T, "click:Next: Mia") + 0.9, rate: 1,
          cam: [{ at: 0, r: R(272, 230, 1056, 520), pad: 1.0 }],
          pointer: [...press(T, "Next: Mia")],
        },
        {
          take: T, from: at(T, "click:Next: Mia") + 0.9, to: at(T, "click:Finish") + 0.5, rate: 8,
          faster: at(T, "click:Finish") - at(T, "click:Next: Mia"),
          cam: [{ at: 0, r: R(272, 230, 1056, 520), pad: 1.0 }],
        },
        {
          // who said what: suggested from the names called, the tutor confirms
          take: S, from: at(S, "split-page") + 0.4, to: at(S, "click:Make each child's lesson") + 0.4, rate: 1.2,
          cam: [
            { at: 0, r: R(256, 50, 1088, 612), pad: 1.0 },
            { at: 3.6, r: R(256, 230, 1088, 612), pad: 1.0 },
          ],
          pointer: [...press(S, "Make each child's lesson")],
        },
        {
          take: S, from: at(S, "made") - 0.2, to: EVENTS[S].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(256, 60, 1088, 300), pad: 1.05 }],
          layers: <Glow r={R(272, 212, 1056, 80)} from={0.9} to={4.6} />,
        },
      ],
    });
  }

  // A2 - Wrong student?
  {
    const T = "a-a2-take1";
    if (has(T)) out.push({
      id: "A2", title: "Wrong student?",
      vo: { file: "vo/A2.wav", at: 0.3 },
      line: { text: "Wrong student? Move it.", from: 6.6, pos: "right" },
      clips: [
        {
          take: T, from: at(T, "review-page") + 1.2, to: at(T, "click:Wrong student?") + 0.8, rate: 1,
          cam: [{ at: 0, r: R(272, 90, 1056, 300), pad: 1.0 }],
          layers: <Glow r={R(272, 177, 1056, 60)} from={0.3} to={3.2} />,
          pointer: [...press(T, "Wrong student?")],
        },
        {
          take: T, from: at(T, "click:Wrong student?") + 0.8, to: at(T, "click:Move") + 0.5, rate: 1.4,
          cam: [{ at: 0, r: R(600, 300, 400, 300), pad: 1.0 }],
          pointer: [...press(T, "It was really with"), ...press(T, "Move")],
        },
        {
          take: T, from: at(T, "click:Move") + 0.5, to: at(T, "rewritten"), rate: 9,
          faster: at(T, "rewritten") - at(T, "click:Move"),
          cam: [{ at: 0, r: R(272, 90, 1056, 500), pad: 1.0 }],
        },
        {
          take: T, from: at(T, "rewritten"), to: EVENTS[T].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(272, 90, 1056, 560), pad: 1.0 }],
          layers: <Glow r={R(272, 177, 1056, 60)} from={0.3} to={3} />,
        },
      ],
    });
  }

  // A3 - Extra homework from your own words
  {
    const T = "a-a3-take1";
    if (has(T)) out.push({
      id: "A3", title: "Extra homework from your own words",
      vo: { file: "vo/A3.wav", at: 0.3 },
      line: { text: "Ask for exactly what they need.", from: 18 },
      tip: { text: "Sums are made by code: every answer is right, within your limit.", from: 11.2, to: 17.6 },
      clips: [
        {
          take: T, from: at(T, "extra-card") - 0.2, to: at(T, "click:Make homework") + 0.4, rate: 1.4,
          cam: [{ at: 0, r: R(944, 110, 384, 300), pad: 1.0 }],
          layers: STUDENT_LEFT,
          pointer: [...press(T, "field:extra"), ...press(T, "Make homework")],
        },
        {
          take: T, from: at(T, "click:Make homework") + 0.4, to: at(T, "review-page"), rate: 1,
          cam: [{ at: 0, r: R(944, 110, 384, 300), pad: 1.0 }],
          layers: STUDENT_LEFT,
        },
        {
          take: T, from: at(T, "games") - 1.6, to: at(T, "scroll:Preview") - 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 90, 430, 380), pad: 1.0 }],
          layers: withCover(LESSON_LEFT, <Glow r={R(933, 190, 374, 150)} from={1.8} to={3.5} />),
        },
        {
          take: T, from: at(T, "follow:preview") + 0.3, to: at(T, "preview-text") + 0.3, rate: 1.3,
          cam: [{ at: 0, r: R(560, 40, 480, 420), pad: 1.05 }],
          pointer: [...press(T, "preview start")],
        },
        {
          take: T, from: at(T, "scroll:Send") + 0.6, to: at(T, "sent") + 0.2, rate: 1.2,
          cam: [{ at: 0, r: R(905, 250, 430, 400), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Send to Alex")],
        },
      ],
    });
  }

  // A4 - Profile options
  {
    const T = "a-a4-take1";
    if (has(T)) out.push({
      id: "A4", title: "Short tasks, look and theme",
      vo: { file: "vo/A4.wav", at: 0.3 },
      line: { text: "Change it any time.", from: 13.6, pos: "right" },
      tip: { text: "Describe interests, never health. Use Short tasks instead.", from: 8.4, to: 13.2 },
      clips: [
        {
          take: T, from: at(T, "mia-page") + 0.5, to: at(T, "hover:Save") - 0.1, rate: 1.3,
          cam: [{ at: 0, r: R(272, 470, 632, 420), pad: 1.0 }],
          layers: (
            <>
              <Glow r={R(301, 865, 574, 18)} from={4.9} to={6.4} />
              <Glow r={R(301, 843, 574, 18)} from={6.3} to={7.4} />
            </>
          ),
          pointer: [...press(T, "field:About them"), ...press(T, "Short tasks"), ...press(T, "Look")],
        },
        {
          take: T, from: at(T, "hover:Save") - 0.1, to: at(T, "saved") + 1.2, rate: 1,
          cam: [{ at: 0, r: R(272, 60, 632, 520), pad: 1.0 }],
          pointer: [...press(T, "Save")],
        },
        {
          take: T, from: at(T, "hover:Make a new theme") - 0.6, to: EVENTS[T].duration - 0.1, rate: 1.1,
          cam: [{ at: 0, r: R(272, 300, 632, 320), pad: 1.0 }],
          layers: <Glow r={R(301, 458, 574, 18)} from={3.3} to={6.6} />,
          pointer: [...press(T, "Make a new theme")],
        },
      ],
    });
  }

  // A5 - Adult learners
  {
    const T = "a-a5-take1";
    if (has(T)) out.push({
      id: "A5", title: "Adult learners",
      vo: { file: "vo/A5.wav", at: 0.3 },
      line: { text: "Plain and professional.", from: 8.6, pos: "right" },
      tip: { text: "An adult's homework is plain: no game and no parent step.", from: 10.4, to: 15.6 },
      clips: [
        {
          take: T, from: at(T, "sam-page") + 0.2, to: at(T, "scroll:Lessons") - 0.1, rate: 1,
          cam: [{ at: 0, r: R(272, 380, 632, 520), pad: 1.0 }],
          layers: (
            <>
              <Glow r={R(289, 412, 598, 56)} from={0.6} to={2.4} />
              <Glow r={R(289, 509, 598, 99)} from={2.3} to={4.2} />
              <Glow r={R(301, 838, 574, 72)} from={4.2} to={7} />
            </>
          ),
        },
        {
          take: T, from: at(T, "games") + 0.2, to: at(T, "click:Preview") + 0.4, rate: 1,
          cam: [{ at: 0, r: R(905, 280, 430, 450), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Preview")],
        },
        {
          take: T, from: at(T, "follow:preview") + 0.3, to: EVENTS[T].duration - 0.1, rate: 1.3,
          cam: [{ at: 0, r: R(560, 40, 480, 420), pad: 1.05 }],
          pointer: [...press(T, "preview start")],
        },
      ],
    });
  }

  // A6 - Pronunciation checks (adults), on Sam's own link
  {
    const T = "a-a6-take2";
    if (has(T)) {
      const clips: Clip[] = [
        {
          take: T, from: at(T, "start-card") + 0.3, to: at(T, "click:Yes, check my pronunciation") + 0.6, rate: 1.3,
          cam: [{ at: 0, r: R(560, 30, 480, 600), pad: 1.0 }],
          layers: <Glow r={R(596, 282, 408, 323)} from={(at(T, "consent-card") - at(T, "start-card")) / 1.3} to={7.6} />,
          pointer: [...press(T, "Start"), ...press(T, "Yes, check my pronunciation")],
        },
        {
          take: T, from: at(T, "click:Yes, check my pronunciation") + 0.6, to: at(T, "scored") + 0.2, rate: 1,
          cam: [{ at: 0, r: R(560, 40, 480, 440), pad: 1.0 }],
          pointer: [...press(T, "Record"), ...press(T, "Stop")],
        },
        {
          take: T, from: at(T, "scored") + 0.2, to: at(T, "scored") + 6.6, rate: 1,
          cam: [{ at: 0, r: R(560, 40, 480, 600), pad: 1.0 }],
        },
      ];
      out.push({
        id: "A6", title: "Pronunciation checks (adults)",
        vo: { file: "vo/A6.wav", at: 0.3 },
        line: { text: "Only adults who switch it on.", from: 18.4, pos: "left" },
        tip: { text: "Only the learner can switch it on. A tutor or a parent cannot.", from: 0.4, to: 7.4 },
        // Sam's own voice, as the check heard it
        tutor: [{ file: "vo/S6.wav", at: clipStart(clips, 1) + (at(T, "say:P1") - clips[1].from) }],
        clips,
      });
    }
  }

  // A7 - Your own picture
  {
    const T = "a-a7-take1";
    if (has(T)) out.push({
      id: "A7", title: "Your own picture for the homework",
      vo: { file: "vo/A7.wav", at: 0.3 },
      line: { text: "Add your own picture.", from: 5.8, pos: "right" },
      clips: [
        {
          take: T, from: at(T, "picture") - 1.4, to: at(T, "uploaded") + 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 170, 430, 320), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Upload my own")],
        },
        {
          take: T, from: at(T, "questions") - 0.2, to: EVENTS[T].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 40, 430, 480), pad: 1.0 }],
          layers: withCover(LESSON_LEFT, <Glow r={R(933, 388, 374, 124)} from={0.4} to={4} />),
        },
      ],
    });
  }

  // A8 - Manage homework
  {
    const T = "a-a8-take1";
    if (has(T)) out.push({
      id: "A8", title: "Manage homework",
      vo: { file: "vo/A8.wav", at: 0.3 },
      line: { text: "Not right? Change it.", from: 9.4, to: 18 },
      tip: { text: "'Let Alex do it again' clears the scores.", from: 18.6, to: 25.4 },
      clips: [
        {
          take: T, from: at(T, "games") + 0.1, to: at(T, "click:Build different ones") + 0.4, rate: 1,
          cam: [{ at: 0, r: R(905, 90, 430, 300), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Build different ones")],
        },
        {
          take: T, from: at(T, "click:Build different ones") + 0.4, to: at(T, "rebuilt"), rate: 18,
          faster: at(T, "rebuilt") - at(T, "click:Build different ones"),
          cam: [{ at: 0, r: R(905, 90, 430, 300), pad: 1.0 }],
          layers: LESSON_LEFT,
        },
        {
          take: T, from: at(T, "rebuilt"), to: at(T, "scroll:Send") - 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 90, 430, 300), pad: 1.0 }],
          layers: withCover(LESSON_LEFT, <Glow r={R(933, 175, 374, 150)} from={0.3} to={2.3} />),
        },
        {
          take: T, from: at(T, "scroll:Send") + 1.8, to: at(T, "sent") + 0.1, rate: 1.2,
          cam: [{ at: 0, r: R(905, 250, 430, 400), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Send to Mia")],
        },
        {
          take: T, from: at(T, "scroll:Take back") + 1.8, to: at(T, "taken-back") + 0.7, rate: 1.1,
          cam: [{ at: 0, r: R(905, 250, 430, 400), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(T, "Take back")],
        },
        {
          take: T, from: at(T, "scroll:do it again") + 1.8, to: at(T, "handed-back") - 0.1, rate: 1.2,
          cam: [{ at: 0, r: R(600, 290, 740, 360), pad: 1.0 }],
          pointer: [...press(T, "Let Alex do it again"), ...press(T, "Clear and hand back")],
        },
        {
          take: T, from: at(T, "status-again") - 0.2, to: EVENTS[T].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 70, 430, 300), pad: 1.0 }],
          layers: withCover(LESSON_LEFT, <Glow r={R(1236, 100, 92, 22)} from={0.3} to={2.4} />),
        },
      ],
    });
  }

  // A9 - Family sign-in and private links
  {
    const T = "a-a9-take1", U = "a-a9b-take1";
    if (has(T, U)) {
      const from = at(T, "family-card") + 0.1, rate = 1.3;
      out.push({
        id: "A9", title: "Family sign-in and private links",
        vo: { file: "vo/A9.wav", at: 0.3 },
        line: { text: "One sign-in per family.", from: 6.8, to: 11.6 },
        tip: { text: "The password is shown once. Copy the message before you leave.", from: 2.4, to: 7.8 },
        clips: [
          {
            take: T, from, to: at(T, "hover:Done") + 1.0, rate,
            cam: [{ at: 0, r: R(944, 110, 384, 320), pad: 1.0 }],
            // the real password is never readable in the film
            layers: withCover(STUDENT_LEFT, <Blur r={R(1033, 244, 126, 18)} from={(at(T, "issued") - 0.1 - from) / rate} to={99} />),
            pointer: [...press(T, "Create sign-in"), ...press(T, "Copy sign-in message"), ...press(T, "Done")],
          },
          {
            take: T, from: at(T, "hover:Done") + 1.0, to: at(T, "hover:Remove") + 1.0, rate: 1,
            cam: [{ at: 0, r: R(944, 110, 384, 320), pad: 1.0 }],
            layers: STUDENT_LEFT,
            pointer: [...hover(T, "Reset password"), ...hover(T, "Remove")],
          },
          {
            take: U, from: at(U, "scroll:Private links") + 2.0, to: EVENTS[U].duration - 0.1, rate: 1.2,
            cam: [{ at: 0, r: R(944, 430, 384, 470), pad: 1.0 }],
            layers: STUDENT_LEFT,
            pointer: [...press(U, "Show links"), ...press(U, "Copy student link"), ...hover(U, "Replace both links")],
          },
        ],
      });
    }
  }

  // A10 - Weekly note
  {
    const T = "a-a10-take1", U = "a-a10b-take1";
    if (has(T, U)) out.push({
      id: "A10", title: "Weekly note",
      vo: { file: "vo/A10.wav", at: 0.3 },
      line: { text: "A weekly note, in your words.", from: 0.4, to: 7.4, pos: "right" },
      tip: { text: "Approving makes it visible to the family. It does not message them.", from: 11.8, to: 19.2 },
      clips: [
        {
          take: T, from: at(T, "scroll:Weekly note") + 2.2, to: at(T, "click:Draft this week") + 0.4, rate: 1,
          cam: [{ at: 0, r: R(944, 90, 384, 300), pad: 1.0 }],
          layers: STUDENT_LEFT,
          pointer: [...press(T, "Draft this week")],
        },
        {
          take: T, from: at(T, "click:Draft this week") + 0.4, to: at(T, "drafted"), rate: 10,
          faster: at(T, "drafted") - at(T, "click:Draft this week"),
          cam: [{ at: 0, r: R(944, 90, 384, 300), pad: 1.0 }],
          layers: STUDENT_LEFT,
        },
        {
          take: T, from: at(T, "drafted") + 0.2, to: at(T, "at-home") - 0.1, rate: 1,
          cam: [{ at: 0, r: R(944, 300, 384, 560), pad: 1.0 }],
          layers: withCover(STUDENT_LEFT, <Glow r={R(1159, 349, 148, 17)} from={0.6} to={2.6} color={C.warn} />),
        },
        {
          take: U, from: at(U, "hover:field:At home") - 0.4, to: at(U, "hover:Approve") - 0.1, rate: 1.2,
          cam: [{ at: 0, r: R(944, 690, 384, 210), pad: 1.0 }],
          layers: STUDENT_LEFT,
          pointer: [...press(U, "field:At home")],
        },
        {
          take: U, from: at(U, "hover:Approve") - 0.1, to: EVENTS[U].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(944, 430, 384, 300), pad: 1.0 }],
          layers: STUDENT_LEFT,
          pointer: [...press(U, "Approve"), ...hover(U, "Unpublish")],
        },
      ],
    });
  }

  // A11 - Notifications: email (the tutor's real address is hidden everywhere it shows)
  {
    const T = "a-a11-take1", U = "a-a11b-take1";
    if (has(T, U)) {
      const f1 = at(T, "email-card"), r1 = 1.2;
      const f4 = at(U, "email-card"), r4 = 1.1;
      out.push({
        id: "A11", title: "Notifications: email and Telegram",
        vo: { file: "vo/A11.wav", at: 0.3 },
        line: { text: "Know when they are done.", from: 12.4, to: 19.4, pos: "right" },
        tip: { text: "Telegram needs a VPN in mainland China. Email works without one.", from: 19.6, to: 25.2 },
        clips: [
          {
            take: T, from: f1, to: at(T, "waiting") + 0.7, rate: r1,
            cam: [{ at: 0, r: R(272, 360, 416, 260), pad: 1.0 }],
            layers: (
              <>
                <Blur r={R(300, 507, 360, 32)} from={(at(T, "type:email") - f1) / r1} to={(at(T, "waiting") - f1) / r1} />
                <Blur r={R(448, 476, 152, 19)} from={(at(T, "waiting") - 0.3 - f1) / r1} to={99} />
              </>
            ),
            pointer: [...press(T, "field:email"), ...press(T, "Send a confirmation link")],
          },
          {
            take: T, from: at(T, "waiting") + 0.7, to: EVENTS[T].duration - 0.1, rate: 1,
            cam: [{ at: 0, r: R(272, 420, 416, 200), pad: 1.0 }],
            layers: <Blur r={R(448, 476, 152, 19)} from={0} to={99} />,
          },
          {
            take: U, from: 0.3, to: 2.7, rate: 1,
            cam: [{ at: 0, r: R(0, 0, 1600, 900), pad: 1.0 }],
            layers: <Interlude text="The link in the email is opened once. Notices are on." />,
          },
          {
            take: U, from: f4, to: at(U, "hover:Change address") + 0.9, rate: r4,
            cam: [{ at: 0, r: R(272, 420, 416, 250), pad: 1.0 }],
            layers: (
              <>
                <Blur r={R(358, 476, 168, 19)} from={0} to={99} />
                <Blur r={R(352, 567, 228, 20)} from={(at(U, "test-sent") - f4) / r4} to={99} />
                <Glow r={R(635, 462, 32, 22)} from={0.3} to={2.4} />
              </>
            ),
            pointer: [...press(U, "Send a test email"), ...hover(U, "Switch off"), ...hover(U, "Change address")],
          },
          {
            take: U, from: at(U, "telegram-card") - 0.2, to: EVENTS[U].duration - 0.1, rate: 1,
            cam: [{ at: 0, r: R(272, 640, 416, 240), pad: 1.0 }],
            layers: <Cover r={R(0, 56, 1600, 590)} />,
            pointer: [...hover(U, "Connect Telegram")],
          },
        ],
      });
    }
  }

  // A12 - Archive and restore
  {
    const T = "a-a12-take1";
    if (has(T)) out.push({
      id: "A12", title: "Archive and restore a student",
      vo: { file: "vo/A12.wav", at: 0.3 },
      line: { text: "Nothing is deleted.", from: 9, pos: "right" },
      clips: [
        {
          take: T, from: at(T, "hover:Archive student") - 0.8, to: at(T, "click:confirm Archive") + 0.5, rate: 1.3,
          cam: [{ at: 0, r: R(600, 330, 740, 520), pad: 1.0 }],
          pointer: [...press(T, "Archive student"), ...press(T, "confirm Archive")],
        },
        {
          take: T, from: at(T, "hover:Archived") - 0.6, to: at(T, "click:Leo") + 0.3, rate: 1.1,
          cam: [{ at: 0, r: R(272, 600, 1056, 300), pad: 1.0 }],
          layers: <Cover r={R(0, 0, 1600, 540)} />,
          pointer: [...press(T, "Archived"), ...press(T, "Leo")],
        },
        {
          take: T, from: at(T, "archived-note") - 0.2, to: at(T, "restored"), rate: 1.2,
          cam: [{ at: 0, r: R(272, 200, 1056, 300), pad: 1.0 }],
          layers: <Glow r={R(272, 285, 1056, 94)} from={0.3} to={2.6} color={C.warn} />,
          pointer: [...press(T, "Restore")],
        },
        {
          take: T, from: at(T, "restored") + 1.4, to: EVENTS[T].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(272, 80, 1056, 420), pad: 1.0 }],
        },
      ],
    });
  }

  // A13 - Your first note about a new student
  {
    const T = "a-a13-take1", U = "a-a13b-take4", V = "a-a13c-take1";
    if (has(T, U, V)) out.push({
      id: "A13", title: "Your first note about a new student",
      vo: { file: "vo/A13.wav", at: 0.3 },
      line: { text: "Start before lesson one.", from: 9, to: 17 },
      clips: [
        {
          take: T, from: at(T, "intro-card") - 0.2, to: at(T, "click:Record a note") + 0.6, rate: 1.3,
          cam: [{ at: 0, r: R(272, 640, 632, 250), pad: 1.0 }],
          layers: <Glow r={R(272, 701, 632, 166)} from={0.2} to={2.4} />,
          pointer: [...press(T, "Record a note")],
        },
        {
          take: T, from: at(T, "debrief-page") + 0.3, to: at(T, "click:Start") + 0.5, rate: 1,
          cam: [{ at: 0, r: R(272, 80, 1056, 520), pad: 1.0 }],
          pointer: [...press(T, "Start")],
        },
        {
          take: T, from: at(T, "click:Start") + 0.5, to: at(T, "click:Finish") + 0.5, rate: 12,
          faster: at(T, "click:Finish") - at(T, "click:Start"),
          cam: [{ at: 0, r: R(272, 200, 1056, 520), pad: 1.0 }],
        },
        {
          // the one fix: "b one" -> "B1", then save
          take: U, from: at(U, "hover:field:level") - 0.3, to: at(U, "click:Save note") + 0.6, rate: 1.3,
          cam: [{ at: 0, r: R(272, 250, 1056, 450), pad: 1.0 }],
          pointer: [...press(U, "field:level"), ...press(U, "Save note")],
        },
        {
          take: U, from: at(U, "click:Save note") + 0.6, to: at(U, "written"), rate: 7,
          faster: at(U, "written") - at(U, "click:Save note"),
          cam: [{ at: 0, r: R(272, 60, 1056, 600), pad: 1.0 }],
        },
        {
          take: U, from: at(U, "written"), to: EVENTS[U].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(272, 60, 1056, 600), pad: 1.0 }],
        },
        {
          take: V, from: at(V, "hover:Build games") - 0.8, to: at(V, "click:Build games") + 0.4, rate: 1,
          cam: [{ at: 0, r: R(905, 60, 430, 340), pad: 1.0 }],
          layers: LESSON_LEFT,
          pointer: [...press(V, "Build games")],
        },
        {
          take: V, from: at(V, "click:Build games") + 0.4, to: at(V, "build-done"), rate: 10,
          faster: at(V, "build-done") - at(V, "click:Build games"),
          cam: [{ at: 0, r: R(905, 60, 430, 340), pad: 1.0 }],
          layers: LESSON_LEFT,
        },
        {
          take: V, from: at(V, "build-done"), to: EVENTS[V].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(905, 60, 430, 340), pad: 1.0 }],
          layers: withCover(LESSON_LEFT, <Glow r={R(933, 175, 374, 150)} from={0.8} to={4} />),
        },
      ],
    });
  }

  // A14 - Teaching in the room
  {
    const T = "a-a14-take1";
    if (has(T)) out.push({
      id: "A14", title: "Teaching in the room",
      vo: { file: "vo/A14.wav", at: 0.3 },
      line: { text: "In the room, too.", from: 7.9, pos: "right" },
      clips: [
        {
          take: T, from: at(T, "setting") - 0.2, to: EVENTS[T].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(262, 600, 540, 280), pad: 1.0 }],
          layers: <Glow r={R(272, 718, 512, 76)} from={3.4} to={9.4} />,
          pointer: [...press(T, "Physical classroom")],
        },
      ],
    });
  }

  // A15 - If a recording is interrupted
  {
    const T = "a-a15-take1", U = "a-a15b-take1";
    if (has(T, U)) out.push({
      id: "A15", title: "If a recording is interrupted",
      vo: { file: "vo/A15.wav", at: 0.3 },
      line: { text: "Nothing lost.", from: 13.4, pos: "right" },
      tip: { text: "Keep the screen on during a lesson.", from: 5.4, to: 10.4 },
      clips: [
        {
          take: T, from: at(T, "click:Start lesson") + 0.5, to: at(T, "interrupt"), rate: 6,
          faster: at(T, "interrupt") - at(T, "click:Start lesson"),
          cam: [{ at: 0, r: R(272, 560, 1056, 340), pad: 1.0 }],
        },
        {
          take: T, from: at(T, "interrupt") + 0.2, to: at(T, "interrupt") + 2.6, rate: 1,
          cam: [{ at: 0, r: R(0, 0, 1600, 900), pad: 1.0 }],
          layers: <Interlude text="The phone goes off. Later, the lesson is opened again." />,
        },
        {
          take: U, from: at(U, "interrupted-card") - 0.2, to: at(U, "click:End it and record the debrief") + 0.5, rate: 1,
          cam: [{ at: 0, r: R(272, 260, 1056, 200), pad: 1.0 }],
          layers: <Glow r={R(272, 282, 1056, 152)} from={0.3} to={3} color={C.warn} />,
          pointer: [...hover(U, "Continue recording"), ...press(U, "End it and record the debrief")],
        },
        {
          take: U, from: at(U, "debrief-page") + 0.2, to: EVENTS[U].duration - 0.1, rate: 1,
          cam: [{ at: 0, r: R(272, 60, 1056, 500), pad: 1.0 }],
        },
      ],
    });
  }

  return out;
}

export const ADDONS: Addon[] = addons();
const END = 2;
/** Seconds into "Void Edge" where each add-on's bed starts, so they do not all open the same way. */
const MUSIC_FROM = 34;

export const addonFrames = (ch: Addon) => Math.round((chapterLen(ch) + END) * FPS);

export const AddonFilm: React.FC<{ id: string }> = ({ id }) => {
  const ch = ADDONS.find((c) => c.id === id)!;
  const len = chapterLen(ch);
  const voice = [
    ...(ch.vo ? [{ from: TITLE + ch.vo.at, to: TITLE + ch.vo.at + (VO_SECONDS[ch.id] ?? 8) }] : []),
    ...(ch.tutor ?? []).map((v) => ({ from: TITLE + v.at, to: TITLE + v.at + 2.5 })),
  ];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Sequence durationInFrames={Math.round(len * FPS)} name={`${ch.id} ${ch.title}`}>
        <ChapterView ch={ch} />
      </Sequence>
      <Sequence from={Math.round(len * FPS)} durationInFrames={END * FPS} name="end card">
        <EndCard dur={END} />
      </Sequence>
      <Soundtrack voice={voice} openEnd={TITLE} fadeOutAt={len - 1.5} fadeOutLen={3} startFrom={MUSIC_FROM} />
    </AbsoluteFill>
  );
};

/** All add-ons back to back, for review. */
export const allAddonsFrames = () => ADDONS.reduce((s, c) => s + addonFrames(c), 0);
export const AllAddons: React.FC = () => {
  let at0 = 0;
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {ADDONS.map((ch) => {
        const from = at0;
        at0 += addonFrames(ch);
        return (
          <Sequence key={ch.id} from={from} durationInFrames={addonFrames(ch)} name={ch.id}>
            <AddonFilm id={ch.id} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

