import { after, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { LIMIT, readJson } from "@/lib/http";
import { AnswerIn, FixIn, liveSummary, liveWriteFor, reattribute, recordAnswer, voidResult, type Fixed, type Recorded } from "@/lib/live";
import { actorName, applyMemoryWrite, tutorActor, type Actor } from "@/lib/memoryPolicy";
import { characterCardOpen, planFor, storyCardOpen, studentsOf, updateCard } from "@/lib/plans";
import { getCardRevisions, getPlan, updateStudent } from "@/lib/store";
import { learningCoreOpenTo } from "@/lib/tutorList";
import type { LessonPlan } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * Live answers on a lesson's check slides (F05-T02, T04, T05). The deck the
 * tutor opened posts here (deckLive.ts); only the plan's own tutor, on the
 * release list (planFor), can reach it.
 * - POST: one answer -> { right, attempt, saved }. A resend is the same answer.
 * - PATCH: the tutor strikes an answer out, or gives it to another child.
 * - GET: the card's answers and a summary per check and child, for the tutor.
 */

/** The card and the plan's children, or the 404 every card route answers. */
async function load(id: string, cardId: string) {
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) return null;
  const { students } = await studentsOf(found.plan);
  return { ...found, card, learners: students.map((s) => ({ id: s.id, name: s.name })) };
}

const notFound = () => NextResponse.json({ error: "No such lesson." }, { status: 404 });

export async function POST(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await load(id, cardId);
  if (!found) return notFound();
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = AnswerIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "That answer could not be read.", saved: false }, { status: 400 });
  const input = parsed.data;

  let outcome: Recorded | undefined;
  const now = new Date().toISOString();
  const done = await updateCard(id, cardId, (card) => {
    outcome = recordAnswer(card, input, { learners: found.learners.map((l) => l.id), now });
    if (!outcome.ok || outcome.duplicate) return null;
    // An answer is not an edit of the lesson: the saved pack stays current.
    return { live: outcome.live, updatedAt: card.updatedAt };
  });
  if (!done || !outcome) return notFound();
  if (!outcome.ok) return NextResponse.json({ error: outcome.error, saved: false }, { status: outcome.status });

  const r = outcome.result;
  if (!outcome.duplicate && r.studentId) {
    const actor = tutorActor(found.session);
    after(() => syncEvidence(found.plan, cardId, r.checkId, [r.studentId], actor));
  }
  return NextResponse.json({ right: r.right, attempt: r.attempt, saved: true, ...(outcome.duplicate && { duplicate: true }) });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await load(id, cardId);
  if (!found) return notFound();
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = FixIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the correction's fields." }, { status: 400 });
  const fix = parsed.data;
  const actor = tutorActor(found.session);
  const by = actorName(actor);
  const now = new Date().toISOString();

  let outcome: Fixed | undefined;
  const done = await updateCard(id, cardId, (card) => {
    const live = card.live ?? [];
    outcome =
      fix.action === "void"
        ? voidResult(live, fix.resultId, { by, now, reason: fix.reason })
        : reattribute(live, fix.resultId, fix.studentId, { by, now, newId: randomUUID(), learners: found.learners.map((l) => l.id) });
    if (!outcome.ok || !outcome.changed.length) return null;
    return { live: outcome.live, updatedAt: card.updatedAt };
  });
  if (!done || !outcome) return notFound();
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });

  const checkId = outcome.changed[0]?.checkId;
  const touched = outcome.touched;
  if (checkId && touched.some(Boolean)) after(() => syncEvidence(found.plan, cardId, checkId, touched, actor));
  return NextResponse.json({ ok: true, changed: outcome.changed });
}

export async function GET(_request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await load(id, cardId);
  if (!found) return notFound();
  return NextResponse.json(
    { results: found.card.live ?? [], summary: liveSummary(found.card, found.learners) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// ---------------------------------------------------------------------------
// The learners' evidence
// ---------------------------------------------------------------------------

/**
 * One child at a time, in the order the answers came: each run reads the
 * card fresh, after the change that asked for it, so whichever runs last
 * writes what the card says now. A failure is logged and leaves the answers
 * safe on the card; the next change to the same check writes it again.
 */
const queues = new Map<string, Promise<unknown>>();

async function syncEvidence(plan: LessonPlan, cardId: string, checkId: string, studentIds: (string | undefined)[], actor: Actor) {
  // Live answers reach a child's learning record only for the pilot tutors
  // (LEARNING_TUTORS). Everyone else's answers are still marked and kept on
  // the card, and are written the next time the check changes once the
  // tutor is on the list.
  if (!(await learningCoreOpenTo(plan.tutorId))) return;
  const runs = [...new Set(studentIds.filter((s): s is string => Boolean(s)))].map((studentId) => {
    const key = `live:${studentId}`;
    const run = (queues.get(key) ?? Promise.resolve()).then(async () => {
      const fresh = await getPlan(plan.id);
      const card = fresh?.cards.find((c) => c.id === cardId);
      if (!fresh || !card) return;
      // The quiz as the child answered it, if it has changed since (F06-T05):
      // kept versions and slides taken out, never a proposal nobody taught.
      const kept = await getCardRevisions(fresh.id, cardId);
      const earlier = [...(kept?.revisions ?? []).flatMap((r) => r.slides), ...(card.materials?.held ?? []).filter((h) => h.why === "removed").map((h) => h.slide)].flatMap((s) =>
        s.check ? [s.check] : [],
      );
      const write = liveWriteFor(fresh.id, card, checkId, studentId, earlier);
      if (!write) return;
      await updateStudent(studentId, (student) => applyMemoryWrite(student, write, actor).patch);
    });
    const tail = run.catch((e) => console.error("[live] evidence", e));
    queues.set(key, tail);
    void tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key);
    });
    return tail;
  });
  return Promise.all(runs);
}
