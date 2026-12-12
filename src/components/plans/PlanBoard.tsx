"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";
import { packFresh, STATUS_LABEL, TOPIC_MAX } from "@/lib/planShared";
import type { ObjectiveProgress } from "@/lib/objectiveProgress";
import type { CharacterCategory, LessonPlan, PlanCard } from "@/lib/types";
import { BriefFields, briefOf, emptyBrief, type BriefDraft } from "./BriefFields";
import { PlanStructure } from "./PlanStructure";

const MONTH_DEFAULT = 8;

/** While something is being written in the background, look again now and then. */
export function useRefreshWhile(active: boolean, ms = 3000) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => router.refresh(), ms);
    return () => window.clearInterval(t);
  }, [active, ms, router]);
}

export function PlanBoard({
  plan,
  building,
  suggesting,
  stories,
  characters,
  engine,
  objectiveProgress,
}: {
  plan: LessonPlan;
  building: string[];
  suggesting: boolean;
  /** Each objective's derived status (F08-T03), read by the page from the stored checks. */
  objectiveProgress?: ObjectiveProgress[];
  /** Goals, milestones and objectives (F08-T02), where the plan engine is open to this tutor. */
  engine?: { drafting: boolean };
  /** The Bible story track, where it is open for these children. */
  stories?: Stories;
  /** Character Development (F09-T06), where the pilot track is open for this tutor. */
  characters?: { categories: readonly CharacterCategory[] };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(plan.suggestError ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [brief, setBrief] = useState<BriefDraft>(emptyBrief);
  const [planFirst, setPlanFirst] = useState(false);
  const [count, setCount] = useState(String(MONTH_DEFAULT));
  const [order, setOrder] = useState(plan.cards.map((c) => c.id));
  const [deleting, setDeleting] = useState<PlanCard | null>(null);
  useRefreshWhile(suggesting || building.length > 0 || Boolean(engine?.drafting));
  // The words of each objective, for the cards planned from them.
  const objectiveText = new Map(engine ? (plan.objectives ?? []).map((o) => [o.id, o.text]) : []);
  const structured = Boolean(engine && plan.objectives?.some((o) => !o.retiredAt));

  // The server's order wins whenever it changes underneath (a card added).
  const serverOrder = plan.cards.map((c) => c.id).join(",");
  const [seen, setSeen] = useState(serverOrder);
  if (seen !== serverOrder) {
    setSeen(serverOrder);
    setOrder(plan.cards.map((c) => c.id));
  }
  const cards = order.map((id) => plan.cards.find((c) => c.id === id)).filter((c): c is PlanCard => Boolean(c));
  const today = cards.find((c) => c.status === "planned")?.id;

  async function call(label: string, url: string, init: RequestInit & { json?: unknown }) {
    setBusy(label);
    setError(null);
    const result = await api(url, init);
    setBusy(null);
    if (!result.ok) setError(result.error);
    router.refresh();
    return result;
  }

  async function saveOrder(next: string[]) {
    setOrder(next);
    await call("order", `/api/plans/${plan.id}`, { method: "PATCH", json: { order: next } });
  }

  const taughtCards = cards.filter((c) => c.status === "done");
  const ahead = cards.filter((c) => c.status !== "done");
  const nextCard = cards.find((c) => c.id === today);

  /** Lessons already taught keep their place: only the ones ahead move (UI/UX V2, plan detail 10). */
  function moveAhead(nextAhead: string[]) {
    void saveOrder([...taughtCards.map((c) => c.id), ...nextAhead]);
  }

  const row = (card: PlanCard, handle: React.HTMLAttributes<HTMLElement>, i: number, list: PlanCard[]) => (
    <CardRow
      planId={plan.id}
      card={card}
      index={cards.indexOf(card)}
      isToday={card.id === today}
      isBuilding={building.includes(card.id)}
      objectives={(card.objectiveIds ?? []).flatMap((id) => objectiveText.get(id) ?? [])}
      handle={handle}
      first={i === 0}
      last={i === list.length - 1}
      onUp={() => moveAhead(swap(list.map((c) => c.id), i, i - 1))}
      onDown={() => moveAhead(swap(list.map((c) => c.id), i, i + 1))}
      onStatus={(status) =>
        void call("status", `/api/plans/${plan.id}/cards/${card.id}`, { method: "PATCH", json: { status } })
      }
      onDuplicate={() => void call("dup", `/api/plans/${plan.id}/cards`, { method: "POST", json: { duplicate: card.id } })}
      onDelete={() => setDeleting(card)}
    />
  );

  return (
    <div className="v2-plan-layout">
      <div className="stack-lg min-w-0">
        {nextCard && (
          <NextLesson
            planId={plan.id}
            card={nextCard}
            number={cards.indexOf(nextCard) + 1}
            minutes={plan.durationMinutes}
            building={building.includes(nextCard.id)}
          />
        )}

        {suggesting && <p className="note note-accent">Planning the lessons - this takes a minute or so.</p>}
        {error && <p className="note note-warn">{error}</p>}

        <section className="stack-sm" aria-labelledby="plan-lessons">
          <div className="flex items-center justify-between gap-3">
            <h2 id="plan-lessons" className="t-title">
              Lessons
            </h2>
            <button
              className="btn btn-ghost btn-sm"
              disabled={busy !== null}
              onClick={() => void call("blank", `/api/plans/${plan.id}/cards`, { method: "POST", json: { mode: "blank" } })}
            >
              Add an empty one
            </button>
          </div>
          {cards.length === 0 ? (
            <p className="note note-quiet">No lessons yet. Name a topic, or ask for several at once.</p>
          ) : (
            <>
              {taughtCards.length > 0 && (
                <details className="v2-more">
                  <summary>
                    {taughtCards.length} {taughtCards.length === 1 ? "lesson" : "lessons"} taught
                  </summary>
                  <ol className="stack-sm mt-3">
                    {taughtCards.map((card, i) => (
                      <li key={card.id}>{row(card, {}, i, taughtCards)}</li>
                    ))}
                  </ol>
                </details>
              )}
              {ahead.length > 0 ? (
                <DragList cards={ahead} onMove={moveAhead} render={(card, i, handle) => row(card, handle, i, ahead)} />
              ) : (
                <p className="note note-quiet">Every lesson here is taught. Add the next one.</p>
              )}
            </>
          )}
        </section>

        {engine && <PlanStructure plan={plan} drafting={engine.drafting} objectiveProgress={objectiveProgress} />}
      </div>

      <aside className="stack-lg min-w-0">
      <section className="card card-pad stack" aria-labelledby="add-lesson">
        <h2 id="add-lesson" className="t-subtitle font-semibold">Add a lesson</h2>
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            // Quick (a topic, or none) and customized (with this lesson's own
            // settings) are the same build; "plan first" stops at the outline.
            const custom = briefOf(brief);
            void call("topic", `/api/plans/${plan.id}/cards`, {
              method: "POST",
              json: { mode: "topic", topic, ...(custom && { brief: custom }), ...(planFirst && { outline: true }) },
            }).then((r) => {
              if (!r.ok) return;
              setTopic("");
              setBrief(emptyBrief);
            });
          }}
        >
          <span className="label">I&rsquo;ll name a topic</span>
          <input
            className="field"
            value={topic}
            maxLength={TOPIC_MAX}
            placeholder="Animals - or leave it empty"
            onChange={(e) => setTopic(e.target.value)}
          />
          <details>
            <summary className="cursor-pointer t-small font-medium">Set it up yourself (optional)</summary>
            <div className="mt-2">
              <BriefFields value={brief} onChange={setBrief} planMinutes={plan.durationMinutes} />
            </div>
          </details>
          <label className="flex items-start gap-2 t-small">
            <input type="checkbox" className="mt-1" checked={planFirst} onChange={(e) => setPlanFirst(e.target.checked)} />
            <span>Show me the plan first, before the slides</span>
          </label>
          <button className="btn btn-primary" disabled={busy !== null}>
            {busy === "topic" ? "Starting…" : planFirst ? "Plan the lesson" : topic.trim() ? "Make the lesson" : "Think of one"}
          </button>
          <span className="hint">Words, slides and notes for one lesson, in a minute or two.</span>
        </form>
        <form
          className="stack-sm border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void call("month", `/api/plans/${plan.id}/cards`, { method: "POST", json: { mode: "month", count: Number(count) } });
          }}
        >
          <span className="label">Several lessons at once</span>
          <label className="flex items-center gap-2 t-small">
            <input
              className="field v2-count"
              type="number"
              min={1}
              max={12}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
            lessons - a month is about {MONTH_DEFAULT}
          </label>
          <button className="btn btn-quiet" disabled={busy !== null || suggesting}>
            {suggesting ? "Planning…" : "Suggest lessons"}
          </button>
          <span className="hint">
            {structured
              ? "From the plan's next objectives, in order. Slides are made when you open a lesson."
              : "Topics in order, none they have had before. Slides are made when you open a lesson."}
          </span>
        </form>
      </section>

      {stories && <StoryTrack stories={stories} busy={busy !== null} onAdd={(storyId) =>
        void call("story", `/api/plans/${plan.id}/cards`, { method: "POST", json: { mode: "story", storyId } })
      } />}

      {characters && (
        <CharacterTrack
          categories={characters.categories}
          busy={busy !== null}
          onAdd={(category) =>
            void call("character", `/api/plans/${plan.id}/cards`, { method: "POST", json: { mode: "character", category } })
          }
        />
      )}

      <section className="card card-pad stack" aria-labelledby="plan-settings">
        <h2 id="plan-settings" className="t-subtitle font-semibold">Plan settings</h2>
        <div className="stack-sm">
          <label className="block">
            <span className="label">Lesson length</span>
            <select
              className="field"
              value={plan.durationMinutes}
              onChange={(e) =>
                void call("length", `/api/plans/${plan.id}`, { method: "PATCH", json: { durationMinutes: Number(e.target.value) } })
              }
            >
              {[30, 45, 60].map((m) => (
                <option key={m} value={m}>{m} minutes</option>
              ))}
            </select>
          </label>
          <p className="hint">
            What the parents require is set on each child&rsquo;s page, under
            Learning programme. Every lesson on this plan follows it.
          </p>
        </div>
        {/* Plans made before the profile kept it: still read, never edited
            here again, so there is one place for it. */}
        {plan.parentWishes && (
          <div className="note note-quiet stack-sm">
            <p>
              Older note on this plan: &ldquo;{plan.parentWishes}&rdquo;. It is used only while no
              child here has parent requirements on their page. Copy it there, then remove it.
            </p>
            <button
              className="btn btn-quiet btn-sm"
              disabled={busy !== null}
              onClick={() =>
                void call("wishes", `/api/plans/${plan.id}`, { method: "PATCH", json: { parentWishes: "" } })
              }
            >
              {busy === "wishes" ? "Removing…" : "Remove this note"}
            </button>
          </div>
        )}
      </section>

      </aside>

      <ConfirmDialog
        open={deleting !== null}
        title={`Remove "${deleting?.topic || "this lesson"}"?`}
        body="Its slides and pictures go with it. A lesson already taught from it stays as it is."
        confirmLabel="Remove"
        cancelLabel="Keep"
        onConfirm={() => {
          const card = deleting;
          setDeleting(null);
          if (card) void call("delete", `/api/plans/${plan.id}/cards/${card.id}`, { method: "DELETE" });
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

/**
 * The next lesson, first (UI/UX V2, plan detail 3): its words and whether it
 * is ready. The lesson starts from its own page, where the slides and the
 * recording are set up together - this only opens it.
 */
function NextLesson({
  planId,
  card,
  number,
  minutes,
  building,
}: {
  planId: string;
  card: PlanCard;
  number: number;
  minutes: number;
  building: boolean;
}) {
  const ready = Boolean(card.materials) && !building;
  const state = building
    ? "Being written now"
    : card.buildError
      ? "Not written - open it to try again"
      : card.materials
        ? `${card.materials.slides.length} slides ready`
        : "Slides are made when you open it";
  return (
    <section className="card card-pad v2-next-lesson" aria-labelledby="next-lesson">
      <div className="min-w-0">
        <p className="t-eyebrow">Next lesson · {number}</p>
        <h2 id="next-lesson" className="t-title mt-1">
          {card.topic || "Untitled lesson"}
        </h2>
        <p className="t-small t-muted mt-1">
          {[`${minutes} min`, state, card.words.length ? card.words.join(" · ") : ""].filter(Boolean).join(" · ")}
        </p>
      </div>
      <Link href={`/plans/${planId}/${card.id}`} className={`btn ${ready ? "btn-primary" : "btn-quiet"}`}>
        {ready ? "Open and teach" : "Open and prepare"}
      </Link>
    </section>
  );
}

function swap(ids: string[], a: number, b: number): string[] {
  if (b < 0 || b >= ids.length) return ids;
  const next = [...ids];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/**
 * Cards dragged by their handle, with a finger or a mouse: pointer events,
 * so a tablet works the same as a laptop. Up and down buttons do the same
 * for anyone who would rather not drag.
 */
function DragList({
  cards,
  onMove,
  render,
}: {
  cards: PlanCard[];
  onMove: (ids: string[]) => void;
  render: (card: PlanCard, index: number, handle: React.HTMLAttributes<HTMLElement>) => React.ReactNode;
}) {
  const [drag, setDrag] = useState<{ id: string; startY: number; dy: number; to: number } | null>(null);

  /** Where a card let go at this height would land, from the list it is in. */
  function targetIndex(from: Element, clientY: number): number {
    const items = Array.from(from.closest("ol")?.children ?? []) as HTMLElement[];
    let to = items.length - 1;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    return to;
  }

  const ids = cards.map((c) => c.id);
  const from = drag ? ids.indexOf(drag.id) : -1;

  return (
    <ol className="stack-sm">
      {cards.map((card, index) => {
        const dragging = drag?.id === card.id;
        // Where the card being dragged would land opens a gap.
        const shift =
          drag && !dragging
            ? from < drag.to && index > from && index <= drag.to
              ? -1
              : from > drag.to && index < from && index >= drag.to
                ? 1
                : 0
            : 0;
        const handle: React.HTMLAttributes<HTMLElement> = {
          style: { touchAction: "none", cursor: dragging ? "grabbing" : "grab" },
          onPointerDown: (e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setDrag({ id: card.id, startY: e.clientY, dy: 0, to: index });
          },
          onPointerMove: (e) => {
            if (!drag || drag.id !== card.id) return;
            setDrag({ ...drag, dy: e.clientY - drag.startY, to: targetIndex(e.currentTarget, e.clientY) });
          },
          onPointerUp: () => {
            if (!drag) return;
            const next = [...ids];
            next.splice(from, 1);
            next.splice(drag.to, 0, drag.id);
            setDrag(null);
            if (next.join() !== ids.join()) onMove(next);
          },
          onPointerCancel: () => setDrag(null),
        };
        return (
          <li
            key={card.id}
            style={{
              transform: dragging ? `translateY(${drag!.dy}px)` : shift ? `translateY(${shift * 100}%)` : undefined,
              transition: dragging ? "none" : "transform 150ms ease-out",
              position: "relative",
              zIndex: dragging ? 2 : undefined,
            }}
          >
            {render(card, index, handle)}
          </li>
        );
      })}
    </ol>
  );
}

function CardRow({
  planId,
  card,
  index,
  isToday,
  isBuilding,
  handle,
  first,
  last,
  onUp,
  onDown,
  onStatus,
  onDuplicate,
  onDelete,
  objectives,
}: {
  planId: string;
  card: PlanCard;
  /** What the lesson is for, from the plan's objectives (F08-T02). */
  objectives: string[];
  index: number;
  isToday: boolean;
  isBuilding: boolean;
  handle: React.HTMLAttributes<HTMLElement>;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onStatus: (s: PlanCard["status"]) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const done = card.status === "done";
  return (
    <div className={`card flex items-stretch ${done ? "opacity-70" : ""} ${isToday ? "card-accent" : ""}`}>
      {done ? (
        <span className="grid w-10 shrink-0 place-items-center" aria-hidden>
          <span className="v2-tick">✓</span>
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Drag "${card.topic}" to a new place`}
          className="grid w-10 shrink-0 place-items-center t-muted select-none"
          {...handle}
        >
          ⋮⋮
        </button>
      )}
      <Link href={`/plans/${planId}/${card.id}`} className="min-w-0 flex-1 py-3 pr-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="t-small t-muted">{index + 1}.</span>
          <span className="font-semibold">{card.topic || "Untitled"}</span>
          {isToday && <span className="tag tag-info">Next</span>}
          {card.story && <span className="tag tag-quiet">Bible story</span>}
          {card.character && <span className="tag tag-quiet">Character: {CATEGORY_LABEL[card.character.category]}</span>}
          {card.status !== "planned" && (
            <span className={`tag ${done ? "tag-done" : "tag-quiet"}`}>{STATUS_LABEL[card.status]}</span>
          )}
          {isBuilding && <span className="tag tag-warn">Writing…</span>}
          {card.buildError && !isBuilding && <span className="tag tag-warn">Not written</span>}
          {card.materials && !isBuilding && (
            <span className="tag tag-quiet">
              {card.materials.slides.length} slides{packFresh(card) ? " · saved offline" : ""}
            </span>
          )}
        </span>
        {card.words.length > 0 && <span className="block t-small t-muted mt-0.5">{card.words.join(" · ")}</span>}
        {objectives.length > 0 && <span className="block t-small mt-0.5">For: {objectives.join("; ")}</span>}
        {card.carried?.length ? (
          <span className="block t-small mt-0.5">Carried over: {card.carried.join("; ")}</span>
        ) : null}
      </Link>
      <div className="relative flex shrink-0 items-center gap-1 pr-2">
        {!done && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Move up" disabled={first} onClick={onUp}>
              ↑
            </button>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Move down" disabled={last} onClick={onDown}>
              ↓
            </button>
          </>
        )}
        <button type="button" className="btn btn-ghost btn-sm" aria-label="More" onClick={() => setMenu((m) => !m)}>
          ⋯
        </button>
        {menu && (
          <div
            className="card absolute right-2 top-full z-10 mt-1 flex w-44 flex-col p-1"
            onClick={() => setMenu(false)}
          >
            {card.status !== "done" && <button className="btn btn-ghost btn-sm justify-start" onClick={() => onStatus("done")}>Mark done</button>}
            {card.status !== "moved" && <button className="btn btn-ghost btn-sm justify-start" onClick={() => onStatus("moved")}>Mark moved</button>}
            {card.status !== "planned" && <button className="btn btn-ghost btn-sm justify-start" onClick={() => onStatus("planned")}>Back to planned</button>}
            <button className="btn btn-ghost btn-sm justify-start" onClick={onDuplicate}>Duplicate</button>
            <button className="btn btn-ghost btn-sm justify-start" onClick={onDelete}>Remove</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The Christianity track, kept apart from the ordinary lessons: the model never
 * adds a story, the tutor does. The next one follows the programme, the same
 * place the homework uses.
 */
type Stories = {
  next: { id: string; title: string } | null;
  all: { id: string; title: string }[];
  /** The children it is switched on for: every child here, or it is not shown. */
  on: string[];
};

/** How each Character Development category reads on a tag or a picker (F09-T06). */
const CATEGORY_LABEL: Record<CharacterCategory, string> = {
  empathy: "Empathy & kindness",
  honesty: "Honesty & integrity",
  responsibility: "Responsibility & independence",
  resilience: "Resilience & perseverance",
  emotional_awareness: "Emotional awareness",
  communication: "Communication & respect",
  gratitude: "Gratitude & generosity",
  decision_making: "Decision-making",
};

/**
 * Character Development, kept apart from the ordinary lessons the same way
 * the Bible story track is: the tutor picks the category, the model never
 * adds one on its own. No per-child switch - it is secular by default, open
 * the same way any other pilot feature is (tutorList.ts).
 */
function CharacterTrack({
  categories,
  busy,
  onAdd,
}: {
  categories: readonly CharacterCategory[];
  busy: boolean;
  onAdd: (category: CharacterCategory) => void;
}) {
  const [category, setCategory] = useState<CharacterCategory | "">("");
  return (
    <section className="card card-pad stack-sm">
      <h2 className="font-semibold">Character development</h2>
      <p className="t-small t-muted">
        An original, secular scenario at the learner&rsquo;s age and level, with its own vocabulary, role-play and
        open discussion - never graded, never used to judge the learner.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="field w-auto"
          value={category}
          onChange={(e) => setCategory(e.target.value as CharacterCategory)}
          aria-label="Character development category"
        >
          <option value="">Choose a category…</option>
          {categories.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </select>
        <button
          className="btn btn-primary"
          disabled={busy || !category}
          onClick={() => {
            if (category) onAdd(category);
            setCategory("");
          }}
        >
          Add the lesson
        </button>
      </div>
    </section>
  );
}

function StoryTrack({
  stories,
  busy,
  onAdd,
}: {
  stories: Stories;
  busy: boolean;
  onAdd: (storyId: string) => void;
}) {
  const [other, setOther] = useState("");
  return (
    <section className="card card-pad stack-sm">
      <h2 className="font-semibold">Bible story for a live lesson</h2>
      {/* Shown only because someone switched it on; say for whom and where. */}
      <p className="t-small">
        Switched on for {stories.on.join(" and ")}, at the parent&rsquo;s request. Switch it off on the child&rsquo;s
        page, under &ldquo;Christianity&rdquo;.
      </p>
      <p className="t-small t-muted">
        Told from the same story cards as the homework, and checked the same way. Telling one in a lesson moves the
        homework on too.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {stories.next ? (
          <button className="btn btn-primary" disabled={busy} onClick={() => onAdd(stories.next!.id)}>
            Add the next story: {stories.next.title}
          </button>
        ) : (
          <span className="t-small">All the stories are done.</span>
        )}
        <select className="field w-auto" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Another story">
          <option value="">Another story…</option>
          {stories.all.map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
        {other && (
          <button className="btn btn-quiet" disabled={busy} onClick={() => { onAdd(other); setOther(""); }}>
            Add it
          </button>
        )}
      </div>
    </section>
  );
}
