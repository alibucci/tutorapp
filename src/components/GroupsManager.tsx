"use client";

import { FaceIcon } from "@/components/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LessonTimesFields, timesComplete, timesDraftOf, timesOf } from "@/components/LessonTimesFields";
import { ScheduleDates } from "@/components/ScheduleDates";
import { api } from "@/lib/api";
import { GROUP_MAX, GROUP_MIN, GROUP_NAME_MAX, GROUP_OBJECTIVES_MAX } from "@/lib/groupRules";
import { filterGroups, groupOverview, meetsOn, namesText, type GroupItem, type GroupShelf } from "@/lib/groupList";
import type { LessonPlan, StudentGroup } from "@/lib/types";
import { useClientNow } from "@/lib/useClientNow";

type Kid = { id: string; name: string };

/**
 * Groups (UI/UX V2, prototype 16): one line of how many, then the groups as
 * cards - who is in each, when it meets, how far its plan is taught and what
 * to do next. Make a group sits behind one button. Nothing here says a
 * group lesson records: that is checked when it starts, child by child.
 */
export function GroupsBrowser({ items, students }: { items: GroupItem[]; students: Kid[] }) {
  const router = useRouter();
  const now = useClientNow();
  const day = now?.getDay() ?? null;
  const [making, setMaking] = useState(items.length === 0);
  const [shelf, setShelf] = useState<GroupShelf>("active");
  const [query, setQuery] = useState("");
  const shown = filterGroups(items, { shelf, query, day });
  const counts = groupOverview(items, day);
  const archived = items.filter((g) => g.archived).length;
  const canMake = students.length >= GROUP_MIN;

  return (
    <div className="stack">
      <div className="v2-head">
        <p className="t-small t-muted" aria-live="polite">
          {counts.groups} {counts.groups === 1 ? "group" : "groups"} · {counts.children}{" "}
          {counts.children === 1 ? "child" : "children"} in them
          {now && ` · ${counts.today} meeting today`}
        </p>
        {canMake && !making && (
          <button type="button" className="btn btn-primary" onClick={() => setMaking(true)}>
            + Make a group
          </button>
        )}
      </div>

      {!canMake && <p className="note note-quiet">A group needs at least {GROUP_MIN} children on your list.</p>}

      {making && canMake && (
        <section className="card card-pad stack" aria-labelledby="make-group">
          <h2 id="make-group" className="t-subtitle">
            Make a group
          </h2>
          <GroupForm
            students={students}
            onDone={(id) => {
              setMaking(false);
              if (id) router.push(`/groups/${id}`);
              else router.refresh();
            }}
            onCancel={items.length ? () => setMaking(false) : undefined}
          />
        </section>
      )}

      {items.length > 0 && (
        <>
          <div className="v2-tabs" role="tablist" aria-label="Groups">
            <button type="button" role="tab" aria-selected={shelf === "active"} onClick={() => setShelf("active")}>
              Active ({items.length - archived})
            </button>
            {archived > 0 && (
              <button type="button" role="tab" aria-selected={shelf === "archived"} onClick={() => setShelf("archived")}>
                Archived ({archived})
              </button>
            )}
          </div>
          {items.length > 4 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a group or a child"
              aria-label="Find a group or a child"
              className="field"
            />
          )}
          {shown.length === 0 ? (
            <p className="t-small t-muted">{query ? "No group matches." : "No groups here."}</p>
          ) : (
            <ul className="stack" aria-label="Groups">
              {shown.map((g) => (
                <GroupCard key={g.id} group={g} today={meetsOn(g, day)} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function GroupCard({ group: g, today }: { group: GroupItem; today: { meets: boolean; at?: string } }) {
  const plan = g.plan;
  const share = plan && plan.planned ? Math.round((plan.taught / plan.planned) * 100) : 0;
  const lessonHref = `/lesson/new?group=${g.id}`;
  return (
    <li className={today.meets && !g.archived ? "card card-focus card-pad" : "card card-pad"}>
      <div className="v2-group-card">
        <span className="v2-faces" aria-hidden>
          {g.members.slice(0, 4).map((m) => (
            <FaceIcon key={m.id} face={m.face ?? { name: m.name }} className="v2-who-avatar" />
          ))}
          {g.members.length > 4 && <span className="v2-who-avatar">+{g.members.length - 4}</span>}
        </span>
        <span className="min-w-0">
          <Link href={`/groups/${g.id}`} className="t-subtitle hover:underline">
            {g.name}
          </Link>
          <span className="block t-small t-muted">
            {namesText(g.members.map((m) => m.name)) || "No children"}
            {g.times && ` · ${g.times}`}
          </span>
          {g.objectives && <span className="block t-caption t-muted mt-1">Together: {g.objectives}</span>}
        </span>
        <span className="v2-group-go">
          {g.archived ? null : g.tooFew ? (
            <Link href={`/groups/${g.id}?tab=settings`} className="btn btn-soft btn-sm">
              Add a child
            </Link>
          ) : today.meets ? (
            <Link href={lessonHref} className="btn btn-primary">
              Start{today.at && ` · today ${today.at}`}
            </Link>
          ) : (
            <Link href={lessonHref} className="btn btn-quiet btn-sm">
              New lesson
            </Link>
          )}
        </span>
      </div>

      <div className="v2-group-foot">
        {g.tooFew && !g.archived ? (
          <span className="v2-state v2-state-warn">Only {g.members.length} left: add a child to teach it again</span>
        ) : plan ? (
          <span className="v2-group-plan">
            <span className="t-small">
              {plan.taught} of {plan.planned} planned lessons taught
              {plan.next && (
                <>
                  {" "}
                  · next: {plan.next.topic}{" "}
                  <span className={`v2-state v2-state-${plan.next.ready.tone}`}>{plan.next.ready.text}</span>
                </>
              )}
            </span>
            {plan.planned > 0 && (
              <span className="v2-progress" aria-hidden>
                <span style={{ width: `${share}%` }} />
              </span>
            )}
          </span>
        ) : (
          <span className="t-small t-muted">
            {g.lessons ? `${g.lessons} ${g.lessons === 1 ? "lesson" : "lessons"} taught · no plan yet` : "No lessons yet · no plan yet"}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-1">
          {g.archived ? (
            <RestoreButton id={g.id} />
          ) : plan ? (
            <Link href={`/plans/${plan.id}`} className="btn btn-ghost btn-sm">
              Plan
            </Link>
          ) : (
            !g.tooFew && <MakeGroupPlan groupId={g.id} />
          )}
          <Link href={`/groups/${g.id}`} className="btn btn-ghost btn-sm">
            Open
          </Link>
        </span>
      </div>
    </li>
  );
}

/** A plan for the group: the API hands back the open one if there is one already. */
export function MakeGroupPlan({ groupId, primary = false }: { groupId: string; primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className={primary ? "btn btn-primary" : "btn btn-soft btn-sm"}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await api<LessonPlan>("/api/plans", { method: "POST", json: { groupId } });
          if (!result.ok) {
            setBusy(false);
            setError(result.error);
            return;
          }
          router.push(`/plans/${result.data.id}`);
        }}
      >
        {busy ? "Making…" : "Make a plan"}
      </button>
      {error && <span className="t-small text-warn">{error}</span>}
    </>
  );
}

export function RestoreButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api(`/api/groups/${id}`, { method: "PATCH", json: { archived: false } });
        setBusy(false);
        router.refresh();
      }}
    >
      {busy ? "Restoring…" : "Restore"}
    </button>
  );
}

/** Make or change a group: its name, its children, what they work on together and when they meet. */
export function GroupForm({
  group,
  students,
  onDone,
  onCancel,
}: {
  group?: StudentGroup;
  students: Kid[];
  /** The new group's id, when one was made. */
  onDone: (id?: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(group?.name ?? "");
  const [objectives, setObjectives] = useState(group?.objectives ?? "");
  const [times, setTimes] = useState(() => timesDraftOf(group?.lessonTimes));
  const [ids, setIds] = useState<string[]>(
    (group?.studentIds ?? []).filter((id) => students.some((s) => s.id === id)),
  );
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooFew = ids.length < GROUP_MIN;
  const tooMany = ids.length > GROUP_MAX;
  const q = find.trim().toLowerCase();
  const listed = students.filter((s) => ids.includes(s.id) || !q || s.name.toLowerCase().includes(q));

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const result = await api<StudentGroup>(group ? `/api/groups/${group.id}` : "/api/groups", {
      method: group ? "PATCH" : "POST",
      json: body,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone(group ? undefined : result.data?.id);
  }

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        // Dated changes are made one at a time below the fields; the save
        // carries the latest ones, never the ones this form first read.
        void save({
          name,
          studentIds: ids,
          objectives,
          lessonTimes: timesOf({ ...times, kept: timesDraftOf(group?.lessonTimes).kept }),
        });
      }}
    >
      <label className="block">
        <span className="label">Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={GROUP_NAME_MAX}
          placeholder="Tuesday, little ones"
          required
          className="field"
        />
      </label>
      <fieldset className="stack-sm">
        <legend className="label">
          Children{" "}
          <span className="t-muted font-medium">
            · {GROUP_MIN} to {GROUP_MAX}, the most one group lesson can follow
          </span>
        </legend>
        {students.length > 8 && (
          <input
            type="search"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Find a child"
            aria-label="Find a child"
            className="field"
          />
        )}
        <div className="v2-chips">
          {listed.map((s) => {
            const on = ids.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                className={on ? "v2-chip v2-chip-on" : "v2-chip"}
                onClick={() => setIds((prev) => (on ? prev.filter((id) => id !== s.id) : [...prev, s.id]))}
              >
                {s.name}
              </button>
            );
          })}
        </div>
        <span className="t-caption t-muted" aria-live="polite">
          {ids.length} picked
        </span>
      </fieldset>
      <label className="block">
        <span className="label">
          Shared objectives <span className="t-muted font-medium">· optional</span>
        </span>
        <textarea
          value={objectives}
          onChange={(e) => setObjectives(e.target.value)}
          maxLength={GROUP_OBJECTIVES_MAX}
          rows={2}
          placeholder="Talk about their week in full sentences"
          className="field"
        />
        <span className="block t-caption t-muted mt-1">
          What the group works on together. Each child&apos;s own needs stay on their page.
        </span>
      </label>
      <details className="v2-more" open={times.slots.length > 0}>
        <summary>When the group meets</summary>
        <LessonTimesFields draft={times} onChange={setTimes} legend="Usual lesson times (optional)" />
        {group?.lessonTimes && <ScheduleDates target={{ kind: "group", id: group.id }} times={group.lessonTimes} />}
      </details>
      {tooMany && <p className="note note-warn">At most {GROUP_MAX} children in a group.</p>}
      {error && <p className="note note-warn">{error}</p>}
      <div className="v2-form-actions">
        {group && (
          <button type="button" className="btn btn-ghost mr-auto" disabled={busy} onClick={() => void save({ archived: true })}>
            Archive group
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || tooFew || tooMany || !name.trim() || !timesComplete(times)}
        >
          {busy ? "Saving…" : group ? "Save" : "Make the group"}
        </button>
      </div>
    </form>
  );
}
