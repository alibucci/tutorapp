"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import type { LessonHit, NextLessonTarget, ResourceHit } from "@/lib/resourceDiscovery";

type Learner = { id: string; name: string; next?: { topic: string } };
type Found = { query: string[]; resources: ResourceHit[]; lessons: LessonHit[]; next?: NextLessonTarget };

const ATTACH_MAX = 5;

/**
 * Find materials (FF-008), on Resources: the tutor says what they need - or
 * starts from a learner's next lesson - and gets their own resources, their
 * agency's shared ones and lessons they already have, each with the reason it
 * came up. Nothing is sent to a model; a resource can be opened (FF-007) and
 * put on the learner's next lesson, a lesson copied into their plan.
 */
export function ResourceFinder({ learners }: { learners: Learner[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [studentId, setStudentId] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);
  const [attached, setAttached] = useState<string[]>([]);
  const learner = learners.find((l) => l.id === studentId);
  const first = learner?.name.split(" ")[0];

  async function search(text = q, who = studentId) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setNote(null);
    const res = await api<Found>("/api/resources/discover", { method: "POST", json: { q: text, ...(who && { studentId: who }) } });
    setBusy(false);
    if (!res.ok) {
      setFound(null);
      setNote({ kind: "warn", text: res.error });
      return;
    }
    setFound(res.data);
    setAttached(res.data.next?.resources.map((r) => r.id) ?? []);
  }

  async function attach(hit: ResourceHit) {
    const next = found?.next;
    if (!next || busy) return;
    if (attached.length >= ATTACH_MAX) {
      setNote({ kind: "warn", text: `That lesson already has ${ATTACH_MAX} resources. Remove one on the lesson first.` });
      return;
    }
    setBusy(true);
    setNote(null);
    const current = next.resources.filter((r) => attached.includes(r.id));
    const res = await api<{ resources: { id: string }[] }>(`/api/plans/${next.planId}/cards/${next.cardId}/resources`, {
      method: "PUT",
      json: { resources: [...current, { id: hit.id, use: hit.access === "shared" ? "supplement" : "optional" }] },
    });
    setBusy(false);
    if (!res.ok) {
      setNote({ kind: "warn", text: res.error });
      return;
    }
    const ids = res.data.resources.map((r) => r.id);
    if (!ids.includes(hit.id)) {
      setNote({ kind: "warn", text: "That resource is not for this learner's plan, so it was not attached." });
      return;
    }
    setFound({ ...found!, next: { ...next, resources: res.data.resources as NextLessonTarget["resources"] } });
    setAttached(ids);
    setNote({ kind: "ok", text: `Attached to "${next.topic}". The next build of that lesson uses it.` });
  }

  async function copyLesson(hit: LessonHit) {
    const next = found?.next;
    if (!next || busy) return;
    setBusy(true);
    setNote(null);
    const res = await api<{ id: string }>(`/api/plans/${next.planId}/cards`, {
      method: "POST",
      json: { copyFrom: { planId: hit.planId, cardId: hit.cardId } },
    });
    if (!res.ok) {
      setBusy(false);
      setNote({ kind: "warn", text: res.error });
      return;
    }
    router.push(`/plans/${next.planId}/${res.data.id}`);
  }

  const empty = found && !found.resources.length && !found.lessons.length;

  return (
    <section className="v2-finder" aria-labelledby="finder-title">
      <div className="stack-sm">
        <h2 id="finder-title" className="t-subtitle">
          Find materials
        </h2>
        <p className="t-small t-muted">
          Searches your resources, the ones shared with your agency and the lessons you already have. Your files stay here: nothing is
          sent to an AI.
        </p>
      </div>
      <form
        className="v2-finder-form"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input
          type="search"
          className="field"
          value={q}
          maxLength={300}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Topic, words or goal: animals on the farm, past simple…"
          aria-label="What are you looking for?"
        />
        {learners.length > 0 && (
          <select className="field" value={studentId} onChange={(e) => setStudentId(e.target.value)} aria-label="For which learner">
            <option value="">For any learner</option>
            {learners.map((l) => (
              <option key={l.id} value={l.id}>
                For {l.name}
              </option>
            ))}
          </select>
        )}
        <button className="btn btn-primary" disabled={busy || !q.trim()}>
          {busy ? "Searching…" : "Find"}
        </button>
      </form>
      {learners.some((l) => l.next) && !found && (
        <div className="flex flex-wrap gap-2" aria-label="Start from a learner's next lesson">
          {learners
            .filter((l) => l.next)
            .slice(0, 4)
            .map((l) => (
              <button
                key={l.id}
                type="button"
                className="v2-chip v2-chip-sm"
                onClick={() => {
                  setQ(l.next!.topic);
                  setStudentId(l.id);
                  void search(l.next!.topic, l.id);
                }}
              >
                {l.name.split(" ")[0]}&rsquo;s next lesson: {l.next!.topic}
              </button>
            ))}
        </div>
      )}
      {note && (
        <p className={`note ${note.kind === "ok" ? "note-accent" : "note-warn"} t-small`} role="status">
          {note.text}
        </p>
      )}
      {empty && (
        <p className="note note-quiet t-small" role="status">
          Nothing in your resources or lessons matches &ldquo;{found.query.join(" ")}&rdquo;. Try other words, or add a resource.
        </p>
      )}
      {found && !found.query.length && <p className="note note-quiet t-small">Use a word or two about the topic.</p>}
      {found && (found.resources.length > 0 || found.lessons.length > 0) && (
        <div className="stack">
          {learner && (
            <p className="t-small t-muted">
              {found.next ? (
                <>
                  For {first}: <strong>Attach</strong> puts a resource on the next lesson, &ldquo;{found.next.topic}&rdquo;.
                </>
              ) : (
                <>{first} has no planned lesson to attach to yet.</>
              )}
            </p>
          )}
          {found.resources.length > 0 && (
            <div className="stack-sm">
              <h3 className="t-eyebrow">Resources</h3>
              <ul className="v2-finder-list">
                {found.resources.map((r) => (
                  <li key={r.id} className="v2-finder-hit">
                    <div className="min-w-0 space-y-1">
                      <Link href={`/resources/${r.id}`} className="font-semibold hover:underline">
                        {r.title}
                        {r.edition && <span className="t-muted font-normal"> · {r.edition}</span>}
                      </Link>
                      <p className="t-small t-muted">
                        {r.access === "shared" ? "Shared with your agency · supplement only" : "Yours"}
                        {" · "}
                        {r.sourceKind === "file" ? (r.format ?? "file").toUpperCase() : r.sourceKind === "book" ? "Book, details only" : "Video, details only"}
                        {" · "}version {r.revision}
                        {r.place && ` · best match ${r.place}`}
                      </p>
                      <p className="t-small">{r.why}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link className="btn btn-soft btn-sm" href={`/resources/${r.id}`}>
                        View
                      </Link>
                      {found.next &&
                        (attached.includes(r.id) ? (
                          <span className="t-small t-muted self-center">On the lesson</span>
                        ) : (
                          <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void attach(r)}>
                            Attach
                          </button>
                        ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {found.lessons.length > 0 && (
            <div className="stack-sm">
              <h3 className="t-eyebrow">Lessons you already have</h3>
              <ul className="v2-finder-list">
                {found.lessons.map((l) => (
                  <li key={`${l.planId}-${l.cardId}`} className="v2-finder-hit">
                    <div className="min-w-0 space-y-1">
                      <Link href={`/plans/${l.planId}/${l.cardId}`} className="font-semibold hover:underline">
                        {l.topic}
                      </Link>
                      <p className="t-small t-muted">
                        {l.slides} slides{l.level && ` · ${l.level}`}
                      </p>
                      <p className="t-small">{l.why}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link className="btn btn-soft btn-sm" href={`/plans/${l.planId}/${l.cardId}`}>
                        Open
                      </Link>
                      {found.next && (
                        <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void copyLesson(l)}>
                          Use in {first}&rsquo;s plan
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
