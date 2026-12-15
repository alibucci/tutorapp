"use client";

import { gameSkillLine } from "@/lib/reviewCard";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ExerciseEditor } from "@/components/ExerciseEditor";
import { SendToAnother } from "@/components/SendToAnother";
import { editableKind } from "@/lib/exerciseEdit";
import { assignmentOf, assignmentTag } from "@/lib/assignment";
import { attendanceHolds } from "@/lib/attendance";
import { autoEligible, homeworkBehindSummary, homeworkDone, resultForGame, resultScore, sendsItself, unassessed } from "@/lib/homework";
import { ADJECTIVES_TASK, HOMEWORK_TASKS, type EarlierAttempt, type EnglishKind, type Exercise, type ExerciseResult, type Lesson } from "@/lib/types";

/** Longest side of a stored picture. Plenty for a phone screen. */
const MAX_SIDE = 1600;

/**
 * Re-encode whatever the tutor picked as a modest JPEG.
 *
 * A phone photo is several megabytes and, on an iPhone, often HEIC, which
 * other browsers cannot show. Drawing it onto a canvas fixes both: the browser
 * that picked the file can decode it, and what comes out is a JPEG anyone can.
 */
async function toJpeg(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // Typically an iPhone HEIC photo in a browser that cannot decode it.
    throw new Error(
      "This browser cannot open that photo format. Take a screenshot of it, or pick a JPEG or PNG.",
    );
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not read that picture."))),
      "image/jpeg",
      0.85,
    ),
  );
}

export function HomeworkPanel({
  lesson,
  studentName,
  previewHref,
  styleName,
  canDraw,
  redo,
  sendOn = [],
  skillTopics = {},
}: {
  lesson: Lesson;
  studentName: string;
  /**
   * Where the homework is seen as the learner sees it (FF-013): the review's
   * homework view. Null when the preview is already on the page.
   */
  previewHref: string | null;
  /** The student's game style, for the button's wording. */
  styleName: string;
  /** Whether this server can draw pictures (an image API key is set). */
  canDraw: boolean;
  /** This homework's mistakes kept for the next one, if any (see redo.ts). */
  redo: { kept: number; usedIn?: string };
  /** The tutor's other children this homework can be sent on to (empty when it cannot). */
  sendOn?: { id: string; name: string }[];
  /** Skill id → topic, so a Smart Review game can say which skill it tests (F12-T05). */
  skillTopics?: Record<string, string>;
}) {
  const router = useRouter();
  const homework = lesson.homework;
  const [focus, setFocus] = useState(
    homework?.focus ?? lesson.summary?.homeworkFocus ?? "",
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sent = Boolean(homework?.sentAt);
  const answers = homework?.answers;
  const candidates = homework?.candidates ?? [];
  const exercises = homework?.exercises ?? [];
  const qualityNotes = homework?.qualityNotes ?? [];
  const read = homework?.read;
  // A story told from a fixed card - the scheduled programme's own lesson or
  // a live lesson taught from a Christianity-track plan card, either way.
  const story = Boolean(lesson.module?.storyId ?? lesson.planCard?.storyId);
  const finished = homeworkDone(homework);
  const [confirmReopen, setConfirmReopen] = useState(false);
  /** The game being changed by hand (F11-T04), by its place in the list. */
  const [editing, setEditing] = useState<number | null>(null);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  // Words and answers can be changed until the child starts; never a story's,
  // which were checked against their card.
  const canEdit = !finished && !story && !homework?.results?.length && !homework?.answers;
  const edited = exercises.some((e) => e.edited);
  // Wrong rounds worth bringing back: not "What would you do?" (every option
  // is kind) and not "answer aloud" (no one right answer).
  const mistakes = (homework?.results ?? [])
    .filter((r) => r.kind !== "kindness" && r.kind !== "speak")
    .reduce((n, r) => n + (r.rounds ?? []).filter((x) => !x.right && !unassessed(r.kind, x)).length, 0);
  const [seconds, setSeconds] = useState(0);
  const takenBack = Boolean(homework?.takenBackAt);
  // Sent from a summary the tutor has since rewritten (debrief edited,
  // regenerated): the pipeline never rebuilds sent homework by itself, so
  // say so rather than leaving it silently out of date.
  const behindSummary = Boolean(homework?.sentAt) && !takenBack && homeworkBehindSummary(lesson);
  // Founder decision (14 Dec 2026): this child was marked absent on the
  // group lesson it was split from - nothing builds or sends itself, the
  // tutor assigns it by hand (see group/split/route.ts).
  const held = attendanceHolds(lesson) && !sent;
  // Homework goes out by itself - not a Bible story, which the tutor checks
  // and sends. Once the tutor takes it back, sending it is theirs again.
  const waiting = sendsItself(lesson) && !sent && !finished && !takenBack && !held;
  // A story still builds itself the moment the debrief is in - it only stops
  // short of sending (see autoHomework.ts's buildApplies/autoApplies split).
  const autoBuild = autoEligible(lesson) && !sent && !finished && !takenBack && !held;
  const building = autoBuild && exercises.length === 0;
  // Where it stands (F11-T04, assignment.ts): one status, worked out from
  // what the lesson already holds.
  const assignment = assignmentOf(lesson);
  const tag = held
    ? { label: "Absent - assign by hand", tone: "warn" as const }
    : assignmentTag(assignment, {
        building: building || (busy === "auto" && !sent),
        goesItself: waiting,
        story: story && autoBuild,
      });
  const earlier = homework?.earlier ?? [];

  // Drawing and building take from a few seconds to a minute or two; count
  // it out loud.
  useEffect(() => {
    if (busy !== "draw" && busy !== "games" && busy !== "auto") return;
    const timer = window.setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  async function buildGames() {
    setSeconds(0);
    setBusy("games");
    setError(null);
    const result = await api(
      `/api/lessons/${lesson.id}/homework/exercises`,
      { method: "POST" },
      "Could not build the games. Try again.",
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  /** Join the server's own run (or start one): summary, games, send. */
  async function sendByItself(release = false) {
    setSeconds(0);
    setBusy("auto");
    setError(null);
    const result = await api(
      `/api/lessons/${lesson.id}/homework/auto`,
      // release: the tutor's own Assign on a child held as absent.
      release ? { method: "POST", json: { release: true } } : { method: "POST" },
      "Could not make the homework. Try again.",
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  // Once per page load, so a failure does not turn into a retry loop.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || !autoBuild) return;
    autoStarted.current = true;
    void sendByItself();
    // a one-shot on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function draw() {
    setBusy("draw");
    setSeconds(0);
    setError(null);
    const result = await api(
      `/api/lessons/${lesson.id}/homework/draw`,
      { method: "POST" },
      "Could not draw the pictures. Try again.",
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const imageUrl = (file: string) => `/api/lessons/${lesson.id}/homework/image?f=${file}`;

  async function upload(file: File) {
    setBusy("upload");
    setError(null);
    try {
      const form = new FormData();
      form.append("image", await toJpeg(file), "homework.jpg");
      const res = await fetch(`/api/lessons/${lesson.id}/homework`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? "Could not upload the picture.");
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the picture.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function keepMistakes(keep: boolean) {
    setBusy("redo");
    setError(null);
    const result = await api(
      `/api/lessons/${lesson.id}/homework/redo`,
      { method: keep ? "POST" : "DELETE" },
      "Could not save. Try again.",
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function patch(
    payload: { focus?: string; send?: boolean; pick?: string; reopen?: boolean },
    label: string,
  ) {
    setBusy(label);
    setError(null);
    const result = await api(
      `/api/lessons/${lesson.id}/homework`,
      { method: "PATCH", json: payload },
      "Could not save.",
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <section id="homework" className="space-y-3 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="t-title">Homework</h2>
        <span className={`tag tag-${tag.tone}`}>{tag.label}</span>
      </div>
      {homework?.sentAt && (
        <p className="t-caption t-muted -mt-2">
          Sent <When iso={homework.sentAt} />
          {earlier.length > 0 && ` · handed back ${earlier.length === 1 ? "once" : `${earlier.length} times`}`}
        </p>
      )}
      {tag.error && !building && busy !== "auto" && (
        <p className="note note-warn">
          It did not go out by itself: {tag.error}
        </p>
      )}
      {behindSummary && (
        <p className="note note-warn">
          You changed the summary after this was sent. Take it back to build it again from your changes.
        </p>
      )}

      <div className="card space-y-5 p-5">
        {!finished && (
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            id={`hw-file-${lesson.id}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
        )}

        {read && (
          <div className="space-y-3">
            <p className="t-eyebrow">The story</p>
            {read.pages.map((page, i) => (
              <div key={i} className="rounded-[var(--radius)] bg-sunken p-3 space-y-2">
                {page.heading && <p className="t-small font-semibold">{page.heading}</p>}
                {page.paragraphs.map((p, j) => (
                  <p key={j} className="t-small">{p}</p>
                ))}
                {page.pictures.length > 0 && (
                  <div className="flex gap-2">
                    {page.pictures.map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element -- small static drawings
                      <img key={p.src} src={p.src} alt={p.alt} className="h-16 w-20 rounded-[var(--radius-sm)] object-cover" />
                    ))}
                  </div>
                )}
              </div>
            ))}
            {read.newWords?.length ? (
              <p className="t-small t-muted">New words: {read.newWords.join(", ")}</p>
            ) : null}
            {read.checks?.length ? (
              <ul className="t-caption t-muted space-y-0.5">
                {read.checks.map((c) => (
                  <li key={c}>✓ {c}</li>
                ))}
              </ul>
            ) : null}
            {read.closing && <p className="t-small">Last screen: <span className="font-semibold">{read.closing}</span></p>}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="t-eyebrow">{story ? "Tasks about the story" : "Practice games"}</p>
            {!finished && exercises.length > 0 && !homework?.results?.length && (
              <button
                // A rebuild replaces games the tutor changed by hand: ask first.
                onClick={() => (edited ? setConfirmRebuild(true) : void buildGames())}
                disabled={busy !== null}
                className="btn btn-ghost btn-sm"
              >
                {busy === "games" ? "Building…" : story ? "Write the story again" : "Build different ones"}
              </button>
            )}
          </div>

          {/* Rounds the fairness check left out when the games were built
              (F11-T03), in plain words: never dropped in silence. */}
          {qualityNotes.length > 0 && (
            <div className="note note-quiet space-y-1">
              <p className="t-small font-semibold">Left out of these games</p>
              <ul className="space-y-0.5">
                {qualityNotes.map((note, i) => (
                  <li key={`${i}-${note}`} className="t-caption">
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {held ? (
            <div className="space-y-2">
              <p className="t-small t-muted">
                {studentName} was marked absent, so nothing was built or sent on its own.
              </p>
              <button onClick={() => void sendByItself(true)} disabled={busy !== null} className="btn btn-primary btn-block">
                {busy === "auto" ? `Building… ${seconds}s` : `Assign ${studentName}'s homework`}
              </button>
            </div>
          ) : building ? (
            busy === "auto" || !error ? (
              <div className="rounded-[var(--radius)] bg-accent-soft p-4 text-center space-y-1">
                <p className="font-semibold">
                  {story
                    ? "Writing the story"
                    : lesson.kind === "practice"
                      ? "Building the games"
                      : `Building games from ${studentName}'s mistakes`}
                  … {seconds}s
                </p>
                <p className="t-small t-muted">
                  {story
                    ? `You'll check it here before it goes to ${studentName}. You can leave this page.`
                    : `They go to ${studentName} by themselves when they are ready. You can leave this page.`}
                </p>
              </div>
            ) : (
              <button onClick={() => void sendByItself()} disabled={busy !== null} className="btn btn-soft btn-block">
                Try again
              </button>
            )
          ) : exercises.length === 0 ? (
            <button
              onClick={() => void buildGames()}
              disabled={busy !== null}
              className="btn btn-soft btn-block"
            >
              {busy === "games"
                ? `${story ? "Writing the story" : "Reading the lesson"}… ${seconds}s`
                : story
                  ? "Build the story"
                  : lesson.kind === "practice"
                  ? "Build games"
                  : `Build games from ${studentName}'s mistakes`}
            </button>
          ) : (
            <ul className="space-y-2">
              {exercises.map((exercise, index) => {
                const result = resultForGame(homework, index);
                const now = result && resultScore(result);
                const first = result && resultScore(result, "first");
                return (
                  <li key={`${exercise.kind}-${index}`} className="rounded-[var(--radius)] bg-sunken p-3">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="t-small font-semibold">{exercise.title}</span>
                      {result && result.kind === "kindness" ? (
                        // "What would you do?": no score, only that it was played.
                        <span className="tag tag-done">Done</span>
                      ) : result && now && !now.total ? (
                        // Played, but nothing could be marked: skipped, or not heard.
                        <span className="tag tag-quiet">Played · nothing heard</span>
                      ) : result && now && first ? (
                        <span className="flex items-center gap-2">
                          {(result.attempts ?? 1) > 1 && first.total > 0 && (
                            <span className="t-caption t-muted">
                              first go {first.right}/{first.total}
                            </span>
                          )}
                          <span
                            className={`tag ${
                              now.right / now.total >= 0.7 ? "tag-done" : "tag-warn"
                            }`}
                          >
                            {now.right}/{now.total}
                          </span>
                        </span>
                      ) : (
                        <span className="tag tag-quiet">
                          {exercise.rounds.length} rounds
                        </span>
                      )}
                    </div>
                    <p className="t-caption t-muted mt-0.5">
                      {(lesson.review && gameSkillLine(exercise, skillTopics)) || exercise.topic}
                      {exercise.edited && " · changed by you"}
                    </p>
                    {canEdit && editableKind(exercise.kind) && editing !== index && (
                      <button
                        type="button"
                        onClick={() => setEditing(index)}
                        disabled={busy !== null || editing !== null}
                        className="btn btn-ghost btn-sm mt-1"
                        // One per game: a screen reader hears which game it changes.
                        aria-label={`Change words and answers: ${exercise.title}`}
                      >
                        Change words and answers
                      </button>
                    )}
                    {canEdit && editing === index && editableKind(exercise.kind) && (
                      <ExerciseEditor
                        lessonId={lesson.id}
                        index={index}
                        exercise={exercise as Exercise & { kind: EnglishKind }}
                        onDone={(saved) => {
                          setEditing(null);
                          if (saved) router.refresh();
                        }}
                      />
                    )}

                    {/* The rounds themselves: a score says how often, this
                        says on what. */}
                    {result?.rounds?.length ? (
                      <details className="group mt-2">
                        <summary className="cursor-pointer t-small font-semibold text-accent">
                          <span className="group-open:hidden">See the answers</span>
                          <span className="hidden group-open:inline">Hide</span>
                        </summary>
                        <ul className="mt-2 space-y-1.5">
                          {result.rounds.map((round, i) =>
                            round.kindest !== undefined ? (
                              // Every option was kind: what they chose, not a mark.
                              <li key={i} className="rounded-[var(--radius-sm)] bg-sunken px-3 py-2 t-small">
                                <span className="block t-muted">{round.asked}</span>
                                <span className="block font-semibold">{round.answered}</span>
                                <span className="block t-caption t-muted">
                                  {round.kindest ? "Chose the kindest" : "A kind choice, not the kindest"}
                                </span>
                              </li>
                            ) : (
                              <li
                                key={i}
                                className={`rounded-[var(--radius-sm)] px-3 py-2 t-small ${
                                  round.right ? "bg-live-soft" : "bg-warn-soft"
                                }`}
                              >
                                <span className="block t-muted">{round.asked}</span>
                                <span
                                  className={`block font-semibold ${
                                    round.right ? "text-live" : "text-warn"
                                  }`}
                                >
                                  {round.right ? "✓" : "✗"} {round.answered}
                                </span>
                              </li>
                            ),
                          )}
                        </ul>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {homework?.redo ? (
            <p className="hint">
              Also brings back {homework.redo} {homework.redo === 1 ? "mistake" : "mistakes"} from
              earlier homework, as you asked.
            </p>
          ) : null}

          {/* The report read: what went wrong comes back next time. */}
          {!story && redo.usedIn ? (
            <p className="note note-quiet">
              ✓ These mistakes went into a later homework.{" "}
              <a href={`/lesson/${redo.usedIn}/review?view=homework`} className="font-semibold text-accent">
                See it
              </a>
            </p>
          ) : !story && redo.kept > 0 ? (
            <div className="note note-accent flex flex-wrap items-center justify-between gap-2">
              <span>
                ✓ {redo.kept} {redo.kept === 1 ? "mistake is" : "mistakes are"} saved. The next
                homework for {studentName} brings {redo.kept === 1 ? "it" : "them"} back.
              </span>
              <button
                onClick={() => void keepMistakes(false)}
                disabled={busy !== null}
                className="btn btn-ghost btn-sm"
              >
                Undo
              </button>
            </div>
          ) : !story && mistakes > 0 && homework?.carriedAt ? (
            <div className="note note-accent flex flex-wrap items-center justify-between gap-2">
              <span>✓ These mistakes were brought back in a later homework.</span>
              <button
                onClick={() => void keepMistakes(true)}
                disabled={busy !== null}
                className="btn btn-ghost btn-sm"
              >
                {busy === "redo" ? "Saving…" : "Once more"}
              </button>
            </div>
          ) : !story && mistakes > 0 ? (
            <div className="space-y-1">
              <button
                onClick={() => void keepMistakes(true)}
                disabled={busy !== null}
                className="btn btn-soft btn-block"
              >
                {busy === "redo"
                  ? "Saving…"
                  : `Practise ${mistakes === 1 ? "this mistake" : `these ${Math.min(mistakes, 8)} mistakes`} next time`}
              </button>
              <p className="hint">
                The next homework for {studentName} brings back what went wrong here,
                alongside the new lesson. Sums come back as the very same sums.
              </p>
            </div>
          ) : null}

          {exercises.length > 0 && sent && !finished && !homework?.results?.length && (
            <p className="hint">
              {story ? (
                <>
                  Sent - the story is retold by the model from a fixed card, and checked against it.
                  Not right? Take it back.
                </>
              ) : (
                <>
                  Sent by itself - the words come from{" "}
                  {lesson.kind === "practice" ? "what you asked for" : "this lesson"}, written by the
                  model. Not right? Build different ones before {studentName} starts, or take it back.
                </>
              )}
            </p>
          )}
          {exercises.length > 0 && !sent && !waiting && (
            <p className="hint">
              {homework?.takenBackAt && !story
                ? "You took it back. Change what you like, then send it again."
                : story
                ? "Open the overview to check it before you send - the story is retold by the model from a fixed card, and checked against it, but read it yourself."
                : <>
                    Open the overview to check it before you send - the words come from{" "}
                    {lesson.kind === "practice" ? "what you asked for" : "this lesson"}, but
                    they are written by the model.
                  </>}
            </p>
          )}
        </div>

        {busy === "draw" ? (
          <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-[var(--radius)] bg-accent-soft text-center">
            <SparkIcon />
            <span className="font-semibold">Drawing {styleName} pictures… {seconds}s</span>
            <span className="t-small t-muted px-6">
              Usually under a minute. You can leave this page - they will be here
              when you come back.
            </span>
          </div>
        ) : candidates.length > 0 && !finished ? (
          // Options drawn, none picked yet: the tutor chooses.
          <div className="space-y-3">
            <p className="t-small font-semibold">Tap the picture to use</p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {candidates.map((file) => (
                <li key={file}>
                  <button
                    type="button"
                    onClick={() => void patch({ pick: file }, "pick")}
                    disabled={busy !== null}
                    className="card-press block w-full overflow-hidden rounded-[var(--radius)] border-2 border-transparent hover:border-accent"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- private, per-lesson */}
                    <img src={imageUrl(file)} alt="A drawn option" className="aspect-[4/3] w-full bg-sunken object-cover" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void draw()} disabled={busy !== null} className="btn btn-quiet btn-sm">
                Draw different ones
              </button>
              <label htmlFor={`hw-file-${lesson.id}`} className="btn btn-ghost btn-sm cursor-pointer">
                Upload my own
              </label>
            </div>
          </div>
        ) : homework?.imageFile ? (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-lesson upload; nothing to optimise */}
            <img
              src={imageUrl(homework.imageFile)}
              alt="Homework picture"
              className="max-h-80 w-full rounded-[var(--radius)] bg-sunken object-contain"
            />
            {!finished && (
              <div className="flex flex-wrap gap-2">
                {canDraw && (
                  <button onClick={() => void draw()} disabled={busy !== null} className="btn btn-ghost btn-sm">
                    Draw new ones
                  </button>
                )}
                <label htmlFor={`hw-file-${lesson.id}`} className="btn btn-ghost btn-sm cursor-pointer">
                  {busy === "upload" ? "Uploading…" : "Upload my own"}
                </label>
              </div>
            )}
          </div>
        ) : // Homework is the games now; a picture stays only where one was
          // already chosen, so nothing sent before is lost.
          null}

        <div className={homework?.imageFile ? "" : "hidden"}>
          <p className="t-eyebrow mb-2">With the picture</p>
          <ol className="list-decimal space-y-1 pl-5">
            {HOMEWORK_TASKS.map((task) => (
              <li key={task.id}>{task.prompt}</li>
            ))}
            <li>{ADJECTIVES_TASK}</li>
          </ol>
        </div>

        <label className="block">
          <span className="label">Tip for {studentName}</span>
          <input
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            onBlur={() => {
              if (!finished && focus !== (homework?.focus ?? "")) {
                void patch({ focus }, "focus");
              }
            }}
            disabled={finished}
            placeholder="e.g. Tell me what you did yesterday: ate, swam, went."
            className="field"
          />
          {!finished && (
            <span className="hint">
              {studentName} reads this alone, so keep it in their words - no
              grammar terms. Suggested from{" "}
              {lesson.kind === "practice" ? "your request" : "this lesson"}; change it freely.
            </span>
          )}
        </label>

        {/* The homework itself, as the learner gets it. The look is picked
            on the student's page. */}
        {previewHref && (homework?.imageFile || exercises.length > 0) && (
          <div className="space-y-2 border-t border-line pt-4">
            <a href={previewHref} className="btn btn-soft btn-block">
              <EyeIcon />
              Preview the homework
            </a>
            <p className="hint">
              Opens it as {studentName} sees it. Nothing you tap there is
              saved{sent ? "." : ", and they cannot see it until it is sent."}
            </p>
          </div>
        )}

        {finished && (
          <button
            onClick={() => setConfirmReopen(true)}
            disabled={busy !== null}
            className="btn btn-quiet btn-block"
          >
            Let {studentName} do it again
          </button>
        )}

        {!finished &&
          (sent ? (
            <button
              onClick={() => void patch({ send: false }, "send")}
              disabled={busy !== null}
              className="btn btn-quiet btn-block"
            >
              Take back
            </button>
          ) : waiting ? (
            busy === "auto" ? (
              exercises.length > 0 && (
                <p className="t-small t-muted text-center">Sending to {studentName}…</p>
              )
            ) : error ? (
              exercises.length > 0 && (
                <button onClick={() => void sendByItself()} disabled={busy !== null} className="btn btn-primary btn-lg btn-block">
                  Try again
                </button>
              )
            ) : null
          ) : building || held ? null : (
            <button
              onClick={() => void patch({ focus, send: true }, "send")}
              // Saving the tip on blur must not swallow this tap: the send
              // carries the tip anyway.
              disabled={
                busy === "upload" ||
                busy === "send" ||
                (!homework?.imageFile && exercises.length === 0)
              }
              className="btn btn-primary btn-lg btn-block"
            >
              {busy === "send" ? "Sending…" : `Send to ${studentName}`}
            </button>
          ))}

        {answers && (
          <div className="space-y-3 border-t border-line pt-4">
            <Answer label={HOMEWORK_TASKS[0].prompt} text={answers.describe} />
            <Answer label={HOMEWORK_TASKS[1].prompt} text={answers.next} />
            <Answer label="Three adjectives" text={answers.adjectives.join(", ")} />
            <p className="t-caption t-muted">
              Handed in {new Date(answers.submittedAt).toLocaleString()}
            </p>
          </div>
        )}
        {earlier.length > 0 && <EarlierGoes earlier={earlier} exercises={exercises} studentName={studentName} />}
        {sendOn.length > 0 && exercises.length > 0 && (
          <SendToAnother lessonId={lesson.id} studentName={studentName} others={sendOn} />
        )}
      </div>

      {error && <p className="note note-warn">{error}</p>}

      <ConfirmDialog
        open={confirmRebuild}
        title="Build different games?"
        body="New games replace these, including the ones you changed by hand."
        confirmLabel="Build different ones"
        cancelLabel="Keep these"
        onConfirm={() => {
          setConfirmRebuild(false);
          void buildGames();
        }}
        onCancel={() => setConfirmRebuild(false)}
      />
      <ConfirmDialog
        open={confirmReopen}
        title={`Let ${studentName} do it again?`}
        body={`It goes back to waiting for ${studentName}. What they did this time stays on this page, under Earlier goes.`}
        confirmLabel="Hand it back"
        cancelLabel="Keep it as it is"
        onConfirm={() => {
          setConfirmReopen(false);
          void patch({ reopen: true }, "reopen");
        }}
        onCancel={() => setConfirmReopen(false)}
      />
    </section>
  );
}

/** A date and time in the tutor's own clock; the server's may differ, so it is read again in the browser. */
function When({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {d.toLocaleDateString(undefined, { day: "numeric", month: "short" })},{" "}
      {d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
    </time>
  );
}

/**
 * The goes set aside when the tutor handed the homework back (assignment.ts
 * reopened): what the child did each time, never rewritten by a later go.
 */
function EarlierGoes({ earlier, exercises, studentName }: { earlier: EarlierAttempt[]; exercises: Exercise[]; studentName: string }) {
  const titleOf = (r: ExerciseResult) =>
    (r.index !== undefined ? exercises[r.index]?.title : exercises.find((e) => e.kind === r.kind)?.title) ?? r.kind;
  return (
    <details className="group border-t border-line pt-4">
      <summary className="cursor-pointer t-small font-semibold text-accent">
        Earlier goes ({earlier.length})
      </summary>
      <ol className="mt-3 space-y-3">
        {[...earlier].reverse().map((go) => (
          <li key={go.reopenedAt} className="rounded-[var(--radius)] bg-sunken p-3 space-y-1.5">
            <p className="t-caption t-muted">
              Handed back to {studentName} <When iso={go.reopenedAt} />
            </p>
            {(go.results ?? []).map((r, i) => {
              const score = resultScore(r);
              return (
                <p key={`${r.kind}-${r.index ?? i}`} className="flex items-center justify-between gap-3 t-small">
                  <span>{titleOf(r)}</span>
                  <span className="t-muted tabular-nums">
                    {r.kind === "kindness" ? "Done" : score.total ? `${score.right}/${score.total}` : "Played · nothing heard"}
                  </span>
                </p>
              );
            })}
            {go.answers && (
              <div className="t-small space-y-1">
                <p><span className="t-muted">{HOMEWORK_TASKS[0].prompt}</span> {go.answers.describe}</p>
                <p><span className="t-muted">{HOMEWORK_TASKS[1].prompt}</span> {go.answers.next}</p>
                <p><span className="t-muted">Three adjectives:</span> {go.answers.adjectives.join(", ")}</p>
              </div>
            )}
            {!go.results?.length && !go.answers && <p className="t-small t-muted">Nothing was handed in.</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Answer({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="t-small t-muted">{label}</p>
      <p className="mt-0.5 whitespace-pre-wrap">{text}</p>
    </div>
  );
}

function EyeIcon() {
  return (
    <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg aria-hidden width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
    </svg>
  );
}
