import Link from "next/link";
import { HelpLink } from "@/components/HelpLink";
import { FaceIcon } from "@/components/ui";
import { faceOf } from "@/lib/avatarLook";
import { notFound } from "next/navigation";
import { PlanBoard } from "@/components/plans/PlanBoard";
import { PlanMenu } from "@/components/plans/PlanMenu";
import { PlanStateNote } from "@/components/plans/PlanStateNote";
import { lessonsPerWeek } from "@/lib/planHorizon";
import { isBuilding, isDrafting, isSuggesting, lifecycleActions, planFor, studentsOf, taughtLessonsOf } from "@/lib/plans";
import { PROGRAMME } from "@/lib/christianity";
import { nextLiveStory, storyOpen } from "@/lib/storySlides";
import { characterOpenTo } from "@/lib/character";
import { objectiveProgress } from "@/lib/objectiveProgress";
import { planEngineOpenTo, resourcesOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";
import { SourceSteps } from "@/components/resources/SourceSteps";
import { offeredFor } from "@/lib/resources";
import { basisOf, kindOf, stepViewsFor } from "@/lib/sourceSteps";
import { CHARACTER_CATEGORIES } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found = await planFor(id);
  if (!found) notFound();
  const { plan } = found;
  const { students, group } = await studentsOf(plan);
  const name = group?.name ?? students[0]?.name ?? "Plan";
  const goal = plan.goals?.find((g) => !g.retiredAt)?.text;
  // The Bible story track: only while the programme is open to this tutor and
  // switched on for every child here. Otherwise its cards are not shown.
  const open = await storyOpen(plan.tutorId, students);
  const shown = open ? plan : { ...plan, cards: plan.cards.filter((c) => !c.story) };
  const next = open ? nextLiveStory(students) : undefined;
  // Character Development (F09-T06): a pilot track, tutor-picked by category - no per-child switch to check.
  const characterOpen = await characterOpenTo(plan.tutorId);
  // Goals, milestones and objectives (F08-T02): a pilot, for tutors on PLAN_ENGINE_TUTORS.
  const engineOpen = await planEngineOpenTo(plan.tutorId);
  // Each objective's progress (F08-T03): read from the checks the lessons already recorded, never a new call.
  const progress = engineOpen ? objectiveProgress(shown, await taughtLessonsOf(shown)) : undefined;
  // Book and video steps (D33, F09-T06): with teaching resources, for the same pilot tutors.
  const stepsOpen = await resourcesOpenTo(plan.tutorId);
  // F08 lifecycle: a paused plan takes lessons by hand only; a completed one takes none.
  const closed = plan.lifecycle === "completed" || plan.lifecycle === "superseded";
  const state = plan.archivedAt ? undefined : plan.lifecycle === "completed" || plan.lifecycle === "superseded" || plan.lifecycle === "paused" ? plan.lifecycle : undefined;

  return (
    <div className="stack-lg">
      <header className="v2-plan-head">
        <FaceIcon
          face={group || !students[0] ? { name } : faceOf("student", students[0], await studentPhotosOpenTo(plan.tutorId))}
          className="v2-who-avatar v2-lesson-avatar"
        />
        <div className="min-w-0 flex-1">
          <h1 className="t-display truncate">{name}</h1>
          <p className="t-small t-muted mt-1">
            {[group ? `Group · ${students.map((s) => s.name).join(", ")}` : "One child", goal && `goal: ${goal}`]
              .filter(Boolean)
              .join(" · ")}
            {plan.archivedAt ? " · archived" : plan.lifecycle === "paused" ? " · paused" : plan.lifecycle === "completed" ? " · completed" : ""}
          </p>
        </div>
        <HelpLink topicId="T2" />
        <Link href="/plans" className="btn btn-ghost btn-sm">
          All plans
        </Link>
        <PlanMenu planId={plan.id} archived={Boolean(plan.archivedAt)} restorable={!closed} actions={lifecycleActions(plan)} />
      </header>
      {state && <PlanStateNote planId={plan.id} state={state} />}
      <PlanBoard
        plan={shown}
        stories={
          open
            ? {
                next: next ? { id: next.id, title: next.title } : null,
                all: PROGRAMME.filter((c) => c.approved).map((c) => ({ id: c.id, title: c.title })),
                on: students.map((s) => s.name),
              }
            : undefined
        }
        characters={characterOpen ? { categories: CHARACTER_CATEGORIES } : undefined}
        building={plan.cards.filter(isBuilding).map((c) => c.id)}
        suggesting={isSuggesting(plan)}
        engine={engineOpen ? { drafting: isDrafting(plan) } : undefined}
        objectiveProgress={progress}
        pace={lessonsPerWeek(group ? group.lessonTimes : students[0]?.lessonTimes)}
        adding={closed ? "none" : plan.lifecycle === "paused" ? "manual" : "all"}
      />
      {/* Source steps become mandatory plan structure, so an agency-shared resource is not offered here:
          it stays a supplement on a card instead (F17-T04). */}
      {stepsOpen && (
        <SourceSteps
          planId={plan.id}
          initial={await stepViewsFor(plan)}
          offered={(await offeredFor(plan)).filter((r) => r.tutorId === plan.tutorId).map((r) => ({ id: r.id, title: r.title, kind: kindOf(r), basis: basisOf(r) }))}
          lessons={shown.cards.map((c) => ({ id: c.id, title: c.topic || "Untitled lesson" }))}
        />
      )}
    </div>
  );
}
