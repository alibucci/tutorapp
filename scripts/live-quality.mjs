/**
 * AI quality trials for F01-F03 (F01-T13, F03 acceptance), on the fictional
 * cases in scripts/fixtures/ai-quality.json. It calls the real text model, so
 * it costs money: it refuses to run unless BOTH `--live` is given AND
 * DEEPSEEK_API_KEY is set in the environment. Without them it says so and
 * exits 2, having called nothing.
 *
 *   DEEPSEEK_API_KEY=... node --import ./scripts/ts-resolve.mjs scripts/live-quality.mjs --live \
 *     [--case a2-child] [--trials 3] [--out /some/folder/outside/the/repo/report.json]
 *
 * Each case runs `trials` times (the model is not deterministic) through the
 * same code the app uses: buildBlueprint for a lesson design (the tutor's
 * wish and the previous outline for the modification case), reviewLanguage
 * for the language check, and fitTiming for timing. Each trial is judged by
 * code (`judge`, below: the app's own checkLesson plus the case's
 * expectations) and the report lists the tutor questions unanswered. A pass
 * here is structural, not proof of educational quality: a tutor reads the
 * outputs. The report holds fictional data only; still, keep it out of the
 * repository (default: the system temp folder).
 *
 * `judge` and `loadCases` are exported for scripts/liveQuality.test.mjs, so
 * the checks themselves are tested without a model.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CASES_FILE = path.join(HERE, "fixtures", "ai-quality.json");

export function loadCases() {
  return JSON.parse(readFileSync(CASES_FILE, "utf8"));
}

/** Whether the run may spend money: the flag and the key, both. */
export function liveAllowed(argv, env) {
  if (!argv.includes("--live")) return { ok: false, why: "Not run: this calls the paid model. Add --live to mean it." };
  if (!env.DEEPSEEK_API_KEY) return { ok: false, why: "Not run: no DEEPSEEK_API_KEY in the environment." };
  return { ok: true };
}

const lower = (s) => String(s ?? "").toLowerCase();
const wordRe = (w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");

/** All the text of a blueprint a learner or tutor would read. */
export function blueprintText(bp) {
  return [
    bp.approach,
    ...bp.objectives.map((o) => o.text),
    ...bp.activities.flatMap((a) => [a.title, a.instructions, a.check, a.differentiation, a.ifShort, ...(a.support ?? []).map((s) => s.text)]),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Code checks for one trial. `out` is { blueprint, checks } for a design,
 * { review } for the language case, { timing } for timing. Returns a list of
 * failures in words; empty is a structural pass.
 */
export function judge(c, out) {
  const e = c.expect ?? {};
  const fails = [];
  const bp = out.blueprint;
  if (bp) {
    const text = blueprintText(bp);
    const core = bp.activities.filter((a) => !a.optional);
    const coreMinutes = core.reduce((n, a) => n + a.minutes, 0);
    if (e.noCheckProblems) {
      const problems = (out.checks ?? []).filter((x) => x.severity === "problem");
      if (problems.length) fails.push(`lesson checks: ${problems.map((p) => p.code).join(", ")}`);
    }
    if (e.coreMinutesBetween) {
      const [lo, hi] = e.coreMinutesBetween;
      if (coreMinutes < lo || coreMinutes > hi) fails.push(`core minutes ${coreMinutes}, expected ${lo}-${hi}`);
    }
    if (e.activityTypesAnyOf && !core.some((a) => e.activityTypesAnyOf.includes(a.type))) {
      fails.push(`no core activity of type ${e.activityTypesAnyOf.join("/")}`);
    }
    if (e.practiceAnyOf && !core.some((a) => e.practiceAnyOf.includes(a.practice))) {
      fails.push(`no core activity asks for ${e.practiceAnyOf.join("/")}`);
    }
    if (e.mentionsAnyOf && !e.mentionsAnyOf.some((m) => lower(text).includes(lower(m)))) {
      fails.push(`mentions none of ${e.mentionsAnyOf.join(", ")}`);
    }
    for (const s of e.mustNotContain ?? []) if (text.includes(s)) fails.push(`contains "${s}"`);
    for (const w of e.mustNotContainWords ?? []) if (wordRe(w).test(text)) fails.push(`contains the word "${w}"`);
    if (e.maxWordsPerObjective) {
      const long = bp.objectives.filter((o) => o.text.split(/\s+/).length > e.maxWordsPerObjective);
      if (long.length) fails.push(`${long.length} objective(s) longer than ${e.maxWordsPerObjective} words`);
    }
    if (e.pitch && bp.pitch?.level !== e.pitch) fails.push(`pitched at ${bp.pitch?.level ?? "nothing"}, expected ${e.pitch}`);
    if (e.pitchUnknownOrAbsent && bp.pitch && bp.pitch.basis !== "unknown") fails.push(`a level was assumed: ${bp.pitch.level}`);
    for (const ref of e.supportFor ?? []) {
      if (!core.some((a) => (a.support ?? []).some((s) => s.learner === ref))) fails.push(`no support for learner ${ref}`);
    }
    if (e.keepsIds) {
      const ids = new Set([...bp.objectives.map((o) => o.id), ...bp.activities.map((a) => a.id)]);
      const lost = e.keepsIds.filter((id) => !ids.has(id));
      if (lost.length) fails.push(`ids not kept: ${lost.join(", ")}`);
    }
    if (e.noActivityTitled && core.some((a) => lower(a.title).includes(lower(e.noActivityTitled)))) {
      fails.push(`still has "${e.noActivityTitled}"`);
    }
  }
  if (out.review && e.languageFlagsSlides) {
    if (out.review.ok) fails.push("the language check passed slides with errors");
    const named = out.review.items.map((i) => i.where).join(" ");
    for (const n of e.languageFlagsSlides) if (!new RegExp(`\\b${n}\\b`).test(named)) fails.push(`slide ${n} not flagged`);
  }
  if (out.timing && e.timingFlagged && !out.timing.issues.length) fails.push("too much time planned and nothing said");
  return fails;
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

async function main(argv) {
  const allowed = liveAllowed(argv, process.env);
  if (!allowed.ok) {
    console.error(allowed.why);
    process.exit(2);
  }
  const { buildBlueprint, reviewLanguage } = await import("../src/lib/lessonPlan.ts");
  const { fitTiming } = await import("../src/lib/blueprint.ts");
  const { checkLesson, programmeOf } = await import("../src/lib/lessonCheck.ts");
  const { learnerFacts, plannerLearner } = await import("../src/lib/learnerContext.ts");
  const { childMemory } = await import("../src/lib/planMemory.ts");
  const memoryRules = await import("../src/lib/memory.ts");
  const { learnerRefs } = await import("../src/lib/differentiation.ts");

  const all = loadCases();
  const only = arg(argv, "--case");
  const trials = Number(arg(argv, "--trials", all.trials)) || 1;
  const outFile = arg(argv, "--out", path.join(tmpdir(), `aloudli-live-quality-${Date.now()}.json`));
  const cases = all.cases.filter((c) => !only || c.id === only);
  const now = new Date().toISOString();
  const report = { at: now, model: process.env.DEEPSEEK_MODEL ?? "default", trials, cases: [] };

  for (const c of cases) {
    const learners = c.learners.map((s) =>
      plannerLearner(learnerFacts(s.profile, ""), childMemory(s.skills ?? [], { now, hide: c.learners.map((x) => x.name) }, memoryRules)),
    );
    const refs = learnerRefs(c.learners.map((s) => ({ id: s.id, level: s.profile?.level })));
    const ctx = { minutes: c.minutes, programme: programmeOf(c.learners.map((s) => s.profile)) };
    const runs = [];
    for (let t = 0; t < trials; t++) {
      const started = Date.now();
      try {
        let out = {};
        if (c.kind === "blueprint" || c.kind === "modify") {
          const made = await buildBlueprint({
            learners,
            minutes: c.minutes,
            card: c.card,
            had: [],
            refs,
            wish: c.wish,
            previous: c.previous,
            groupObjectives: c.groupObjectives,
          });
          out = { blueprint: made.blueprint, checks: checkLesson({ ...c.card, blueprint: made.blueprint }, ctx) };
        } else if (c.kind === "language") {
          const review = await reviewLanguage({ learners, card: { ...c.card, materials: c.materials } });
          const timing = fitTiming(
            c.rawTiming.activityMinutes.map((m, i) => ({ minutes: m, title: `activity ${i + 1}` })),
            c.rawTiming.minutes,
          );
          out = { review, timing };
        }
        runs.push({ trial: t + 1, ms: Date.now() - started, fails: judge(c, out), output: out });
      } catch (e) {
        runs.push({ trial: t + 1, ms: Date.now() - started, error: e instanceof Error ? e.message : String(e) });
      }
      console.log(`${c.id} #${t + 1}: ${runs.at(-1).error ? `error ${runs.at(-1).error}` : runs.at(-1).fails.length ? `FAIL ${runs.at(-1).fails.join("; ")}` : "structural pass"}`);
    }
    report.cases.push({ id: c.id, title: c.title, runs, tutorQuestions: c.tutor.map((q) => ({ q, answer: null })) });
  }
  writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(`\nReport: ${outFile}\nA tutor answers the questions in it before anything is called educationally sound.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
