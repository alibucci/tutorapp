import Link from "next/link";
import { notFound } from "next/navigation";
import { CardEditor } from "@/components/plans/CardEditor";
import { ResourcePicker } from "@/components/resources/ResourcePicker";
import { resourcesOpenTo } from "@/lib/tutorList";
import { canDrawSlides } from "@/lib/planImages";
import { checkLesson, programmeOf } from "@/lib/lessonCheck";
import { deckVersion } from "@/lib/deckQuality";
import { themeFor } from "@/lib/deckTheme";
import { characterCardOpen, isBuilding, lessonMinutes, planFor, storyCardOpen, studentsOf } from "@/lib/plans";
import { getLesson } from "@/lib/store";
import { withStorySheets } from "@/lib/storySlides";

export const dynamic = "force-dynamic";

export default async function PlanCardPage({ params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  const stored = found?.plan.cards.find((c) => c.id === cardId);
  // A Bible story's sheets are made from its card and slides, not stored.
  const card = stored && withStorySheets(stored);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) notFound();
  const { students, group } = await studentsOf(found.plan);
  const index = found.plan.cards.findIndex((c) => c.id === cardId);
  // A lesson from this card that was never finished is carried on, not made a
  // second time.
  const last = card.lessonId ? await getLesson(card.lessonId) : null;
  const open = last && !last.endedAt ? last : null;
  const start = students.length
    ? { studentIds: students.map((s) => s.id), ...(open && { openLessonId: open.id, started: Boolean(open.startedAt) }) }
    : undefined;
  // The lesson checks, worked out fresh on every look (lessonCheck.ts). The
  // names are for the tutor's page only: the plan itself holds letters.
  const minutes = lessonMinutes(found.plan, card);
  const names = Object.fromEntries(students.map((s) => [s.id, s.name]));
  // The look the deck is drawn in, as deckFor.ts picks it: the compositions the checks read.
  const theme = themeFor(card, students.map((s) => s.profile?.age).filter((a): a is number => typeof a === "number"));
  const checks = checkLesson(card, { minutes, programme: programmeOf(students.map((s) => s.profile)), names, theme });
  // The slides are measured in the tutor's browser (deckQuality.ts) - an
  // ordinary lesson only: a Bible story or Character Development card is
  // told from checked text and is never shortened.
  const slides = card.materials?.slides ?? [];
  const measure =
    slides.length && !card.story && !card.character
      ? { version: deckVersion(slides), measured: card.rendered?.version }
      : undefined;

  return (
    <div className="stack-lg max-w-5xl">
      <header className="v2-plans-head">
        <div className="min-w-0">
          <p className="t-eyebrow">
            {group?.name ?? students[0]?.name} · lesson {index + 1} of {found.plan.cards.filter((c) => c.status !== "moved").length} ·{" "}
            {minutes} min
          </p>
          <h1 className="t-display mt-1">{card.topic || "Untitled lesson"}</h1>
          {card.goal && <p className="t-small t-muted mt-1">For: {card.goal}</p>}
        </div>
        <Link href={`/plans/${id}`} className="btn btn-quiet">
          Back to the plan
        </Link>
      </header>
      <CardEditor
        planId={id}
        card={card}
        building={isBuilding(card)}
        canDraw={await canDrawSlides(found.plan, card)}
        group={Boolean(group)}
        start={start}
        checks={checks}
        names={names}
        measure={measure}
      />
      {/* Teaching resources (F09): only for the pilot tutors (tutorList.ts resourcesOpenTo), never on a Bible story. A Character Development card may use one as a labelled, metadata-only reference (F09-T06). */}
      {!card.story && (await resourcesOpenTo(found.plan.tutorId)) && (
        <ResourcePicker
          planId={id}
          cardId={card.id}
          attached={card.resources ?? []}
          sources={card.sources}
          gaps={card.sourceGaps}
          activities={(card.blueprint?.activities ?? []).map((a) => ({ id: a.id, title: a.title }))}
          building={isBuilding(card)}
        />
      )}
    </div>
  );
}
