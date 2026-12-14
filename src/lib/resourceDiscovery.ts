import { isOpenPlan } from "./plans";
import { LEVELS } from "./profile";
import { scoreChunks, terms, placeOf } from "./resourceGrounding";
import { agencySharedPool, libraryOf } from "./resources";
import { getStudent, listGroups, listPlans, readResourceText } from "./store";
import type { CardResource, EnglishLevel, LessonPlan, PlanCard, Resource, ResourceChunk, ResourceScope } from "./types";

/**
 * Finding teaching materials (FF-008): the tutor's own resources, resources
 * their agency shares with them, and lessons they already have, ranked
 * against what they are looking for. Nothing here calls a model, and no
 * resource text leaves the server: the ranking is word matching over the
 * text read on upload (BM25, the same as a lesson build's grounding) and
 * over each record's own details. Every reason given is what actually
 * matched - a book or video held as details only is said to be matched on
 * its details, never "read".
 */

export const DISCOVER_MAX = 6;
const QUERY_MAX = 300;

export type DiscoverQuery = {
  /** What the tutor typed: "animals on the farm", "past simple questions". */
  text: string;
  level?: EnglishLevel;
  age?: number;
  /** A learner's own resources (and their groups') count; other learners' never. */
  scope?: { studentId: string; groupIds: string[] };
};

export type ResourceHit = {
  id: string;
  title: string;
  edition?: string;
  kind: string;
  sourceKind: "file" | "book" | "video";
  format?: string;
  revision: number;
  /** Whose it is, in the tutor's terms. */
  access: "own" | "shared";
  /** What matched, in plain words. */
  why: string;
  /** Where in the text, when the text matched: "p. 4", "Unit 3: Animals". */
  place?: string;
  /** Read for text on upload; false for a picture, a scan, a book or a video. */
  read: boolean;
  score: number;
};

export type LessonHit = {
  planId: string;
  cardId: string;
  topic: string;
  level?: string;
  slides: number;
  mark?: "worked" | "not";
  why: string;
  score: number;
};

export type Discovery = { query: string[]; resources: ResourceHit[]; lessons: LessonHit[] };

/** The words searched for: common words left out, at most 24. */
export function discoverTerms(text: string): string[] {
  return [...new Set(terms(text.slice(0, QUERY_MAX)))].slice(0, 24);
}

/** Each searched word as the tutor typed it ("animal" was "animals"), for the reasons. */
export function typedWords(text: string): Map<string, string> {
  const shown = new Map<string, string>();
  for (const word of text.slice(0, QUERY_MAX).match(/[\p{L}\p{N}]+/gu) ?? []) {
    const [stem] = terms(word);
    if (stem && !shown.has(stem)) shown.set(stem, word.toLowerCase());
  }
  return shown;
}

function matched(fieldText: string | undefined, query: Set<string>): string[] {
  if (!fieldText) return [];
  return [...new Set(terms(fieldText).filter((t) => query.has(t)))];
}

/** Details a resource is found by, besides its text. */
function detailText(r: Resource): string {
  return [
    r.title,
    r.edition,
    r.unit,
    r.source,
    r.kind,
    r.book?.author,
    r.book?.range,
    r.video?.platform,
    r.video?.range,
    r.resourceNotes,
  ]
    .filter(Boolean)
    .join(" ");
}

function scopeFits(scope: ResourceScope, want: DiscoverQuery["scope"]): boolean {
  if (scope.kind === "tutor" || !want) return true;
  return scope.kind === "student" ? scope.id === want.studentId : want.groupIds.includes(scope.id);
}

/** Newest revision of each book, archived and deleted ones left out. */
export function newestOfEach(rows: Resource[]): Resource[] {
  const best = new Map<string, Resource>();
  for (const r of rows) {
    if (r.deletedAt || r.archivedAt) continue;
    const had = best.get(r.family);
    if (!had || r.revision > had.revision) best.set(r.family, r);
  }
  return [...best.values()];
}

function lister(shown?: Map<string, string>) {
  return (stems: string[]): string => {
    const words = stems.map((t) => shown?.get(t) ?? t);
    return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
  };
}

/**
 * Rank resources against the query. `texts` is each resource's chunks (empty
 * when nothing was read). Pure, so the test can hold it to its reasons.
 */
export function rankResources(
  rows: { resource: Resource; access: "own" | "shared"; chunks: ResourceChunk[] }[],
  words: string[],
  shown?: Map<string, string>,
): ResourceHit[] {
  if (!words.length) return [];
  const list = lister(shown);
  const query = new Set(words);
  const weights = new Map(words.map((w) => [w, 1]));
  const best = new Map<number, { chunk: ResourceChunk; score: number }>();
  for (const s of scoreChunks(
    rows.map((r) => r.chunks),
    weights,
  )) {
    if (s.score > 0 && s.score > (best.get(s.doc)?.score ?? 0)) best.set(s.doc, { chunk: s.chunk, score: s.score });
  }
  const hits: ResourceHit[] = [];
  rows.forEach(({ resource: r, access, chunks }, i) => {
    const inDetails = matched(detailText(r), query);
    const inText = best.get(i);
    const textWords = inText ? matched(inText.chunk.text, query) : [];
    if (!inDetails.length && !textWords.length) return;
    const sourceKind = r.sourceKind ?? "file";
    const read = sourceKind === "file" && r.text !== "none" && chunks.length > 0;
    const parts: string[] = [];
    if (inDetails.length) parts.push(`${sourceKind === "file" ? "Its title or details" : "Its details"} mention ${list(inDetails)}`);
    if (textWords.length) parts.push(`the text${inDetails.length ? " also" : ""} has ${list(textWords)}`);
    if (!read) parts.push(sourceKind === "file" ? "its text could not be read, so only the details were searched" : "held as details only, not read");
    const why = parts.join("; ");
    hits.push({
      id: r.id,
      title: r.title,
      ...(r.edition && { edition: r.edition }),
      kind: r.kind,
      sourceKind,
      ...(sourceKind === "file" && r.format && { format: r.format }),
      revision: r.revision,
      access,
      why: why.charAt(0).toUpperCase() + why.slice(1) + ".",
      // A page or a heading says where; "part 3" of a plain text file would not.
      ...(inText && (inText.chunk.page !== undefined || inText.chunk.section) && { place: placeOf(inText.chunk) }),
      read,
      // Details are short and chosen by the tutor: a match there weighs more.
      score: inDetails.length * 3 + (inText?.score ?? 0),
    });
  });
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, DISCOVER_MAX);
}

/** Rank the tutor's written lessons; a lesson for another level counts less, never hidden. */
export function rankLessons(
  cards: { plan: Pick<LessonPlan, "id">; card: PlanCard }[],
  words: string[],
  level?: EnglishLevel,
  shown?: Map<string, string>,
): LessonHit[] {
  if (!words.length) return [];
  const list = lister(shown);
  const query = new Set(words);
  const hits: LessonHit[] = [];
  for (const { plan, card } of cards) {
    if (card.story || !card.materials?.slides.length) continue;
    const topic = matched(card.topic, query);
    const vocab = matched(card.words.join(" "), query);
    const goal = matched(card.goal, query);
    const all = new Set([...topic, ...vocab, ...goal]);
    if (!all.size) continue;
    const parts: string[] = [];
    if (topic.length) parts.push(`the topic is ${card.topic}`);
    if (vocab.length) parts.push(`it teaches ${list(vocab)}`);
    if (goal.length && !topic.length) parts.push(`its goal mentions ${list(goal)}`);
    const lvl = card.audience?.level as EnglishLevel | undefined;
    const levelLabel = (id?: string) => LEVELS.find((l) => l.id === id)?.label;
    if (level && lvl && lvl !== level) parts.push(`written for ${levelLabel(lvl) ?? lvl}`);
    if (card.mark === "worked") parts.push("you marked it as having worked");
    if (card.mark === "not") parts.push("you marked it as not suiting");
    const why = parts.join("; ");
    hits.push({
      planId: plan.id,
      cardId: card.id,
      topic: card.topic,
      ...(lvl && { level: levelLabel(lvl) ?? lvl }),
      slides: card.materials.slides.length,
      ...(card.mark && { mark: card.mark }),
      why: why.charAt(0).toUpperCase() + why.slice(1) + ".",
      score:
        topic.length * 3 +
        vocab.length * 2 +
        goal.length +
        (level && lvl === level ? 2 : 0) -
        (level && lvl && lvl !== level ? 2 : 0) +
        (card.mark === "worked" ? 1 : card.mark === "not" ? -2 : 0),
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.topic.localeCompare(b.topic)).slice(0, DISCOVER_MAX);
}

/** The whole search for one tutor: only what they may open, nothing more. */
export async function discoverMaterials(tutorId: string, q: DiscoverQuery): Promise<Discovery> {
  const words = discoverTerms(q.text);
  if (!words.length) return { query: [], resources: [], lessons: [] };
  const [own, shared, plans] = await Promise.all([libraryOf(tutorId), agencySharedPool(tutorId), listPlans(tutorId)]);
  const candidates = [
    ...newestOfEach(own)
      .filter((r) => r.tutorId === tutorId && scopeFits(r.scope, q.scope))
      .map((r) => ({ resource: r, access: "own" as const })),
    ...newestOfEach(shared?.rows ?? []).map((r) => ({ resource: r, access: "shared" as const })),
  ];
  const rows = await Promise.all(
    candidates.map(async (c) => ({
      ...c,
      chunks: (c.resource.sourceKind ?? "file") === "file" ? ((await readResourceText(c.resource.id))?.chunks ?? []) : [],
    })),
  );
  const cards = plans.filter((p) => p.tutorId === tutorId).flatMap((plan) => plan.cards.map((card) => ({ plan, card })));
  const shown = typedWords(q.text);
  return {
    query: words.map((w) => shown.get(w) ?? w),
    resources: rankResources(rows, words, shown),
    lessons: rankLessons(cards, words, q.level, shown),
  };
}

/** The lesson a found resource or lesson can go into: a learner's next planned one. */
export type NextLessonTarget = { planId: string; cardId: string; topic: string; resources: CardResource[] };

/** The first planned, editable lesson of the learner's own open plan. */
export function nextLessonOf(plans: LessonPlan[], studentId: string): NextLessonTarget | undefined {
  for (const plan of plans) {
    if (plan.studentId !== studentId || !isOpenPlan(plan)) continue;
    const card = plan.cards.find((c) => c.status === "planned" && !c.story && !c.character);
    if (card) return { planId: plan.id, cardId: card.id, topic: card.topic, resources: card.resources ?? [] };
  }
  return undefined;
}

/**
 * What a search for one of the tutor's learners may use: their level and age
 * as the tutor set them, which resources are theirs (and their groups'), and
 * their next lesson. Null for anyone not this tutor's - "not found", never
 * "not yours".
 */
export async function learnerContext(
  tutorId: string,
  studentId: string,
): Promise<{ level?: EnglishLevel; age?: number; scope: { studentId: string; groupIds: string[] }; next?: NextLessonTarget } | null> {
  const student = await getStudent(studentId);
  if (!student || student.tutorId !== tutorId) return null;
  const [groups, plans] = await Promise.all([listGroups(tutorId), listPlans(tutorId)]);
  const next = nextLessonOf(plans, studentId);
  return {
    ...(student.profile?.level && { level: student.profile.level }),
    ...(student.profile?.age && { age: student.profile.age }),
    scope: { studentId, groupIds: groups.filter((g) => g.studentIds.includes(studentId)).map((g) => g.id) },
    ...(next && { next }),
  };
}
