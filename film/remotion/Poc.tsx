// Proof of concept: Scenes 6-8 (0:40-1:16 in the 85 s film), from real takes.
// Every pixel of product UI is recorded footage; overlays are editorial only.
// Times inside each <Sequence> are local seconds. Source times ("trimBefore")
// are seconds into the take's master.mp4 - see raw/<take>/events.json.
import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { fit, Key, toScreen } from "./camera";
import {
  BlockedSlate, Callback, Caption, DraftNote, Glow, Pointer, Reveal, SceneTag, Shot, WaitBadge, WARM,
} from "./parts";

const S6 = "footage/scene6-summary-take1.mp4";
const S7 = "footage/scene7-homework-take1.mp4";
const IRON_MAN = "DRAFT - generated text names a film character (\"Iron Man\"). Not for release: see blockers.";

/** Short fade at the head of a cut. */
const Fade: React.FC<{ children: React.ReactNode; inS?: number }> = ({ children, inS = 0.25 }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  return <AbsoluteFill style={{ opacity: interpolate(t, [0, inS], [0, 1], { extrapolateRight: "clamp" }) }}>{children}</AbsoluteFill>;
};

// --- Scene 6: the summary --------------------------------------------------
const writingCam: Key[] = [{ at: 0, r: { x: 232, y: 200, w: 900, h: 420 } }];
// After the summary lands the page is scrolled 222 px; rects in those coords.
const card = { x: 262, y: 90, w: 620, h: 700 };
const whatMatters = { x: 285, y: 112, w: 575, h: 112 };
const covered = { x: 285, y: 232, w: 575, h: 146 };
const struggled = { x: 285, y: 388, w: 575, h: 218 };
const struggledFirst = { x: 293, y: 434, w: 556, h: 88 };
const nextLesson = { x: 285, y: 618, w: 575, h: 152 };
const summaryCam: Key[] = [
  { at: 0, r: card, pad: 1.06 },
  { at: 4.2, r: struggled, pad: 1.22, dy: 70 },
  { at: 7.0, r: nextLesson, pad: 1.4, dy: 70 },
];

const Scene6: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      {/* The real "Writing… Ns" wait: 14 s, shown in 3 s. */}
      <Sequence name="6a writing (14 s wait, x4.8)" durationInFrames={3 * fps}>
        <Shot src={S6} trimBefore={4.2} rate={4.8} keys={writingCam} />
        <WaitBadge real={14} from={0.2} to={3} />
      </Sequence>
      {/* The finished summary, revealed one section at a time. */}
      <Sequence name="6b summary" from={3 * fps} durationInFrames={9 * fps}>
        <Fade>
          <Shot src={S6} trimBefore={24.5} keys={summaryCam}>
            {/* Crop: the right column (homework, parent message) is not this scene. */}
            <div style={{ position: "absolute", left: 892, top: 0, width: 720, height: 900, background: "#f4f5f7" }} />
            <Reveal r={whatMatters} at={0.3} />
            <Reveal r={covered} at={1.0} />
            <Reveal r={struggled} at={1.7} />
            <Reveal r={nextLesson} at={2.4} />
            <Glow r={struggledFirst} from={4.2} to={6.6} color={WARM} />
            <Glow r={{ x: 293, y: 626, w: 476, h: 137 }} from={7.0} to={9} />
          </Shot>
          <Caption text="What was hard, in their own words." from={3.4} to={9} />
        </Fade>
      </Sequence>
      <SceneTag text="Scene 6 · take 1 · real summary, generated in 14 s" />
    </AbsoluteFill>
  );
};

// --- Scene 7: homework made for this student ---------------------------------
const panelCam: Key[] = [{ at: 0, r: { x: 912, y: 110, w: 416, h: 356 }, pad: 1.3 }];
const tipCam: Key[] = [{ at: 0, r: { x: 880, y: 330, w: 480, h: 240 }, pad: 1.1, dy: 60 }];
const chipCam: Key[] = [{ at: 0, r: { x: 860, y: 330, w: 520, h: 260 }, pad: 1.1, dy: 60 }];
const previewCam: Key[] = [{ at: 0, r: { x: 520, y: 40, w: 560, h: 500 }, pad: 1.1 }];
const sendCam: Key[] = [{ at: 0, r: { x: 840, y: 330, w: 560, h: 250 }, pad: 1.1, dy: 60 }];
const chipRect = { x: 933, y: 432.3, w: 248, h: 36 };
/** Crop: the summary column is Scene 6's; Scene 7 is the homework panel only. */
const LeftCrop = () => <div style={{ position: "absolute", left: 0, top: 0, width: 892, height: 900, background: "#f4f5f7" }} />;

const Scene7: React.FC = () => {
  const { fps } = useVideoConfig();
  const c = fit(chipCam[0].r, chipCam[0].pad, chipCam[0].dy);
  const a = toScreen(c, chipRect.x, chipRect.y);
  const chip = { x: a.x, y: a.y, w: chipRect.w * a.scale, h: chipRect.h * a.scale };
  return (
    <AbsoluteFill>
      <Sequence name="7a build click" durationInFrames={1.6 * fps}>
        <Shot src={S7} trimBefore={5.3} rate={1.2} keys={panelCam}><LeftCrop /></Shot>
        <Pointer keys={panelCam} path={[{ at: 0.05, x: 1230, y: 380 }, { at: 0.72, x: 1120, y: 209 }]} clickAt={1.47} />
      </Sequence>
      <Sequence name="7b reading the lesson (45 s wait, x18.8)" from={1.6 * fps} durationInFrames={2.4 * fps}>
        <Shot src={S7} trimBefore={7.22} rate={18.8} keys={panelCam}><LeftCrop /></Shot>
        <WaitBadge real={45} from={0.1} to={2.4} />
      </Sequence>
      <Sequence name="7c games built" from={4 * fps} durationInFrames={1.4 * fps}>
        <Fade><Shot src={S7} trimBefore={52.3} rate={2} keys={panelCam}><LeftCrop /></Shot></Fade>
        <DraftNote text={IRON_MAN} />
      </Sequence>
      <Sequence name="7d tip in the child's words" from={5.4 * fps} durationInFrames={2.2 * fps}>
        <Fade><Shot src={S7} trimBefore={57.8} rate={2.2} keys={tipCam}><LeftCrop /></Shot></Fade>
      </Sequence>
      <Sequence name="7e callback: interest -> theme" from={7.6 * fps} durationInFrames={2.8 * fps}>
        <Fade><Shot src={S7} trimBefore={64.9} rate={1} keys={chipCam}><LeftCrop /></Shot></Fade>
        <Callback
          start={0.1}
          chip={chip}
          crop={{ x: 272, y: 368, w: 632, h: 138 }}
          mark={{ x: 376, y: 409, w: 188, h: 26 }}
        />
      </Sequence>
      <Sequence name="7f preview what Alex will see" from={10.4 * fps} durationInFrames={2.4 * fps}>
        <Fade><Shot src={S7} trimBefore={72.6} rate={2} keys={previewCam} /></Fade>
        <DraftNote text={IRON_MAN} />
      </Sequence>
      <Sequence name="7g send" from={12.8 * fps} durationInFrames={2.2 * fps}>
        <Fade><Shot src={S7} trimBefore={85.8} rate={1.8} keys={sendCam}><LeftCrop /></Shot></Fade>
        <Pointer keys={sendCam} path={[{ at: 0.0, x: 1260, y: 600 }, { at: 0.28, x: 1120, y: 450 }]} clickAt={0.83} />
      </Sequence>
      <Caption text="Homework made for them." from={7.6} to={14.7} />
      <SceneTag text="Scene 7 · take 1 · real build (45 s), preview and send" />
    </AbsoluteFill>
  );
};

export const PocScenes6to8: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: "#f4f5f7" }}>
      <Sequence name="Scene 6 - The summary (12 s)" durationInFrames={12 * fps}>
        <Scene6 />
      </Sequence>
      <Sequence name="Scene 7 - Homework made for them (15 s)" from={12 * fps} durationInFrames={15 * fps}>
        <Scene7 />
      </Sequence>
      <Sequence name="Scene 8 - The student's side (9 s)" from={27 * fps} durationInFrames={9 * fps}>
        <Fade inS={0.4}>
          <BlockedSlate
            title="Scene 8 - The student's side"
            lines={[
              "The real homework names a film character in its title and in every question (\"Help Iron Man with Yesterday's Mission\").",
              "The exercise prompt asks for this on purpose (src/lib/exercises.ts: heroes \"welcome by name\").",
              "Not filmed, so Alex's one real completion is kept for when the content is clean. Nothing here is mocked up.",
            ]}
          />
        </Fade>
      </Sequence>
    </AbsoluteFill>
  );
};
