"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { hiddenStopsCapture } from "@/lib/capture";
import {
  ACTIVITY_LABEL,
  BLOCKING_CODES,
  FIT_STEP,
  COMPONENT_LIMITS,
  LAYOUT_LABEL,
  VARIANT_LABEL,
  PART_LABEL,
  SHEET_LABEL,
  SUPPORT_LABEL,
  THEME_LABEL,
  PROPOSE_MAX,
  TOPIC_MAX,
  chosenKinds,
  exerciseProblems,
  learnerName,
  packFresh,
  sheetKindsFor,
  videoSearchUrl,
} from "@/lib/planShared";
import { themeFor } from "@/lib/deckTheme";
import { crowded } from "@/lib/deckQuality";
import { languageReviewCurrent } from "@/lib/teachingContent";
import type { LessonProposal, ProposalItem } from "@/lib/slideProposal";
import type { RevisionWhy, VersionSummary } from "@/lib/slideRevisions";
import {
  acceptLesson,
  canon,
  change,
  duplicate,
  idOf,
  moved,
  opsFor,
  redo,
  startEditing,
  takeSaved,
  takeServer,
  undo,
  unsaved,
  type Draft,
  type EditState,
  type SlidesSaved,
} from "@/lib/slideEdit";
import { LEVELS } from "@/lib/profile";
import {
  ACTIVITY_TYPES,
  DECK_THEMES,
  SLIDE_PARTS,
  SLIDE_VARIANTS,
  type ActivityType,
  type Exercise,
  type LiveCheck,
  type LessonBlueprint,
  type LessonBrief,
  type LessonCheckItem,
  type PlanCard,
  type SheetKind,
  type Slide,
  type SlidePart,
} from "@/lib/types";
import { BriefFields, briefOf, draftOf, emptyBrief, type BriefDraft } from "./BriefFields";
import { useRefreshWhile } from "./PlanBoard";

const LEVEL_NAME: Record<string, string> = Object.fromEntries(LEVELS.map((l) => [l.id, l.label]));


export function CardEditor({
  planId,
  card,
  building,
  canDraw,
  group = false,
  start,
  checks = [],
  names = {},
  measure,
}: {
  planId: string;
  card: PlanCard;
  building: boolean;
  /** Pictures can be drawn on this server. */
  canDraw: boolean;
  /** A group's plan: slides can carry a harder step. */
  group?: boolean;
  /** Who the lesson is for, and a lesson from this card still going, if any. */
  start?: StartInfo;
  /** The lesson checks, worked out on the server for this look (lessonCheck.ts). */
  checks?: LessonCheckItem[];
  /** Student id -> name, to show learner letters with names on this page only. */
  names?: Record<string, string>;
  /** The slides' version now, and the one last measured (deckQuality.ts); absent: not measured here. */
  measure?: { version: string; measured?: string };
}) {
  const router = useRouter();
  useRefreshWhile(building);
  const base = `/api/plans/${planId}/cards/${card.id}`;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The AI's version of some slides, waiting for the tutor (F06-T03): shown in
  // the slide workspace, written only when accepted. For the slides it was
  // made from: a new build drops it.
  const [proposal, setProposal] = useState<(Proposal & { builtAt: string }) | null>(null);

  async function call<T>(label: string, url: string, init: RequestInit & { json?: unknown }) {
    setBusy(label);
    setError(null);
    const result = await api<T>(url, init);
    setBusy(null);
    if (!result.ok) setError(result.error);
    router.refresh();
    return result;
  }

  const materials = card.materials;
  const edited = materials?.slides.filter((s) => s.editedAt).length ?? 0;

  // The lesson's own settings: first while there are no slides yet, and
  // below the slides once there are, so teaching and the slides lead the page
  // (UI/UX V2, plan card).
  const setup = (
    <>
      <Basics card={card} onSave={(json) => call("basics", base, { method: "PATCH", json })} busy={busy === "basics"} />
      {!card.story && !card.character && (card.review?.length || card.reviewOff) ? (
        <ReviewWorkedIn
          card={card}
          busy={busy === "review"}
          disabled={busy !== null || building}
          onSave={(json) => call("review", base, { method: "PATCH", json })}
        />
      ) : null}

      {!card.story && !card.character && (
        <BriefSection
          card={card}
          busy={busy === "brief"}
          disabled={busy !== null || building}
          onSave={(brief) => call("brief", base, { method: "PATCH", json: { brief } })}
        />
      )}
    </>
  );

  return (
    <div className="stack-lg">
      {measure && !building && measure.measured !== measure.version && (
        <MeasureSlides key={measure.version} base={base} version={measure.version} onDone={() => router.refresh()} />
      )}
      {building && (
        <p className="note note-accent">
          {card.building?.step ?? "Writing the lesson"}… This takes a minute or two. You can leave this page.
          {materials ? " The slides below already work; pictures appear as they are drawn." : ""}
        </p>
      )}
      {!materials && setup}
      {building && !materials ? null : !materials ? (
        card.blueprint && !card.story && !card.character ? (
          // Outline review: the plan is here, the slides wait for the tutor's approval.
          <>
            {card.buildError && <p className="note note-warn">{card.buildError}</p>}
            <Outline
              card={card}
              blueprint={card.blueprint}
              names={names}
              checks={checks}
              busy={busy}
              disabled={busy !== null || building}
              call={call}
              base={base}
            />
          </>
        ) : (
          <section className="card card-pad stack-sm">
            <p>{card.buildError ? `The slides were not written: ${card.buildError}` : "No slides yet."}</p>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-primary"
                disabled={busy !== null}
                onClick={() => void call("build", `${base}/build`, { method: "POST", json: {} })}
              >
                Make the slides
              </button>
              {!card.story && !card.character && (
                <button
                  className="btn btn-quiet"
                  disabled={busy !== null}
                  onClick={() => void call("build", `${base}/build`, { method: "POST", json: { outline: true } })}
                >
                  Show me the plan first
                </button>
              )}
            </div>
            {!card.story && !card.character && (
              <span className="hint">
                &ldquo;Show me the plan first&rdquo; makes only the outline: you can change it and approve it before any slide
                is written.
              </span>
            )}
          </section>
        )
      ) : (
        <>
          {card.buildError && <p className="note note-warn">The last rebuild failed: {card.buildError}</p>}
          {card.buildNote && <p className="note note-warn">{card.buildNote}</p>}
          <Teach planId={planId} card={card} start={start} />
          <SlidesEditor
            // A new build starts the workspace afresh; anything else - a
            // rewrite, a save, the app's shortening - is taken in while editing.
            key={materials.builtAt}
            base={base}
            slides={materials.slides}
            stamp={card.updatedAt}
            group={group && !card.story && !card.character}
            story={Boolean(card.story) || Boolean(card.character)}
            busy={building ? "building" : busy}
            writing={building && card.building?.step !== FIT_STEP}
            teaching={Boolean(start?.started)}
            onSaved={() => router.refresh()}
            onAsk={async (slideIds, wish) => {
              const r = await call<Proposal>("slide:" + slideIds.join(","), `${base}/build`, { method: "POST", json: { slideIds, wish } });
              if (r.ok) setProposal({ ...r.data, builtAt: materials.builtAt });
              return r.ok;
            }}
            proposal={proposal?.builtAt === materials.builtAt ? proposal : null}
            onDiscard={() => setProposal(null)}
            onRedraw={
              canDraw
                ? (slideId) => call("draw:" + slideId, `${base}/build`, { method: "POST", json: { slideId, redraw: true } })
                : undefined
            }
          />
          {card.story || card.character ? (
            <section className="card card-pad stack-sm">
              <h2 className="font-semibold">{card.story ? "Bible story" : "Character development"}</h2>
              <p className="t-small t-muted">
                {card.story
                  ? "The story is told from its card and checked: every fact there, nothing added, no forbidden word. The questions, the order of events, today’s habit and the pictures come from the card as written."
                  : "The scenario is told from its card and checked: secular, nothing judged, the reflection questions as written. English (the words) is marked the same as any other lesson’s; the reflection itself is never graded."}
              </p>
              <button
                className="btn btn-quiet self-start"
                disabled={busy !== null || building}
                onClick={() => {
                  if (edited && !window.confirm(`Your changes to ${edited} slides will be replaced. Tell it again?`)) return;
                  void call("rebuild", `${base}/build`, { method: "POST", json: {} });
                }}
              >
                Tell it again
              </button>
            </section>
          ) : (
            <Rebuild
              edited={edited}
              approved={Boolean(card.blueprint?.approvedAt)}
              busy={busy === "rebuild" || building}
              onRebuild={(wish, keepEdited) =>
                call("rebuild", `${base}/build`, { method: "POST", json: { wish, keepEdited } })
              }
              rewriting={busy === "lesson-slides"}
              blocked={busy !== null || building}
              onRewrite={
                materials.slides.length
                  ? async (wish) => {
                      const r = await call<Proposal>("lesson-slides", `${base}/build`, { method: "POST", json: { lessonSlides: true, wish } });
                      if (r.ok) setProposal({ ...r.data, builtAt: materials.builtAt });
                    }
                  : undefined
              }
            />
          )}
          {card.blueprint && !card.story && !card.character && (
            <Outline
              card={card}
              blueprint={card.blueprint}
              names={names}
              checks={checks}
              busy={busy}
              disabled={busy !== null || building}
              call={call}
              base={base}
              onActivitySlides={async (activityId) => {
                const r = await call<Proposal>(`slides:${activityId}`, `${base}/build`, { method: "POST", json: { activityId, slides: true } });
                if (r.ok) setProposal({ ...r.data, builtAt: materials.builtAt });
              }}
            />
          )}
          {!card.story && !card.character && (
            <LanguageCheck
              card={card}
              busy={busy === "language"}
              disabled={busy !== null || building}
              onCheck={() => call("language", `${base}/build`, { method: "POST", json: { review: true } })}
            />
          )}
          {setup}
          {materials.sheets.length > 0 && (
            <SheetPicker
              card={card}
              planId={planId}
              busy={busy === "sheets"}
              disabled={busy !== null || building}
              onSave={(sheetKinds) => call("sheets", base, { method: "PATCH", json: { sheetKinds } })}
            />
          )}
          {materials.videos.length > 0 && (
            <section className="card card-pad stack-sm">
              <h2 className="font-semibold">Videos to look up</h2>
              <ul className="stack-sm">
                {materials.videos.map((v) => (
                  <li key={v.platform + v.query}>
                    <a href={videoSearchUrl(v)} target="_blank" rel="noopener noreferrer" className="underline">
                      {v.platform}: {v.query}
                    </a>
                    <span className="block t-small t-muted">{v.what}</span>
                  </li>
                ))}
              </ul>
              <p className="hint">
                Search ideas, not checked videos: the app cannot tell whether a video suits children, so watch one
                before you show it. YouTube needs a VPN in mainland China; Bilibili does not. Videos need the
                internet and are not in the offline file.
              </p>
            </section>
          )}
        </>
      )}
      {error && <p className="note note-warn">{error}</p>}
    </div>
  );
}

function Basics({
  card,
  onSave,
  busy,
}: {
  card: PlanCard;
  onSave: (json: unknown) => Promise<unknown>;
  busy: boolean;
}) {
  const [topic, setTopic] = useState(card.topic);
  const [goal, setGoal] = useState(card.goal);
  const [words, setWords] = useState(card.words.join(", "));
  const changed = topic !== card.topic || goal !== card.goal || words !== card.words.join(", ");
  return (
    <section className="card card-pad stack-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Topic</span>
          <input className="field" value={topic} maxLength={TOPIC_MAX} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Goal - the new learning</span>
          <input className="field" value={goal} maxLength={140} onChange={(e) => setGoal(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className="label">Words (3 to 6, with commas)</span>
        <input className="field" value={words} onChange={(e) => setWords(e.target.value)} />
      </label>
      {card.link && <p className="t-small t-muted">{card.link}</p>}
      {!card.story && !card.character && (() => {
        // What the deck itself would pick (deckTheme.ts), so the label never promises another look.
        const autoLook = themeFor({ audience: card.audience });
        return (
        <label className="flex flex-wrap items-center gap-2 t-small">
          <span className="t-muted">Look of the slides:</span>
          <select
            className="field w-auto"
            value={card.theme ?? "auto"}
            disabled={busy}
            onChange={(e) => void onSave({ theme: e.target.value })}
          >
            <option value="auto">{autoLook ? `Automatic (${THEME_LABEL[autoLook].toLowerCase()}, from the ages)` : "Automatic (the usual look: ages too far apart, or not known)"}</option>
            {DECK_THEMES.map((t) => (
              <option key={t} value={t}>{THEME_LABEL[t]}</option>
            ))}
          </select>
        </label>
        );
      })()}
      {changed && (
        <button
          className="btn btn-quiet self-start"
          disabled={busy}
          onClick={() =>
            void onSave({ topic, goal, words: words.split(",").map((w) => w.trim()).filter(Boolean) })
          }
        >
          {busy ? "Saving…" : "Save"}
        </button>
      )}
    </section>
  );
}

type Call = (label: string, url: string, init: RequestInit & { json?: unknown }) => Promise<{ ok: boolean }>;

const SEVERITY: Record<LessonCheckItem["severity"], { tag: string; word: string }> = {
  problem: { tag: "tag tag-warn", word: "Fix" },
  check: { tag: "tag tag-info", word: "Look" },
  note: { tag: "tag tag-quiet", word: "Note" },
};

/**
 * The lesson checks (lessonCheck.ts) and the notes from the build, each
 * point once. Shown, never applied: the tutor decides.
 */
function Checks({ checks, issues }: { checks: LessonCheckItem[]; issues?: string[] }) {
  const shown = new Set(checks.map((c) => c.text));
  const fromBuild = (issues ?? []).filter((i) => !shown.has(i));
  return (
    <div className="stack-sm">
      <span className="label">Checks</span>
      {checks.length === 0 && fromBuild.length === 0 ? (
        <p className="t-small t-muted">The checks found nothing to fix.</p>
      ) : (
        <ul className="stack-sm t-small">
          {checks.map((c) => (
            <li key={c.code + c.text} className="flex items-start gap-2">
              <span className={SEVERITY[c.severity].tag}>{SEVERITY[c.severity].word}</span>
              <span>{c.text}</span>
            </li>
          ))}
          {fromBuild.map((i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="tag tag-quiet">Note</span>
              <span>{i}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The lesson's plan: what it sets out to teach and the activities, with
 * their minutes, that the slides are written from (F03-T05). The tutor can
 * change it, plan one activity again, approve it, and write the slides from
 * the approved plan. Approval is what keeps a rebuild from replacing it.
 * Planned, not taught: what happened is the plan check after the lesson.
 */
function Outline({
  card,
  blueprint: bp,
  names,
  checks,
  busy,
  disabled,
  call,
  base,
  onActivitySlides,
}: {
  card: PlanCard;
  blueprint: LessonBlueprint;
  names: Record<string, string>;
  checks: LessonCheckItem[];
  busy: string | null;
  disabled: boolean;
  call: Call;
  base: string;
  /** An activity's slides written again, as a proposal for the slide workspace. */
  onActivitySlides?: (activityId: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const number = new Map(bp.objectives.map((o, i) => [o.id, i + 1]));
  const core = bp.activities.filter((a) => !a.optional);
  const planned = core.reduce((n, a) => n + a.minutes, 0);
  const approved = Boolean(bp.approvedAt);
  const hasSlides = Boolean(card.materials);
  const stale = checks.some((c) => c.code === "materials-stale");
  const blocked = checks.some((c) => BLOCKING_CODES.includes(c.code));

  async function approveAndWrite() {
    const ok = approved || (await call("approve", base, { method: "PATCH", json: { approve: true } })).ok;
    if (ok) await call("build", `${base}/build`, { method: "POST", json: {} });
  }

  if (editing) {
    return (
      <OutlineEditor
        bp={bp}
        busy={busy === "outline"}
        onCancel={() => setEditing(false)}
        onSave={async (outline) => {
          const r = await call("outline", base, { method: "PATCH", json: { outline } });
          if (r.ok) setEditing(false);
        }}
      />
    );
  }

  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Lesson plan</h2>
        <span className="t-small t-muted">
          {planned} of {bp.minutes} minutes in activities{bp.version > 1 ? ` · version ${bp.version}` : ""}
        </span>
        {approved ? <span className="tag tag-info">Approved</span> : <span className="tag tag-quiet">Not approved</span>}
      </div>
      {bp.approach && <p className="t-small t-muted">{bp.approach}</p>}
      {bp.pitch?.basis === "typical" && bp.pitch.level && (
        <p className="t-small">
          <span className="t-muted">On screen: </span>
          {LEVEL_NAME[bp.pitch.level] ?? bp.pitch.level}, the group&rsquo;s typical level. Support and stretch for the others
          are in the activities.
        </p>
      )}
      <div>
        <span className="label">By the end they can</span>
        <ol className="list-decimal pl-5 t-small">
          {bp.objectives.map((o) => (
            <li key={o.id}>
              {o.text}
              {o.review && <span className="tag tag-info ml-2">Review</span>}
            </li>
          ))}
        </ol>
      </div>
      {bp.prerequisites.length > 0 && (
        <p className="t-small">
          <span className="t-muted">Should know already: </span>
          {bp.prerequisites.join("; ")}
        </p>
      )}
      <div>
        <span className="label">Activities</span>
        <ul className="stack-sm">
          {bp.activities.map((a) => (
            <li key={a.id}>
              <details>
                <summary className="cursor-pointer t-small">
                  <span className="font-semibold">{a.minutes} min</span> · {a.title}{" "}
                  <span className="t-muted">
                    ({ACTIVITY_LABEL[a.type] ?? a.type}; for {a.objectives.map((id) => number.get(id)).filter(Boolean).join(", ") || "no objective"})
                  </span>
                  {a.optional && <span className="tag tag-quiet ml-2">If there is time</span>}
                </summary>
                <div className="stack-sm t-small pl-4 pt-1">
                  <p>{a.instructions}</p>
                  {a.differentiation && <p><span className="t-muted">Support and stretch: </span>{a.differentiation}</p>}
                  {a.support?.length ? (
                    <ul className="stack-sm">
                      {a.support.map((s, i) => (
                        <li key={i}>
                          <span className="t-muted">
                            {learnerName(s.learner, bp.learners, names)}, {SUPPORT_LABEL[s.kind].toLowerCase()}:{" "}
                          </span>
                          {s.text}
                          {s.check && <span className="t-muted"> Check: {s.check}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {a.check && <p><span className="t-muted">Check: </span>{a.check}</p>}
                  {a.ifShort && <p><span className="t-muted">If short of time: </span>{a.ifShort}</p>}
                  {a.materials.length > 0 && <p><span className="t-muted">Needs: </span>{a.materials.join(", ")}</p>}
                  <ActivityActions
                    busy={busy}
                    disabled={disabled}
                    activityId={a.id}
                    hasSlides={hasSlides}
                    onRedo={(wish) => call(`activity:${a.id}`, `${base}/build`, { method: "POST", json: { activityId: a.id, wish } })}
                    onSlides={onActivitySlides ? () => onActivitySlides(a.id) : undefined}
                  />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
      <Checks checks={checks} issues={bp.editedAt ? undefined : bp.issues} />
      <div className="flex flex-wrap gap-2">
        {(!hasSlides || stale) && (
          <button className="btn btn-primary" disabled={disabled || blocked} onClick={() => void approveAndWrite()}>
            {busy === "approve" || busy === "build"
              ? "Starting…"
              : approved
                ? hasSlides ? "Write the slides again from this plan" : "Write the slides"
                : hasSlides ? "Approve and write the slides again" : "Approve and write the slides"}
          </button>
        )}
        {hasSlides && !stale && !approved && (
          <button
            className="btn btn-quiet"
            disabled={disabled || blocked}
            onClick={() => void call("approve", base, { method: "PATCH", json: { approve: true } })}
          >
            Approve this plan
          </button>
        )}
        {approved && (
          <button className="btn btn-ghost" disabled={disabled} onClick={() => void call("approve", base, { method: "PATCH", json: { approve: false } })}>
            Take back approval
          </button>
        )}
        <button className="btn btn-quiet" disabled={disabled} onClick={() => setEditing(true)}>
          Change the plan
        </button>
        <button
          className="btn btn-ghost"
          disabled={disabled}
          onClick={() => {
            if (!window.confirm("Plan this lesson again from the start? This version is kept in its history.")) return;
            void call("build", `${base}/build`, { method: "POST", json: { outline: true } });
          }}
        >
          Plan it again
        </button>
      </div>
      <span className="hint">
        Minutes are a guide, not a promise. An approved plan is kept as it is: the slides are written from it, and a
        rebuild does not replace it unless you ask for something new. Any change needs approving again.
      </span>
    </section>
  );
}

/** One activity: designed again with a wish, or its slides written again from the plan. */
function ActivityActions({
  busy,
  disabled,
  activityId,
  hasSlides,
  onRedo,
  onSlides,
}: {
  busy: string | null;
  disabled: boolean;
  activityId: string;
  hasSlides: boolean;
  onRedo: (wish: string) => Promise<unknown>;
  /** Absent before there are slides to change. */
  onSlides?: () => Promise<unknown>;
}) {
  const [wish, setWish] = useState("");
  return (
    <div className="stack-sm">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onRedo(wish).then(() => setWish(""));
        }}
      >
        <input
          className="field"
          value={wish}
          maxLength={400}
          placeholder="Plan this activity again, e.g. more movement"
          onChange={(e) => setWish(e.target.value)}
        />
        <button className="btn btn-quiet" disabled={disabled}>
          {busy === `activity:${activityId}` ? "Planning…" : "Plan again"}
        </button>
      </form>
      {hasSlides && onSlides && (
        <button className="btn btn-ghost btn-sm self-start" disabled={disabled} onClick={() => void onSlides()}>
          {busy === `slides:${activityId}` ? "Writing…" : "Rewrite this activity's slides"}
        </button>
      )}
    </div>
  );
}

type ObjectiveDraft = { id: string; text: string };
type ActivityDraft = {
  id: string;
  title: string;
  type: ActivityType;
  minutes: number;
  instructions: string;
  objectives: string[];
  optional: boolean;
};

/**
 * The plan, editable: objectives, and activities with their minutes,
 * instructions, objectives and order. Saving makes a new version that needs
 * approving again; ids of what stays are kept on the server.
 */
function OutlineEditor({
  bp,
  busy,
  onCancel,
  onSave,
}: {
  bp: LessonBlueprint;
  busy: boolean;
  onCancel: () => void;
  onSave: (outline: unknown) => Promise<unknown>;
}) {
  const [objectives, setObjectives] = useState<ObjectiveDraft[]>(() => bp.objectives.map((o) => ({ id: o.id, text: o.text })));
  const [activities, setActivities] = useState<ActivityDraft[]>(() =>
    bp.activities.map((a) => ({
      id: a.id,
      title: a.title,
      type: a.type,
      minutes: a.minutes,
      instructions: a.instructions,
      objectives: a.objectives,
      optional: Boolean(a.optional),
    })),
  );
  // The editor's own ids for new items; the server gives them real ones.
  const counter = useRef(0);
  const newId = (kind: string) => `new-${kind}-${++counter.current}`;
  const setA = (i: number, patch: Partial<ActivityDraft>) => setActivities((all) => all.map((a, n) => (n === i ? { ...a, ...patch } : a)));
  const moveA = (i: number, d: number) =>
    setActivities((all) => {
      const j = i + d;
      if (j < 0 || j >= all.length) return all;
      const next = [...all];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const planned = activities.filter((a) => !a.optional).reduce((n, a) => n + (Number(a.minutes) || 0), 0);

  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Change the lesson plan</h2>
        <span className="t-small t-muted">{planned} of {bp.minutes} minutes in activities</span>
      </div>
      <div className="stack-sm">
        <span className="label">By the end they can</span>
        {objectives.map((o, i) => (
          <div key={o.id} className="flex gap-2">
            <span className="pt-2 t-small">{i + 1}.</span>
            <input
              className="field"
              maxLength={200}
              value={o.text}
              onChange={(e) => setObjectives((all) => all.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => setObjectives((all) => all.filter((x) => x.id !== o.id))}>
              Remove
            </button>
          </div>
        ))}
        {objectives.length < 5 && (
          <button className="btn btn-ghost btn-sm self-start" onClick={() => setObjectives((all) => [...all, { id: newId("o"), text: "" }])}>
            + Objective
          </button>
        )}
      </div>
      <div className="stack-sm">
        <span className="label">Activities, in order</span>
        {activities.map((a, i) => (
          <div key={a.id} className="rounded-[var(--radius)] bg-sunken p-3 stack-sm">
            <div className="grid gap-2 sm:grid-cols-[1fr_6rem_10rem]">
              <input className="field" maxLength={80} value={a.title} onChange={(e) => setA(i, { title: e.target.value })} aria-label="Title" />
              <label className="flex items-center gap-1 t-small">
                <input
                  className="field w-16"
                  type="number"
                  min={1}
                  max={90}
                  value={a.minutes}
                  onChange={(e) => setA(i, { minutes: Number(e.target.value) })}
                  aria-label="Minutes"
                />
                min
              </label>
              <select className="field" value={a.type} onChange={(e) => setA(i, { type: e.target.value as ActivityType })} aria-label="Kind">
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>{ACTIVITY_LABEL[t]}</option>
                ))}
              </select>
            </div>
            <textarea
              className="field"
              rows={2}
              maxLength={900}
              value={a.instructions}
              onChange={(e) => setA(i, { instructions: e.target.value })}
              aria-label="What to do and say"
            />
            <div className="flex flex-wrap items-center gap-3 t-small">
              <span className="t-muted">For:</span>
              {objectives.map((o, n) => (
                <label key={o.id} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={a.objectives.includes(o.id)}
                    onChange={(e) =>
                      setA(i, { objectives: e.target.checked ? [...a.objectives, o.id] : a.objectives.filter((x) => x !== o.id) })
                    }
                  />
                  {n + 1}
                </label>
              ))}
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={a.optional} onChange={(e) => setA(i, { optional: e.target.checked })} />
                Only if there is time
              </label>
              <span className="ml-auto flex gap-1">
                <button className="btn btn-ghost btn-sm" aria-label="Move up" disabled={i === 0} onClick={() => moveA(i, -1)}>↑</button>
                <button className="btn btn-ghost btn-sm" aria-label="Move down" disabled={i === activities.length - 1} onClick={() => moveA(i, 1)}>↓</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setActivities((all) => all.filter((_, n) => n !== i))}>Remove</button>
              </span>
            </div>
          </div>
        ))}
        <button
          className="btn btn-ghost btn-sm self-start"
          onClick={() =>
            setActivities((all) => [
              ...all,
              { id: newId("a"), title: "New activity", type: "independent_practice", minutes: 5, instructions: "", objectives: [], optional: false },
            ])
          }
        >
          + Activity
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() =>
            void onSave({
              objectives: objectives.map((o) => ({ id: o.id, text: o.text })),
              activities: activities.map((a) => ({ ...a, minutes: Number(a.minutes) || 1 })),
            })
          }
        >
          {busy ? "Saving…" : "Save the plan"}
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <span className="hint">Saving makes a new version, which you approve again before the slides are written from it.</span>
    </section>
  );
}

/** What the tutor set for this lesson only: seen, changed or cleared here. */
function BriefSection({
  card,
  busy,
  disabled,
  onSave,
}: {
  card: PlanCard;
  busy: boolean;
  disabled: boolean;
  onSave: (brief: LessonBrief | null) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<BriefDraft>(() => draftOf(card.brief));
  const saved = draftOf(card.brief);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  // Lessons built without one say nothing about it, as before, unless the tutor opens it.
  return (
    <details className="card card-pad" open={Boolean(card.brief)}>
      <summary className="cursor-pointer font-semibold">This lesson only: your objectives, length and wishes</summary>
      <div className="stack-sm mt-2">
        <BriefFields value={draft} onChange={setDraft} />
        <div className="flex flex-wrap gap-2">
          {changed && (
            <button className="btn btn-quiet" disabled={disabled} onClick={() => void onSave(briefOf(draft))}>
              {busy ? "Saving…" : "Save"}
            </button>
          )}
          {card.brief && !changed && (
            <button
              className="btn btn-ghost"
              disabled={disabled}
              onClick={() => {
                setDraft(emptyBrief);
                void onSave(null);
              }}
            >
              Clear
            </button>
          )}
        </div>
        <span className="hint">Used the next time the lesson is planned: plan it again to use a change.</span>
      </div>
    </details>
  );
}

/**
 * The optional AI read of the language and level (F03-T05): one call to the
 * low-cost model, only when the tutor presses. What it finds is shown, never
 * applied.
 */
function LanguageCheck({
  card,
  busy,
  disabled,
  onCheck,
}: {
  card: PlanCard;
  busy: boolean;
  disabled: boolean;
  onCheck: () => Promise<unknown>;
}) {
  const r = card.languageReview;
  // Out of date only when what the learners are taught changed: a new picture or layout leaves it as it was.
  const stale = r && !languageReviewCurrent(r, card);
  return (
    <section className="card card-pad stack-sm">
      <h2 className="font-semibold">Language and level check</h2>
      {r ? (
        <>
          <p className="t-small t-muted">
            Checked {new Date(r.at).toLocaleString()}
            {stale ? " - the lesson changed since, check again." : "."}
          </p>
          {r.ok ? (
            <p className="t-small">No mistakes found in the language, and it fits the learners&rsquo; level.</p>
          ) : (
            <ul className="stack-sm t-small">
              {r.items.map((i, n) => (
                <li key={n}>
                  <span className="font-semibold">{i.where}: </span>
                  {i.problem} <span className="t-muted">Fix: {i.fix}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="t-small t-muted">
          Ask the AI to read the slides and sheets for language mistakes and whether they fit the learners&rsquo; age and level.
        </p>
      )}
      <button className="btn btn-quiet self-start" disabled={disabled} onClick={() => void onCheck()}>
        {busy ? "Checking…" : r ? "Check again" : "Check the language"}
      </button>
      <span className="hint">One call to the low-cost model, about a tenth of a US cent. It suggests; it changes nothing.</span>
    </section>
  );
}

/**
 * The review a build worked in from the children's practice, apart from the
 * goal: the tutor sees what is new and what is going back over, and has the
 * last word on the second. What they take out stays out on the next rebuild.
 */
function ReviewWorkedIn({
  card,
  busy,
  disabled,
  onSave,
}: {
  card: PlanCard;
  busy: boolean;
  disabled: boolean;
  onSave: (json: { review?: string[]; reviewOff?: boolean }) => Promise<unknown>;
}) {
  const review = card.review ?? [];
  if (card.reviewOff) {
    return (
      <section className="card card-pad stack-sm">
        <h2 className="font-semibold">Review worked in</h2>
        <p className="t-small t-muted">
          None: you left review out of this lesson. A rebuild teaches only the new topic.
        </p>
        <button className="btn btn-quiet btn-sm self-start" disabled={disabled} onClick={() => void onSave({ reviewOff: false })}>
          {busy ? "Saving…" : "Work review in again"}
        </button>
        <span className="hint">It comes back with the next rebuild, from the newest results.</span>
      </section>
    );
  }
  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Review worked in</h2>
        <span className="tag tag-info">Review</span>
      </div>
      <p className="t-small t-muted">
        Going back over what came up in the children&rsquo;s homework and Smart Reviews. Kept apart from the goal
        above, which is the new learning.
      </p>
      <ul className="stack-sm">
        {review.map((line) => (
          <li key={line} className="flex items-start gap-2">
            <span className="flex-1">{line}</span>
            <button
              className="btn btn-ghost btn-sm"
              disabled={disabled}
              onClick={() => void onSave({ review: review.filter((r) => r !== line) })}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <button className="btn btn-quiet btn-sm self-start" disabled={disabled} onClick={() => void onSave({ reviewOff: true })}>
        {busy ? "Saving…" : "No review in this lesson"}
      </button>
      <span className="hint">
        Removing does not change the slides: rebuild the lesson to take it out of them. A rebuild uses the newest
        results and leaves out what you removed.
      </span>
    </section>
  );
}

export type StartInfo = {
  studentIds: string[];
  /** A lesson made from this card and not finished: go back to it. */
  openLessonId?: string;
  /** ...and it was already recording. */
  started?: boolean;
};

/** What the deck's page script gives for each slide (deck.ts `quality()`). */
type Measured = { id: string; fit: number; scrolls: boolean };

/**
 * The slides measured as they really draw (F04-T06 v1.1): the deck opens out
 * of sight in this page, its own script fits every slide the way it does on
 * a projector, and the result goes to the server, which checks it and may
 * shorten a slide that does not fit (deckQuality.ts). Once per version of
 * the slides; nothing is shown here - the lesson checks say what it found.
 */
function MeasureSlides({ base, version, onDone }: { base: string; version: string; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // The frame is made here, in the browser, with its listener on before it
  // loads: a frame in the server's HTML can finish loading before React
  // listens for it, and would then never be measured.
  useEffect(() => {
    let over = false;
    const frame = document.createElement("iframe");
    frame.title = "Measuring the slides";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: "fixed", left: "-20000px", top: "0", width: "1280px", height: "800px", border: "0", visibility: "hidden", pointerEvents: "none" });
    const finish = () => {
      over = true;
      frame.remove();
    };
    frame.addEventListener("load", async () => {
      if (over) return;
      try {
        const win = frame.contentWindow as (Window & { AloudliDeck?: { quality?: () => Measured[] } }) | null;
        await win?.document.fonts?.ready;
        // Pictures and emoji fonts settle before the measurement.
        await new Promise((r) => window.setTimeout(r, 400));
        const slides = over ? undefined : win?.AloudliDeck?.quality?.();
        if (!slides?.length) return;
        const result = await api<{ fitting: boolean }>(`${base}/rendered`, { method: "POST", json: { version, slides } });
        if (result.ok) done.current();
      } catch {
        // A measurement is a help, never a step the tutor waits on.
      } finally {
        finish();
      }
    });
    frame.src = `${base}/deck?measure=1`;
    document.body.appendChild(frame);
    // Give up quietly if the deck never answers: the checks simply have no measurement.
    const t = window.setTimeout(finish, 20_000);
    return () => {
      window.clearTimeout(t);
      finish();
    };
  }, [base, version]);

  return null;
}

const MODE_KEY = "aloudli-start-mode";

/**
 * Start the lesson: one press makes the lesson, opens the slides in their own
 * window and starts the recording. The window is opened inside the press -
 * a browser only allows a pop-up there - and pointed at the slides once the
 * lesson exists.
 */
function StartLesson({ planId, card, start }: { planId: string; card: PlanCard; start: StartInfo }) {
  const router = useRouter();
  const group = start.studentIds.length > 1;
  const [mode, setMode] = useState<"classroom" | "online">(() => {
    try {
      return window.localStorage.getItem(MODE_KEY) === "online" ? "online" : "classroom";
    } catch {
      return "classroom";
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deck = `/api/plans/${planId}/cards/${card.id}/deck`;

  async function go() {
    setBusy(true);
    setError(null);
    // On a phone or tablet the slides open over the recording instead: a tab
    // of their own would take the microphone away from it.
    const slides = hiddenStopsCapture() ? null : window.open("", "aloudli-slides");
    try {
      let lessonId = start.openLessonId;
      if (!lessonId) {
        const made = await api<{ id: string }>("/api/lessons", {
          method: "POST",
          json: {
            title: card.topic || "Lesson",
            ...(group ? { studentIds: start.studentIds } : { studentId: start.studentIds[0], mode }),
            planCard: { planId, cardId: card.id },
          },
        });
        if (!made.ok) throw new Error(made.error);
        lessonId = made.data.id;
      }
      if (slides) slides.location.href = deck;
      router.push(`/lesson/${lessonId}?start=1`);
    } catch (e) {
      slides?.close();
      setError(e instanceof Error ? e.message : "The lesson could not be started.");
      setBusy(false);
    }
  }

  return (
    <div className="stack-sm">
      {!group && !start.openLessonId && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Where is the lesson?">
          {(["classroom", "online"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setMode(m);
                try {
                  window.localStorage.setItem(MODE_KEY, m);
                } catch {}
              }}
              className={`btn btn-sm ${mode === m ? "btn-primary" : "btn-quiet"}`}
            >
              {m === "classroom" ? "In the room" : "Online"}
            </button>
          ))}
        </div>
      )}
      <button className="btn btn-primary btn-lg self-start" disabled={busy || !start.studentIds.length} onClick={() => void go()}>
        {busy ? "Starting…" : start.started ? "Carry on the lesson" : "Start lesson"}
      </button>
      <p className="t-small t-muted">
        {start.started
          ? "This lesson was started and not finished. Carry on: the slides open and the recording picks up where it stopped."
          : "The recording starts and the slides open beside it. Finish the lesson on the recording page and the debrief opens."}
      </p>
      {error && <p className="note note-warn">{error}</p>}
    </div>
  );
}

/** Start the lesson, show the slides, or save them as one file for a lesson without internet. */
function Teach({ planId, card, start }: { planId: string; card: PlanCard; start?: StartInfo }) {
  const deck = `/api/plans/${planId}/cards/${card.id}/deck`;
  const fresh = packFresh(card);
  return (
    <section className="card card-pad stack-sm">
      {start && <StartLesson planId={planId} card={card} start={start} />}
      <div className="flex flex-wrap gap-2">
        <a href={deck} target="_blank" rel="noopener" className={`btn ${start ? "btn-quiet" : "btn-primary"}`}>
          Only show the slides
        </a>
        <a href={`/lesson/new?plan=${planId}&card=${card.id}`} className="btn btn-quiet">
          Record with other settings
        </a>
        <a href={`${deck}?pack=1`} className="btn btn-quiet" download>
          Save for offline
        </a>
      </div>
      <p className="t-small">
        {card.packAt
          ? fresh
            ? "Saved for offline - the file you have matches this lesson."
            : "The lesson changed since you saved it. Save it again before the lesson."
          : "Not saved for offline yet."}
      </p>
      <details className="t-small">
        <summary className="cursor-pointer font-medium">No internet where you teach?</summary>
        <div className="stack-sm mt-2">
          <p>
            <b>Slides and sheets:</b> press &ldquo;Save for offline&rdquo; at home. You get one file; double-click it on the
            lesson computer and it opens in the browser with no internet. Sheets print from its &ldquo;Print sheets&rdquo; button.
          </p>
          <p>
            <b>Recording:</b> the recording needs the internet. Share it from your phone: on iPhone, Settings &rarr;
            Personal Hotspot &rarr; Allow Others to Join; on Android, Settings &rarr; Network &rarr; Hotspot. Then join
            that network on the computer. An hour of lesson uses roughly 100 MB.
          </p>
        </div>
      </details>
    </section>
  );
}

/**
 * The whole lesson changed with one wish, two ways: Rewrite the slides (F06-T03)
 * writes every slide again from the plan as it is and shows them first, for
 * the tutor to accept; Rebuild plans the lesson again and rewrites slides and
 * worksheets at once, in the background.
 */
function Rebuild({
  edited,
  approved,
  busy,
  onRebuild,
  rewriting,
  blocked,
  onRewrite,
}: {
  edited: number;
  /** The lesson's plan is approved: a wish plans it again, so the tutor is asked first. */
  approved: boolean;
  busy: boolean;
  onRebuild: (wish: string, keepEdited: boolean) => Promise<unknown>;
  /** The slides are being rewritten as a proposal. */
  rewriting: boolean;
  /** Something else runs: nothing new starts. */
  blocked: boolean;
  onRewrite?: (wish: string) => Promise<unknown>;
}) {
  const [wish, setWish] = useState("");
  const [rewriteMine, setRewriteMine] = useState(false);
  return (
    <section className="card card-pad stack-sm">
      <h2 className="font-semibold">Change the whole lesson</h2>
      <textarea
        className="field"
        rows={2}
        maxLength={400}
        value={wish}
        placeholder="e.g. Make it simpler. Add a game where they move. More about football."
        onChange={(e) => setWish(e.target.value)}
      />
      {edited > 0 && (
        <label className="flex items-start gap-2 t-small">
          <input type="checkbox" className="mt-1" checked={rewriteMine} onChange={(e) => setRewriteMine(e.target.checked)} />
          <span>
            Also rewrite the {edited} {edited === 1 ? "slide" : "slides"} I changed by hand.{" "}
            <span className="t-muted">Left unticked, they stay exactly as you made them.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {onRewrite && (
          <button className="btn btn-quiet" disabled={blocked || rewriting || busy} onClick={() => void onRewrite(wish.trim())}>
            {rewriting ? "Writing… (about half a minute)" : "Rewrite the slides"}
          </button>
        )}
        <button
          className="btn btn-quiet"
          disabled={busy || rewriting || !wish.trim()}
          onClick={() => {
            if (rewriteMine && !window.confirm(`Your changes to ${edited} slides will be lost. Rebuild anyway?`)) return;
            if (
              approved &&
              !window.confirm("This plans the lesson again and replaces the plan you approved (it stays in the history). Go on?")
            ) {
              return;
            }
            void onRebuild(wish, !rewriteMine).then(() => setWish(""));
          }}
        >
          {busy ? "Starting…" : "Rebuild"}
        </button>
      </div>
      {onRewrite && (
        <p className="hint">
          <b>Rewrite the slides</b> writes them again from the lesson plan as it is, with your wish if you give one. You see them
          first and accept them; slides you changed by hand always stay, and the worksheets stay as they are.{" "}
          <b>Rebuild</b> plans the lesson again and rewrites the slides and worksheets at once.
        </p>
      )}
    </section>
  );
}

/**
 * The slide workspace (F06-T02, v1.1): one slide at a time, with the real
 * slide beside its fields and every slide in a strip to pick from, drag or
 * move with the keyboard. Changes save on their own a moment after the tutor
 * stops, as small operations (slideEdit.ts), and can be undone. A change the
 * server refuses - the slide changed meanwhile, e.g. the app shortened it -
 * is put back to the server's version and said so, never written over.
 */
function SlidesEditor({
  base,
  slides,
  stamp,
  group,
  story,
  busy,
  writing,
  teaching = false,
  onSaved,
  onAsk,
  onRedraw,
  proposal,
  onDiscard,
}: {
  base: string;
  slides: Slide[];
  /** The card's updatedAt: older news of the slides is ignored. */
  stamp: string;
  group: boolean;
  /** A Bible story or Character Development: no slide is rewritten or drawn by the model on its own. */
  story: boolean;
  busy: string | null;
  /** The lesson is being written: changes wait here until it is done. */
  writing: boolean;
  /** A lesson from this card is being taught now (F06-T05): a changed quiz says what that means. */
  teaching?: boolean;
  onSaved: () => void;
  /** The AI asked for these slides again; true when a proposal came back. */
  onAsk: (slideIds: string[], wish: string) => Promise<boolean>;
  onRedraw?: (slideId: string) => Promise<unknown>;
  /** The AI's version of some slides, waiting for the tutor (F06-T03): written only when accepted. */
  proposal: Proposal | null;
  onDiscard: () => void;
}) {
  const [st, setSt] = useState<EditState>(() => startEditing(slides, stamp));
  // Several slides chosen for one request to the AI, by key.
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const review = useRef<HTMLDivElement>(null);
  // A new proposal is brought into view.
  useEffect(() => {
    if (proposal) review.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [proposal]);
  // New slides from the server (a refresh after a rewrite, the app's
  // shortening): taken in where the tutor has nothing unsaved.
  const [seen, setSeen] = useState(slides);
  if (seen !== slides) {
    setSeen(slides);
    setSt((s) => takeServer(s, slides, stamp));
  }
  const [saving, setSaving] = useState<"idle" | "saving" | "failed">("idle");
  // Counts failed saves, so every failure schedules the next try: a request
  // that fails at once (no network) sets "saving" and "failed" in one go, and
  // React then sees no change to `saving` and would never try again.
  const [failures, setFailures] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  // The lesson's kept versions (F06-T04), shown on request.
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const latest = useRef(st);
  useEffect(() => {
    latest.current = st;
  });
  const savedRef = useRef(onSaved);
  useEffect(() => {
    savedRef.current = onSaved;
  });

  /** An AI rewrite was accepted and not saved yet. */
  const aiAccepted = useRef(false);
  const pending = opsFor(st);
  const pendingKey = pending.length ? canon(pending) : "";
  const dirty = pending.length > 0 || saving === "saving";

  useEffect(() => {
    if (!pendingKey || saving === "saving" || writing) return;
    const save = async () => {
      const now = latest.current;
      const ops = opsFor(now);
      if (!ops.length) return;
      setSaving("saving");
      // An accepted AI rewrite goes in this batch: the server keeps the lesson before it (F06-T04).
      const ai = aiAccepted.current;
      aiAccepted.current = false;
      const result = await api<SlidesSaved>(`${base}/slides`, { method: "PATCH", json: { ops, ...(ai && { ai }) } });
      if (!result.ok) {
        if (ai) aiAccepted.current = true;
        setSaving("failed");
        setFailures((n) => n + 1);
        setNote(result.error);
        return;
      }
      const refused = result.data.refused;
      setSt((s) => takeSaved(s, now.drafts, result.data));
      setSaving("idle");
      setNote(
        refused.length
          ? `${refused.length === 1 ? "One slide" : `${refused.length} slides`} changed while you were editing (for example, the app made a slide shorter). Your change to ${refused.length === 1 ? "it" : "them"} was not saved: the slide now shows what was saved. Make the change again if you still want it.`
          : null,
      );
      savedRef.current();
    };
    const t = setTimeout(() => void save(), saving === "failed" ? 5000 : 900);
    return () => clearTimeout(t);
  }, [pendingKey, saving, failures, writing, base]);

  // Leaving with changes not saved yet: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);

  const at = Math.max(0, st.drafts.findIndex((d) => d.key === st.selected));
  const d = st.drafts[at];
  const newKey = () => `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const select = (key: string) => setSt((s) => ({ ...s, selected: key }));
  const edit = (key: string, patch: Partial<Draft>) =>
    setSt((s) => change(s, s.drafts.map((x) => (x.key === key ? { ...x, ...patch } : x)), { key }));
  const moveTo = (key: string, to: number) => setSt((s) => change(s, moved(s.drafts, key, to)));
  const addAfter = (key: string) =>
    setSt((s) => {
      const i = s.drafts.findIndex((x) => x.key === key);
      const fresh: Draft = { key: newKey(), part: s.drafts[i]?.part ?? "activity", title: "New slide" };
      const drafts = [...s.drafts];
      drafts.splice(i + 1, 0, fresh);
      return { ...change(s, drafts), selected: fresh.key };
    });
  const copy = (key: string) =>
    setSt((s) => {
      const k = newKey();
      return { ...change(s, duplicate(s, key, k)), selected: k };
    });
  const remove = (key: string) =>
    setSt((s) => {
      if (s.drafts.length <= 1) return s;
      const i = s.drafts.findIndex((x) => x.key === key);
      const drafts = s.drafts.filter((x) => x.key !== key);
      return { ...change(s, drafts), selected: drafts[Math.min(i, drafts.length - 1)].key };
    });

  // Undo and redo from the keyboard, outside text fields (those keep their own).
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement | null;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      e.preventDefault();
      setSt((s) => (e.shiftKey ? redo(s) : undo(s)));
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  const strip = useRef<HTMLOListElement>(null);
  const focusThumb = (key: string) => requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus());
  const thumbKeys = (e: React.KeyboardEvent, key: string, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    if (e.altKey) {
      moveTo(key, i + step);
      focusThumb(key);
    } else {
      const next = st.drafts[Math.max(0, Math.min(st.drafts.length - 1, i + step))];
      if (next) {
        select(next.key);
        focusThumb(next.key);
      }
    }
  };

  const serverOf = (x: Draft) => {
    const id = idOf(st, x);
    return id ? st.server.find((s) => s.id === id) : undefined;
  };
  /** The picture as the server has it now: drawn ones arrive while editing. */
  const picture = (x: Draft) => serverOf(x)?.image ?? x.image;
  const status =
    writing ? "Waiting for the lesson to be written" : saving === "saving" ? "Saving…" : saving === "failed" ? "Not saved yet - trying again" : pending.length ? "Changes not saved yet" : "All changes saved";
  const quiet = busy !== null || dirty || writing;
  // What the AI is asked about: the chosen slides, or the one shown.
  const chosenIds = choosing ? st.drafts.filter((x) => chosen.includes(x.key)).flatMap((x) => idOf(st, x) ?? []) : [];
  const shownId = d ? idOf(st, d) : undefined;
  const askIds = chosenIds.length ? chosenIds : shownId ? [shownId] : [];

  return (
    <section className="stack-sm" aria-label="Slides">
      <div className="sticky top-0 z-[5] -mx-4 flex flex-wrap items-center gap-2 border-b border-line bg-background px-4 py-2">
        <h2 className="t-title mr-auto">Slides ({st.drafts.length})</h2>
        <span className={`t-small ${saving === "failed" ? "text-warn" : "text-muted"}`} role="status" aria-live="polite">
          {status}
        </span>
        <button className="btn btn-ghost btn-sm" disabled={!st.past.length} onClick={() => setSt(undo)} title="Undo (⌘Z / Ctrl+Z)">
          Undo
        </button>
        <button className="btn btn-ghost btn-sm" disabled={!st.future.length} onClick={() => setSt(redo)} title="Redo (⇧⌘Z / Ctrl+Shift+Z)">
          Redo
        </button>
        <button className="btn btn-ghost btn-sm" aria-expanded={versionsOpen} onClick={() => setVersionsOpen((v) => !v)}>
          Versions
        </button>
      </div>
      {versionsOpen && (
        <Versions
          base={base}
          stamp={st.stamp}
          blocked={writing ? "The lesson is being written. Put a version back when it is done." : dirty ? "Wait until your changes are saved." : null}
          onRestored={(done) => {
            setSt((s) => takeServer(s, done.slides, done.updatedAt));
            setVersionsOpen(false);
            setNote(null);
            savedRef.current();
          }}
          onClose={() => setVersionsOpen(false)}
        />
      )}
      {note && (
        <p className="t-small rounded-[var(--radius)] bg-warn-soft p-2" role="alert">
          {note}{" "}
          <button className="btn btn-ghost btn-sm" onClick={() => setNote(null)}>
            OK
          </button>
        </p>
      )}

      {proposal && (
        <div ref={review} className="scroll-mt-16">
          <ProposalReview
            proposal={proposal}
            base={base}
            stamp={st.stamp}
            numberOf={(id) => {
              const i = st.drafts.findIndex((x) => idOf(st, x) === id);
              return i < 0 ? undefined : i + 1;
            }}
            disabled={writing}
            onAccept={() => {
              const r = acceptLesson(st, proposal);
              if ("error" in r) setNote(r.error);
              else {
                aiAccepted.current = true;
                setSt(r);
              }
              setChosen([]);
              setChoosing(false);
              onDiscard();
            }}
            onDiscard={onDiscard}
          />
        </div>
      )}

      <ol
        ref={strip}
        className="flex gap-2 overflow-x-auto px-1 pt-1 pb-2"
        aria-label="All slides: arrow keys to pick, Alt with an arrow to move one"
      >
        {st.drafts.map((x, i) => {
          const on = x.key === st.selected;
          const title = x.title || x.check?.exercise.title || "(no words yet)";
          return (
            <li key={x.key} className="shrink-0">
              <button
                data-key={x.key}
                draggable
                onDragStart={() => setDragKey(x.key)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragKey && dragKey !== x.key) moveTo(dragKey, i);
                  setDragKey(null);
                }}
                onDragEnd={() => setDragKey(null)}
                onClick={() =>
                  choosing
                    ? setChosen((c) => (c.includes(x.key) ? c.filter((k) => k !== x.key) : c.length < PROPOSE_MAX ? [...c, x.key] : c))
                    : select(x.key)
                }
                onKeyDown={(e) => thumbKeys(e, x.key, i)}
                aria-current={on ? "true" : undefined}
                aria-pressed={choosing ? chosen.includes(x.key) : undefined}
                aria-label={`Slide ${i + 1}: ${title}`}
                className={`flex h-[4.5rem] w-32 flex-col items-start gap-0.5 overflow-hidden rounded-[var(--radius)] border p-1.5 text-left t-small ${
                  on ? "border-accent bg-accent-soft" : "border-line bg-surface"
                } ${dragKey === x.key ? "opacity-50" : ""} ${choosing && chosen.includes(x.key) ? "ring-2 ring-accent" : ""}`}
              >
                <span className="flex w-full items-center gap-1">
                  {choosing && <span aria-hidden="true">{chosen.includes(x.key) ? "☑" : "☐"}</span>}
                  <b>{i + 1}</b>
                  {x.layout && x.layout !== "focus" && <span className="truncate text-muted">{LAYOUT_LABEL[x.layout]}</span>}
                  {unsaved(st, x) && <span className="ml-auto" title="Not saved yet">•</span>}
                </span>
                <span className="line-clamp-2 leading-tight">{title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {d && (
        <div className="stack">
          <div className="stack-sm">
            <div className="flex flex-wrap items-center gap-1">
              <button className="btn btn-ghost btn-sm" disabled={at === 0} onClick={() => select(st.drafts[at - 1].key)} aria-label="Previous slide">
                ‹ Previous
              </button>
              <span className="t-small text-muted">
                {at + 1} / {st.drafts.length}
              </span>
              <button
                className="btn btn-ghost btn-sm"
                disabled={at === st.drafts.length - 1}
                onClick={() => select(st.drafts[at + 1].key)}
                aria-label="Next slide"
              >
                Next ›
              </button>
              <span className="ml-auto flex flex-wrap gap-1">
                <button className="btn btn-ghost btn-sm" disabled={at === 0} onClick={() => moveTo(d.key, at - 1)} aria-label="Move this slide earlier">
                  ← Move
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={at === st.drafts.length - 1}
                  onClick={() => moveTo(d.key, at + 1)}
                  aria-label="Move this slide later"
                >
                  Move →
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => copy(d.key)}>
                  Duplicate
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => addAfter(d.key)}>
                  + New after
                </button>
                <button className="btn btn-ghost btn-sm" disabled={st.drafts.length <= 1} onClick={() => remove(d.key)}>
                  Delete
                </button>
                {!story && (
                  <button
                    className="btn btn-ghost btn-sm"
                    aria-pressed={choosing}
                    onClick={() => {
                      setChoosing(!choosing);
                      setChosen(choosing ? [] : [d.key]);
                    }}
                  >
                    {choosing ? "Done choosing" : "Choose several"}
                  </button>
                )}
              </span>
            </div>
            <SlidePreview base={base} stamp={st.stamp} slideId={idOf(st, d)} />
            <p className="hint">
              As the class sees it, from what is saved{unsaved(st, d) ? " - your latest change shows once it is saved" : ""}. Your notes never show on
              the slide.
            </p>
          </div>

          <fieldset disabled={writing} className="stack-sm" key={`${d.key}:${st.epoch}`}>
            <div className="flex flex-wrap items-center gap-2">
              <select className="field w-auto" aria-label="Part of the lesson" value={d.part} onChange={(e) => edit(d.key, { part: e.target.value as SlidePart })}>
                {SLIDE_PARTS.map((p) => (
                  <option key={p} value={p}>
                    {PART_LABEL[p]}
                  </option>
                ))}
              </select>
              {d.layout && d.layout !== "focus" && <span className="tag tag-info">{LAYOUT_LABEL[d.layout]}</span>}
              {SLIDE_VARIANTS[d.layout ?? "focus"].length > 1 && (
                <select
                  className="field w-auto"
                  aria-label="How the slide is laid out"
                  value={d.variant ?? ""}
                  onChange={(e) => edit(d.key, { variant: e.target.value || undefined })}
                >
                  <option value="">Layout: automatic</option>
                  {SLIDE_VARIANTS[d.layout ?? "focus"].map((v) => (
                    <option key={v} value={v}>
                      Layout: {VARIANT_LABEL[v] ?? v}
                    </option>
                  ))}
                </select>
              )}
              {serverOf(d)?.editedAt && <span className="tag tag-quiet">Changed by you</span>}
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
              <label className="block">
                <span className="label">On screen</span>
                <input className="field" value={d.title} maxLength={60} onChange={(e) => edit(d.key, { title: e.target.value })} />
              </label>
              <label className="block">
                <span className="label">Emoji</span>
                <input className="field" value={d.emoji ?? ""} maxLength={16} onChange={(e) => edit(d.key, { emoji: e.target.value })} />
              </label>
            </div>
            <input
              className="field"
              value={d.text ?? ""}
              maxLength={200}
              placeholder="A short line under it (optional)"
              aria-label="A short line under it"
              onChange={(e) => edit(d.key, { text: e.target.value })}
            />
            <input
              className="field"
              value={d.say ?? ""}
              maxLength={80}
              placeholder="Word or phrase for the Listen button (optional)"
              aria-label="Word or phrase for the Listen button"
              onChange={(e) => edit(d.key, { say: e.target.value })}
            />
            <ComponentFields d={d} set={(patch) => edit(d.key, patch)} teaching={teaching} />
            <label className="block">
              <span className="label">Your notes - only you see them</span>
              <textarea className="field" rows={2} maxLength={500} value={d.notes ?? ""} onChange={(e) => edit(d.key, { notes: e.target.value })} />
            </label>
            {((d.layout && d.layout !== "focus") || d.answers?.length) && (
              <LinesField
                label="Expected answers and model responses - only you see them (one per line)"
                initial={(d.answers ?? []).join("\n")}
                onChange={(text) => edit(d.key, { answers: text.split("\n") })}
              />
            )}
            {(group || d.harder) && (
              <details className="rounded-[var(--radius)] bg-sunken p-3" open={Boolean(d.harder)}>
                <summary className="cursor-pointer t-small font-medium">Harder step, for the stronger children {d.harder ? "" : "(none)"}</summary>
                <div className="stack-sm mt-2">
                  <input
                    className="field"
                    value={d.harder?.title ?? ""}
                    maxLength={60}
                    placeholder="On screen, one step up"
                    onChange={(e) => edit(d.key, { harder: { ...d.harder, title: e.target.value } })}
                  />
                  <input
                    className="field"
                    value={d.harder?.text ?? ""}
                    maxLength={200}
                    placeholder="A short line under it (optional)"
                    onChange={(e) => edit(d.key, { harder: { ...d.harder, text: e.target.value } })}
                  />
                  <input
                    className="field"
                    value={d.harder?.say ?? ""}
                    maxLength={80}
                    placeholder="For the Listen button (optional)"
                    onChange={(e) => edit(d.key, { harder: { ...d.harder, say: e.target.value } })}
                  />
                  <span className="hint">The slide stays easy; you show this on top of it with &ldquo;Harder&rdquo; or the H key.</span>
                </div>
              </details>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {picture(d) && !d.removeImage && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/plan-images/${encodeURIComponent(picture(d)!)}`} alt="" className="h-16 w-24 rounded object-cover" />
                  <button className="btn btn-ghost btn-sm" onClick={() => edit(d.key, { removeImage: true })}>
                    Remove picture
                  </button>
                </>
              )}
              {d.art && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.art} alt="" className="h-16 w-24 rounded bg-white object-contain" />
              )}
              {onRedraw && !story && idOf(st, d) && d.picture && (
                <button className="btn btn-ghost btn-sm" disabled={quiet} onClick={() => void onRedraw(idOf(st, d)!)}>
                  {busy === "draw:" + idOf(st, d) ? "Asking…" : picture(d) ? "New picture" : "Draw a picture"}
                </button>
              )}
            </div>
            {idOf(st, d) && !story && !dirty && (
              <AskSlide
                busy={busy === "slide:" + askIds.join(",")}
                count={askIds.length}
                again={Boolean(proposal)}
                onAsk={(wish) => onAsk(askIds, wish)}
              />
            )}
          </fieldset>
        </div>
      )}
    </section>
  );
}

/**
 * The selected slide drawn by the lesson's own deck, as the class sees it
 * (deck.ts AloudliDeck.view): the copy without live answers or names. It
 * reloads when the saved slides change and switches slides without reloading.
 */
function SlidePreview({ base, stamp, slideId }: { base: string; stamp: string; slideId?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = useRef(slideId);
  useEffect(() => {
    shown.current = slideId;
    const view = (frame.current?.contentWindow as (Window & { AloudliDeck?: { view?: (id: string) => boolean } }) | null)?.AloudliDeck?.view;
    if (view && slideId) view(slideId);
  }, [slideId]);
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    // Listening before the page is asked for, so a fast load is not missed.
    const show = () => {
      const deck = (f.contentWindow as (Window & { AloudliDeck?: { view?: (id: string) => boolean } }) | null)?.AloudliDeck;
      if (deck?.view && shown.current) deck.view(shown.current);
    };
    f.addEventListener("load", show);
    f.src = `${base}/deck?measure=1&at=${encodeURIComponent(stamp)}`;
    return () => f.removeEventListener("load", show);
  }, [base, stamp]);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius)] border border-line bg-sunken">
      <iframe ref={frame} title="The slide, as the class sees it" className="absolute inset-0 h-full w-full" />
      {!slideId && <p className="absolute inset-0 grid place-items-center t-small text-muted">A new slide shows here once it is saved.</p>}
    </div>
  );
}

const WHY_LABEL: Record<RevisionWhy, string> = {
  built: "As it was built",
  "before-build": "Before the lesson was rebuilt",
  "before-ai": "Before an AI rewrite you accepted",
  "before-fit": "Before the app shortened slides",
  "before-edits": "Before your edits",
  "before-restore": "Before a version was put back",
  taught: "As it was taught",
};

const whenOf = (at: string) => new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * The lesson's kept versions (F06-T04): when and why each was kept, a
 * preview drawn by the lesson's own deck (no names, no live answers), and
 * putting one back. The lesson as it is is kept as a version first, so
 * putting one back can itself be undone from here.
 */
function Versions({
  base,
  stamp,
  blocked,
  onRestored,
  onClose,
}: {
  base: string;
  stamp: string;
  /** Why a version cannot be put back just now; null when it can. */
  blocked: string | null;
  onRestored: (done: { updatedAt: string; slides: Slide[] }) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [working, setWorking] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let live = true;
    void api<{ versions: VersionSummary[] }>(`${base}/versions`, { method: "GET" }).then((r) => {
      if (!live) return;
      if (r.ok) setList(r.data.versions);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [base, stamp]);

  const version = list?.find((v) => v.id === shown);
  const slideId = version?.slideIds[Math.min(at, version.slideIds.length - 1)];
  useEffect(() => {
    if (slideId) (frame.current?.contentWindow as DeckWindow | null)?.AloudliDeck?.view?.(slideId);
  }, [slideId]);

  async function restore(v: VersionSummary) {
    if (!window.confirm(`Put back "${WHY_LABEL[v.why]}" (${whenOf(v.at)})? The lesson as it is now is kept as a version, so you can go back to it.`)) return;
    setWorking(true);
    setError(null);
    const r = await api<{ updatedAt: string; slides: Slide[] }>(`${base}/versions`, { method: "POST", json: { restore: v.id, stamp } });
    setWorking(false);
    if (r.ok) onRestored(r.data);
    else setError(r.error);
  }

  return (
    <div className="card card-pad stack-sm" role="region" aria-label="Versions of this lesson">
      <div className="flex items-center gap-2">
        <h3 className="t-subtitle mr-auto">Versions of this lesson</h3>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="t-small text-muted">
        Kept after a build, before a rebuild or an AI rewrite, before you edit again after a break, and when a lesson starts. The last 10 are kept; the ones a lesson was taught from are kept for good.
      </p>
      {error && (
        <p className="t-small text-warn" role="alert">
          {error}
        </p>
      )}
      {!list && !error && <p className="t-small text-muted">Loading…</p>}
      {list && !list.length && <p className="t-small text-muted">No versions kept yet. One is kept the next time the lesson is built, edited after a break or taught.</p>}
      {list && list.length > 0 && (
        <ul className="stack-sm">
          {list.map((v) => (
            <li key={v.id} className={`rounded-[var(--radius)] border p-2 ${v.id === shown ? "border-accent" : "border-line"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="mr-auto text-left"
                  aria-expanded={v.id === shown}
                  onClick={() => {
                    setShown(v.id === shown ? null : v.id);
                    setAt(0);
                  }}
                >
                  <span className="t-body">{WHY_LABEL[v.why]}</span> <span className="t-small text-muted">{whenOf(v.at)} · {v.slideIds.length} slides</span>
                  {v.titles.length > 0 && <span className="t-small block text-muted">{v.titles.join(" · ")}</span>}
                </button>
                {v.taughtAt && <span className="tag tag-info">Taught {whenOf(v.taughtAt)}</span>}
                {v.current && <span className="tag tag-quiet">Same as now</span>}
              </div>
              {v.id === shown && (
                <div className="stack-sm mt-2">
                  <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius)] border border-line bg-sunken">
                    <iframe
                      ref={frame}
                      src={`${base}/deck?version=${encodeURIComponent(v.id)}`}
                      title="This version of the lesson, as the class would see it"
                      className="absolute inset-0 h-full w-full"
                      onLoad={(e) => slideId && (e.currentTarget.contentWindow as DeckWindow | null)?.AloudliDeck?.view?.(slideId)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-ghost btn-sm" disabled={at <= 0} onClick={() => setAt((n) => Math.max(0, n - 1))} aria-label="Previous slide">
                      ‹
                    </button>
                    <span className="t-small text-muted">
                      Slide {Math.min(at, v.slideIds.length - 1) + 1} of {v.slideIds.length}
                    </span>
                    <button className="btn btn-ghost btn-sm" disabled={at >= v.slideIds.length - 1} onClick={() => setAt((n) => Math.min(v.slideIds.length - 1, n + 1))} aria-label="Next slide">
                      ›
                    </button>
                    <button
                      className="btn btn-primary btn-sm ml-auto"
                      disabled={working || v.current || blocked !== null}
                      title={blocked ?? (v.current ? "This is the lesson as it is now." : undefined)}
                      onClick={() => void restore(v)}
                    >
                      {working ? "Putting it back…" : "Put this version back"}
                    </button>
                  </div>
                  {blocked && <p className="t-small text-muted">{blocked}</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The tutor's wish for the slide shown, or for the chosen ones. The wish stays after asking, so the next try can start from it. */
function AskSlide({ busy, count, again, onAsk }: { busy: boolean; count: number; again: boolean; onAsk: (wish: string) => Promise<boolean> }) {
  const [wish, setWish] = useState("");
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (wish.trim()) void onAsk(wish);
      }}
    >
      <div className="flex gap-2">
        <input
          className="field"
          value={wish}
          maxLength={400}
          placeholder={count > 1 ? `Ask the AI to change the ${count} chosen slides, e.g. easier words` : "Ask the AI for a different slide, e.g. a guessing game"}
          aria-label={count > 1 ? `What to change on the ${count} chosen slides` : "What to change on this slide"}
          onChange={(e) => setWish(e.target.value)}
        />
        <button className="btn btn-quiet" disabled={busy || !wish.trim() || !count}>
          {busy ? "Writing…" : again ? "Ask again" : count > 1 ? `Rewrite ${count}` : "Rewrite"}
        </button>
      </div>
      <span className="hint">You see the AI&rsquo;s version first. Nothing changes until you accept it.</span>
    </form>
  );
}

/** A rewrite as the server sends it: the proposal and the lesson's deck with it in place. */
type Proposal = LessonProposal & { deck: string };

/** How the tutor's page reaches into a deck it shows. */
type DeckWindow = Window & {
  AloudliDeck?: { view?: (id: string) => boolean; quality?: () => { id: string; fit: number; scrolls: boolean }[] };
};

/**
 * The AI's version drawn by the lesson's own deck with the proposal in its
 * place, so it looks exactly as it would in the lesson. The deck is the copy
 * without live answers or names, made by the server.
 */
function ProposalPreview({ html, slideId }: { html: string; slideId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = useRef(slideId);
  useEffect(() => {
    shown.current = slideId;
    (frame.current?.contentWindow as DeckWindow | null)?.AloudliDeck?.view?.(slideId);
  }, [slideId]);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius)] border border-accent bg-sunken">
      <iframe
        ref={frame}
        srcDoc={html}
        title="The AI's version of the slide, as the class would see it"
        className="absolute inset-0 h-full w-full"
        onLoad={(e) => (e.currentTarget.contentWindow as DeckWindow | null)?.AloudliDeck?.view?.(shown.current)}
      />
    </div>
  );
}

/**
 * The slides of a proposal too full for the screen, by id, measured the way
 * the lesson's checks measure (F04-T06): in a frame the size of a tutor's
 * screen, out of sight. Empty until measured, and when it could not be.
 */
function useProposalFit(html: string, ids: string[]): Set<string> {
  const [full, setFull] = useState<{ html: string; ids: Set<string> } | null>(null);
  const want = ids.join("|");
  useEffect(() => {
    let over = false;
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: "fixed", left: "-20000px", top: "0", width: "1280px", height: "800px", border: "0", visibility: "hidden", pointerEvents: "none" });
    frame.addEventListener("load", async () => {
      try {
        const win = frame.contentWindow as DeckWindow | null;
        await win?.document.fonts?.ready;
        await new Promise((r) => window.setTimeout(r, 400));
        const asked = new Set(want.split("|"));
        const m = over ? undefined : win?.AloudliDeck?.quality?.().filter((x) => asked.has(x.id) && crowded(x));
        if (m && !over) setFull({ html, ids: new Set(m.map((x) => x.id)) });
      } catch {
        // A measurement helps; the tutor never waits on it.
      } finally {
        frame.remove();
      }
    });
    frame.srcdoc = html;
    document.body.appendChild(frame);
    return () => {
      over = true;
      frame.remove();
    };
  }, [html, want]);
  return full?.html === html ? full.ids : new Set();
}

const NOTE_TAG: Record<LessonProposal["notes"][number]["severity"], string> = { problem: "tag-warn", check: "tag-info", note: "tag-quiet" };
const NOTE_WORD: Record<LessonProposal["notes"][number]["severity"], string> = { problem: "Problem", check: "Check", note: "Note" };
const STATUS_WORD: Record<ProposalItem["status"], string> = { changed: "Changed", new: "New", removed: "Taken out" };

function Notes({ notes }: { notes: LessonProposal["notes"] }) {
  if (!notes.length) return null;
  return (
    <ul className="flex flex-col gap-1">
      {notes.map((n) => (
        <li key={n.text} className="t-small">
          <span className={`tag ${NOTE_TAG[n.severity]} mr-2`}>{NOTE_WORD[n.severity]}</span>
          {n.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * The AI's version of one slide, of several chosen ones or of an activity's
 * slides, with Accept and Discard (F06 PE-04): what changes on each slide and
 * what to look at, each slide shown now and as the AI would have it.
 * `numberOf`: a slide's place in the lesson as the tutor has it now.
 */
function ProposalReview({
  proposal,
  base,
  stamp,
  numberOf,
  disabled,
  onAccept,
  onDiscard,
}: {
  proposal: Proposal;
  base: string;
  stamp: string;
  numberOf: (id: string) => number | undefined;
  disabled: boolean;
  onAccept: () => void;
  onDiscard: () => void;
}) {
  const [pick, setPick] = useState<{ of: Proposal; at: number }>({ of: proposal, at: 0 });
  const at = pick.of === proposal ? Math.min(pick.at, Math.max(0, proposal.items.length - 1)) : 0;
  const item = proposal.items[at];
  const full = useProposalFit(
    proposal.deck,
    proposal.items.filter((i) => i.status !== "removed").map((i) => i.slideId),
  );
  const teaching = proposal.items.some((i) => i.kind === "teaching");
  const count = (s: ProposalItem["status"]) => proposal.items.filter((i) => i.status === s).length;
  const what =
    proposal.scope === "lesson"
      ? "the lesson's slides"
      : proposal.scope === "activity"
      ? "this activity's slides"
      : proposal.scope === "slides"
        ? `the ${proposal.items.length} chosen slides`
        : "this slide";
  const summary = [
    count("changed") && `${count("changed")} changed`,
    count("new") && `${count("new")} new`,
    count("removed") && `${count("removed")} taken out`,
  ].filter(Boolean);
  const label = (i: ProposalItem) => {
    const n = numberOf(i.slideId);
    const s = proposal.slides.find((x) => x.id === i.slideId);
    return n ? `Slide ${n}` : `New: ${s?.title || s?.check?.exercise.title || "slide"}`;
  };
  const itemNotes = item
    ? [
        ...item.notes,
        ...(full.has(item.slideId) ? [{ severity: "problem" as const, text: "It is too full for the screen: its text would be made much smaller to fit." }] : []),
      ]
    : [];
  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius)] border border-accent bg-accent-soft p-3" aria-label="The AI's version">
      <div className="flex flex-col gap-1">
        <h3 className="t-small font-semibold">
          The AI&rsquo;s version of {what}
          {summary.length > 0 && proposal.scope !== "slide" ? `: ${summary.join(", ")}` : ""}
        </h3>
        <p className="t-small">
          {!proposal.items.length
            ? "The AI gave back the same slides."
            : teaching
              ? "It changes what the lesson teaches. Look through it before you accept it."
              : "It changes only how the slides look."}
        </p>
        <Notes notes={proposal.notes} />
      </div>
      {proposal.items.length > 1 && (
        <ol className="flex flex-wrap gap-1" aria-label="Slides in this change">
          {proposal.items.map((i, n) => {
            const worry = i.notes.some((x) => x.severity === "problem") || full.has(i.slideId);
            return (
              <li key={i.slideId}>
                <button
                  className={`btn btn-sm ${n === at ? "btn-quiet" : "btn-ghost"}`}
                  aria-current={n === at ? "true" : undefined}
                  onClick={() => setPick({ of: proposal, at: n })}
                >
                  {label(i)} · {STATUS_WORD[i.status]}
                  {worry ? " ⚠" : ""}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {item && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="label">Now</span>
              {item.status === "new" ? (
                <div className="grid aspect-video place-items-center rounded-[var(--radius)] border border-line bg-sunken t-small text-muted">
                  Not in the lesson yet
                </div>
              ) : (
                <SlidePreview base={base} stamp={stamp} slideId={item.slideId} />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span className="label">The AI&rsquo;s version</span>
              {item.status === "removed" ? (
                <div className="grid aspect-video place-items-center rounded-[var(--radius)] border border-accent bg-sunken t-small text-muted">
                  Taken out of the lesson
                </div>
              ) : (
                <ProposalPreview html={proposal.deck} slideId={item.slideId} />
              )}
            </div>
          </div>
          {item.changed.length > 0 && <p className="t-small">Changes: {item.changed.join(", ")}.</p>}
          <Notes notes={itemNotes} />
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary btn-sm" disabled={disabled || !proposal.items.length} onClick={onAccept}>
          {proposal.items.length > 1 ? "Accept all" : "Accept"}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onDiscard}>
          Discard
        </button>
        <span className="hint ml-auto">
          Written in {(proposal.ms / 1000).toFixed(1)} s. After you accept, Undo takes it back.
        </span>
      </div>
    </section>
  );
}

/**
 * A list typed one item per line. It keeps its own text while the tutor
 * types, so a new empty line or a trailing space is not tidied away under
 * the cursor; the server cleans the list when it is saved.
 */
function LinesField({
  label,
  initial,
  rows = 3,
  onChange,
}: {
  label: string;
  initial: string;
  rows?: number;
  onChange: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <label className="block">
      <span className="label">{label}</span>
      <textarea
        className="field"
        rows={rows}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
      />
    </label>
  );
}

const L = COMPONENT_LIMITS;
const cells = (line: string) => line.split("|").map((c) => c.trim());

/**
 * The slide's component (F04), edited in plain fields: lists one per line,
 * words and tables with "|" between their parts. Kept minimal on purpose -
 * the deck draws them; here the tutor only changes the words.
 */
function ComponentFields({ d, set, teaching = false }: { d: Draft; set: (patch: Partial<Draft>) => void; teaching?: boolean }) {
  switch (d.layout) {
    case "concept":
    case "discussion":
    case "recap":
    case "reading":
      return (
        <>
          {d.layout === "reading" && (
            <label className="block">
              <span className="label">Text to read</span>
              <textarea
                className="field"
                rows={4}
                maxLength={L.passage}
                value={d.passage ?? ""}
                onChange={(e) => set({ passage: e.target.value })}
              />
            </label>
          )}
          <LinesField
            label={
              d.layout === "reading"
                ? "Questions about it (one per line)"
                : d.layout === "discussion"
                  ? "Questions to talk about (one per line)"
                  : "Points (one per line)"
            }
            initial={(d.points ?? []).join("\n")}
            onChange={(text) => set({ points: text.split("\n") })}
          />
        </>
      );
    case "vocab":
      return (
        <LinesField
          label="Words: word | meaning | emoji (one per line)"
          rows={4}
          initial={(d.terms ?? []).map((t) => [t.word, t.meaning ?? "", t.emoji ?? ""].join(" | ")).join("\n")}
          onChange={(text) =>
            set({
              terms: text.split("\n").map((line) => {
                const [word = "", meaning = "", emoji = ""] = cells(line);
                return { word, ...(meaning && { meaning }), ...(emoji && { emoji }) };
              }),
            })
          }
        />
      );
    case "dialogue":
      return (
        <LinesField
          label="Lines: who: what they say (one per line)"
          rows={4}
          initial={(d.lines ?? []).map((l) => `${l.who}: ${l.line}`).join("\n")}
          onChange={(text) =>
            set({
              lines: text.split("\n").map((line) => {
                const at = line.indexOf(":");
                return at < 0 ? { who: "", line: line.trim() } : { who: line.slice(0, at).trim(), line: line.slice(at + 1).trim() };
              }),
            })
          }
        />
      );
    case "compare":
      return (
        <LinesField
          label={`Table: headings on the first line, then one row per line, cells with | between (up to ${L.table.cols} columns)`}
          rows={4}
          initial={d.table ? [d.table.head, ...d.table.rows].map((r) => r.join(" | ")).join("\n") : ""}
          onChange={(text) => {
            const [head = "", ...rows] = text.split("\n");
            set({ table: { head: cells(head), rows: rows.map(cells) } });
          }}
        />
      );
    case "check":
      return d.check ? (
        <CheckFields check={d.check} teaching={teaching} onChange={(exercise) => set({ check: { ...d.check!, exercise } })} />
      ) : null;
    default:
      return null;
  }
}

/**
 * The quiz on a check slide: the same exercise homework plays, edited round
 * by round. Changing it makes a new version of the check when saved; answers
 * already given stay with the version they answered.
 */
function CheckFields({ check, teaching, onChange }: { check: LiveCheck; teaching: boolean; onChange: (exercise: Exercise) => void }) {
  const ex = check.exercise;
  const problems = exerciseProblems(ex);
  // One round changed, the others as they are. The kind never changes here.
  const round = (i: number, patch: Record<string, unknown>) =>
    onChange({ ...ex, rounds: (ex.rounds as Record<string, unknown>[]).map((r, n) => (n === i ? { ...r, ...patch } : r)) } as Exercise);
  const remove = (i: number) => onChange({ ...ex, rounds: (ex.rounds as unknown[]).filter((_, n) => n !== i) } as Exercise);
  const picks = (i: number, r: { options: string[]; answer: number }) => (
    <div className="grid gap-2 sm:grid-cols-3">
      {r.options.map((o, k) => (
        <label key={k} className="flex items-center gap-1">
          <input type="radio" name={`${check.id}-${i}`} checked={r.answer === k} onChange={() => round(i, { answer: k })} aria-label="The right one" />
          <input
            className="field"
            value={o}
            maxLength={40}
            onChange={(e) => round(i, { options: r.options.map((x, n) => (n === k ? e.target.value : x)) })}
          />
        </label>
      ))}
    </div>
  );
  const removeButton = (i: number) => (
    <button className="btn btn-ghost btn-sm self-start" onClick={() => remove(i)}>
      Remove
    </button>
  );
  return (
    <div className="rounded-[var(--radius)] bg-sunken p-3 stack-sm">
      <div className="flex flex-wrap items-center gap-2 t-small">
        <span className="font-medium">Quiz</span>
        <span className="t-muted">
          version {check.version} · {check.mode === "check" ? "answered alone first" : "practice, with hints"}
        </span>
      </div>
      {teaching && (
        <p className="note t-small">
          A lesson from these slides is going on now. A change here makes a new version of the quiz: answers already given stay with this one,
          and the lesson screen needs reloading before the new version can be answered.
        </p>
      )}
      <input
        className="field"
        value={ex.title}
        maxLength={L.check.title}
        onChange={(e) => onChange({ ...ex, title: e.target.value })}
        aria-label="Quiz title"
      />
      {ex.kind === "catch" && (
        <input
          className="field"
          value={ex.rule}
          maxLength={70}
          placeholder="Which ones to keep"
          onChange={(e) => onChange({ ...ex, rule: e.target.value })}
        />
      )}
      <ol className="stack-sm t-small">
        {ex.kind === "choose" &&
          ex.rounds.map((r, i) => (
            <li key={i} className="stack-sm">
              <input className="field" value={r.sentence} maxLength={160} onChange={(e) => round(i, { sentence: e.target.value })} aria-label="Sentence with ___" />
              {picks(i, r)}
              {removeButton(i)}
            </li>
          ))}
        {ex.kind === "words" &&
          ex.rounds.map((r, i) => (
            <li key={i} className="stack-sm">
              <input className="field" value={r.meaning} maxLength={160} onChange={(e) => round(i, { meaning: e.target.value })} aria-label="Meaning" />
              {picks(i, r)}
              {removeButton(i)}
            </li>
          ))}
        {(ex.kind === "questions" || ex.kind === "recall") &&
          ex.rounds.map((r, i) => (
            <li key={i} className="stack-sm">
              <input className="field" value={r.question} maxLength={160} onChange={(e) => round(i, { question: e.target.value })} aria-label="Question" />
              {picks(i, r)}
              {removeButton(i)}
            </li>
          ))}
        {ex.kind === "build" && (
          <li>
            <LinesField
              label="Sentences, in the right order (one per line)"
              initial={ex.rounds.map((r) => r.answer.join(" ")).join("\n")}
              onChange={(text) =>
                onChange({
                  ...ex,
                  rounds: text
                    .split("\n")
                    .filter((line) => line.trim())
                    .map((line, i) => ({ answer: line.split(/\s+/).filter(Boolean), why: ex.rounds[i]?.why ?? "" })),
                })
              }
            />
          </li>
        )}
        {ex.kind === "catch" &&
          ex.rounds.map((r, i) => (
            <li key={i} className="flex items-center gap-2">
              <input className="field" value={r.word} maxLength={24} onChange={(e) => round(i, { word: e.target.value })} aria-label="Word" />
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={r.keep} onChange={(e) => round(i, { keep: e.target.checked })} />
                keep
              </label>
              {removeButton(i)}
            </li>
          ))}
        {ex.kind === "order" &&
          ex.rounds.map((r, i) => (
            <li key={i}>
              <LinesField
                label="In the order they happened (one per line)"
                initial={r.events.join("\n")}
                onChange={(text) => round(i, { events: text.split("\n").filter((x) => x.trim()) })}
              />
            </li>
          ))}
      </ol>
      {problems.length > 0 && <p className="note note-warn t-small">This quiz cannot be marked yet: {problems.join("; ")}.</p>}
      <span className="hint">The same task as homework, marked the same way. A change makes a new version when you save.</span>
    </div>
  );
}

/**
 * Which sheets this lesson prints: a tick per kind. Match and reading on an
 * older lesson are written when ticked, which takes a few seconds.
 */
function SheetPicker({
  card,
  planId,
  busy,
  disabled,
  onSave,
}: {
  card: PlanCard;
  planId: string;
  busy: boolean;
  disabled: boolean;
  onSave: (kinds: SheetKind[]) => Promise<unknown>;
}) {
  const [on, setOn] = useState<SheetKind[]>(chosenKinds(card));
  const saved = chosenKinds(card);
  const changed = on.length !== saved.length || on.some((k) => !saved.includes(k));
  const has = new Set(card.materials?.sheets.map((s) => s.kind));
  // The word search is made from the words on the spot; the rest come with the lesson.
  const toWrite = on.filter((k) => k !== "wordsearch" && !has.has(k));
  const coloring = card.materials?.sheets.find((s) => s.kind === "coloring");

  return (
    <section className="card card-pad stack-sm">
      <h2 className="font-semibold">Sheets to print</h2>
      <p className="t-small t-muted">Tick the ones you want for this lesson. Each is one A4 page.</p>
      <ul className="stack-sm">
        {sheetKindsFor(card).map((k) => (
          <li key={k}>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={on.includes(k)}
                disabled={disabled}
                onChange={(e) => setOn(e.target.checked ? [...on, k] : on.filter((x) => x !== k))}
              />
              <span>
                <span className="font-medium">{SHEET_LABEL[k].name}</span>
                <span className="t-small t-muted"> - {SHEET_LABEL[k].what}</span>
                {k === "coloring" && coloring && !coloring.image && (
                  <span className="t-small t-muted"> (the word in outline, no drawing)</span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {changed ? (
        <button className="btn btn-primary self-start" disabled={disabled || on.length === 0} onClick={() => void onSave(on)}>
          {busy ? (toWrite.length ? "Writing the new sheets…" : "Saving…") : toWrite.length ? "Save and write the new sheets" : "Save"}
        </button>
      ) : (
        <a
          href={`/api/plans/${planId}/cards/${card.id}/deck?print=1`}
          target="_blank"
          rel="noopener"
          className={`btn btn-quiet self-start ${on.length === 0 ? "pointer-events-none opacity-50" : ""}`}
        >
          Print {on.length} {on.length === 1 ? "sheet" : "sheets"}
        </a>
      )}
      {changed && toWrite.length > 0 && (
        <span className="hint">This lesson was made before these sheets existed: writing them takes about half a minute.</span>
      )}
      <span className="hint">A4. The ticked ones are in the offline file too, behind its &ldquo;Print sheets&rdquo; button.</span>
    </section>
  );
}
