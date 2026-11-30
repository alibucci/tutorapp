// Camera over real footage, in the app's own CSS pixels (viewport 1600x900,
// recorded at 2x). A rect from events.json frames the shot; the camera never
// leaves the footage, and never zooms past what the 2x source can hold sharply.
import { Easing, interpolate } from "remotion";

export const VIEW = { w: 1600, h: 900 };
export const OUT = { w: 1920, h: 1080 };
export const BASE = OUT.w / VIEW.w; // 1.2
// 1.66 x 1.2 = 2.0: one source pixel per output pixel, never upscaled.
export const MAX_ZOOM = 1.66;

export type Rect = { x: number; y: number; w: number; h: number };
export type Cam = { s: number; cx: number; cy: number };
/** dy shifts the frame down (CSS px), leaving room under the subject for the caption. */
export type Key = { at: number; r: Rect; pad?: number; dy?: number };

export function fit(r: Rect, pad = 1.18, dy = 0): Cam {
  const s = Math.max(1, Math.min(MAX_ZOOM, VIEW.w / (r.w * pad), VIEW.h / (r.h * pad)));
  return { s, cx: r.x + r.w / 2, cy: r.y + r.h / 2 + dy };
}

/** Translate for a camera, clamped so the frame stays inside the footage. */
export function place(c: Cam) {
  const tx = Math.min(0, Math.max(VIEW.w - VIEW.w * c.s, VIEW.w / 2 - c.cx * c.s));
  const ty = Math.min(0, Math.max(VIEW.h - VIEW.h * c.s, VIEW.h / 2 - c.cy * c.s));
  return { tx, ty, s: c.s };
}

const ease = Easing.bezier(0.65, 0, 0.35, 1);

/** Camera at local time t (seconds): holds on each key, eases between them. */
export function camAt(keys: Key[], t: number, move = 1.1): Cam {
  const cams = keys.map((k) => fit(k.r, k.pad, k.dy));
  if (t <= keys[0].at) return cams[0];
  for (let i = 1; i < keys.length; i++) {
    const start = keys[i].at - move;
    if (t < start) return cams[i - 1];
    if (t < keys[i].at) {
      const p = interpolate(t, [start, keys[i].at], [0, 1], { easing: ease });
      const a = cams[i - 1], b = cams[i];
      // Zoom in log space so in and out read evenly.
      return {
        s: Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * p),
        cx: a.cx + (b.cx - a.cx) * p,
        cy: a.cy + (b.cy - a.cy) * p,
      };
    }
  }
  return cams[cams.length - 1];
}

/** Where a CSS-px point of the footage lands on the 1920x1080 frame. */
export function toScreen(c: Cam, x: number, y: number) {
  const { tx, ty, s } = place(c);
  return { x: (tx + x * s) * BASE, y: (ty + y * s) * BASE, scale: s * BASE };
}
