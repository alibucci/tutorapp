"use client";

import Link from "next/link";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LevelMeter } from "@/components/LevelMeter";
import { MicPicker } from "@/components/MicPicker";
import { useClipTranscriber } from "@/hooks/useClipTranscriber";
import { useTutorRecorder } from "@/hooks/useTutorRecorder";
import { useWakeLock } from "@/hooks/useWakeLock";
import { hiddenStopsCapture } from "@/lib/capture";
import { INTERRUPTION_LABEL, type Lesson, type TranscriptSegment } from "@/lib/types";
import { clearLive, deleteEnd, listPieces, markLive, saveEnd } from "@/lib/offlineAudio";

/** How often a running lesson's transcript is copied to the server. */
const AUTOSAVE_MS = 10_000;

/**
 * The lesson goes to the recogniser in pieces. A piece ends at the first pause
 * in speech once it is MIN long, so a word is not cut in half, and at MAX
 * whatever is happening, so text never lags far behind the room.
 */
const MIN_CLIP_MS = 8_000;
const MAX_CLIP_MS = 25_000;

function draftKey(id: string) {
  return `tutor-signal:lesson:${id}`;
}

/** The copy kept on the device, for when the network is what failed. */
function readDraft(id: string): TranscriptSegment[] {
  try {
    const raw = window.localStorage.getItem(draftKey(id));
    return raw ? (JSON.parse(raw) as TranscriptSegment[]) : [];
  } catch {
    return [];
  }
}

/**
 * The plan's slides, the main thing on the lesson page.
 *
 * There is only ever one copy of the deck: it reports which slides were on
 * screen (F10-T02), so two copies would report a slide nobody looked at. It
 * sits on the page; "Fill the page" only restyles its box (the frame is not
 * reloaded), and "Open in a window" moves it into a window of its own - for a
 * second screen or a screen share - and takes it off the page.
 *
 * On a phone or tablet another tab would take the microphone away from the
 * recording, so there is no own window there.
 */
export function LessonMaterials({ planId, cardId }: { planId: string; cardId: string }) {
  const deck = `/api/plans/${planId}/cards/${cardId}/deck`;
  const [full, setFull] = useState(false);
  const [away, setAway] = useState(false);
  const [phone, setPhone] = useState(true);
  const win = useRef<Window | null>(null);
  useEffect(() => {
    // Read once on the client: the server cannot know the device.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhone(hiddenStopsCapture());
  }, []);
  // The window was closed by hand: the slides come back to the page.
  useEffect(() => {
    if (!away) return;
    const t = window.setInterval(() => {
      if (!win.current || win.current.closed) setAway(false);
    }, 1000);
    return () => window.clearInterval(t);
  }, [away]);

  function popOut() {
    const w = window.open(deck, "aloudli-slides");
    if (!w) return;
    win.current = w;
    setFull(false);
    setAway(true);
  }

  function bringBack() {
    win.current?.close();
    win.current = null;
    setAway(false);
  }

  return (
    <section className={`v2-slides${full ? " v2-slides-full" : ""}`} aria-label="Slides">
      <div className="v2-slides-bar">
        <span className="t-small font-medium mr-auto">{full ? "The recording carries on underneath." : "Slides and your notes"}</span>
        {!away && (
          <button className="btn btn-quiet btn-sm" onClick={() => setFull(!full)}>
            {full ? "Back to the lesson" : "Fill the page"}
          </button>
        )}
        {!phone && !full && (
          away ? (
            <button className="btn btn-quiet btn-sm" onClick={bringBack}>Show them here</button>
          ) : (
            <button className="btn btn-quiet btn-sm" onClick={popOut}>Open in a window</button>
          )
        )}
        {!full && (
          <>
            <a href={`${deck}?print=1`} target="_blank" rel="noopener" className="btn btn-quiet btn-sm">
              Print sheets
            </a>
            <a href={`/plans/${planId}/${cardId}`} className="btn btn-quiet btn-sm">
              The lesson plan
            </a>
          </>
        )}
      </div>
      {away ? (
        <p className="v2-slides-away t-small t-muted">The slides are open in their own window.</p>
      ) : (
        <iframe src={deck} title="Slides" className="v2-slides-frame" allow="fullscreen" />
      )}
    </section>
  );
}

export function LessonRecorder({ lesson, autoStart = false }: { lesson: Lesson; autoStart?: boolean }) {
  const router = useRouter();
  const isClassroom = lesson.mode === "classroom";

  const capturesStudent = lesson.capture === "both";

  // With both voices on one mic the gate is only a noise floor: the student sits
  // further from it than the tutor does, and must not be gated out.
  const [threshold, setThreshold] = useState(capturesStudent ? 0.012 : 0.04);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  /** Finish was pressed and the last pieces are still being transcribed. */
  const [finishing, setFinishing] = useState(false);
  /** Finishing has taken long enough to offer not waiting any longer. */
  const [slowFinish, setSlowFinish] = useState(false);
  /** Ends the wait for the last pieces, when the tutor will not wait. */
  const stopWaitingRef = useRef<(() => void) | null>(null);
  /** The end-of-lesson save failed; the transcript is still here to retry. */
  const [unsaved, setUnsaved] = useState(false);
  /**
   * Started earlier and never ended: the tab closed, the phone died, or the
   * browser threw it away in the background. Offer to carry on rather than
   * start over.
   */
  const [interrupted, setInterrupted] = useState(
    Boolean(lesson.startedAt && !lesson.endedAt),
  );

  const gate = useMemo(
    () =>
      isClassroom || capturesStudent ? { threshold, holdMs: 700 } : null,
    [isClassroom, capturesStudent, threshold],
  );

  /** Time from before an interruption, so a carried-on lesson stays in order. */
  const baseRef = useRef(0);
  const isGroup = lesson.kind === "group";
  // Pieces that fail go again by themselves every half minute, while the
  // lesson carries on, rather than piling up for the end.
  // Pieces that cannot be sent are kept on this device until they can be -
  // only where the transcript is allowed at all.
  const speech = useClipTranscriber(lesson.language, {
    lines: isGroup,
    autoRetry: true,
    keepFor: capturesStudent ? lesson.id : undefined,
    lessonId: lesson.id,
  });
  /** The end could not be saved: it is kept on this device and goes later. */
  const [keptEnd, setKeptEnd] = useState(false);
  const rec = useTutorRecorder({
    gate,
    // The screen went off: what was said up to now goes off to be read.
    onAutoPause: () => void clipsRef.current.cut(),
  });
  const wakeLock = useWakeLock();

  // Ask for the mic as soon as the page opens so the meter is live, and put
  // back whatever an interrupted run already captured - the server's copy or
  // the device's, whichever got further.
  useEffect(() => {
    void rec.arm();
    if (interrupted) {
      const local = readDraft(lesson.id);
      const saved = local.length > lesson.transcript.length ? local : lesson.transcript;
      speech.restore(saved);
      // Carrying on starts the clock at zero again; this keeps new lines after
      // the old ones.
      baseRef.current = saved.length ? saved[saved.length - 1].t + 1000 : 0;
    }
    // one-shot on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pieces this device kept from an earlier visit go with this page's retries;
  // while it is open, the background sender leaves this lesson to it.
  useEffect(() => {
    if (!capturesStudent) return;
    void listPieces(lesson.id).then((pieces) => speech.adopt(pieces)).catch(() => {});
    markLive(lesson.id);
    const beat = window.setInterval(() => markLive(lesson.id), 5000);
    return () => {
      window.clearInterval(beat);
      clearLive(lesson.id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturesStudent, lesson.id]);

  const recording = rec.state === "recording";
  const paused = rec.state === "paused";
  const live = recording || paused;

  // Only transcribe where the student is a consenting participant. The gate
  // cuts by loudness, not by who is speaking, so in tutor-only mode a
  // transcript could still hold the words of a child nobody agreed to record.
  const transcribes = capturesStudent;

  // --- the lesson, in pieces, to the recogniser ----------------------------

  const elapsedRef = useRef(0);
  const gateOpenRef = useRef(true);
  /** Whether the gate opened at all during the piece now recording. */
  const heardRef = useRef(false);
  useEffect(() => {
    elapsedRef.current = rec.elapsedMs;
    gateOpenRef.current = rec.gateOpen;
    if (rec.gateOpen) heardRef.current = true;
  }, [rec.elapsedMs, rec.gateOpen]);
  const lessonMs = () => baseRef.current + elapsedRef.current;

  /** Lesson time where the piece now recording began; null when none is. */
  const clipStartRef = useRef<number | null>(null);

  function openClip() {
    if (!transcribes || clipStartRef.current !== null) return;
    if (rec.startClip()) {
      clipStartRef.current = lessonMs();
      heardRef.current = gateOpenRef.current;
    }
  }

  /** End the piece now recording and send it. Resolves once it is sent off. */
  function cutClip(): Promise<void> {
    const t = clipStartRef.current;
    if (t === null) return Promise.resolve();
    clipStartRef.current = null;
    // A piece the gate never opened for is room noise or silence: there is
    // nothing in it to read, and sending it would only be paid for.
    const heard = heardRef.current;
    const length = lessonMs() - t;
    const ended = rec.endClip().then((clip) => {
      if (clip && heard) void speech.send(clip, t, undefined, 0, length);
    });
    // A recorder the phone has frozen may never say it stopped; the lesson
    // must still be able to end.
    return Promise.race([ended, new Promise<void>((resolve) => window.setTimeout(resolve, 5000))]);
  }

  // The interval and the auto-pause outlive any one render; they call through
  // this, as the autosave below does.
  const clipsRef = useRef({ open: openClip, cut: cutClip });
  useEffect(() => {
    clipsRef.current = { open: openClip, cut: cutClip };
  });

  // Checked on every reading from the audio thread (about 24 a second), not on
  // a timer: behind the slides' window the page is in the background, where a
  // browser lets a timer run as rarely as once a minute - and the pieces would
  // grow to a minute long. The audio thread's readings keep coming.
  useEffect(() => {
    if (!recording || !transcribes) return;
    const start = clipStartRef.current;
    if (start === null) return;
    const length = lessonMs() - start;
    // The gate closing is a pause in speech: a clean place to cut.
    if (length >= MAX_CLIP_MS || (length >= MIN_CLIP_MS && !rec.gateOpen)) {
      void clipsRef.current.cut();
      clipsRef.current.open();
    }
  }, [rec.elapsedMs, rec.gateOpen, recording, transcribes]);

  // --- keeping a running lesson safe ---------------------------------------

  const savedCountRef = useRef(lesson.transcript.length);
  const live_ = rec.state === "recording" || rec.state === "paused";

  /** Copy progress to the server. `keepalive` lets it finish as the page dies. */
  function saveProgress(keepalive = false) {
      const transcript = speech.segmentsRef.current;
      if (transcribes && transcript.length === savedCountRef.current) return;
      savedCountRef.current = transcript.length;
      void fetch(`/api/lessons/${lesson.id}`, {
        method: "PATCH",
        keepalive,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(transcribes && { transcript }),
          interruptions: rec.interruptions,
          recordedMs: Math.round(rec.openMs),
        }),
      }).catch(() => {
        // Try again on the next tick rather than losing it.
        savedCountRef.current = -1;
      });
  }
  const saveRef = useRef(saveProgress);
  useEffect(() => {
    saveRef.current = saveProgress;
  });

  useEffect(() => {
    if (!live_) return;
    const timer = window.setInterval(() => saveRef.current(), AUTOSAVE_MS);
    // The moment the app is hidden is the last moment we are sure to run.
    const onHide = () => {
      if (document.visibilityState === "hidden") saveRef.current(true);
    };
    const onPageHide = () => saveRef.current(true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [live_]);

  // And a copy on the device, every time a line lands.
  useEffect(() => {
    if (!transcribes || speech.segments.length === 0) return;
    try {
      window.localStorage.setItem(draftKey(lesson.id), JSON.stringify(speech.segments));
    } catch {
      // Private mode or full storage: the server copy still runs.
    }
  }, [transcribes, speech.segments, lesson.id]);

  async function begin() {
    // Taken before recording so a lock cannot land in the gap.
    await wakeLock.acquire();
    if (!lesson.startedAt) {
      await fetch(`/api/lessons/${lesson.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startedAt: new Date().toISOString() }),
      }).catch(() => {});
    }
    setInterrupted(false);
    await rec.start();
    openClip();
  }

  /** Save the end of the lesson. Safe to call again if it failed. */
  async function finishSave(transcript: TranscriptSegment[]) {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/lessons/${lesson.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(transcribes && { transcript }),
          interruptions: rec.interruptions,
          endedAt: new Date().toISOString(),
          ...(rec.openMs > 0 && { recordedMs: Math.round(rec.openMs) }),
        }),
      });
      if (!res.ok) throw new Error("Could not save the lesson.");
      try {
        window.localStorage.removeItem(draftKey(lesson.id));
      } catch {
        // nothing to clean
      }
      setUnsaved(false);
      // Saved after all: nothing left to send later.
      void deleteEnd(lesson.id);
      void wakeLock.release();
      router.push(`/lesson/${lesson.id}/debrief`);
    } catch {
      setUnsaved(true);
      setSaving(false);
      // No internet: the end and the text so far wait on this device, and go
      // by themselves once it is back - this page can be closed.
      const kept = transcribes
        ? await saveEnd({
            lessonId: lesson.id,
            title: lesson.title,
            transcript,
            endedAt: new Date().toISOString(),
            ...(rec.openMs > 0 && { recordedMs: Math.round(rec.openMs) }),
            interruptions: rec.interruptions,
          })
        : false;
      setKeptEnd(kept);
      setSaveError(
        kept
          ? "No internet, so the lesson is kept on this device. It is sent by itself when the internet is back - you can close this page. Do the debrief once you are online."
          : "Could not save the end of the lesson - probably the connection. Nothing is lost: try again when you have signal.",
      );
    }
  }

  /**
   * Wait for every piece still out, unless the tutor stops waiting. Each piece
   * has its own time limit, so this ends either way; the button is for a
   * tutor who would rather decide than watch.
   */
  async function waitForPieces(): Promise<TranscriptSegment[] | null> {
    setFinishing(true);
    setSlowFinish(false);
    const slow = window.setTimeout(() => setSlowFinish(true), 30_000);
    const transcript = await Promise.race([
      speech.settle(),
      new Promise<null>((resolve) => {
        stopWaitingRef.current = () => resolve(null);
      }),
    ]);
    window.clearTimeout(slow);
    stopWaitingRef.current = null;
    setFinishing(false);
    setSlowFinish(false);
    return transcript;
  }

  async function end() {
    setConfirmingEnd(false);
    setFinishing(true);
    // The last piece, then every piece still out, before anything is saved.
    await cutClip();
    // Audio is never kept, so only the transcript and the timings are saved.
    rec.stop();
    const transcript = await waitForPieces();
    // Leaving now would lose what failed or is still on its way - it exists
    // only on this page. The tutor chooses below.
    if (!transcript || speech.failedRef.current.length) return;
    await finishSave(transcript);
  }

  /** After a failed piece: try it again, then finish once all are back. */
  async function retryAndFinish() {
    speech.retry();
    const transcript = await waitForPieces();
    if (!transcript || speech.failedRef.current.length) return;
    await finishSave(transcript);
  }

  /**
   * Throw the take away and go back to before Start: transcript, timings and
   * interruptions, here and on the server. The lesson record itself stays.
   */
  async function startOver() {
    setConfirmingRestart(false);
    // The piece now recording is thrown away, not sent.
    clipStartRef.current = null;
    void rec.endClip();
    rec.stop();
    void wakeLock.release();
    speech.reset();
    baseRef.current = 0;
    savedCountRef.current = 0;
    try {
      window.localStorage.removeItem(draftKey(lesson.id));
    } catch {
      // nothing to clean
    }
    await fetch(`/api/lessons/${lesson.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(transcribes && { transcript: [] }),
        interruptions: [],
        recordedMs: 0,
      }),
    }).catch(() => {});
    setInterrupted(false);
    // A stopped recorder cannot start again; a fresh one is built here.
    await rec.arm(rec.deviceId || undefined);
  }

  // "Start lesson" on a plan card: start as soon as the mic is ready, once.
  // Never over an interrupted lesson - that asks the tutor what to do.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || interrupted || lesson.startedAt || rec.state !== "ready") return;
    autoStarted.current = true;
    // A reload of this page must not start a second take.
    router.replace(`/lesson/${lesson.id}`);
    void begin();
    // begin() reads current state; this runs once, when the mic is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, interrupted, lesson.startedAt, rec.state]);

  function pause() {
    void cutClip();
    rec.pause();
  }

  async function resume() {
    // The screen lock is gone after the screen went off.
    await wakeLock.acquire();
    await rec.resume();
    openClip();
  }

  return (
    <div className="stack">
      {interrupted && (
        <section className="card card-pad space-y-3 border-warn">
          <p className="t-subtitle">This lesson was interrupted</p>
          <p className="t-small t-muted">
            It started{" "}
            {lesson.startedAt && new Date(lesson.startedAt).toLocaleTimeString()} and
            was never ended - the page closed or the phone went off.
            {transcribes &&
              ` ${speech.segments.length} lines of transcript were saved and are kept.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void begin()}
              disabled={rec.state === "idle"}
              className="btn btn-primary"
            >
              Continue recording
            </button>
            <button
              onClick={() => void finishSave(speech.segmentsRef.current)}
              disabled={saving}
              className="btn btn-quiet"
            >
              End it and record the debrief
            </button>
            <button onClick={() => setConfirmingRestart(true)} className="btn btn-quiet">
              Start over
            </button>
          </div>
        </section>
      )}

      <section className="card card-pad v2-rec">
        <div className="v2-rec-line">
          <span className={`v2-rec-dot${recording ? " v2-rec-on" : ""}`} aria-hidden />
          <span className="t-small font-medium">
            {unsaved
              ? "Not saved yet"
              : finishing
                ? "Finishing"
                : interrupted
                  ? "Interrupted"
                : rec.state === "stopped"
                  ? "Ended"
                  : recording
                    ? "Recording"
                    : paused
                      ? "Paused"
                      : rec.state === "idle"
                        ? // Refused or missing: say so here, not only in the note further down.
                          rec.error
                          ? "The microphone is not available - see below"
                          : "Getting the microphone ready"
                        : "Ready to start"}
          </span>
          <span className="font-mono t-num t-small t-muted">
            {formatMs(rec.elapsedMs)}
            {gate && ` (${formatMs(rec.openMs)} captured)`}
          </span>
        </div>
        {live && (
          <p className="t-caption t-muted">
            {wakeLock.active
              ? "The screen is kept awake."
              : wakeLock.supported
                ? "The screen is NOT kept awake. If it turns off, recording pauses."
                : "This browser cannot keep the screen awake. If it turns off, recording pauses."}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
        {unsaved ? (
          <>
            <button
              onClick={() => void finishSave(speech.segmentsRef.current)}
              disabled={saving}
              className="btn btn-primary btn-sm"
            >
              {saving ? "Saving…" : "Try saving again"}
            </button>
            {keptEnd && (
              <Link href="/" className="btn btn-quiet btn-sm">
                Done for now
              </Link>
            )}
          </>
        ) : interrupted || finishing || rec.state === "stopped" ? (
          // Stopped: this take is over. Starting again here would record a
          // second lesson over the end of the first.
          null
        ) : !live ? (
          <button
            onClick={() => void begin()}
            disabled={rec.state === "idle" || saving}
            className="btn btn-primary"
          >
            {saving ? "Saving…" : "Start lesson"}
          </button>
        ) : (
          <>
            {recording ? (
              <button
                onClick={pause}
                className="btn btn-quiet btn-sm"
              >
                Pause
              </button>
            ) : (
              <button
                onClick={() => void resume()}
                className="btn btn-primary btn-sm"
              >
                Continue
              </button>
            )}
            <button
              onClick={() => setConfirmingEnd(true)}
              className="btn btn-quiet btn-sm"
            >
              Finish &amp; review
            </button>
            <button
              onClick={() => setConfirmingRestart(true)}
              className="btn btn-quiet btn-sm"
            >
              Start over
            </button>
          </>
        )}

        </div>
      </section>

      <p className="t-caption t-muted">
        {isGroup
          ? capturesStudent
            ? "Everyone's voices, with a live transcript. All the parents have consented. Afterwards you check who said what yourself - names you use naturally only help suggest it."
            : "No live transcript: not every parent has consented, and the transcript would hold every child's words. Your debrief straight after the lesson, with a few words on each child, is what their summaries are built from."
          : capturesStudent
            ? "Both voices, with a live transcript. The parent has consented."
            : "Your voice only, and no live transcript - without the parent's consent the transcript could pick up the student. Your debrief straight after the lesson is what the summary is built from."}
      </p>

      <details className="v2-more v2-rec-mic" open={!live}>
        <summary>Microphone and level</summary>
        <div className="space-y-4 mt-3">
        <MicPicker
          devices={rec.devices}
          value={rec.deviceId}
          onChange={(id) => void rec.arm(id)}
          disabled={live}
        />

        <div className="space-y-2">
          <div className="flex items-baseline justify-between t-small">
            <span className="font-medium">Input level</span>
            <span className="t-caption t-muted">
              {isClassroom
                ? rec.gateOpen
                  ? "gate open - writing audio"
                  : "gate closed - room audio discarded"
                : "recording your mic only"}
            </span>
          </div>
          <LevelMeter
            level={rec.level}
            threshold={gate ? threshold : null}
            gateOpen={rec.gateOpen}
          />
        </div>

        {gate && (
          <label className="block">
            <span className="label">
              Gate threshold
            </span>
            <input
              type="range"
              min={0.005}
              max={0.15}
              step={0.005}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-full accent-[var(--accent)]"
            />
            <span className="hint">
              {capturesStudent
                ? `Keep this low - it only cuts room noise. ${isGroup ? "Everyone" : "Both of you"} must stay above the line.`
                : "Speak normally and raise this until the bar only turns green for you. Below the line, nothing is written to disk or sent anywhere."}
            </span>
          </label>
        )}

        </div>
      </details>

      {rec.error && <p className="note note-warn">{rec.error}</p>}

      {rec.autoPaused === "screen-off" && (
        <div className="enter card card-accent card-pad">
          <p className="t-subtitle">
            Recording paused - the screen went off.
          </p>
          <p className="t-caption t-muted mt-1">
            Everything up to this point is kept. Tap continue to carry on.
          </p>
          <button
            onClick={() => void resume()}
            className="mt-3 btn btn-primary"
          >
            Continue recording
          </button>
        </div>
      )}

      {rec.interruptions.length > 0 && (
        <div className="enter card card-accent card-pad t-small">
          <p className="font-medium">This recording was interrupted.</p>
          <ul className="mt-1.5 space-y-0.5 t-caption">
            {rec.interruptions.map((i, n) => (
              <li key={n}>
                {new Date(i.at).toLocaleTimeString()} &mdash;{" "}
                {INTERRUPTION_LABEL[i.kind]}
              </li>
            ))}
          </ul>
          <p className="mt-2 t-caption">
            The transcript after this point may be missing. Check it before
            relying on the summary.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={confirmingEnd}
        title="Finish the lesson?"
        body={`${formatMs(rec.elapsedMs)} recorded. This stops the recording and takes you to the debrief - it cannot be resumed afterwards.`}
        confirmLabel="Finish & review"
        cancelLabel="Keep recording"
        onConfirm={() => void end()}
        onCancel={() => setConfirmingEnd(false)}
      />

      <ConfirmDialog
        open={confirmingRestart}
        title="Are you sure you want to start over?"
        body={
          transcribes
            ? "The recording stops, and the transcript so far is deleted - on this device and on the server. You start again from zero. This cannot be undone."
            : "The recording stops and its timings are deleted. You start again from zero. This cannot be undone."
        }
        confirmLabel="Start over"
        cancelLabel="Keep recording"
        onConfirm={() => void startOver()}
        onCancel={() => setConfirmingRestart(false)}
      />

      {saveError && <p className={`note ${keptEnd ? "note-accent" : "note-warn"}`}>{saveError}</p>}

      {finishing && (
        <div className="note note-quiet space-y-2">
          <p>
            {speech.pending.length > 1
              ? `Sending the last ${speech.pending.length} parts of the lesson…`
              : "Transcribing the last part of the lesson…"}
          </p>
          {slowFinish && (
            <>
              <p className="t-small">
                The connection is slow. You can stop waiting: what has not
                arrived stays on this page to send again.
              </p>
              <button onClick={() => stopWaitingRef.current?.()} className="btn btn-quiet">
                Stop waiting
              </button>
            </>
          )}
        </div>
      )}

      {!finishing && !live && (speech.failed.length > 0 || (rec.state === "stopped" && speech.pending.length > 0)) && (
        <div className="note note-warn space-y-2">
          <p>
            {speech.failed.length > 0 &&
              `${speech.failed.length === 1 ? "One part" : `${speech.failed.length} parts`} of the lesson could not be transcribed: ${speech.failed[0].error} `}
            {speech.pending.length > 0 &&
              `${speech.pending.length === 1 ? "One part is" : `${speech.pending.length} parts are`} still on the way. `}
            {speech.failed.length > 0 && speech.failed.every((f) => f.savedId !== undefined)
              ? "They are kept on this device and sent by themselves when the internet is back (kept 7 days at most). You can finish now."
              : "The audio is still on this page, but only until you leave it."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => void retryAndFinish()} className="btn btn-primary">
              Try again
            </button>
            <button
              onClick={() => void finishSave(speech.segmentsRef.current)}
              disabled={saving}
              className="btn btn-quiet"
            >
              Finish without them
            </button>
          </div>
        </div>
      )}

      {transcribes && (
      <section className="space-y-3">
        <details className="v2-more">
          <summary>
            Transcript &middot; {speech.segments.length} {speech.segments.length === 1 ? "line" : "lines"}
            <span className="t-caption t-muted font-normal">
              {" "}
              &middot;{" "}
              {speech.pending.length > 0 ? "transcribing…" : recording ? "listening" : "idle"}
            </span>
          </summary>
        <div className="max-h-80 space-y-2 overflow-y-auto card p-4 t-small mt-3">
          {speech.segments.length === 0 && (
            <p className="text-muted">
              {isGroup ? "Everyone's words land" : "Both voices land"} here a few
              seconds after they are said. It is saved as you go.
            </p>
          )}
          {speech.segments.map((s, i) => (
            <p key={i}>
              <span className="mr-2 font-mono t-caption t-muted">
                {formatMs(s.t)}
              </span>
              {s.text}
            </p>
          ))}
        </div>
        </details>
        {live && speech.failed.length > 0 && (
          <p className="t-caption">
            {speech.failed.length} {speech.failed.length === 1 ? "part" : "parts"} could not be
            sent yet - probably the connection. Trying again every half minute; keep going.
            {speech.failed.some((f) => f.savedId !== undefined) && " They are kept on this device until they are sent."}
          </p>
        )}
      </section>
      )}
    </div>
  );
}

function formatMs(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}
