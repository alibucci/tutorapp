/**
 * What needs the tutor today (F14-T04, operations.ts).
 *
 * The dashboard's list is a read model over what records already keep: a
 * lesson's assignment state (assignment.ts), a Smart Review's state, a report's
 * approval. Here we hold it to three things: a row built from a lesson says
 * the right thing and offers the right action, a failure counts as a failure
 * only while it still stands, and the order is failures, then the most
 * overdue, then waiting to send, then awaiting approval.
 *
 * Fictional records only; no model is called and no store is touched.
 * Run with `node --import ./scripts/ts-resolve.mjs --test scripts/operations.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { lessonOperation, lessonOperations, reportOperation, scheduleOperation, orderOperations, REVIEW_STALE_MS } = await import(
  "../src/lib/operations.ts"
);

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const AT = "2026-12-05T10:00:00.000Z";
const EARLIER = "2026-12-01T10:00:00.000Z";

const game = { kind: "choose", title: "Past tense", rounds: [{ prompt: "I ___ home.", options: ["went", "go"], answer: 0 }] };
const hw = (extra = {}) => ({ focus: "", exercises: [game], ...extra });
const result = { index: 0, kind: "choose", topic: "Past tense", right: 1, total: 1, attempts: 1 };

const lesson = (extra = {}) => ({
  id: "l1",
  title: "Past tense",
  studentId: "s1",
  mode: "online",
  language: "English",
  capture: "tutor",
  createdAt: "2026-12-04T10:00:00.000Z",
  interruptions: [],
  transcript: [],
  debrief: [],
  debriefTranscript: [],
  ...extra,
});

/** A lesson that has been taught and debriefed: only the homework is left. */
const taught = (extra = {}) =>
  lesson({
    startedAt: "2026-12-04T10:00:00.000Z",
    endedAt: "2026-12-04T10:50:00.000Z",
    debrief: [{ id: "covered", answer: "Past tense" }],
    summary: { covered: ["Past tense"], homeworkFocus: "" },
    ...extra,
  });

const review = (state) => ({
  reason: "",
  skillIds: ["skill-1"],
  minutes: 5,
  by: "tutor",
  ...(state ? { state, stateAt: AT } : {}),
});

const name = "Mia";
const rowOf = (l, opts = {}) => lessonOperation(l, name, { now: NOW, ...opts });

test("a failure is a row while it still stands, and history once something went out", () => {
  const failed = rowOf(taught({ homework: hw(), autoFailed: { at: AT, error: "The send did not reach the child." } }));
  assert.equal(failed.bucket, "failed");
  assert.equal(failed.action, "open", "a failed build is retried where it can be rebuilt");
  assert.equal(failed.error, "The send did not reach the child.");
  assert.equal(failed.since, AT);
  assert.match(failed.title, /did not go out/);

  // Sent after the failure: the failure is history, not a second row.
  assert.equal(rowOf(taught({ homework: hw({ sentAt: "2026-12-05T11:00:00.000Z" }), autoFailed: { at: AT, error: "x" } })), null);

  // The schedule's own failure counts; one already tied to a lesson does not double up.
  const student = {
    id: "s1",
    name,
    createdAt: EARLIER,
    schedule: {
      enabled: true,
      reviewDays: [1],
      mode: "auto",
      parentAskedAt: EARLIER,
      log: [
        { slot: "2026-12-06", at: "2026-12-06T09:00:00.000Z", outcome: "failed", lessonId: "l1", reason: "A lesson owns this one." },
        { slot: "2026-12-07", at: "2026-12-07T09:00:00.000Z", outcome: "failed", reason: "The model did not answer." },
      ],
    },
  };
  const schedule = scheduleOperation(student, NOW);
  assert.equal(schedule?.bucket, "failed");
  assert.equal(schedule?.detail, "The model did not answer.");
  assert.equal(schedule?.action, "open");
});

test("homework waiting to go out offers the send that resolves it", () => {
  // Taken back by the tutor: theirs to send again, with one tap.
  const takenBack = rowOf(taught({ homework: hw({ takenBackAt: AT }) }));
  assert.equal(takenBack.bucket, "send");
  assert.equal(takenBack.action, "send");
  assert.match(takenBack.title, /Send Mia their homework/);
  assert.match(takenBack.detail, /you took it back/);
  assert.equal(takenBack.since, AT);
  assert.equal(takenBack.lessonId, "l1");

  // From before homework sent itself: the tutor still sends it.
  const old = rowOf(lesson({
    id: "l2",
    createdAt: "2026-11-10T10:00:00.000Z",
    endedAt: "2026-11-10T10:50:00.000Z",
    debrief: [{ id: "covered", answer: "Past tense" }],
    summary: { covered: [], homeworkFocus: "" },
    homework: hw(),
  }));
  assert.equal(old.action, "send");
  assert.equal(old.bucket, "send");

  // A story is read before it goes out: it opens, it does not send unseen.
  const story = rowOf(taught({ planCard: { planId: "p", cardId: "c", storyId: "kindness-01" }, homework: hw() }));
  assert.equal(story.action, "open");
  assert.match(story.title, /Send Mia/);

  const extra = rowOf(lesson({ kind: "practice", homework: hw({ takenBackAt: AT }) }));
  assert.equal(extra.action, "send");
  assert.match(extra.title, /extra homework/);
});

test("a child held for attendance is the tutor's to assign, whatever the debrief or summary say", () => {
  // Founder decision (14 Dec 2026): split out of a group lesson, marked
  // absent on it - no debrief, no summary, nothing built yet. Without the
  // explicit check this would read as "record the debrief" instead.
  const held = rowOf(lesson({ attendanceHeld: { at: AT }, endedAt: AT }));
  assert.equal(held.bucket, "send");
  assert.equal(held.action, "open");
  assert.match(held.title, /Assign Mia's homework by hand/);
  assert.match(held.detail, /marked absent/);
  assert.equal(held.href, "/lesson/l1/review?view=homework");

  // Still held even once there is a debrief and a summary to work from.
  const withSummary = rowOf(taught({ attendanceHeld: { at: AT } }));
  assert.match(withSummary.title, /Assign Mia's homework by hand/);

  // Once it is actually sent, it is done like any other homework - not held.
  const sent = rowOf(taught({ attendanceHeld: { at: AT }, homework: hw({ sentAt: AT }) }));
  assert.equal(sent, null);
});

test("a built homework that sends itself is not the tutor's to-do", () => {
  assert.equal(rowOf(taught({ homework: hw() })), null, "new lesson homework: on its way");
  assert.equal(rowOf(taught({ homework: hw({ sentAt: AT }) })), null, "already sent");
  assert.equal(rowOf(taught({ homework: hw({ sentAt: AT, results: [result] }) })), null, "handed in");
});

test("a Smart Review: check it, or notice it has sat unfinished too long", () => {
  const draft = rowOf(taught({ review: review(), homework: hw() }));
  assert.equal(draft.bucket, "approval");
  assert.equal(draft.action, "open");
  assert.match(draft.title, /Check Mia's Smart Review/);

  const fresh = rowOf(taught({ review: review(), homework: hw({ sentAt: "2026-12-06T10:00:00.000Z" }) }));
  assert.equal(fresh, null, "sent yesterday: not the tutor's yet");

  const staleAt = new Date(NOW - REVIEW_STALE_MS - DAY).toISOString();
  const stale = rowOf(taught({ review: review(), homework: hw({ sentAt: staleAt }) }));
  assert.equal(stale.bucket, "overdue");
  assert.equal(stale.action, "open");
  assert.match(stale.title, /has not finished a Smart Review/);
  assert.equal(stale.since, staleAt);

  const done = rowOf(taught({ review: review(), homework: hw({ sentAt: staleAt, results: [result] }) }));
  assert.equal(done, null, "finished since: nothing overdue");

  assert.equal(rowOf(taught({ review: review("skipped"), homework: hw() })), null, "set aside by the tutor");
  assert.equal(rowOf(taught({ review: review("archived"), homework: hw() })), null);

  const failed = rowOf(taught({ review: review(), autoFailed: { at: AT, error: "The model did not answer." } }));
  assert.equal(failed.bucket, "failed");
  assert.match(failed.title, /could not be made/);
});

test("a waiting note opens where it is read, never an inline approve; homework keeps its send", () => {
  const report = (extra = {}) => ({
    id: "r1",
    studentId: "s1",
    weekStart: "2026-11-30",
    weekEnd: "2026-12-06",
    lessonIds: ["l1"],
    body: { trajectory: "A good week.", strengths: [], wins: [], working: [], atHome: [] },
    generatedAt: "2026-12-07T08:00:00.000Z",
    model: "test",
    editedByTutor: false,
    ...extra,
  });

  const waiting = reportOperation(report(), name, NOW);
  assert.equal(waiting.bucket, "approval");
  // D35: read-then-approve. The dashboard row goes to the note, not to publish.
  assert.equal(waiting.action, "open");
  assert.equal(waiting.href, "/student/s1?tab=materials#report-r1");
  assert.match(waiting.title, /Review and approve Mia's weekly note/);

  // The inline action stays where it belongs: ordinary homework waiting to go out.
  const homework = rowOf(taught({ homework: hw({ takenBackAt: AT }) }));
  assert.equal(homework.action, "send");

  // The week ended ten days ago: the parent has been waiting too long.
  const late = reportOperation(report({ weekStart: "2026-11-16", weekEnd: "2026-11-22" }), name, NOW);
  assert.equal(late.bucket, "overdue");

  assert.equal(reportOperation(report({ approvedAt: AT }), name, NOW), null, "approved: visible, nothing to do");
});

test("rows come in the agreed order, and the oldest wait first inside a group", () => {
  const row = (id, bucket, since) => ({
    id,
    bucket,
    since,
    action: "open",
    tone: "warn",
    icon: "homework",
    title: id,
    detail: "",
    href: "/",
    studentId: "s1",
  });
  const ordered = orderOperations([
    row("approve", "approval", "2026-12-01T10:00:00.000Z"),
    row("send", "send", "2026-12-02T10:00:00.000Z"),
    row("overdue-new", "overdue", "2026-12-06T10:00:00.000Z"),
    row("failed", "failed", "2026-12-05T10:00:00.000Z"),
    row("overdue-old", "overdue", "2026-12-01T10:00:00.000Z"),
  ]);
  assert.deepEqual(
    ordered.map((r) => r.id),
    ["failed", "overdue-old", "overdue-new", "send", "approve"],
  );

  // One row per operation: a duplicate id never offers a second send.
  assert.equal(orderOperations([row("a", "send", AT), row("a", "send", EARLIER)]).length, 1);
});

test("the same lesson never offers two operations, and loose ends older than two weeks are history", () => {
  const both = taught({ debrief: [], debriefSkipped: { at: AT }, homework: hw() });
  assert.equal(rowOf(both), null, "went on without a debrief, nothing recorded: as the tutor chose");

  const missing = lesson({
    id: "l3",
    createdAt: "2026-12-04T10:00:00.000Z",
    startedAt: "2026-12-04T10:00:00.000Z",
    endedAt: "2026-12-04T10:50:00.000Z",
    homework: hw({ sentAt: AT }),
    parentMessage: { model: "test", editedAt: AT },
  });
  const rows = lessonOperations([missing], new Map([["s1", name]]), new Set(), NOW);
  assert.equal(rows.length, 1, "the debrief comes before the parent message");
  assert.match(rows[0].title, /debrief/);

  const old = lesson({
    id: "l4",
    createdAt: "2026-11-10T10:00:00.000Z",
    endedAt: "2026-11-10T10:50:00.000Z",
  });
  assert.equal(lessonOperations([old], new Map([["s1", name]]), new Set(), NOW).length, 0);
});
