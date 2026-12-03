import { plannedMinutes } from "./blueprint";
import { STRETCHES, SUPPORTS } from "./differentiation";
import { BLOCKING_CODES, READABLE, THEME_LABEL, contentBandOf, exerciseProblems, studentLines } from "./planShared";
import { slideChecks } from "./deckQuality";
import type { DeckTheme, LessonBlueprint, LessonCheckItem, PlanCard, Slide, StudentProfile } from "./types";

/**
 * The lesson checks (F03 LD-08, F03-T05): what code can check about a
 * lesson's design and its materials, every time the tutor looks at it.
 *
 * Structural checks are exact: the minutes add up, ids are unique, every
 * activity serves an objective and every objective has an activity, the
 * slides belong to activities the outline has and come in its order, the
 * materials were written from the outline as it is now, and a group's plan
 * has support and stretch for the learners who need them.
 *
 * Two checks are simple word tests, and say so: whether a mandatory line of
 * the learning programme shows anywhere in the plan, and whether a topic to
 * avoid shows anywhere in what was written. A word test can miss a topic
 * written in other words, and can catch an innocent word; it is a prompt to
 * look, not a verdict.
 *
 * Nothing is silently accepted: what fails is shown to the tutor. Nothing
 * here changes the lesson. Old cards (no blueprint) and Bible stories (told
 * from checked cards) get no checks, exactly as before. Pure, so the tests
 * run it as it is.
 */

// ---------------------------------------------------------------------------
// The programme's lines, as the checks read them
// ---------------------------------------------------------------------------

export type Programme = {
  /** Every family's topics to avoid, as written. */
  avoid: string[];
  /** The other mandatory lines: content requirements, curriculum, parents. */
  mandatory: { label: string; text: string }[];
};

/**
 * A religious curriculum is taught by the story track (storySlides.ts), never
 * by a general lesson (lessonPlan.ts withProgrammes): its absence from a
 * general lesson is by design, not a miss.
 */
const STORY_TRACK = /\b(bible|christian|christianity|church|faith|religio\w*)\b/i;

/** The checkable programme of everyone a lesson is for. Empty when nobody has one. */
export function programmeOf(profiles: (StudentProfile | undefined)[]): Programme {
  const avoid: string[] = [];
  const mandatory: Programme["mandatory"] = [];
  const add = (label: string, text: string | undefined) => {
    const t = text?.trim();
    if (t && !mandatory.some((m) => m.label === label && m.text === t)) mandatory.push({ label, text: t });
  };
  for (const p of profiles) {
    const a = p?.learning?.avoid?.trim();
    if (a && !avoid.includes(a)) avoid.push(a);
    add("Content requirements", p?.learning?.requirements);
    if (!STORY_TRACK.test(p?.learning?.curriculum ?? "")) add("Curriculum", p?.learning?.curriculum);
    add("What the parents require", p?.parentWish);
  }
  return { avoid, mandatory };
}

// ---------------------------------------------------------------------------
// Word tests
// ---------------------------------------------------------------------------

const LEAD = /^(?:no|not|never|avoid|nothing about|anything about|anything with|nothing with|don't|do not mention)\s+/i;
/** Longer than this, a line is a sentence about a topic: a word test cannot read it. */
const TERM_WORDS_MAX = 3;

/**
 * "Halloween, ghosts and monsters; no spiders" -> halloween, ghosts,
 * monsters, spiders. Lines too long to test by words are returned apart, so
 * the tutor is told they were not checked rather than told all is well.
 */
export function avoidTerms(lines: string[]): { terms: string[]; unchecked: string[] } {
  const terms: string[] = [];
  const unchecked: string[] = [];
  for (const line of lines) {
    for (const part of line.split(/[,;\n/]|\band\b|\bor\b/i)) {
      const t = part.trim().replace(LEAD, "").replace(/[.!"'()]+/g, "").trim().toLowerCase();
      if (t.length < 3) continue;
      if (t.split(/\s+/).length > TERM_WORDS_MAX) {
        if (!unchecked.includes(part.trim())) unchecked.push(part.trim());
      } else if (!terms.includes(t)) terms.push(t);
    }
  }
  return { terms, unchecked };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word or phrase, as a whole word, singular or plural: "ghost" finds "Ghosts". */
export function termPattern(term: string): RegExp {
  const words = term.toLowerCase().split(/\s+/);
  const last = words.pop()!;
  const stem = last.length > 3 ? last.replace(/(?:es|s)$/, "") : last;
  const head = words.map(escape).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${head ? `${head}\\s+` : ""}${escape(stem)}(?:s|es)?(?![\\p{L}\\p{N}])`, "iu");
}

/** One piece of written text and where it is, as the tutor finds it. */
export type Place = { where: string; text: string };

/** Each avoided term and the places it shows, at most a few each. */
export function findAvoided(places: Place[], terms: string[]): { term: string; where: string[] }[] {
  const out: { term: string; where: string[] }[] = [];
  for (const term of terms) {
    const re = termPattern(term);
    const where = [...new Set(places.filter((p) => re.test(p.text)).map((p) => p.where))];
    if (where.length) out.push({ term, where: where.slice(0, 3) });
  }
  return out;
}

const STOP = new Set(
  (
    "about above after again also always any because been before being both cannot could does doing down each every " +
    "from have having here into just like make many more most much must need never only other over same should some " +
    "such than that their them then there these they this those through very want were what when where which while " +
    "with will would your lesson lessons learn learning english child children kids student students every please " +
    "practice practise activity activities word words topic topics using use well good"
  ).split(" "),
);

/** The words of a line worth looking for: four letters or more, not common ones. */
export function keyWords(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !STOP.has(w)))];
}

/**
 * Whether enough of a line's key words show in the text: all of one or two,
 * at least half of more. One common word shared by chance ("name" in "Name
 * zoo animals") should not pass a short line.
 */
export function represented(line: string, haystack: string): boolean {
  const keys = keyWords(line);
  if (!keys.length) return true;
  const found = keys.filter((k) => termPattern(k).test(haystack)).length;
  return found >= (keys.length <= 2 ? keys.length : Math.ceil(keys.length / 2));
}

// ---------------------------------------------------------------------------
// Where the written text is
// ---------------------------------------------------------------------------

/** The plan's own words, each with where it is. */
export function blueprintPlaces(bp: LessonBlueprint): Place[] {
  const out: Place[] = [{ where: "the plan's approach", text: bp.approach }];
  bp.objectives.forEach((o, i) => out.push({ where: `objective ${i + 1}`, text: [o.text, o.skill].filter(Boolean).join(" ") }));
  bp.prerequisites.forEach((p) => out.push({ where: "what they should know already", text: p }));
  for (const a of bp.activities) {
    out.push({
      where: `activity "${a.title}"`,
      text: [
        a.title,
        a.instructions,
        a.differentiation,
        a.check,
        a.ifShort,
        ...a.materials,
        ...(a.support ?? []).flatMap((s) => [s.text, s.check]),
      ]
        .filter(Boolean)
        .join(" \n "),
    });
  }
  return out;
}

/** The slides and sheets, each with where it is. */
export function materialPlaces(materials: PlanCard["materials"]): Place[] {
  if (!materials) return [];
  const out: Place[] = [];
  materials.slides.forEach((s, i) =>
    out.push({
      where: `slide ${i + 1}`,
      text: [studentText(s), s.notes, s.picture, ...(s.answers ?? [])].filter(Boolean).join(" \n "),
    }),
  );
  for (const sh of materials.sheets) {
    out.push({
      where: `the sheet "${sh.title}"`,
      text: [sh.title, sh.text, sh.picture, ...sh.items, ...(sh.answers ?? []), ...(sh.pairs ?? []).map((p) => p.word)]
        .filter(Boolean)
        .join(" \n "),
    });
  }
  for (const v of materials.videos) out.push({ where: "a video search", text: `${v.query} ${v.what}` });
  return out;
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

/** Planned this far under the lesson, the tutor hears how much is free. */
const UNDER_SHARE = 0.75;
/** One activity longer than this is hard for any group to hold. */
const LONG_ACTIVITY = 30;

/** Codes that stop an outline being approved: it cannot be taught as it is. */
export const BLOCKING = new Set(BLOCKING_CODES);

export type CheckContext = {
  /** The lesson's length now: the card's own, else the plan's. */
  minutes: number;
  programme?: Programme;
  /** Student id -> name, for the tutor's eyes only: "Mia (B)" instead of "learner B". */
  names?: Record<string, string>;
  /** The look the deck is drawn in (deckTheme.ts themeFor): which compositions the slides get. */
  theme?: DeckTheme;
};

const LETTER_ON_SCREEN = /\blearner\s+[A-H]\b/i;

/**
 * Every check for one card, in the order a tutor would want to fix them.
 * Empty for an old card without a blueprint and for a Bible story.
 */
export function checkLesson(
  card: Pick<PlanCard, "blueprint" | "materials" | "story" | "brief" | "topic" | "goal" | "words" | "theme" | "audience" | "rendered" | "fitted">,
  ctx: CheckContext,
): LessonCheckItem[] {
  const bp = card.blueprint;
  if (!bp || card.story) return [];
  const out: LessonCheckItem[] = [];
  const add = (code: string, severity: LessonCheckItem["severity"], text: string) => out.push({ code, severity, text });
  const who = (ref: string) => {
    const id = bp.learners?.find((l) => l.ref === ref)?.studentId;
    const name = id ? ctx.names?.[id] : undefined;
    return name ? `${name} (${ref})` : `learner ${ref}`;
  };

  // Ids: unique and present, across objectives and activities alike.
  const all = [...bp.objectives.map((o) => o.id), ...bp.activities.map((a) => a.id)];
  if (all.some((id) => !id?.trim()) || new Set(all).size !== all.length) {
    add("ids", "problem", "Some objectives or activities share an id or have none. Plan the lesson again.");
  }

  // Every activity serves an objective the plan has.
  const objectiveIds = new Set(bp.objectives.map((o) => o.id));
  for (const a of bp.activities) {
    if (!a.objectives.length || a.objectives.some((r) => !objectiveIds.has(r))) {
      add("activity-no-objective", "problem", `"${a.title}" is not tied to any of the lesson's objectives. Tick the objective it works on.`);
    }
  }

  // Every objective has a core activity, and a check of understanding.
  const core = bp.activities.filter((a) => !a.optional);
  if (!core.length) add("no-core", "problem", "Every activity is an extension: the lesson has nothing it will surely teach.");
  for (const o of bp.objectives) {
    const serving = bp.activities.filter((a) => a.objectives.includes(o.id));
    if (!serving.length) {
      add("objective-uncovered", "problem", `No activity works on "${o.text}". Add one, or take the objective out.`);
      continue;
    }
    // Worded as the build's own notes are, so the same point is shown once.
    if (serving.every((a) => a.optional)) add("objective-only-extension", "check", `"${o.text}" is only in an extension: it may not be reached.`);
    if (!serving.some((a) => a.check || a.support?.some((s) => s.check))) {
      add("objective-no-check", "check", `No check of understanding for "${o.text}": ask a question that shows it.`);
    }
  }

  // Timing (LD-05): the planned minutes against the lesson's.
  const planned = plannedMinutes(bp.activities);
  if (bp.minutes !== ctx.minutes) {
    add("timing-length", "check", `This plan was made for ${bp.minutes} minutes; the lesson is now ${ctx.minutes}. Change the minutes or plan it again.`);
  }
  if (planned > ctx.minutes) {
    add("timing-over", "problem", `The activities take about ${Math.ceil(planned)} minutes, with changeovers, in a ${ctx.minutes}-minute lesson. Shorten or cut some.`);
  } else if (core.length && planned < ctx.minutes * UNDER_SHARE) {
    add("timing-under", "note", `About ${Math.floor(ctx.minutes - planned)} minutes are free${bp.activities.some((a) => a.optional) ? ": the extensions can fill them" : ""}.`);
  }
  for (const a of bp.activities) {
    if (a.minutes > LONG_ACTIVITY) add("timing-activity", "check", `"${a.title}" is planned at ${a.minutes} minutes: hard to hold that long. Split it?`);
  }

  // A group (LD-06): one shared lesson, with support and stretch inside it.
  const learners = bp.learners ?? [];
  if (learners.length > 1) {
    const plain = core.filter((a) => !a.differentiation && !a.support?.length);
    if (plain.length) {
      add("group-undifferentiated", "check", `No support or stretch in ${plain.map((a) => `"${a.title}"`).join(", ")}.`);
    }
    for (const l of learners) {
      const theirs = bp.activities.flatMap((a) => (a.support ?? []).filter((s) => s.learner === l.ref).map((s) => ({ s, a })));
      if (l.place === "below" && !theirs.some(({ s, a }) => !a.optional && SUPPORTS.includes(s.kind))) {
        add("group-no-support", "check", `Nothing in the plan supports ${who(l.ref)}, whose level is below the level on screen.`);
      }
      if (l.place === "above" && !theirs.some(({ s }) => STRETCHES.includes(s.kind))) {
        add("group-no-stretch", "check", `Nothing in the plan stretches ${who(l.ref)}, whose level is above the level on screen.`);
      }
      if (l.place === "unknown") {
        add("group-level-unknown", "note", `${who(l.ref)} has no level on their page: the plan does not guess it. See what they can do early on.`);
      }
    }
  }

  // The programme's mandatory lines and the tutor's own objectives for this lesson.
  const planText = [card.topic, card.goal, ...card.words, ...blueprintPlaces(bp).map((p) => p.text)].join(" \n ");
  for (const m of ctx.programme?.mandatory ?? []) {
    if (!represented(m.text, planText)) {
      add("mandatory-missing", "check", `${m.label}: "${m.text}" does not seem to show in the plan (a simple word check). Make sure it is covered.`);
    }
  }
  for (const o of card.brief?.objectives ?? []) {
    if (!represented(o, planText)) {
      add("brief-objective-missing", "check", `Your objective "${o}" does not seem to show in the plan (a simple word check).`);
    }
  }

  // Topics to avoid: nowhere in what was written.
  const { terms, unchecked } = avoidTerms(ctx.programme?.avoid ?? []);
  const places: Place[] = [
    { where: "the topic, goal or words", text: [card.topic, card.goal, ...card.words].join(" \n ") },
    ...blueprintPlaces(bp),
    ...materialPlaces(card.materials),
  ];
  for (const f of findAvoided(places, terms)) {
    add("avoid-found", "problem", `"${f.term}" is a topic to avoid, and it shows in ${f.where.join(", ")}. Take it out.`);
  }
  if (unchecked.length) {
    add("avoid-unchecked", "note", `Too long to check by words, so look yourself: ${unchecked.map((u) => `"${u}"`).join(", ")}.`);
  }

  // The materials against the outline (LD-07): never silently different.
  const m = card.materials;
  if (m) {
    const changedAt = bp.editedAt ?? bp.madeAt;
    const stale = m.blueprintVersion !== undefined ? m.blueprintVersion !== bp.version : m.builtAt < changedAt;
    if (stale) {
      add("materials-stale", "problem", "The plan changed after the slides were written. Write the slides again so they match it.");
    }
    const order = new Map(bp.activities.map((a, i) => [a.id, i]));
    // Slides the tutor made or changed by hand are theirs: not held to the outline.
    const generated = m.slides.map((s, i) => ({ s, i })).filter(({ s }) => !s.editedAt);
    const unknown = generated.filter(({ s }) => s.activityId && !order.has(s.activityId));
    if (unknown.length) {
      add("slide-unknown-activity", "problem", `${slideList(unknown.map((x) => x.i))} for an activity the plan does not have.`);
    }
    const untied = generated.filter(({ s }) => !s.activityId);
    if (untied.length && !stale) {
      add("slide-untied", "check", `${slideList(untied.map((x) => x.i))} not tied to any activity of the plan.`);
    }
    const seq = generated.flatMap(({ s }) => (s.activityId && order.has(s.activityId) ? [order.get(s.activityId)!] : []));
    if (seq.some((n, i) => i > 0 && n < seq[i - 1])) {
      add("slide-order", "check", "The slides do not follow the order of the activities in the plan.");
    }
    const onScreen = m.slides.flatMap((s, i) => (LETTER_ON_SCREEN.test(studentText(s)) ? [i] : []));
    if (onScreen.length) {
      add("letter-on-screen", "problem", `${slideList(onScreen)} showing a learner's letter on screen. It is for your plan only: take it off.`);
    }
    // Every activity the lesson will surely do has something on screen (F04
    // PG-01) - or the tutor knows it has not.
    if (!stale) {
      const shown = new Set(m.slides.map((s) => s.activityId).filter(Boolean));
      for (const a of core.filter((x) => !shown.has(x.id))) {
        add("activity-no-slide", "check", `"${a.title}" has no slide. Fine if it is done away from the screen; otherwise rewrite this activity's slides.`);
      }
    }
    out.push(...checkComponents(m.slides, contentBandOf(card)));
    // The finished slides as the learners see them (F04-T06 v1.1).
    out.push(...slideChecks(m.slides, { theme: ctx.theme, rendered: card.rendered, fitted: card.fitted }));
  }
  return out;
}

// ---------------------------------------------------------------------------
// The slides' components (F04 PG-08): what can be checked by code
// ---------------------------------------------------------------------------

/** Everything on a slide the learners see: never the notes or the answers. */
export function studentText(s: Slide): string {
  return [s.title, s.text, s.say, s.harder?.title, s.harder?.text, s.harder?.say, ...studentLines(s)].filter(Boolean).join(" \n ");
}

/** "Answer:", "Notes:", "Tutor:" on a learner's screen is something for the tutor that slipped across. */
const TUTOR_LABEL = /(?:^|[\s(\-])(?:answers?|model answers?|key|tutor|teacher|notes?)\s*:/i;
/** Talking to or about young children, in a lesson for teenagers or adults. */
const CHILDISH = /\b(?:kids?|kiddos?|little ones|boys and girls|the child)\b/i;
/** Grammar words that stop a young child cold (exercises.ts says the same for homework). */
const GRAMMAR_WORDS = /\b(?:tense|past simple|present simple|present perfect|past participle|irregular verbs?|auxiliary|adjectives?|adverbs?|nouns?|verbs?)\b/i;
/**
 * Questions in the wrong order, the mistake the audit found in a tutor note:
 * "Where went you yesterday?", "Did you went?". Narrow on purpose - each
 * pattern is wrong in any context - so a hit is worth a look; a miss proves
 * nothing.
 */
const WRONG_ORDER = [
  /\b(?:where|when|why|how)\s+(?:went|saw|ate|had|made|came|took|got|said|bought|found|ran|swam|wrote|felt|[a-z]*[b-df-hj-np-tv-z]ed)\s+(?:you|he|she|they|we|i)\b/i,
  /\bwhat\s+(?:went|saw|ate|had|made|took|got|said|bought|found|wrote|[a-z]*[b-df-hj-np-tv-z]ed)\s+(?:he|she|they|we|i)\b/i,
  /\b(?:did|do|does)\s+(?:you|he|she|they|we|i|it)\s+(?:went|saw|ate|came|took|got|made|bought|found|ran|swam|wrote|said|[a-z]*[b-df-hj-np-tv-z]ed)\b/i,
];

/** The first wrong-order phrase in a text, as written. */
export function wrongOrder(text: string): string | undefined {
  for (const re of WRONG_ORDER) {
    const m = text.match(re);
    if (m) return m[0];
  }
  return undefined;
}

/**
 * Whether a slide shows on screen something meant for the tutor: a label
 * like "Answer:", a sentence of its own notes, or one of its expected
 * answers inside the questions it asks.
 */
export function leaksToScreen(s: Slide): boolean {
  const screen = studentText(s);
  // A dialogue's speaker may well be "Teacher": the label test reads the lines without who says them.
  if (TUTOR_LABEL.test(studentText({ ...s, lines: s.lines?.map((l) => ({ who: "", line: l.line })) }))) return true;
  const lower = screen.toLowerCase();
  const sentences = (s.notes ?? "").split(/(?<=[.!?])\s+/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 25);
  if (sentences.some((x) => lower.includes(x))) return true;
  const asked = (s.points ?? []).join(" \n ").toLowerCase();
  return (s.answers ?? []).some((a) => a.trim().length >= 8 && asked.includes(a.trim().toLowerCase()));
}

/** How many words a slide puts in front of the learners. */
function wordCount(s: Slide): number {
  const text = [s.title, s.text, ...(s.points ?? []), ...(s.terms ?? []).flatMap((t) => [t.word, t.meaning]), s.passage, ...(s.lines ?? []).map((l) => l.line), ...(s.table ? [s.table.head.join(" "), ...s.table.rows.map((r) => r.join(" "))] : [])];
  return text.filter(Boolean).join(" ").split(/\s+/).filter(Boolean).length;
}

/**
 * The checks on what the slides hold (F04 PG-08), in plain words, each
 * point once with the slides it is on: the quizzes can be played and marked,
 * the amount on screen suits who it is for, nothing for the tutor shows on
 * the learners' screen, the wording suits their age, and no question is in
 * the wrong order. Word tests say so; they are a prompt to look.
 */
export function checkComponents(slides: Slide[], band: keyof typeof READABLE): LessonCheckItem[] {
  const out: LessonCheckItem[] = [];
  const add = (code: string, severity: LessonCheckItem["severity"], text: string) => out.push({ code, severity, text });
  const readable = READABLE[band];
  const who = THEME_LABEL[band].toLowerCase();

  slides.forEach((s, i) => {
    if (!s.check) return;
    const problems = exerciseProblems(s.check.exercise);
    if (problems.length) {
      add("check-invalid", "problem", `The quiz on slide ${i + 1} cannot be marked as it is: ${problems.slice(0, 3).join("; ")}. Fix it in the slide's quiz.`);
    }
  });

  const long = slides.flatMap((s, i) =>
    wordCount(s) > readable.words ||
    (s.points?.length ?? 0) > readable.points ||
    (s.terms?.length ?? 0) > readable.terms ||
    (s.passage?.length ?? 0) > readable.passage
      ? [i]
      : [],
  );
  if (long.length) add("component-long", "check", `${slideList(long)} a lot to read for ${who}. Split or shorten ${long.length === 1 ? "it" : "them"}?`);

  const leaks = slides.flatMap((s, i) => (leaksToScreen(s) ? [i] : []));
  if (leaks.length) {
    add("answers-on-screen", "problem", `${slideList(leaks)} showing on the learners' screen what looks meant for you only (an answer, a note). Move it to your notes or answers.`);
  }

  if (band === "teen" || band === "adult") {
    const childish = slides.flatMap((s, i) => (CHILDISH.test([s.title, s.text, s.notes, ...(s.points ?? [])].filter(Boolean).join(" \n ")) ? [i] : []));
    if (childish.length) {
      add("age-fit", "check", `${slideList(childish)} worded for young children ("kids", "the child") in a lesson for ${who}. Look at the wording (a simple word check).`);
    }
  } else {
    const grammar = slides.flatMap((s, i) => (GRAMMAR_WORDS.test(studentText(s)) ? [i] : []));
    if (grammar.length) {
      add("age-fit", "check", `${slideList(grammar)} showing grammar words (such as "verb" or "tense") to ${who}. Say the idea in their words instead (a simple word check).`);
    }
  }

  const order: { at: number; phrase: string }[] = [];
  slides.forEach((s, i) => {
    const phrase = wrongOrder([studentText(s), s.notes, ...(s.answers ?? []), ...(s.check ? studentLines(s, true) : [])].filter(Boolean).join(" \n "));
    if (phrase) order.push({ at: i, phrase });
  });
  for (const o of order.slice(0, 3)) {
    add("word-order", "check", `"${o.phrase}" on slide ${o.at + 1} looks like a question in the wrong order (as in "Where did you go?"). Check it (a simple word check).`);
  }
  return out;
}

function slideList(indexes: number[]): string {
  const n = indexes.map((i) => i + 1);
  return n.length === 1 ? `Slide ${n[0]} is` : `Slides ${n.slice(0, 6).join(", ")}${n.length > 6 ? "…" : ""} are`;
}

/** What stops approval, in words; empty when the outline may be approved. */
export function approvalBlocks(items: LessonCheckItem[]): string[] {
  return items.filter((i) => BLOCKING.has(i.code)).map((i) => i.text);
}
