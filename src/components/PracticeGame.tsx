"use client";

import { useEffect, useRef, useState } from "react";
import { useFocusOnMount } from "@/hooks/useFocusOnMount";
import { ListenButton, SpokenAnswer } from "@/components/SpokenAnswer";
import { VoiceConsent, type VoiceProps, VoiceRecorder, VoiceResult } from "@/components/VoiceCheck";
import { answered as hasAnswer, saidRight } from "@/lib/speaking";
import { VOICE_PASS } from "@/lib/voice";
import type {
  BuildRound,
  CatchRound,
  ChooseRound,
  DialogueRound,
  Exercise,
  KindRound,
  OrderRound,
  QuestionRound,
  Pronounced,
  RepeatRound,
  RoundReply,
  SpeakRound,
  WordsRound,
} from "@/lib/types";

/**
 * The three practice games. Same three every week, so a child never has to
 * learn a game again - only the words inside change, and those come from the
 * lesson they just had.
 *
 * A wrong answer is worth a second go: the child reads why, then puts it right
 * straight away, which is the only moment the explanation means anything. The
 * score still counts the FIRST answer, because that is the honest measure of
 * what they knew - the retry is for learning, not for the number.
 *
 * Nothing here decides what is right. The game sends what the child answered
 * and the server, which holds the exercise, works out the score.
 */

type Props = {
  exercise: Exercise;
  /** Fired once per round, on the first answer, so the counter can move. */
  onRound: (right: boolean) => void;
  /** Fired when the last round is answered, with the first answer to each. */
  onDone: (replies: RoundReply[]) => void;
  /** Words from the theme, so a quest says "quest" and a story says "page". */
  words: { submit: string };
  /** Pronunciation checks, for an adult who may have them. */
  voice?: VoiceProps;
};

export function PracticeGame({ exercise, onRound, onDone, words, voice }: Props) {
  switch (exercise.kind) {
    case "choose":
      return (
        <Choose
          rounds={exercise.rounds}
          title={exercise.title}
          onRound={onRound}
          onDone={onDone}
        />
      );
    case "build":
      return (
        <Build
          rounds={exercise.rounds}
          title={exercise.title}
          onRound={onRound}
          onDone={onDone}
          words={words}
        />
      );
    case "catch":
      return (
        <Catch
          rounds={exercise.rounds}
          title={exercise.title}
          rule={exercise.rule}
          onRound={onRound}
          onDone={onDone}
        />
      );
    case "questions":
    case "recall":
      return <Questions rounds={exercise.rounds} title={exercise.title} onRound={onRound} onDone={onDone} />;
    case "order":
      return <Order rounds={exercise.rounds} title={exercise.title} onRound={onRound} onDone={onDone} />;
    case "kindness":
      return <Kindness rounds={exercise.rounds} title={exercise.title} onRound={onRound} onDone={onDone} />;
    case "words":
      return <Words rounds={exercise.rounds} title={exercise.title} onRound={onRound} onDone={onDone} />;
    case "repeat":
      return (
        <SayIt
          title={exercise.title}
          total={exercise.rounds.length}
          onRound={onRound}
          onDone={onDone}
          round={(i) => repeatRound(exercise.rounds[i])}
          words={words}
          kind="repeat"
          voice={voice}
        />
      );
    case "dialogue":
      return (
        <SayIt
          title={exercise.title}
          setting={exercise.setting}
          total={exercise.rounds.length}
          onRound={onRound}
          onDone={onDone}
          round={(i) => dialogueRound(exercise.rounds[i])}
          words={words}
          kind="dialogue"
          voice={voice}
        />
      );
    case "speak":
      return (
        <SayIt
          title={exercise.title}
          total={exercise.rounds.length}
          onRound={onRound}
          onDone={onDone}
          round={(i) => speakRound(exercise.rounds[i])}
          words={words}
        />
      );
  }
}

// --- shared ------------------------------------------------------------------

function Counter({ at, of }: { at: number; of: number }) {
  return (
    <p className="game-small game-step">
      <span aria-hidden>
        {at + 1} / {of}
      </span>
      <span className="sr-only">
        Question {at + 1} of {of}
      </span>
    </p>
  );
}

/**
 * The game's name at the top of each round, as the screen's heading, and the
 * one place that looks after keyboard focus in a game (F15-T04):
 * - a new round: focus comes here, so a screen reader says where the child is
 *   and the next Tab lands on the answers, not back at the top of the page;
 * - a tap that takes away the button it was on (a used word tile, a story card
 *   moved into its slot, "Try again" gone): focus goes to the first control
 *   marked `data-focus-next` that can still be pressed, else here.
 */
function GameTitle({ round, children }: { round: number; children: React.ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // Every render: put focus back if a tap left it nowhere.
  useEffect(() => {
    const at = document.activeElement as HTMLElement | null;
    const lost = !at || at === document.body || (at as HTMLButtonElement).disabled === true;
    if (!lost || !ref.current) return;
    const panel = ref.current.closest(".game-panel");
    const next = panel?.querySelector<HTMLElement>("[data-focus-next]:not(:disabled)");
    (next ?? ref.current).focus();
  });
  // A new round always starts at its title.
  useEffect(() => {
    ref.current?.focus();
  }, [round]);
  return (
    <h1 ref={ref} tabIndex={-1} className="game-title mt-2">
      {children}
    </h1>
  );
}

/**
 * "Yes!" or "Not quite", and why. The tapped button is disabled the moment it
 * is answered, so focus moves here: it is read out, and Tab goes on to
 * "Try again" or "Next" (F15-T04).
 */
function VerdictBox({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useFocusOnMount<HTMLDivElement>();
  return (
    <div ref={ref} tabIndex={-1} className={className}>
      {children}
    </div>
  );
}

/**
 * What happened, in a child's terms. A second-go success is praised but not
 * scored, and says so plainly rather than quietly giving nothing.
 */
function Verdict({
  right,
  attempt,
  why,
}: {
  right: boolean;
  attempt: number;
  why: string;
}) {
  const head = right ? (attempt === 1 ? "Yes!" : "That's it.") : "Not quite";
  return (
    <VerdictBox className={`game-verdict ${right ? "game-verdict-yes" : "game-verdict-no"}`}>
      <p className="game-verdict-head">{head}</p>
      <p className="game-verdict-why">{why}</p>
      {right && attempt > 1 && (
        <p className="game-verdict-why">Next time you&rsquo;ll get it first go.</p>
      )}
    </VerdictBox>
  );
}

function Buttons({
  canRetry,
  onRetry,
  onNext,
  last,
}: {
  canRetry: boolean;
  onRetry: () => void;
  onNext: () => void;
  last: boolean;
}) {
  return (
    <div className="mt-4 flex gap-3">
      {canRetry && (
        <button onClick={onRetry} className="game-button game-button-no">
          Try again
        </button>
      )}
      <button onClick={onNext} className="game-button">
        {last ? "Finish" : "Next"}
      </button>
    </div>
  );
}

// --- 1. Pick the right word --------------------------------------------------

function Choose({
  rounds,
  title,
  onRound,
  onDone,
}: {
  rounds: ChooseRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<number[]>([]);

  const round = rounds[at];
  const answered = picked !== null;
  const correct = picked === round.answer;
  const last = at + 1 >= rounds.length;

  function pick(i: number) {
    if (answered) return;
    setPicked(i);
    const n = attempt + 1;
    setAttempt(n);
    // Only the first answer is the child's real answer.
    if (n === 1) {
      setReplies([...replies, i]);
      onRound(i === round.answer);
    }
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPicked(null);
    setAttempt(0);
  }

  const [before, after] = round.sentence.split("___");
  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>

      <p className="game-sentence mt-4">
        {before}
        <span className={`game-gap ${answered ? (correct ? "game-gap-yes" : "game-gap-no") : ""}`}>
          {answered && correct ? (
            round.options[round.answer]
          ) : (
            <>
              <span aria-hidden>?</span>
              <span className="sr-only">blank</span>
            </>
          )}
        </span>
        {after}
      </p>

      <div className="mt-4 grid gap-2">
        {round.options.map((option, i) => (
          <button
            data-focus-next
            key={i}
            type="button"
            onClick={() => pick(i)}
            disabled={answered}
            className={`game-option ${
              answered && correct && i === round.answer
                ? "game-option-yes"
                : answered && i === picked
                  ? "game-option-no"
                  : ""
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      {answered && (
        <>
          <Verdict
            right={correct}
            attempt={attempt}
            why={
              correct || attempt > 1
                ? round.why
                : "Read it again and pick another one."
            }
          />
          <Buttons
            canRetry={!correct && attempt === 1}
            onRetry={() => setPicked(null)}
            onNext={next}
            last={last}
          />
        </>
      )}
    </div>
  );
}

// --- 2. Build the sentence ---------------------------------------------------

/**
 * Shuffled the same way on the server and in the browser, from the words
 * themselves: a random order would differ between the two and React would
 * throw the page away and redraw it.
 */
function shuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function Build({
  rounds,
  title,
  onRound,
  onDone,
  words,
}: {
  rounds: BuildRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
  words: { submit: string };
}) {
  const [at, setAt] = useState(0);
  const [placed, setPlaced] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [checked, setChecked] = useState(false);
  const [replies, setReplies] = useState<string[][]>([]);

  const round = rounds[at];
  const last = at + 1 >= rounds.length;

  // Index into the shuffled pile, so the same word twice stays two tiles.
  const pile = shuffle(
    round.answer.map((word, i) => ({ word, i })),
    round.answer.join(" "),
  );
  const built = placed.map((p) => pile[p].word);
  const full = placed.length === round.answer.length;
  const correct = built.join(" ") === round.answer.join(" ");

  function check() {
    setChecked(true);
    const n = attempt + 1;
    setAttempt(n);
    if (n === 1) {
      setReplies([...replies, built]);
      onRound(correct);
    }
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPlaced([]);
    setChecked(false);
    setAttempt(0);
  }

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>
      <p className="game-hint mt-2">
        {round.answer.every((w) => /^\d+$/.test(w))
          ? "Tap the numbers in counting order, smallest first."
          : "Tap the words in the right order."}
      </p>

      <div className={`game-line mt-4 ${checked ? (correct ? "game-line-yes" : "game-line-no") : ""}`}>
        {placed.length === 0 && <span className="game-line-empty">Tap a word below…</span>}
        {placed.map((p, slot) => (
          <button
            key={slot}
            type="button"
            onClick={() => !checked && setPlaced(placed.filter((_, s) => s !== slot))}
            disabled={checked}
            className="game-tile game-tile-placed"
          >
            {pile[p].word}
          </button>
        ))}
      </div>

      <div className="game-pile mt-3">
        {pile.map((tile, p) => (
          <button
            data-focus-next
            key={p}
            type="button"
            onClick={() => !checked && setPlaced([...placed, p])}
            disabled={checked || placed.includes(p)}
            className={`game-tile ${placed.includes(p) ? "game-tile-used" : ""}`}
          >
            {tile.word}
          </button>
        ))}
      </div>

      {/* The answer is only given away once the second go is spent. */}
      {checked && !correct && attempt > 1 && (
        <p className="game-answer mt-3">{round.answer.join(" ")}</p>
      )}

      {checked && (
        <Verdict
          right={correct}
          attempt={attempt}
          why={
            correct || attempt > 1
              ? round.why
              : "Nearly - try a different order."
          }
        />
      )}

      {checked ? (
        <Buttons
          canRetry={!correct && attempt === 1}
          onRetry={() => {
            setPlaced([]);
            setChecked(false);
          }}
          onNext={next}
          last={last}
        />
      ) : (
        <button data-focus-next onClick={check} disabled={!full} className="game-button mt-4">
          {words.submit}
        </button>
      )}
    </div>
  );
}

// --- 3. Keep the right words -------------------------------------------------

function Catch({
  rounds,
  title,
  rule,
  onRound,
  onDone,
}: {
  rounds: CatchRound[];
  title: string;
  rule: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<boolean[]>([]);

  const round = rounds[at];
  const answered = choice !== null;
  const correct = choice === round.keep;
  const last = at + 1 >= rounds.length;

  function answer(keep: boolean) {
    if (answered) return;
    setChoice(keep);
    const n = attempt + 1;
    setAttempt(n);
    if (n === 1) {
      setReplies([...replies, keep]);
      onRound(keep === round.keep);
    }
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setChoice(null);
    setAttempt(0);
  }

  return (
    <div className="game-panel">
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>
      <p className="game-rule mt-2">{rule}</p>

      <div className="game-lane mt-4">
        <span
          key={`${at}-${attempt}`}
          className={`game-float ${
            answered ? (choice ? "game-float-kept" : "game-float-gone") : ""
          }`}
        >
          {round.word}
        </span>
      </div>

      <div className="mt-4 flex gap-3">
        <button
          data-focus-next
          type="button"
          onClick={() => answer(false)}
          disabled={answered}
          className="game-button game-button-no"
        >
          Send away
        </button>
        <button
          data-focus-next
          type="button"
          onClick={() => answer(true)}
          disabled={answered}
          className="game-button"
        >
          Keep it
        </button>
      </div>

      {answered && (
        <>
          <Verdict
            right={correct}
            attempt={attempt}
            why={
              correct || attempt > 1
                ? round.keep
                  ? `"${round.word}" is one to keep.`
                  : `"${round.word}" is not one to keep.`
                : "Read the rule again and try the other button."
            }
          />
          <Buttons
            canRetry={!correct && attempt === 1}
            onRetry={() => setChoice(null)}
            onNext={next}
            last={last}
          />
        </>
      )}
    </div>
  );
}

// --- 4. Topic words --------------------------------------------------------

function Words({
  rounds,
  title,
  onRound,
  onDone,
}: {
  rounds: WordsRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<number[]>([]);

  const round = rounds[at];
  const answered = picked !== null;
  const correct = picked === round.answer;
  const last = at + 1 >= rounds.length;

  function pick(i: number) {
    if (answered) return;
    setPicked(i);
    const n = attempt + 1;
    setAttempt(n);
    if (n === 1) {
      setReplies([...replies, i]);
      onRound(i === round.answer);
    }
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPicked(null);
    setAttempt(0);
  }

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>
      <p className="game-sentence mt-4">{round.meaning}</p>
      <div className="mt-4 grid gap-2">
        {round.options.map((option, i) => (
          <button
            data-focus-next
            key={i}
            type="button"
            onClick={() => pick(i)}
            disabled={answered}
            className={`game-option ${
              answered && correct && i === round.answer
                ? "game-option-yes"
                : answered && i === picked
                  ? "game-option-no"
                  : ""
            }`}
          >
            {option}
          </button>
        ))}
      </div>
      {answered && (
        <>
          <Verdict
            right={correct}
            attempt={attempt}
            why={correct || attempt > 1 ? round.why : "Read it again and pick another one."}
          />
          <Buttons
            canRetry={!correct && attempt === 1}
            onRetry={() => setPicked(null)}
            onNext={next}
            last={last}
          />
        </>
      )}
    </div>
  );
}

// --- 5-7. Saying things: repeat, role-play, answer out loud -----------------

/** One spoken round, whatever kind: what is shown, and how it is marked. */
type SpokenRound = {
  /** Someone else's line or the question, read out on request. */
  prompt?: { label: string; text: string };
  /** What the learner should say, when there is a fixed line to say. */
  target?: string;
  /** Shown above the answer box. */
  ask: string;
  /** Whether an answer counts. */
  check: (said: string) => boolean;
  /** After the answer: how to say it, or what a good answer sounds like. */
  after: string;
  multiline?: boolean;
};

function repeatRound(r: RepeatRound): SpokenRound {
  return {
    target: r.sentence,
    ask: "Listen, then say it.",
    check: (said) => saidRight(r.sentence, said),
    after: r.tip,
  };
}

function dialogueRound(r: DialogueRound): SpokenRound {
  return {
    prompt: r.them ? { label: "They say", text: r.them } : undefined,
    target: r.you,
    ask: "Your line - say it out loud.",
    check: (said) => saidRight(r.you, said),
    after: r.you,
  };
}

function speakRound(r: SpeakRound): SpokenRound {
  return {
    prompt: { label: "Question", text: r.question },
    ask: "Answer in your own words.",
    check: hasAnswer,
    after: `For example: ${r.example}`,
    multiline: true,
  };
}

function SayIt({
  title,
  setting,
  total,
  round: roundAt,
  onRound,
  onDone,
  words,
  kind,
  voice,
}: {
  title: string;
  setting?: string;
  total: number;
  round: (i: number) => SpokenRound;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
  words: { submit: string };
  /** Which game, for scoring a line by ear. */
  kind?: "repeat" | "dialogue";
  voice?: VoiceProps;
}) {
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState("");
  const [checked, setChecked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<string[]>([]);
  const [scored, setScored] = useState<Pronounced | null>(null);

  const round = roundAt(at);
  // A fixed line to say, and a learner who may have it scored by ear.
  const byEar = Boolean(voice && kind && round.target && voice.state !== "off");
  const correct = byEar ? Boolean(scored && scored.overall >= VOICE_PASS) : round.check(said);
  const last = at + 1 >= total;

  function check(right = correct, reply = said.trim()) {
    setChecked(true);
    const n = attempt + 1;
    setAttempt(n);
    // The first try is the one that counts, as in every other game.
    if (n === 1) {
      setReplies([...replies, reply]);
      onRound(right);
    }
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setSaid("");
    setChecked(false);
    setAttempt(0);
    setScored(null);
  }

  const settled = checked && (correct || attempt > 1);

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={total} />
      <GameTitle round={at}>{title}</GameTitle>
      {setting && at === 0 && <p className="game-hint mt-2">{setting}</p>}

      {round.prompt && (
        <div className="game-line-say mt-4">
          <p className="game-small">{round.prompt.label}</p>
          <p className="game-sentence mt-1">{round.prompt.text}</p>
          <ListenButton text={round.prompt.text} />
        </div>
      )}

      {round.target && (
        <div className="game-line-say mt-3">
          <p className="game-small">{round.prompt ? "You say" : "Say this"}</p>
          <p className="game-sentence mt-1">{round.target}</p>
          {!round.prompt && <ListenButton text={round.target} />}
        </div>
      )}

      {byEar && voice && kind ? (
        voice.state === "ask" ? (
          <VoiceConsent voice={voice} />
        ) : (
          scored && <VoiceResult result={scored} />
        )
      ) : (
        <>
          <p className="game-hint mt-3">{round.ask}</p>
          <SpokenAnswer
            key={`${at}-${attempt > 1 ? "again" : "first"}`}
            value={said}
            onChange={(next) => {
              setSaid(next);
              setChecked(false);
            }}
            disabled={settled}
            multiline={round.multiline}
          />
        </>
      )}

      {checked && (
        <Verdict
          right={correct}
          attempt={attempt}
          why={
            correct || attempt > 1
              ? round.after
              : round.target
                ? "Nearly - listen once more and say it again."
                : "Say a little more - a whole sentence."
          }
        />
      )}

      {settled ? (
        <Buttons canRetry={false} onRetry={() => {}} onNext={next} last={last} />
      ) : byEar && voice && kind ? (
        voice.state === "on" && (
          <VoiceRecorder
            key={`${at}-${attempt}`}
            voice={voice}
            kind={kind}
            round={at}
            attempt={attempt + 1}
            onScored={(result) => {
              setScored(result);
              // The server keeps the score; this only says it was spoken.
              check(result.overall >= VOICE_PASS, "(spoken)");
            }}
          />
        )
      ) : (
        <button onClick={() => check()} disabled={!said.trim()} className="game-button mt-4">
          {checked ? "Check again" : words.submit}
        </button>
      )}

      {byEar && voice?.state === "on" && (
        <button
          onClick={() => void voice.setConsent(false)}
          className="game-hint mt-4 underline"
        >
          Stop checking my voice
        </button>
      )}
    </div>
  );
}

// --- Read and answer ---------------------------------------------------------
//
// Asked about a story the child has just read. A wrong tap is marked as wrong,
// as in every other homework, and the right answer is shown beside it with
// why; then the child goes on. No second go to win a point back.

function Questions({
  rounds,
  title,
  onRound,
  onDone,
}: {
  rounds: QuestionRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [replies, setReplies] = useState<number[]>([]);

  const round = rounds[at];
  const answered = picked !== null;
  const correct = picked === round.answer;
  const last = at + 1 >= rounds.length;

  function pick(i: number) {
    if (answered) return;
    setPicked(i);
    setReplies([...replies, i]);
    onRound(i === round.answer);
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPicked(null);
  }

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>
      <p className="game-sentence mt-4">{round.question}</p>
      <ListenButton text={round.question} />
      <div className="mt-4 grid gap-2">
        {round.options.map((option, i) => (
          <button
            data-focus-next
            key={i}
            type="button"
            onClick={() => pick(i)}
            disabled={answered}
            className={`game-option ${
              answered && i === round.answer
                ? "game-option-yes"
                : answered && i === picked
                  ? "game-option-no"
                  : ""
            }`}
            aria-pressed={answered && i === picked}
          >
            {answered && i === round.answer
              ? `✓ ${option}`
              : answered && i === picked
                ? `✗ ${option}`
                : option}
          </button>
        ))}
      </div>
      {answered && (
        <>
          <VerdictBox className={`game-verdict ${correct ? "game-verdict-yes" : "game-verdict-no"}`}>
            <p className="game-verdict-head">
              {correct ? "Yes!" : `Not quite. The story says: ${round.options[round.answer]}`}
            </p>
            <p className="game-verdict-why">{round.why}</p>
          </VerdictBox>
          <button onClick={next} className="game-button mt-4">
            {last ? "Finish" : "Next"}
          </button>
        </>
      )}
    </div>
  );
}

/** Tap the things from the story in the order they happened. */
function Order({
  rounds,
  title,
  onRound,
  onDone,
}: {
  rounds: OrderRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [placed, setPlaced] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const [replies, setReplies] = useState<string[][]>([]);

  const round = rounds[at];
  const last = at + 1 >= rounds.length;
  const pile = shuffledAway(
    round.events.map((text, i) => ({ text, i })),
    round.events.join("|"),
  );
  const built = placed.map((p) => pile[p].text);
  const full = placed.length === round.events.length;
  const correct = built.join("\n") === round.events.join("\n");
  const n = round.events.length;
  // Where the next tap goes, said the way a six-year-old would hear it.
  const prompt = full
    ? "All in place! Press Done."
    : placed.length === 0
      ? "Tap what happened first."
      : placed.length === n - 1
        ? "Now tap what happened last."
        : "Now tap what happened next.";

  function check() {
    setChecked(true);
    setReplies([...replies, built]);
    onRound(correct);
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPlaced([]);
    setChecked(false);
  }

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>Put the story in order!</GameTitle>
      {title && <p className="game-hint mt-1">{title}</p>}
      {!checked && (
        <div className="mt-2 flex items-center gap-2">
          <p className="game-rule" aria-live="polite">{prompt}</p>
          <ListenButton text={prompt} />
        </div>
      )}

      {/* The slots, numbered, the next empty one lit; a filled one taps back out. */}
      <ol className="mt-4 grid gap-2">
        {round.events.map((_, slot) => {
          const p = placed[slot];
          const text = p === undefined ? undefined : pile[p].text;
          const mark = checked ? (text === round.events[slot] ? "yes" : "no") : null;
          return (
            <li key={slot}>
              <button
                type="button"
                disabled={checked || text === undefined}
                onClick={() => setPlaced(placed.filter((_, k) => k !== slot))}
                aria-label={text ? `${slotName(slot, n)}: ${text}. Tap to take it out.` : `${slotName(slot, n)}: empty`}
                className={`game-option order-slot ${
                  mark ? `game-option-${mark}` : text === undefined ? `order-slot-empty${slot === placed.length ? " order-slot-on" : ""}` : ""
                }`}
              >
                <span className="order-slot-n">
                  {slot + 1} · {slotName(slot, n)}
                </span>
                <span>{mark === "yes" ? `✓ ${text}` : mark === "no" ? `✗ ${text}` : text ?? ""}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {!checked && (
        <div className="mt-4 grid gap-2">
          {pile.map((tile, p) =>
            placed.includes(p) ? null : (
              <button
                data-focus-next
                key={p}
                type="button"
                onClick={() => setPlaced([...placed, p])}
                className="game-option"
              >
                {tile.text}
              </button>
            ),
          )}
        </div>
      )}

      {checked && (
        <VerdictBox className={`game-verdict ${correct ? "game-verdict-yes" : "game-verdict-no"}`}>
          <p className="game-verdict-head">{correct ? "Yes, that's the story!" : "Not quite. This is how the story goes:"}</p>
          {!correct && (
            <ol className="game-verdict-why list-decimal pl-5">
              {round.events.map((e, k) => (
                <li key={k}>{e}</li>
              ))}
            </ol>
          )}
          <p className="game-verdict-why">{round.why}</p>
        </VerdictBox>
      )}

      {checked ? (
        <button onClick={next} className="game-button mt-4">
          {last ? "Finish" : "Next"}
        </button>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          {placed.length > 0 && (
            <>
              <button onClick={() => setPlaced(placed.slice(0, -1))} className="game-button game-button-no">
                Undo
              </button>
              <button onClick={() => setPlaced([])} className="game-button game-button-no">
                Start again
              </button>
            </>
          )}
          <button data-focus-next onClick={check} disabled={!full} className="game-button">
            Done
          </button>
        </div>
      )}
    </div>
  );
}

/** First, Next…, Last - by position, for any number of events. */
function slotName(slot: number, of: number): string {
  if (slot === 0) return "First";
  if (slot === of - 1) return "Last";
  return "Next";
}

/** Shuffled, and never left in the right order already - that is no puzzle. */
function shuffledAway<T>(items: T[], seed: string): T[] {
  const out = shuffle(items, seed);
  if (out.length > 1 && out.every((x, k) => x === items[k])) out.push(out.shift()!);
  return out;
}

/**
 * "What would you do?" Every option is kind. The kindest one is shown, with
 * why, whichever the child picked: there is nothing to lose here.
 */
function Kindness({
  rounds,
  title,
  onRound,
  onDone,
}: {
  rounds: KindRound[];
  title: string;
  onRound: (right: boolean) => void;
  onDone: (replies: RoundReply[]) => void;
}) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [replies, setReplies] = useState<number[]>([]);

  const round = rounds[at];
  const answered = picked !== null;
  const best = picked === round.best;
  const last = at + 1 >= rounds.length;

  function pick(i: number) {
    if (answered) return;
    setPicked(i);
    setReplies([...replies, i]);
    // Not a point either way: there is nothing to lose here.
    onRound(false);
  }

  function next() {
    if (last) {
      onDone(replies);
      return;
    }
    setAt(at + 1);
    setPicked(null);
  }

  return (
    <div className="game-panel" key={at}>
      <Counter at={at} of={rounds.length} />
      <GameTitle round={at}>{title}</GameTitle>
      <p className="game-sentence mt-4">{round.situation}</p>
      <ListenButton text={round.situation} />
      <div className="mt-4 grid gap-2">
        {round.options.map((option, i) => (
          <button
            data-focus-next
            key={i}
            type="button"
            onClick={() => pick(i)}
            disabled={answered}
            className={`game-option ${answered && i === round.best ? "game-option-yes" : ""}`}
            aria-pressed={answered && i === picked}
          >
            {answered && i === round.best ? `★ ${option}` : option}
          </button>
        ))}
      </div>
      {answered && (
        <>
          <VerdictBox className="game-verdict game-verdict-yes">
            {/* Neutral words: not every rule is about kindness ("we listen
                carefully and ask questions"). */}
            <p className="game-verdict-head">{best ? "Yes!" : "Good choice. Here is one more idea:"}</p>
            {!best && <p className="game-verdict-why">{round.options[round.best]}</p>}
            <p className="game-verdict-why">{round.why}</p>
          </VerdictBox>
          <button onClick={next} className="game-button mt-4">
            {last ? "Finish" : "Next"}
          </button>
        </>
      )}
    </div>
  );
}
