// Music under the whole core: quieter than the voice, ducked while the
// narrator speaks, faded out before the close so the logo lands in silence.
// Track: "Void Edge" by Lesion X (Audio Library) - credit it where published.
import { Audio } from "@remotion/media";
import React from "react";
import { interpolate, staticFile } from "remotion";
import { FPS } from "./kit";

/** Seconds of the core timeline where a narrator line plays. */
export type Span = { from: number; to: number };

const OPEN = 0.5; // opening, music alone (the track starts softly)
const BED = 0.2; // between lines: title cards, pauses
const UNDER = 0.085; // under the voice (about -20 dB against it)
const RAMP = 0.35;

export const Soundtrack: React.FC<{ voice: Span[]; openEnd: number; fadeOutAt: number; fadeOutLen?: number; startFrom?: number }> = ({
  voice, openEnd, fadeOutAt, fadeOutLen = 6, startFrom = 0,
}) => (
  <Audio
    src={staticFile("music/music.mp3")}
    trimBefore={Math.round(startFrom * FPS)}
    volume={(f) => {
      const t = f / FPS;
      let v = t < openEnd ? OPEN : BED;
      if (t >= openEnd && t < openEnd + 1) v = interpolate(t, [openEnd, openEnd + 1], [OPEN, BED]);
      for (const s of voice) {
        if (t > s.from - RAMP && t < s.to + RAMP) {
          const k = Math.min(
            interpolate(t, [s.from - RAMP, s.from], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            interpolate(t, [s.to, s.to + RAMP], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          );
          v = v + (UNDER - v) * k;
        }
      }
      const fadeIn = interpolate(t, [0, 1.2], [0, 1], { extrapolateRight: "clamp" });
      const fadeOut = interpolate(t, [fadeOutAt, fadeOutAt + fadeOutLen], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
      return v * fadeIn * fadeOut;
    }}
  />
);
