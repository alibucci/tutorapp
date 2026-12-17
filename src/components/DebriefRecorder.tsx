"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LevelMeter } from "@/components/LevelMeter";
import { useClipTranscriber } from "@/hooks/useClipTranscriber";
import { useTutorRecorder } from "@/hooks/useTutorRecorder";
import { useWakeLock } from "@/hooks/useWakeLock";
import { canSkipDebrief, debriefSource, hasDebrief } from "@/lib/debrief";
import {
  DEBRIEF_PROMPTS,
  INTRO_PROMPTS,
  type DebriefAnswer,
  type DebriefSource,
  type Lesson,
  type TranscriptSegment,
} from "@/lib/types";

type Phase = "ready" | "running" | "review";

/**
 * One question. In a group lesson it also says which child it is about; the
 * last one, about the group, is optional.
 */
type Prompt = { id: string; label: string; child?: string; childName?: string; optional?: boolean };

/** How often a running debrief is copied to the server. */
const AUTOSAVE_MS = 5_000;

/**
 * An answer goes to the recogniser in pieces as it is spoken, so its words
 * appear while the tutor is still talking. A piece ends at a pause once it is
 * a few seconds long, and at MAX whatever is happening.
 */
const MIN_PIECE_MS = 3_000;
const MAX_PIECE_MS = 20_000;
/** Quiet this long is a pause between phrases. */
const PAUSE_MS = 700;
/** Input level above which someone is speaking (0..1 RMS). */
const SPEAKING_LEVEL = 0.02;

type Draft = {
  segments: TranscriptSegment[];
  edits: Record<string, string>;
  /** What was typed while recording, by prompt. */
  typed?: Record<string, string>;
  /** The tutor's private note (F10-T03). */
  note?: string;
  /** Quick debrief: the text kept from earlier takes, and where the newest take's words start. */
  carried?: Record<string, { text: string; source?: DebriefSource }>;
  since?: number;
};

/** Where an answer's words came from when an earlier take and a newer one both hold some. */
function joinSource(a: DebriefSource | undefined, b: DebriefSource | undefined): DebriefSource | undefined {
  if (!a) return b;
  if (!b) return a;
  return a === b ? a : "both";
}

const QUICK_PLACEHOLDER =
  "Describe what you covered, what the student struggled with, what improved, and what they should practise next...";

function draftKey(id: string) {
  return `tutor-signal:debrief:${id}`;
}

function readDraft(id: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(id));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

export function DebriefRecorder({
  lesson,
  prompts,
  quick = false,
  onBegun,
}: {
  lesson: Lesson;
  /** Questions of its own: a group lesson asks about each child by name. */
  prompts?: readonly Prompt[];
  /**
   * Quick debrief (UI/UX V2): one question, the text box always under the
   * microphone, and another take adds to the text instead of replacing it.
   */
  quick?: boolean;
  /** Told once something has been said or typed, so the page can stop offering the other mode. */
  onBegun?: () => void;
}) {
  // An intro note asks about the child; a debrief asks about the lesson.
  const PROMPTS: readonly Prompt[] =
    prompts ?? (lesson.kind === "intro" ? INTRO_PROMPTS : DEBRIEF_PROMPTS);
  // A group's questions are shown one child at a time, under a bar per child:
  // three questions about someone is easy to face; nine in a list is not.
  const children = [...new Map(PROMPTS.filter((p) => p.child).map((p) => [p.child, p])).values()];
  const [activeChild, setActiveChild] = useState(children[0]?.child);
  // One question on each child (UI/UX V2): the whole debrief fits on one
  // screen to read and correct; the bars are only for recording, to say whom
  // the words are about.
  const onePerChild = children.length > 0 && PROMPTS.every((p) => PROMPTS.filter((q) => q.child === p.child).length === 1);
  const router = useRouter();
  const rec = useTutorRecorder();
  const speech = useClipTranscriber(lesson.language, { lessonId: lesson.id });
  const wakeLock = useWakeLock();

  // A debrief that was under way when the page died comes back on the review
  // screen with what had been said, rather than vanishing.
  const unfinished = lesson.debrief.length === 0 && lesson.debriefTranscript.length > 0;
  // A saved debrief opens as it was saved, to be corrected (F10-T03).
  const reopened = hasDebrief(lesson);
  const savedAnswers = new Map(lesson.debrief.map((a) => [a.promptId, a]));
  const [phase, setPhase] = useState<Phase>(unfinished || reopened ? "review" : "ready");
  /** Something was recorded: false when the tutor went straight to typing. */
  const [spoke, setSpoke] = useState(unfinished);
  const [index, setIndex] = useState(0);
  const [edits, setEdits] = useState<Record<string, string>>(() =>
    reopened ? Object.fromEntries(lesson.debrief.map((a) => [a.promptId, a.text])) : {},
  );
  /** Typed during recording, alongside what is said. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  /** The tutor's private note: kept on the lesson, never sent on (F10-T03). */
  const [note, setNote] = useState(lesson.privateNote ?? "");
  const [saving, setSaving] = useState(false);
  /** The last clip is still being written after Finish. */
  const [closing, setClosing] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Quick debrief: the text from earlier takes, kept as it was when "Record more" was pressed. */
  const [carried, setCarried] = useState<Record<string, { text: string; source?: DebriefSource }>>({});
  /** Quick debrief: the transcript segments before this index belong to earlier takes. */
  const [since, setSince] = useState(0);

  const begun = phase !== "ready" || Object.values(typed).some((t) => t.trim()) || Object.keys(carried).length > 0;
  useEffect(() => {
    if (begun) onBegun?.();
  }, [begun, onBegun]);

  /** Start ms (relative to the debrief) of each prompt, so a tutor can advance early. */
  const boundariesRef = useRef<number[]>([]);
  const startedAtRef = useRef(0);
  const indexRef = useRef(0);
  /** When the clip now recording began, ms into the debrief. */
  const clipStartRef = useRef(0);
  /** When the voice was last above SPEAKING_LEVEL, and whether this piece has any. */
  const lastLoudRef = useRef(0);
  const heardRef = useRef(false);
  useEffect(() => {
    if (rec.level > SPEAKING_LEVEL) {
      lastLoudRef.current = performance.now();
      heardRef.current = true;
    }
  }, [rec.level]);

  useEffect(() => {
    void rec.arm();
    const local = readDraft(lesson.id);
    if (unfinished || local) {
      const server = lesson.debriefTranscript;
      speech.restore(
        local && local.segments.length > server.length ? local.segments : server,
      );
      // Device storage only exists after hydration, so this cannot be read
      // during render; restoring it here is a one-time sync from outside React.
      /* eslint-disable react-hooks/set-state-in-effect */
      if (local?.edits) setEdits(local.edits);
      if (local?.typed) setTyped(local.typed);
      if (local?.note) setNote(local.note);
      if (local?.carried) setCarried(local.carried);
      if (local?.since) setSince(local.since);
      if (local && local.segments.length) {
        setSpoke(true);
        setPhase("review");
      }
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    // one-shot on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * End the clip for the prompt on screen and send it off. Each prompt is its
   * own recording, so an answer is tagged by where it was said, not by when
   * the text came back.
   */
  function cutClip(): Promise<void> {
    const tag = PROMPTS[indexRef.current].id;
    const t = clipStartRef.current;
    return rec.endClip().then((clip) => {
      if (clip) void speech.send(clip, t, tag);
    });
  }

  function finish() {
    void wakeLock.release();
    setPhase("review");
    // The microphone is let go only once the last clip has been written.
    setClosing(true);
    void cutClip().then(() => {
      rec.release();
      setClosing(false);
    });
    saveRef.current(false);
  }

  function advance() {
    const next = indexRef.current + 1;
    if (next >= PROMPTS.length) {
      finish();
      return;
    }
    goTo(next);
  }

  function goTo(next: number) {
    if (next === indexRef.current) return;
    void cutClip();
    setActiveChild(PROMPTS[next].child);
    indexRef.current = next;
    clipStartRef.current = performance.now() - startedAtRef.current;
    heardRef.current = false;
    rec.startClip();
    boundariesRef.current.push(clipStartRef.current);
    setIndex(next);
  }

  /**
   * Send what has been said so far for this prompt once the tutor pauses, so
   * the text shows up as they go rather than only after "Next". Every piece
   * keeps the prompt's tag, so the answer is still one answer.
   */
  function splitAtPause() {
    const now = performance.now() - startedAtRef.current;
    const length = now - clipStartRef.current;
    const paused = performance.now() - lastLoudRef.current >= PAUSE_MS;
    const ready = heardRef.current && length >= MIN_PIECE_MS && paused;
    if (!ready && length < MAX_PIECE_MS) return;
    // Twenty seconds of silence is nothing to read, and every call is paid for.
    if (heardRef.current) void cutClip();
    else void rec.endClip();
    clipStartRef.current = now;
    heardRef.current = false;
    rec.startClip();
  }

  /** Copy what has been said so far to the server, without marking it done. */
  function saveProgress(keepalive: boolean) {
    const debriefTranscript = speech.segmentsRef.current;
    if (!debriefTranscript.length) return;
    void fetch(`/api/lessons/${lesson.id}`, {
      method: "PATCH",
      keepalive,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ debriefTranscript }),
    }).catch(() => {});
  }

  // The interval and the listeners below outlive any one render, so they call
  // through refs. Depending on the functions themselves tore the interval down
  // on every render - the level meter re-renders ~24 times a second.
  const splitRef = useRef(splitAtPause);
  const saveRef = useRef(saveProgress);
  useEffect(() => {
    splitRef.current = splitAtPause;
    saveRef.current = saveProgress;
  });

  // The tutor moves on when they are done; nothing advances on its own.
  useEffect(() => {
    if (phase !== "running") return;

    const id = window.setInterval(() => splitRef.current(), 200);

    const autosave = window.setInterval(() => saveRef.current(false), AUTOSAVE_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") saveRef.current(true);
    };
    const onPageHide = () => saveRef.current(true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(id);
      window.clearInterval(autosave);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [phase, PROMPTS.length]);

  // The device keeps its own copy too, including what the tutor has typed.
  useEffect(() => {
    if (phase === "ready") return;
    try {
      window.localStorage.setItem(
        draftKey(lesson.id),
        JSON.stringify({ segments: speech.segments, edits, typed, note, carried, since }),
      );
    } catch {
      // Private mode or full storage: the server copy still runs.
    }
  }, [phase, speech.segments, edits, typed, note, carried, since, lesson.id]);

  /**
   * What the tutor typed over the top, keyed by prompt. Everything else is
   * derived from the transcript on each render rather than copied into state
   * once, because the recogniser can still be handing over the last utterance
   * while the review screen is already up - a snapshot would miss it.
   */
  const answers: DebriefAnswer[] = PROMPTS.map((prompt) => {
    // Only this take's words: an earlier take's are in `carried`, as the tutor left them.
    const said = speech.segments
      .slice(since)
      .filter((s) => s.tag === prompt.id)
      .map((s) => s.text)
      .join(" ");
    const kept = carried[prompt.id];
    const typedHere = typed[prompt.id]?.trim() ?? "";
    // Where the words came from is kept with them (F10-T03). A saved answer
    // being corrected keeps its own: changed, a said one becomes corrected.
    const before = reopened && !said && !typedHere ? savedAnswers.get(prompt.id) : undefined;
    const now = edits[prompt.id];
    const source =
      before?.text.trim() && now !== undefined && now.trim()
        ? now.trim() === before.text.trim()
          ? before.source
          : before.source && before.source !== "typed"
            ? "corrected"
            : "typed"
        : joinSource(kept?.text.trim() ? kept.source : undefined, debriefSource(said, typedHere, now));
    return {
      promptId: prompt.id,
      // Said and typed both count: a tutor may speak one answer and paste
      // another, or start by voice and add a line by hand. A Quick debrief's
      // earlier takes come first, never overwritten by a newer one.
      text: edits[prompt.id] ?? [kept?.text.trim(), said, typedHere].filter(Boolean).join("\n"),
      ...(source && { source }),
    };
  });

  /**
   * Recording starts synchronously inside the tap, before any await: a
   * browser only lets audio run from a user's gesture, and one started after
   * an await can record silence.
   */
  function begin() {
    if (!rec.startClip()) {
      setError("The microphone is not ready. Allow it for this site and reload, or type your answers instead.");
      return;
    }
    setError(null);
    // Another take of a Quick debrief keeps what was said before; a first take starts clean.
    const more = quick && since > 0;
    if (!more) speech.reset();
    boundariesRef.current = [];
    // A group starts with whichever child's bar is selected.
    const first = Math.max(0, PROMPTS.findIndex((p) => p.child === activeChild));
    indexRef.current = first;
    // A new take carries on the old one's clock, so its words sort after the earlier ones.
    const offset = more ? Math.max(0, ...speech.segments.map((seg) => seg.t)) + 1_000 : 0;
    clipStartRef.current = offset;
    startedAtRef.current = performance.now() - offset;
    setIndex(first);
    setSpoke(true);
    setPhase("running");
    void wakeLock.acquire();
  }

  /** Throw away what was said and typed, and go back to the start. */
  function startOver() {
    setConfirmRestart(false);
    speech.reset();
    setEdits({});
    setTyped({});
    setCarried({});
    setSince(0);
    // The private note is not part of the recording; it stays.
    setError(null);
    setSpoke(false);
    try {
      window.localStorage.removeItem(draftKey(lesson.id));
    } catch {
      // nothing to clean
    }
    // The server's copy too, or a reload would bring the old answers back.
    void fetch(`/api/lessons/${lesson.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ debriefTranscript: [] }),
    }).catch(() => {});
    setPhase("ready");
    // The microphone was let go at the end of the last take.
    void rec.arm();
  }

  /**
   * Quick debrief: say more. What is in the box now - said, typed or
   * corrected - is kept as it is, and the next take is added under it.
   */
  function recordMore() {
    const now = Object.fromEntries(
      PROMPTS.map((p, i) => [p.id, { text: answers[i]?.text ?? "", ...(answers[i]?.source && { source: answers[i].source }) }]),
    );
    setCarried(now);
    setEdits({});
    setTyped({});
    setSince(speech.segments.length);
    setError(null);
    setPhase("ready");
    void rec.arm();
  }

  /** Go on without a debrief: the summary is written from the recording alone. */
  async function skip() {
    setConfirmSkip(false);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/lessons/${lesson.id}/skip-debrief`, { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "The server did not accept it.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the server.");
      setSaving(false);
      return;
    }
    rec.release();
    router.push(`/lesson/${lesson.id}/review`);
  }

  async function save() {
    setSaving(true);
    setError(null);
    // Only well-formed lines go out: a page restored from the phone's memory
    // can carry one that is not, and that used to sink the whole save.
    const debriefTranscript = speech.segments
      .filter((seg) => Number.isFinite(seg.t) && typeof seg.text === "string")
      .map((seg) => ({ t: Math.max(0, seg.t), text: seg.text.slice(0, 4000), tag: seg.tag }));
    const debrief = answers.map((a) => ({ ...a, text: a.text.slice(0, 4000) }));
    let res: Response;
    try {
      res = await fetch(`/api/lessons/${lesson.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ debrief, debriefTranscript, privateNote: note.slice(0, 4000) }),
      });
    } catch {
      setError(
        "Could not reach the server - probably the connection. Nothing is lost: it is kept on this phone. Try again when you have signal.",
      );
      setSaving(false);
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(
        `The server did not accept it${body.error ? `: ${body.error}` : "."} Your answers are still here and on this phone.`,
      );
      setSaving(false);
      return;
    }
    try {
      window.localStorage.removeItem(draftKey(lesson.id));
    } catch {
      // nothing to clean
    }
    router.push(`/lesson/${lesson.id}/review`);
  }

  /** A child's questions are answered once each one has some text. The group's is never owed. */
  const childDone = (child: string | undefined) =>
    PROMPTS.every((p, i) => p.child !== child || Boolean(answers[i]?.text.trim()));

  function pickChild(child: string | undefined) {
    setActiveChild(child);
    if (phase !== "running") return;
    // Back to where this child's answers stop, or their first question.
    const theirs = PROMPTS.flatMap((p, i) => (p.child === child ? [i] : []));
    goTo(theirs.find((i) => !answers[i]?.text.trim()) ?? theirs[0]);
  }

  const childBars = (
    <ChildBars
      childPrompts={children}
      active={activeChild}
      isDone={childDone}
      onPick={pickChild}
    />
  );

  if (phase === "ready" && quick) {
    const prompt = PROMPTS[0];
    const kept = carried[prompt.id]?.text.trim();
    return (
      <div className="stack">
        <div className="card card-pad stack-sm">
          <p className="t-title">{prompt.label}</p>
          {kept && (
            <p className="t-small t-muted whitespace-pre-line">
              <span className="font-semibold">So far:</span> {kept}
            </p>
          )}
          <LevelMeter level={rec.level} gateOpen />
          <div className="flex flex-wrap gap-2">
            <button onClick={() => begin()} disabled={rec.state === "idle"} className="btn btn-primary">
              {kept ? "Record more" : "Start recording"}
            </button>
          </div>
          {(rec.error || error) && <p className="note note-warn">{rec.error ?? error} Or type it below.</p>}
          <label className="block">
            <span className="sr-only">{prompt.label}</span>
            <textarea
              value={typed[prompt.id] ?? ""}
              onChange={(e) => setTyped((prev) => ({ ...prev, [prompt.id]: e.target.value }))}
              rows={5}
              className="field"
              placeholder={QUICK_PLACEHOLDER}
            />
          </label>
          <p className="t-caption t-muted">
            Say it, type it, or both. Only your voice is recorded, and only the words are kept.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setPhase("review")} className="btn btn-primary btn-lg">
            Review and finish
          </button>
          {canSkipDebrief(lesson) && !kept && (
            <button onClick={() => setConfirmSkip(true)} disabled={saving} className="btn btn-ghost btn-lg">
              Go on without a debrief
            </button>
          )}
        </div>
        <ConfirmDialog
          open={confirmSkip}
          title="Go on without a debrief?"
          body={
            lesson.transcript.length > 0
              ? "The summary and the homework are written from the lesson recording alone, and the summary says so. You can still record the debrief later."
              : "There is no recording of this lesson either, so nothing can be written: no summary and no homework until you record the debrief."
          }
          confirmLabel="Go on without it"
          cancelLabel="Record it"
          onConfirm={() => void skip()}
          onCancel={() => setConfirmSkip(false)}
        />
      </div>
    );
  }

  if (phase === "ready") {
    return (
      <div className="space-y-6">
        {!onePerChild && childBars}
        <ol className="space-y-2 card p-5 t-small">
          {PROMPTS.filter((p) => onePerChild || !p.child || p.child === activeChild).map((p, i) => (
            <li key={p.id} className="flex gap-3">
              <span className="shrink-0 font-mono t-caption t-muted">{i + 1}</span>
              <span>{p.label}</span>
            </li>
          ))}
        </ol>
        <div className="space-y-2">
          <LevelMeter level={rec.level} gateOpen />
          <p className="t-caption t-muted">
            Check the bar moves when you speak, then start. Take as long as you
            need on each prompt, and tap Next when you are done with it.
          </p>
        </div>
        {(rec.error || error) && (
          <p className="note note-warn">
            {rec.error ?? error} Or type the debrief instead.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => begin()}
            disabled={rec.state === "idle"}
            className="btn btn-primary btn-lg"
          >
            {lesson.kind === "intro" ? "Start" : "Start debrief"}
          </button>
          <button onClick={() => setPhase("review")} className="btn btn-quiet btn-lg">
            Type it instead
          </button>
          {canSkipDebrief(lesson) && (
            <button
              onClick={() => setConfirmSkip(true)}
              disabled={saving}
              className="btn btn-ghost btn-lg"
            >
              Go on without a debrief
            </button>
          )}
        </div>
        <ConfirmDialog
          open={confirmSkip}
          title="Go on without a debrief?"
          body={
            lesson.transcript.length > 0
              ? "The summary and the homework are written from the lesson recording alone, and the summary says so. You can still record the debrief later."
              : "There is no recording of this lesson either, so nothing can be written: no summary and no homework until you record the debrief."
          }
          confirmLabel="Go on without it"
          cancelLabel="Record it"
          onConfirm={() => void skip()}
          onCancel={() => setConfirmSkip(false)}
        />
      </div>
    );
  }

  if (phase === "running") {
    const prompt = PROMPTS[index];
    // This prompt's answer so far, piece by piece as it comes back.
    const heardNow = speech.segments
      .filter((seg) => seg.tag === prompt.id)
      .map((seg) => seg.text)
      .join(" ");
    const theirs = PROMPTS.filter((p) => p.child === prompt.child);
    const upNext = PROMPTS[index + 1];
    // The questions already passed, folded to one line each (prototype: Debrief, guided).
    const answeredSoFar = quick
      ? []
      : theirs
          .slice(0, theirs.indexOf(prompt))
          .map((p) => ({
            p,
            at: PROMPTS.indexOf(p),
            said: [speech.segments.filter((seg) => seg.tag === p.id).map((seg) => seg.text).join(" "), typed[p.id] ?? ""]
              .map((t) => t.trim())
              .filter(Boolean)
              .join(" "),
          }));
    return (
      <div className="stack-lg">
        {childBars}
        {answeredSoFar.length > 0 && (
          <ol className="card v2-asked" aria-label="Answered so far">
            {answeredSoFar.map(({ p, at, said }) => (
              <li key={p.id}>
                <span className={said ? "v2-tick" : "v2-tick v2-tick-off"} aria-hidden>
                  {said ? "✓" : "–"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block t-small font-semibold">{p.label}</span>
                  <span className="block t-caption t-muted truncate">{said || (speech.pending.length ? "Transcribing…" : "Skipped")}</span>
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => goTo(at)}>
                  Edit
                </button>
              </li>
            ))}
          </ol>
        )}
        <div className="card p-8 text-center">
          {!quick && (
            <p className="t-eyebrow">
              Question {theirs.indexOf(prompt) + 1} of {theirs.length}
            </p>
          )}
          <p className="mt-3 t-title">
            {prompt.label}
          </p>
        </div>

        <div className="space-y-2">
          <LevelMeter level={rec.level} gateOpen />
          {/* The last answer as the server heard it: the honest sign that
              transcription works, which a moving bar is not. */}
          <p className="text-center t-small t-muted min-h-[2.5rem]">
            {speech.failed.length > 0
              ? `${speech.failed[speech.failed.length - 1].error} Keep talking - it can be retried at the end.`
              : heardNow
                ? `Heard: “${heardNow}”`
                : speech.pending.length > 0
                  ? "Transcribing…"
                  : "Recording - your words show up here as you pause."}
          </p>
        </div>

        {/* Say it, type it, or both: some answers are easier to paste in. */}
        <label className="block">
          <span className="label">Or type it here</span>
          <textarea
            value={typed[prompt.id] ?? ""}
            onChange={(e) => setTyped((prev) => ({ ...prev, [prompt.id]: e.target.value }))}
            rows={quick ? 5 : 3}
            className="field"
            placeholder={quick ? QUICK_PLACEHOLDER : "Type your answer here..."}
          />
        </label>

        <div className="flex justify-center">
          {/* On the last prompt the same button finishes. */}
          <button onClick={() => advance()} className="btn btn-primary btn-lg">
            {!upNext
              ? "Finish"
              : upNext.child !== prompt.child
                ? `Next: ${upNext.childName}`
                : "Next prompt"}
          </button>
        </div>
      </div>
    );
  }

  const transcribing = closing || speech.pending.length > 0;

  return (
    <div className="space-y-6">
      {transcribing && (
        <p className="note note-quiet">Transcribing what you said…</p>
      )}

      {speech.failed.length > 0 && !transcribing && (
        <div className="note note-warn space-y-2">
          <p>
            {speech.failed.length === 1 ? "One answer" : `${speech.failed.length} answers`} could
            not be transcribed: {speech.failed[0].error} The recording is still on this
            page - retry, or type the answer below.
          </p>
          <button onClick={() => speech.retry()} className="btn btn-quiet">
            Try again
          </button>
        </div>
      )}

      {spoke &&
        !transcribing &&
        speech.failed.length === 0 &&
        speech.segments.length === 0 &&
        Object.keys(edits).length === 0 &&
        Object.keys(typed).length === 0 &&
        !unfinished && (
          <p className="note note-warn">
            Nothing was transcribed - no speech was heard. Type your answers below;
            they go into the summary all the same.
          </p>
        )}

      <p className="t-small t-muted">
        {reopened && !spoke
          ? "Your saved debrief. Change anything that is wrong, then save. The summary will show it was written before the change, and you can rewrite it."
          : !spoke
          ? quick
            ? "Check it, then save - typed words go into the summary the same way as spoken ones."
            : "Type your answers - they go into the summary the same way as spoken ones."
          : unfinished && Object.keys(edits).length === 0
          ? "This debrief was interrupted. Here is what was saved - check it, fill any gaps, then save."
          : "Transcribed from what you said. Fix anything the recogniser got wrong - it goes straight into the summary."}
      </p>

      {!onePerChild && childBars}

      {PROMPTS.map((prompt, i) => !onePerChild && prompt.child && prompt.child !== activeChild ? null : (
        <label key={prompt.id} className="block">
          <span className="label">{prompt.label}</span>
          <textarea
            value={answers[i]?.text ?? ""}
            onChange={(e) =>
              setEdits((prev) => ({ ...prev, [prompt.id]: e.target.value }))
            }
            rows={quick ? 6 : 3}
            className="field"
            placeholder={
              transcribing && speech.pending.includes(prompt.id)
                ? "Transcribing…"
                : quick
                  ? QUICK_PLACEHOLDER
                  : undefined
            }
          />
        </label>
      ))}

      {/* Not one of the questions: what the tutor keeps to themselves. */}
      <label className="block">
        <span className="label">Private note</span>
        <span className="block t-caption t-muted">
          Only you see this. It is not used for the summary, the homework or
          anything the family sees.
        </span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={4000}
          className="field mt-1"
        />
      </label>

      {error && <p className="note note-warn">{error}</p>}

      {children.some((c) => !c.optional && !childDone(c.child)) && !transcribing && (
        <p className="note note-quiet">
          Still empty for{" "}
          {children
            .filter((c) => !c.optional && !childDone(c.child))
            .map((c) => c.childName)
            .join(", ")}
          . You can save anyway: their summary will have less to go on.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => void save()}
          // Saving now would drop the answers still on their way back.
          disabled={saving || transcribing}
          className="btn btn-primary btn-lg"
        >
          {saving
            ? "Saving..."
            : transcribing
              ? "Transcribing…"
              : reopened
                ? "Save changes"
                : lesson.kind === "intro"
                  ? "Save note"
                  : "Save debrief"}
        </button>
        {quick && (
          <button onClick={recordMore} disabled={saving || transcribing} className="btn btn-quiet btn-lg">
            Record more
          </button>
        )}
        <button
          onClick={() => setConfirmRestart(true)}
          disabled={saving || transcribing}
          className={quick ? "btn btn-ghost btn-lg" : "btn btn-quiet btn-lg"}
        >
          {quick ? "Start over" : "Record again"}
        </button>
      </div>

      <ConfirmDialog
        open={confirmRestart}
        title="Record it again?"
        body="What was transcribed and anything you typed here are thrown away, and you start again from the first question."
        confirmLabel="Record again"
        cancelLabel="Keep these answers"
        onConfirm={startOver}
        onCancel={() => setConfirmRestart(false)}
      />
    </div>
  );
}

/** One bar per child: green once answered, amber for the one on screen. */
function ChildBars({
  childPrompts,
  active,
  isDone,
  onPick,
}: {
  childPrompts: Prompt[];
  active: string | undefined;
  isDone: (child: string | undefined) => boolean;
  onPick: (child: string | undefined) => void;
}) {
  if (childPrompts.length === 0) return null;
  return (
    <nav
      aria-label="Children"
      className="steps"
      style={{ gridTemplateColumns: `repeat(${childPrompts.length}, minmax(0, 1fr))` }}
    >
      {childPrompts.map((c) => (
        <button
          key={c.child}
          type="button"
          aria-current={c.child === active ? "step" : undefined}
          onClick={() => onPick(c.child)}
          className={`step cursor-pointer text-left ${
            c.child === active ? "step-next" : isDone(c.child) ? "step-done" : ""
          }`}
        >
          <span className="truncate">{c.childName}</span>
        </button>
      ))}
    </nav>
  );
}
