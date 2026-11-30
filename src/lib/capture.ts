/**
 * Whether this device stops the microphone when the page is not on screen.
 *
 * iOS and Android take the capture away from a page that is hidden - another
 * tab, another app, a locked screen - so a recording there has to stop and
 * say so. A computer's browser keeps recording in a background tab or behind
 * another window; there, leaving the page for the slides is part of teaching
 * and must not stop anything.
 *
 * An iPad asks for the desktop site and calls itself a Mac; its touch screen
 * gives it away.
 */
export function hiddenStopsCapture(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}
