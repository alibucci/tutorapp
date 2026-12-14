"use client";

import { FaceIcon } from "@/components/ui";
import { faceOf } from "@/lib/avatarLook";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SwitchField } from "@/components/ChipChoice";
import { LessonCycle } from "@/components/LessonCycle";
import { lessonCycle } from "@/lib/lessonCycle";
import { lessonTimesText } from "@/lib/lessonTimes";
import {
  DEFAULT_LANGUAGE,
  LESSON_LANGUAGES,
  type Lesson,
  type LessonMode,
  type Student,
} from "@/lib/types";

type SavedGroup = { id: string; name: string; studentIds: string[] };

export function NewLessonForm({
  students,
  groups,
  fromPlan,
  studentId: firstStudent,
  groupId,
  plans,
  photos = false,
}: {
  students: Student[];
  /** Whether learners' photos may show (F01-T14); drawn faces always do. */
  photos?: boolean;
  /** Saved groups; undefined where the feature is not open to this tutor. */
  groups?: SavedGroup[];
  /** Taught from a plan card: its children and title, filled in. */
  fromPlan?: { planId: string; cardId: string; title: string; studentIds: string[] };
  /** Opened from a student's page: that child picked already. */
  studentId?: string;
  /** Opened from a group: that group picked already. */
  groupId?: string;
  /** Open plans by student or group id, with their next lesson; undefined where plans are not open. */
  plans?: Record<string, { planId: string; next?: { id: string; topic: string; ready: string; materials: boolean } }>;
}) {
  const router = useRouter();
  const startGroup = fromPlan ? undefined : groups?.find((g) => g.id === groupId);
  const firstIds = fromPlan?.studentIds ?? startGroup?.studentIds;
  const [title, setTitle] = useState(fromPlan?.title ?? startGroup?.name ?? "");
  const [studentId, setStudentId] = useState(firstIds?.[0] ?? firstStudent ?? students[0]?.id ?? "");
  /** The other children, when it is a group lesson. */
  const [others, setOthers] = useState<string[]>(firstIds?.slice(1) ?? []);
  const [isGroup, setIsGroup] = useState((firstIds?.length ?? 0) > 1);
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<LessonMode>("online");
  const [language, setLanguage] = useState<string>(DEFAULT_LANGUAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addingStudent = studentId === "" || students.length === 0;
  /** New student, from the tile or the button by the heading: the name field, in view. */
  function startNewStudent() {
    setIsGroup(false);
    setStudentId("");
    window.requestAnimationFrame(() => {
      const field = document.getElementById("new-student-name");
      field?.scrollIntoView({ block: "center", behavior: "smooth" });
      field?.focus({ preventScroll: true });
    });
  }
  const selected = students.find((s) => s.id === studentId);
  const groupIds = isGroup ? [studentId, ...others.filter((id) => id !== studentId)] : [];
  const inGroup = students.filter((s) => groupIds.includes(s.id));
  const groupReady = groupIds.length > 1;
  const noConsent = inGroup.filter((s) => !s.recordingConsent);
  const usableGroups = (groups ?? []).filter((g) => g.studentIds.length > 1);

  /** One tap: the group's children, as a group lesson. */
  function pickGroup(group: SavedGroup) {
    setIsGroup(true);
    setStudentId(group.studentIds[0]);
    setOthers(group.studentIds.slice(1));
    if (!title.trim()) setTitle(group.name);
  }
  const pickedGroup = usableGroups.find(
    (g) =>
      isGroup &&
      g.studentIds.length === groupIds.length &&
      g.studentIds.every((id) => groupIds.includes(id)),
  );

  // The plan of whoever is picked: a saved group's, or the one child's.
  const planNow = plans ? (pickedGroup ? plans[pickedGroup.id] : !isGroup && studentId ? plans[studentId] : undefined) : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      let id = studentId;

      if (addingStudent) {
        const res = await fetch("/api/students", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: newName }),
        });
        if (!res.ok) throw new Error("Could not create the student.");
        id = ((await res.json()) as Student).id;
      }

      const res = await fetch("/api/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(groupReady
            ? { title, language, studentIds: groupIds, ...(pickedGroup && { studentGroupId: pickedGroup.id }) }
            : { title, mode, language, studentId: id }),
          ...(fromPlan && { planCard: { planId: fromPlan.planId, cardId: fromPlan.cardId } }),
        }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? "Could not create the lesson.");
      }

      const lesson = (await res.json()) as Lesson;
      router.push(`/lesson/${lesson.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const q = query.trim().toLowerCase();
  const shown = q ? students.filter((s) => s.name.toLowerCase().includes(q)) : students;
  const first = (name: string) => name.split(/\s+/)[0];
  // What recording will do, said once and briefly: the facts of consent, no promise beyond them.
  const recording: [string, string] = addingStudent
    ? ["Your voice only", "Consent is set later, in the student's Settings."]
    : groupReady
      ? noConsent.length
        ? [
            "Your voice only",
            `No consent on file for ${noConsent.map((s) => first(s.name)).join(", ")}, so no transcript. Each child's summary comes from your debrief.`,
          ]
        : ["Everyone's voices will be recorded", "Consent is on file for all of them. Only the words are kept, never the audio."]
      : selected?.recordingConsent
        ? ["Both voices will be recorded", `${selected.recordingConsent.grantedBy} agreed in writing. Only the words are kept, never the audio.`]
        : ["Your voice only", `No consent on file for ${selected ? first(selected.name) : "this student"}.`];
  const languageLabel = LESSON_LANGUAGES.find((l) => l.tag === language)?.label ?? language;

  return (
    <form onSubmit={submit} className="stack-lg v2-newlesson">
      <LessonCycle stages={lessonCycle(null, "prepare")} />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="t-display">New lesson</h1>
          <p className="t-body t-muted mt-2">Thirty seconds of setup, then nothing else until the lesson ends.</p>
        </div>
        <Link href="/" className="btn btn-ghost">
          Cancel
        </Link>
      </header>

      <section className="space-y-3" aria-labelledby="who-title">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="who-title" className="t-title">
            Who
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {groups && (
              <Link href="/groups" className="t-small underline">
                {usableGroups.length ? "Manage groups" : "Make a group"}
              </Link>
            )}
            {/* The same New student as the last tile, up here once the list is
                long enough for that tile to be out of sight (FF-015). */}
            {students.length > 3 && (
              <button type="button" className="btn btn-soft btn-sm" aria-pressed={addingStudent} onClick={startNewStudent}>
                + New student
              </button>
            )}
          </div>
        </div>
        {students.length > 6 && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a student"
            aria-label="Find a student"
            className="field"
          />
        )}
        <div className="v2-who" role="radiogroup" aria-label="Who the lesson is with">
          {usableGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={pickedGroup?.id === g.id}
              onClick={() => pickGroup(g)}
              className="v2-who-card"
            >
              <span className="v2-who-avatar" aria-hidden>
                {g.name.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold truncate">{g.name}</span>
                <span className="block t-caption t-muted">Group · {g.studentIds.length} children</span>
              </span>
            </button>
          ))}
          {shown.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={!pickedGroup && !isGroup && studentId === s.id}
              onClick={() => {
                setIsGroup(false);
                setStudentId(s.id);
              }}
              className="v2-who-card"
            >
              <FaceIcon face={faceOf("student", s, photos)} className="v2-who-avatar" />
              <span className="min-w-0">
                <span className="block font-semibold truncate">{s.name}</span>
                <span className="block t-caption t-muted truncate">
                  {s.lessonTimes?.slots.length ? lessonTimesText(s.lessonTimes) : "No usual time set"}
                </span>
              </span>
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={addingStudent}
            onClick={startNewStudent}
            className="v2-who-card v2-who-new"
          >
            <span className="v2-who-avatar" aria-hidden>
              +
            </span>
            <span className="font-semibold">New student</span>
          </button>
        </div>
        {q && shown.length === 0 && <p className="t-small t-muted">No student called &ldquo;{query}&rdquo;.</p>}

        {!addingStudent && students.length > 1 && (
          <div className="space-y-2">
            <SwitchField
              label="More than one child"
              hint="Several children in the room, one microphone. Each gets their own summary and homework."
              checked={isGroup}
              onChange={setIsGroup}
            />
            {isGroup && (
              <fieldset className="space-y-1.5 pl-14">
                <legend className="label">Who else is in the lesson with {selected ? first(selected.name) : "them"}?</legend>
                {students
                  .filter((s) => s.id !== studentId)
                  .map((s) => (
                    <label key={s.id} className="flex items-center gap-2 t-small">
                      <input
                        type="checkbox"
                        checked={others.includes(s.id)}
                        onChange={(e) =>
                          setOthers((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)))
                        }
                      />
                      {s.name}
                    </label>
                  ))}
              </fieldset>
            )}
          </div>
        )}

        {addingStudent && (
          <label className="block">
            <span className="label">Name</span>
            <input id="new-student-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Aigerim" required className="field" />
            <span className="hint">
              Just the name for now.{" "}
              <Link href="/student/new" className="underline">
                Add the student with a full profile
              </Link>{" "}
              instead, if you know more.
            </span>
          </label>
        )}

        <p className="v2-tip v2-recording-line">
          <strong>{recording[0]}</strong>
          {recording[1]}
        </p>
      </section>

      <section className="space-y-3" aria-labelledby="what-title">
        <h2 id="what-title" className="t-title">
          What
        </h2>
        {!fromPlan && planNow?.next && (
          <div className="v2-path-card">
            <span className="min-w-0">
              <span className="block t-caption t-muted">Continue the plan</span>
              <span className="block font-semibold">{planNow.next.topic}</span>
              <span className="block t-caption t-muted">{planNow.next.ready}</span>
            </span>
            <Link href={`/plans/${planNow.planId}/${planNow.next.id}`} className="btn btn-primary btn-sm">
              {planNow.next.materials ? "Open and teach" : "Open and prepare"}
            </Link>
          </div>
        )}
        {!fromPlan && plans && (
          <p className="t-small t-muted">
            {planNow ? (
              <>
                <Link href={`/plans/${planNow.planId}`} className="underline">
                  Make a new lesson with AI
                </Link>{" "}
                in the plan, or{" "}
              </>
            ) : (
              <>
                <Link href="/plans" className="underline">
                  Make a plan
                </Link>{" "}
                to have lessons made with AI, or{" "}
              </>
            )}
            <Link href="/library" className="underline">
              use a lesson from the library
            </Link>
            . Or teach from your own materials: give it a title below.
          </p>
        )}
        <label className="block">
          <span className="sr-only">Lesson title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. The lost kite - past simple"
            required
            className="field v2-name-field"
          />
        </label>
        {fromPlan ? (
          <p className="hint">
            From the plan: &ldquo;{fromPlan.title}&rdquo;. After the lesson the summary shows what of it you reached.
          </p>
        ) : plans ? null : (
          <p className="hint">
            Teaching from your own materials? Just give it a title.
            {groups && (
              <>
                {" "}Or start from{" "}
                <Link href="/plans" className="underline">
                  a learning plan
                </Link>{" "}
                or{" "}
                <Link href="/library" className="underline">
                  the Lesson library
                </Link>
                .
              </>
            )}
          </p>
        )}
      </section>

      {/* A group is always in the room: online, their voices are not heard. */}
      {!groupReady && (
        <section className="space-y-3" aria-labelledby="where-title">
          <h2 id="where-title" className="t-title">
            Where
          </h2>
          <div className="v2-where" role="radiogroup" aria-label="Where the lesson is">
            {[
              { value: "online" as const, label: "Online", hint: "On a video call." },
              { value: "classroom" as const, label: "In the room", hint: "Together in the same room, with your phone or laptop near you." },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={mode === option.value}
                onClick={() => setMode(option.value)}
                className="v2-who-card v2-where-card"
              >
                <span>
                  <span className="block font-semibold">{option.label}</span>
                  <span className="block t-caption t-muted">{option.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <details className="t-small v2-more">
        <summary>Lesson in {languageLabel} · change</summary>
        <label className="block mt-3">
          <span className="label">Language of the lesson</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className="field">
            {LESSON_LANGUAGES.map((l) => (
              <option key={l.tag} value={l.tag}>
                {l.label}
              </option>
            ))}
          </select>
          <span className="hint">
            Set this correctly - everything downstream is built on the transcript. Browser support varies by
            language; check the live transcript moves before you rely on a lesson.
          </span>
        </label>
      </details>

      {error && (
        <p className="note note-warn" role="alert">
          {error}
        </p>
      )}

      <div className="v2-form-actions">
        <span className="t-small t-muted">Nothing records until you press Start on the next screen.</span>
        <button type="submit" disabled={busy || (isGroup && !groupReady)} className="btn btn-primary btn-lg">
          {busy ? "Creating..." : "Set up the mic"}
        </button>
      </div>
    </form>
  );
}
