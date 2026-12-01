/**
 * The pilot's numbers stay exactly as they were (F02-T05).
 *
 * The practice pilot is running, and its numbers have to stay comparable week
 * to week. This replays a fictional learner's three weeks through the same
 * intake the app uses (memoryPolicy.ts applyMemoryWrite, as the homework
 * results route does), then compares pilotReport with pilot-golden.json -
 * numbers made by the code before F02-T04/T05 (commit f87cfab). Any change to
 * how evidence is taken in that moves a pilot number fails here.
 *
 * To make the golden file again (only on purpose, with the founders' say):
 *   PILOT_GOLDEN_WRITE=1 node --import ./scripts/ts-resolve.mjs --test scripts/pilotNumbers.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { applyMemoryWrite } from "../src/lib/memoryPolicy.ts";
import { pilotReport } from "../src/lib/pilot.ts";

const here = new URL("./fixtures/", import.meta.url);
const fx = JSON.parse(readFileSync(new URL("pilot-learner.json", here), "utf8"));

/** A fixture round: [true], [false, answered, correct] or ["skip"]. */
const roundOf = ([verdict, answered = "a", correct]) =>
  verdict === "skip"
    ? { asked: "q", answered: "(nothing heard)", right: false, skipped: true }
    : { asked: "q", answered: verdict ? "right" : answered, right: verdict, ...(correct && { correct }) };

/** The lessons as the store holds them, and the learner as the intake leaves them. */
function replay() {
  let student = structuredClone(fx.student);
  const lessons = fx.lessons.map((l) => {
    const results = l.games.map((g) => {
      const rounds = g.rounds.map(roundOf);
      const marked = rounds.filter((r) => !r.skipped);
      const right = marked.filter((r) => r.right).length;
      return {
        kind: g.kind,
        topic: g.topic,
        right,
        total: marked.length,
        finishedAt: g.finishedAt,
        rounds,
        attempts: g.attempts ?? 1,
        firstRight: right,
        firstTotal: marked.length,
      };
    });
    const exercises = [...l.games.map((g) => ({ kind: g.kind, topic: g.topic, rounds: [], skillIds: g.skillIds })), ...(l.unplayed ?? []).map((kind) => ({ kind, topic: "t", rounds: [] }))];
    return {
      id: l.id,
      studentId: student.id,
      title: l.id,
      kind: "practice",
      createdAt: l.sent,
      transcript: [],
      debrief: [],
      ...(l.review && { review: { reason: "", skillIds: [], minutes: 10, by: "tutor" } }),
      homework: { sentAt: l.sent, focus: "", exercises, results },
    };
  });
  // Every first play, in the order played, through the app's own intake.
  const plays = lessons.flatMap((lesson) => lesson.homework.results.map((r) => ({ lesson, r })));
  plays.sort((a, b) => a.r.finishedAt.localeCompare(b.r.finishedAt));
  for (const { lesson, r } of plays) {
    const marked = r.rounds.filter((x) => !x.skipped);
    if (!marked.length) continue;
    const exercise = lesson.homework.exercises.find((e) => e.kind === r.kind);
    const res = applyMemoryWrite(
      student,
      {
        kind: "practice_result",
        lesson,
        skillIds: exercise.skillIds,
        topic: exercise.topic,
        practice: {
          at: r.finishedAt,
          lessonId: lesson.id,
          source: lesson.review ? "review" : "homework",
          right: r.firstRight,
          total: r.firstTotal,
          kind: r.kind,
          skipped: r.rounds.length - marked.length,
          mistakes: marked.filter((x) => !x.right).map((x) => ({ asked: x.asked, answered: x.answered, ...(x.correct && { correct: x.correct }) })),
        },
      },
      { kind: "system", what: "homework" },
      r.finishedAt,
    );
    if (res.patch) student = { ...student, ...res.patch };
  }
  return { student, lessons };
}

test("the pilot's numbers on the fixture learner match the numbers made before F02-T04/T05", () => {
  const { student, lessons } = replay();
  const report = pilotReport(student, lessons, fx.usage, fx.start, fx.weeks, Date.parse(fx.now));
  const golden = new URL("pilot-golden.json", here);
  if (process.env.PILOT_GOLDEN_WRITE) writeFileSync(golden, `${JSON.stringify(report, null, 2)}\n`);
  assert.deepEqual(report, JSON.parse(readFileSync(golden, "utf8")));
});

test("the fixture says something: the numbers are not all zero", () => {
  const { student, lessons } = replay();
  const { total } = pilotReport(student, lessons, fx.usage, fx.start, fx.weeks, Date.parse(fx.now));
  assert.ok(total.sent >= 5 && total.firstGo.total > 0 && total.retention.total > 0 && total.mistakes > 0 && total.repeated > 0 && total.replays > 0);
});
