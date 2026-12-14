"use client";

import { api } from "@/lib/api";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useFocusOnMount } from "@/hooks/useFocusOnMount";
import { AnswerMicContext, useAnswerMic } from "@/hooks/useAnswerMic";
import { gameFonts } from "@/lib/fonts";
import { type GameStyle, paletteVars, skinOf, themeOf } from "@/lib/gameStyles";
import { resultForGame, resultScore, scored } from "@/lib/homework";
import { PracticeGame } from "@/components/PracticeGame";
import { ReadingTask, type ReadingForChild } from "@/components/resources/ReadingTask";
import { ListenButton, MicButton } from "@/components/SpokenAnswer";
import type { VoiceProps, VoiceState } from "@/components/VoiceCheck";
import {
  ADJECTIVES_TASK,
  EXERCISE_LABEL,
  HOMEWORK_TASKS,
  type Exercise,
  type ExerciseResult,
  type HomeworkAnswers,
  type ReadAndAnswer,
  type ReadPage,
  type RoundReply,
} from "@/lib/types";


const TASKS = [
  ...HOMEWORK_TASKS.map((t) => ({ id: t.id, prompt: t.prompt, hint: t.hint })),
  { id: "adjectives", prompt: ADJECTIVES_TASK, hint: "Say them or type them - one word in each box." },
];
/** A point per round answered right first time, so the most on offer is the
 *  number of rounds. Picture tasks are not scored - there is no right answer. */
/** Rounds that can score. "What would you do?" has no wrong answer, so none. */
function pointsOnOffer(exercises: Exercise[] | undefined): number {
  return (exercises ?? []).filter((e) => e.kind !== "kindness").reduce((n, e) => n + e.rounds.length, 0);
}

type Step =
  | { type: "read"; page: ReadPage }
  | { type: "game"; exercise: Exercise; index: number }
  | { type: "task"; task: (typeof TASKS)[number] };

/** A finished game's answers, kept on this device until the server has them. */
type Pending = { index: number; kind: Exercise["kind"]; replies: RoundReply[]; sentAt: string };
/** Where one game's answers are: on their way, saved, kept here, or refused. */
type SaveState = "saving" | "saved" | "waiting" | "refused";

const pendingKey = (lessonId: string) => `aloudli.pending.${lessonId}`;

/** Answers not yet saved for this homework's current go (an older go's are dropped). */
function readPending(lessonId: string, sentAt: string | undefined): Pending[] {
  try {
    const all = JSON.parse(localStorage.getItem(pendingKey(lessonId)) ?? "[]") as Pending[];
    return Array.isArray(all) ? all.filter((p) => p.sentAt === sentAt) : [];
  } catch {
    return [];
  }
}

function writePending(lessonId: string, list: Pending[]) {
  try {
    if (list.length) localStorage.setItem(pendingKey(lessonId), JSON.stringify(list));
    else localStorage.removeItem(pendingKey(lessonId));
  } catch {
    // Private mode or full storage: the answers stay in memory for this visit.
  }
}

/**
 * The child's homework, dressed as the game they chose.
 *
 * The whole screen belongs to the game - no app chrome - because it should feel
 * like opening a game, not a form. One task per screen with the picture always
 * in view, so a child never scrolls to find what they are describing. Progress
 * is shown the way the game shows it: a hotbar slot per task and an XP bar.
 */
export function HomeworkGame({
  lessonId,
  imageSrc,
  focus,
  style,
  linkKey,
  backHref,
  answered,
  exercises,
  finished,
  results,
  preview,
  voiceCheck,
  read,
  sentAt,
  reading,
  embedded,
}: {
  lessonId: string;
  /** Empty when this homework is games only. */
  imageSrc?: string;
  focus: string;
  style: GameStyle;
  /** The private link key, when the child came in by link rather than login. */
  linkKey?: string;
  backHref: string;
  answered?: HomeworkAnswers;
  /** Practice games built from the lesson, played before the picture. */
  exercises?: Exercise[];
  /** Everything was already handed in: open on the last screen. */
  finished?: boolean;
  /** Scores from earlier sittings, so coming back shows how it went. */
  results?: ExerciseResult[];
  /** The tutor looking at the child's screen. Nothing is recorded. */
  preview?: boolean;
  /** Pronunciation checks: whether offered to this learner, and their answer. */
  voiceCheck?: { offered: boolean; agreed: boolean };
  /** Inside the tutor's review page (FF-013): no way "back" out of the frame. */
  embedded?: boolean;
  /** A text to read and listen to before the games, which ask about it. */
  read?: ReadAndAnswer;
  /** When this go was sent: answers kept on the device belong to one go. */
  sentAt?: string;
  /** Something to read or watch away from the screen, set by the tutor (D34). */
  reading?: ReadingForChild;
}) {
  const [voiceState, setVoiceState] = useState<VoiceState>(
    !voiceCheck?.offered || preview ? "off" : voiceCheck.agreed ? "on" : "ask",
  );
  const voice: VoiceProps | undefined =
    voiceState === "off"
      ? undefined
      : {
          state: voiceState,
          lessonId,
          linkKey,
          skip: () => setVoiceState("off"),
          setConsent: async (agree) => {
            const result = await api(
              `/api/lessons/${lessonId}/homework/voice`,
              { method: "PUT", json: { key: linkKey, agree } },
              "Could not save that. Try again.",
            );
            if (!result.ok) return result.error;
            setVoiceState(agree ? "on" : "off");
            return null;
          },
        };
  // Games first - they are quick and they warm up the words the picture task
  // then asks the child to use.
  // A text to read comes before everything: the games are about it.
  const steps: Step[] = [
    ...(read?.pages ?? []).map((page) => ({ type: "read" as const, page })),
    ...(exercises ?? []).map((exercise, index) => ({ type: "game" as const, exercise, index })),
    ...(imageSrc ? TASKS.map((task) => ({ type: "task" as const, task })) : []),
  ];

  // 0 = intro, 1..steps.length = a step, steps.length + 1 = done.
  const [step, setStep] = useState(finished ? steps.length + 1 : 0);
  /**
   * Whether the child has moved on from the screen the page opened on. Only
   * then does a new screen take focus (F15-T04): on arrival, focus stays where
   * the browser puts it.
   */
  const [moved, setMoved] = useState(false);
  const promptId = useId();
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [adjectives, setAdjectives] = useState(["", "", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Each game's saved result, by its place in the homework. */
  const saved = useMemo(
    () => (exercises ?? []).map((_, i) => resultForGame({ exercises, results }, i)),
    [exercises, results],
  );
  /** This sitting's scores, so the last screen can say how it went. */
  const [scores, setScores] = useState<
    { index: number; kind: Exercise["kind"]; right: number; total: number }[]
  >(() =>
    saved.flatMap((r, index) => (r ? [{ index, kind: r.kind, ...resultScore(r) }] : [])),
  );
  /** Rounds answered right first time, across the whole quest. */
  // Opening a finished quest shows what was scored before, not a zero.
  const [points, setPoints] = useState(() =>
    finished ? saved.reduce((n, r) => n + (r ? resultScore(r).right : 0), 0) : 0,
  );
  /** Whether each finished game reached the server (F15-T02). */
  const [saves, setSaves] = useState<Record<number, SaveState>>({});
  /** Why the server would not take a game, in its own words. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Bumped on a replay so the game starts from a clean slate. */
  const [replay, setReplay] = useState(0);
  /** Rounds answered so far in the game on screen, for the bar. */
  const [inGame, setInGame] = useState(0);

  // Speaking instead of typing, for children who cannot type yet. The answer
  // is recorded and read into text on the server (useAnswerMic); the
  // recording is not kept - only the words land in the answer.
  const answerMic = useAnswerMic(lessonId, linkKey);
  /** The box the microphone is filling, while it records or reads. */
  const [micField, setMicField] = useState<string | null>(null);
  const micBusy = answerMic.state !== "idle";
  /** The same homework, for the spoken answers inside the games. */
  const micTarget = useMemo(() => ({ lessonId, linkKey }), [lessonId, linkKey]);

  /** Start recording - inside the tap, or iOS refuses. */
  function startMic(field: string) {
    setError(null);
    setMicField(field);
    void answerMic.start((said) => put(field, said));
  }

  /** Put what was said into its box. */
  function put(field: string, said: string) {
    if (field === "adjectives") {
      // "big, happy and loud" -> three boxes.
      const words = said
        .toLowerCase()
        .replace(/[.,!?;:]/g, " ")
        .split(/\s+/)
        .filter((w) => w && !FILLER.has(w));
      setAdjectives((current) => {
        const next = [...current];
        for (const word of words) {
          const slot = next.findIndex((v) => !v.trim());
          if (slot === -1) break;
          next[slot] = word;
        }
        return next;
      });
      return;
    }
    setTexts((t) => {
      const before = (t[field] ?? "").trim();
      const sentence = said.charAt(0).toUpperCase() + said.slice(1);
      const ended = /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
      return { ...t, [field]: before ? `${before} ${ended}` : ended };
    });
  }

  /** Moving between tasks never leaves the microphone listening. */
  function go(next: number) {
    if (micBusy) answerMic.cancel();
    setMicField(null);
    setMoved(true);
    setStep(next);
  }

  const mic = (field: string) =>
    answerMic.available ? (
      <MicButton
        listening={answerMic.state === "listening" && micField === field}
        working={answerMic.state === "working" && micField === field}
        busy={micBusy && micField !== field}
        error={!micBusy && micField === field ? answerMic.error : null}
        onStart={() => startMic(field)}
        onStop={answerMic.stop}
      />
    ) : null;

  const current = step >= 1 && step <= steps.length ? steps[step - 1] : null;
  const task = current?.type === "task" ? current.task : null;
  const game = current?.type === "game" ? current.exercise : null;
  const gameIndex = current?.type === "game" ? current.index : -1;
  const page = current?.type === "read" ? current.page : null;
  const done = step > steps.length;
  const completed = done ? steps.length : Math.max(0, step - 1);
  const maxPoints = pointsOnOffer(exercises);
  /** Games played but not saved yet, kept on this device. */
  const waiting = Object.values(saves).filter((v) => v === "waiting").length;
  /** Two games of one kind are told apart by their own titles. */
  const sameKind = (kind: Exercise["kind"]) => (exercises ?? []).filter((e) => e.kind === kind).length > 1;
  const slice = 100 / Math.max(1, steps.length);
  const within = game && game.rounds.length ? Math.min(1, inGame / game.rounds.length) : 0;
  const progressPercent = Math.min(100, completed * slice + within * slice);

  /**
   * Send one finished game's answers. Kept on the device until the server has
   * them, so a dropped connection or a closed tab loses nothing: they go again
   * when the connection is back, or the next time the quest is opened.
   */
  const send = useCallback(
    async (p: Pending) => {
      setSaves((s) => ({ ...s, [p.index]: "saving" }));
      // Played is played, even when the answers come from an earlier visit.
      setScores((all) =>
        all.some((s) => s.index === p.index) ? all : [...all, { index: p.index, kind: p.kind, right: 0, total: 0 }],
      );
      const result = await api<{ right: number; total: number }>(
        `/api/lessons/${lessonId}/homework/results`,
        { method: "POST", json: { key: linkKey, kind: p.kind, index: p.index, replies: p.replies } },
        "This game could not be saved.",
      );
      if (result.ok) {
        writePending(lessonId, readPending(lessonId, sentAt).filter((x) => x.index !== p.index));
        setSaves((s) => ({ ...s, [p.index]: "saved" }));
        setScores((all) => [
          ...all.filter((s) => s.index !== p.index),
          { index: p.index, kind: p.kind, right: result.data.right, total: result.data.total },
        ]);
        return;
      }
      // Not reached, or the server stumbled: keep the answers and try later.
      if (result.status === 0 || result.status >= 500) {
        setSaves((s) => ({ ...s, [p.index]: "waiting" }));
        return;
      }
      // Refused for good (taken back, changed): trying again cannot help.
      writePending(lessonId, readPending(lessonId, sentAt).filter((x) => x.index !== p.index));
      setSaves((s) => ({ ...s, [p.index]: "refused" }));
      setRefusal(result.error);
    },
    [lessonId, linkKey, sentAt],
  );

  /** Everything still kept on this device goes again. */
  const retry = useCallback(() => {
    for (const p of readPending(lessonId, sentAt)) void send(p);
  }, [lessonId, sentAt, send]);

  // Answers left from a visit that lost its connection go now, and again
  // whenever the browser says it is back online. Never in a tutor's preview.
  useEffect(() => {
    if (preview) return;
    // After the first paint, like the browser's own "online" event.
    const first = window.setTimeout(retry, 0);
    window.addEventListener("online", retry);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener("online", retry);
    };
  }, [preview, lessonId, sentAt, retry]);

  /** A finished game sends what was answered; the server marks it. */
  function finishGame(index: number, kind: Exercise["kind"], replies: RoundReply[]) {
    const exercise = (exercises ?? [])[index];
    const total = exercise?.rounds.length ?? 0;
    setInGame(0);

    // Sent without waiting: a child should never watch a spinner because the
    // network is slow. The marked score comes back and replaces the guess.
    const guess = { index, kind, right: 0, total };
    setScores((all) => [...all.filter((s) => s.index !== index), guess]);
    // A tutor trying the game must not write a score to the child's record.
    // The server refuses it too; this only avoids the pointless request - the
    // quest itself carries on, or a preview would stop at the first game.
    if (!preview) {
      const p: Pending = { index, kind, replies, sentAt: sentAt ?? "" };
      writePending(lessonId, [...readPending(lessonId, sentAt).filter((x) => x.index !== index), p]);
      void send(p);
    }

    if (step >= steps.length) {
      // Games only: there is nothing to hand in afterwards.
      go(steps.length + 1);
      return;
    }
    go(step + 1);
  }

  /** Start the whole quest over. Scores update; the first go is kept. */
  function playAll() {
    setInGame(0);
    setPoints(0);
    setReplay((n) => n + 1);
    go(1);
  }

  /** Play a game again from the last screen. The new score replaces the old. */
  function playAgain(game: number) {
    const at = steps.findIndex((s) => s.type === "game" && s.index === game);
    if (at < 0) return;
    setInGame(0);
    setReplay((n) => n + 1);
    go(at + 1);
  }

  async function submit() {
    // A tutor trying the picture task: nothing is sent, the quest just ends
    // (FF-013). The server would refuse it anyway.
    if (preview) {
      go(steps.length + 1);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api(`/api/lessons/${lessonId}/homework/answers`, {
      method: "POST",
      json: {
        key: linkKey,
        describe: texts.describe,
        next: texts.next,
        adjectives,
      },
    });
    setBusy(false);
    if (!result.ok) {
      // The words stay in their boxes either way, so nothing is lost.
      setError(
        result.status === 404
          ? "Your tutor has taken this homework back for now, so your answers were not saved."
          : result.status === 0
            ? "Not saved: there is no connection. Your answers are still here - try again when you are back online."
            : result.error,
      );
      return;
    }
    go(steps.length + 1);
  }

  return (
    <AnswerMicContext.Provider value={micTarget}>
    <div
      className={`game game-${skinOf(style)} ${themeOf(style)} ${gameFonts}`}
      style={paletteVars(style) as React.CSSProperties}
    >
      <div className="game-inner" data-answering={task ? "" : undefined}>
        <div className="flex items-center justify-between">
          {/* Padded to a finger's size without moving anything (F15-T04). */}
          {embedded ? (
            <span />
          ) : (
            <Link href={backHref} className="game-small -my-3 inline-block py-3 pr-3">
              ← Back
            </Link>
          )}
          <span className="game-small">{preview ? "Preview" : style.name}</span>
        </div>

        {preview && (
          <p className="game-tip">
            <span className="game-small">You are seeing this as the child does.</span>{" "}
            Nothing you answer here is saved.
          </p>
        )}

        {/* Saved or not is never a guess (F15-T02). */}
        {waiting > 0 && (
          <div className="game-tip" role="status">
            <p>
              <span className="game-small">Not saved yet.</span>{" "}
              {waiting === 1 ? "One game is" : `${waiting} games are`} kept on this device and will be sent when the
              connection is back.
            </p>
            <button onClick={retry} className="game-button game-button-small mt-2">
              Try again
            </button>
          </div>
        )}
        {refusal && (
          <p className="game-error" role="alert">
            {refusal}
          </p>
        )}

        {imageSrc && !game && (
          <div className="game-frame">
            {/* eslint-disable-next-line @next/next/no-img-element -- private upload */}
            <img src={imageSrc} alt="Your homework picture" className="game-picture" />
          </div>
        )}

        {step === 0 && (
          <div className="game-panel">
            <StepTitle focus={moved}>{style.words.heading ?? "New quest!"}</StepTitle>
            <p className="game-text mt-3">
              {read?.pages.length
                ? `First a story to read and listen to. Then ${exercises?.length ?? 0} short ${
                    (exercises?.length ?? 0) === 1 ? "game" : "games"
                  } about it.`
                : style.plain
                ? `${steps.length} ${steps.length === 1 ? "task" : "tasks"}, a few minutes each.`
                : <>
                    {exercises?.length
                      ? `${exercises.length} quick ${exercises.length === 1 ? "game" : "games"}${
                          imageSrc ? ", then the picture." : "."
                        }`
                      : "Look at the picture."}{" "}
                    {steps.length} {steps.length === 1 ? "task" : "tasks"}
                    {maxPoints > 0 && `, up to ${maxPoints} ${style.words.reward}`}.
                  </>}
            </p>
            {focus && (
              <p className="game-tip mt-3">
                <span className="game-small">Tip</span> {focus}
              </p>
            )}
            {reading && <ReadingTask lessonId={lessonId} linkKey={linkKey} reading={reading} preview={preview} />}
            <button onClick={() => go(1)} className="game-button mt-5">
              {style.words.start}
            </button>
          </div>
        )}

        {page && (
          <div className="game-panel game-read" key={`read-${step}`}>
            {page.heading && <StepTitle focus={moved}>{page.heading}</StepTitle>}
            {page.pictures.length > 0 && (
              <div className="game-read-pictures mt-3">
                {page.pictures.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element -- small static drawings
                  <img key={p.src} src={p.src} alt={p.alt} className="game-read-picture" />
                ))}
              </div>
            )}
            <ListenButton text={page.paragraphs.join(" ")} label="Listen" />
            <div className="game-read-text mt-3">
              {page.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            <div className="mt-5 flex gap-3">
              {step > 1 && (
                <button onClick={() => go(step - 1)} className="game-button game-button-small" aria-label="Back">
                  ←
                </button>
              )}
              <button onClick={() => go(step + 1)} className="game-button">
                Next
              </button>
            </div>
          </div>
        )}

        {game && (
          <PracticeGame
            key={`${gameIndex}-${step}-${replay}`}
            exercise={game}
            words={{ submit: style.words.submit }}
            voice={voice}
            onRound={(right) => {
              setInGame((n) => n + 1);
              if (right) setPoints((n) => n + 1);
            }}
            onDone={(replies) => finishGame(gameIndex, game.kind, replies)}
          />
        )}

        {task && task.id !== "adjectives" && (
          <div className="game-panel" key={task.id}>
            <p className="game-small game-step">
              {style.words.step} {step}
            </p>
            <StepTitle focus={moved} id={promptId} className="mt-2">
              {task.prompt}
            </StepTitle>
            <p className="game-hint mt-2">{task.hint}</p>
            {mic(task.id)}
            <textarea
              value={texts[task.id] ?? ""}
              onChange={(e) => setTexts((t) => ({ ...t, [task.id]: e.target.value }))}
              rows={5}
              aria-labelledby={promptId}
              autoCapitalize="sentences"
              className="game-input mt-4"
            />
            <div className="mt-4 flex gap-3">
              <button onClick={() => go(step - 1)} className="game-button game-button-small" aria-label="Back">
                ←
              </button>
              <button
                onClick={() => go(step + 1)}
                disabled={!(texts[task.id] ?? "").trim()}
                className="game-button"
              >
                Next
              </button>
            </div>
          </div>
        )}

        {task?.id === "adjectives" && (
          <div className="game-panel">
            <p className="game-small game-step">
              {style.words.step} {step}
            </p>
            <StepTitle focus={moved} className="mt-2">
              {task.prompt}
            </StepTitle>
            <p className="game-hint mt-2">{task.hint}</p>
            {mic("adjectives")}
            <div className="mt-4 space-y-3">
              {adjectives.map((value, i) => (
                <input
                  key={i}
                  value={value}
                  onChange={(e) =>
                    setAdjectives((a) => a.map((v, j) => (j === i ? e.target.value : v)))
                  }
                  placeholder={`Adjective ${i + 1}`}
                  aria-label={`Adjective ${i + 1}`}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="game-input"
                />
              ))}
            </div>
            {error && (
              <p className="game-error mt-3" role="alert">
                {error}
              </p>
            )}
            <div className="mt-4 flex gap-3">
              <button onClick={() => go(step - 1)} className="game-button game-button-small" aria-label="Back">
                ←
              </button>
              <button
                onClick={() => void submit()}
                disabled={busy || adjectives.some((a) => !a.trim())}
                className="game-button"
              >
                {busy ? "…" : style.words.submit}
              </button>
            </div>
          </div>
        )}

        {done && (
          <div className="game-toast" role="status">
            <span aria-hidden className="game-toast-icon" />
            <span>
              <span className="game-toast-title">{style.words.cheer}</span>
              <span className="game-toast-text">{style.words.done}</span>
            </span>
          </div>
        )}
        {done && read?.closing && (
          <p className="game-tip game-closing">{read.closing}</p>
        )}
        {done && (
          <div className="game-panel">
            <DoneText focus={moved}>
              {style.plain
                ? `${points} of ${maxPoints} right first time. Your tutor will see your answers.`
                : `${points} ${style.words.reward}. Your tutor will see how you did.`}
            </DoneText>
            {scores.length > 0 && (
              <ul className="mt-4 space-y-2">
                {[...scores].sort((a, b) => a.index - b.index).map((s) => (
                  <li key={s.index} className="game-score">
                    <span>{sameKind(s.kind) ? (exercises?.[s.index]?.title ?? EXERCISE_LABEL[s.kind]) : EXERCISE_LABEL[s.kind]}</span>
                    <span className="flex items-center gap-3">
                      <span className="game-score-n">
                        {saves[s.index] === "saving" || saves[s.index] === "waiting"
                          ? "Not saved yet"
                          : saves[s.index] === "refused"
                            ? "Not saved"
                            : scored(s) ? `${s.right}/${s.total}` : "Done"}
                      </span>
                      <button
                        onClick={() => playAgain(s.index)}
                        className="game-score-again"
                        aria-label={`Play again: ${sameKind(s.kind) ? (exercises?.[s.index]?.title ?? EXERCISE_LABEL[s.kind]) : EXERCISE_LABEL[s.kind]}`}
                      >
                        Play again
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {answered && (
              <div className="mt-4 space-y-3">
                <Answer label={TASKS[0].prompt} text={answered.describe} />
                <Answer label={TASKS[1].prompt} text={answered.next} />
                <Answer label="Your three words" text={answered.adjectives.join(" · ")} />
              </div>
            )}
            <div className="mt-4 flex gap-3">
              {!embedded && (
                <Link href={backHref} className="game-button game-button-no block">
                  Back
                </Link>
              )}
              {steps.some((s) => s.type === "game") && (
                <button onClick={playAll} className="game-button">
                  Play it all again
                </button>
              )}
            </div>
          </div>
        )}

        {/* The hotbar: one slot per task, the current one selected. */}
        <div className="game-hud">
          {/* No points on screen for someone past the age of games. */}
          {!style.plain && (
            <p className="game-level">
              {points} {style.words.reward}
            </p>
          )}
          <div
            className="game-xp"
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={completed}
            aria-valuetext={`${completed} of ${steps.length} done`}
          >
            {/* Whole steps behind, and the game in hand filling the next slot,
                so something moves on every answer rather than once a game. */}
            <div
              className="game-xp-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <ol className={`game-hotbar ${style.plain ? "sr-only" : ""}`} aria-label="Steps">
            {steps.map((s, i) => (
              <li
                key={s.type === "task" ? s.task.id : `${s.type[0]}${i}`}
                className={`game-slot ${step === i + 1 ? "game-slot-on" : ""} ${
                  i < completed ? "game-slot-done" : ""
                }`}
                aria-current={step === i + 1 ? "step" : undefined}
              >
                {i + 1}
                {i < completed && <span className="sr-only">, done</span>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
    </AnswerMicContext.Provider>
  );
}

/**
 * One screen's title, as its heading. Once the child has moved on from the
 * screen the page opened on, each new screen's title takes focus (F15-T04):
 * the button they pressed is gone, and this says where they are now.
 */
function StepTitle({
  focus,
  id,
  className = "",
  children,
}: {
  focus: boolean;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useFocusOnMount<HTMLHeadingElement>(focus);
  return (
    <h1 ref={ref} id={id} tabIndex={-1} className={`game-title ${className}`.trim()}>
      {children}
    </h1>
  );
}

/** How it went, on the last screen - focused when the child gets there by playing. */
function DoneText({ focus, children }: { focus: boolean; children: React.ReactNode }) {
  const ref = useFocusOnMount<HTMLParagraphElement>(focus);
  return (
    <p ref={ref} tabIndex={-1} className="game-text">
      {children}
    </p>
  );
}

function Answer({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="game-hint">{label}</p>
      <p className="game-answer mt-1">{text}</p>
    </div>
  );
}

/** Words a child says around adjectives that are not adjectives. */
const FILLER = new Set(["and", "um", "uh", "er", "like", "it's", "is", "very", "the", "a"]);
