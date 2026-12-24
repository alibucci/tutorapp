/**
 * What a generation costs, worked out from what was used. Pure: no files, no
 * imports, so the arithmetic can be tested on its own (scripts/usage.test.mjs).
 * The recording itself lives in usage.ts.
 *
 * Every figure here is an ESTIMATE, still written down so the sums are never
 * blank. Checked against each provider's own public price page 14 Dec 2026
 * (Viktor's Claude Code): the token, image and audio prices now match (or,
 * for tokens, deliberately overstate) the current official off-peak rate -
 * see each constant's own comment. The one exception is pronunciation
 * scoring, which SpeechSuper never publishes a per-call price for; that one
 * stays an unverified guess until someone actually gets a quote. None of
 * this is reconciled against a real provider invoice - these are list
 * prices, not what the account has actually been billed - so set the env
 * overrides on the server once that reconciliation happens, rather than
 * trusting even the now-current numbers indefinitely.
 */

/**
 * Why a call was made: the rows the cost is reported by. A call made outside
 * any withUsage() is "other" (pictures, speech and scores excepted).
 *
 * "smart_review" (review.ts) and "weekly_brief" (brief.ts) are set, so their
 * average per lesson shows on the Usage page. Still "other": programme items built by themselves (programmes.ts), one
 * slide remade (plans.remakeSlide) and learner themes (themeGen.ts).
 */
export type UsagePurpose =
  | "lesson_summary"
  | "lesson_homework"
  | "extra_homework"
  | "smart_review"
  | "regeneration"
  | "lesson_plan"
  | "parent_message"
  | "parent_report"
  | "skills"
  | "weekly_brief"
  | "copilot"
  | "image"
  | "speech"
  | "pronunciation"
  | "other";

export const PURPOSE_LABELS: Record<UsagePurpose, string> = {
  lesson_summary: "Lesson summary",
  lesson_homework: "Lesson homework",
  extra_homework: "Extra homework",
  smart_review: "Smart Review",
  regeneration: "Built again by the tutor",
  lesson_plan: "Lesson plans",
  parent_message: "Parent message",
  parent_report: "Parent report",
  skills: "Skills",
  weekly_brief: "Weekly brief",
  copilot: "Copilot",
  image: "Pictures",
  speech: "Speech to text",
  pronunciation: "Pronunciation checks",
  other: "Other",
};

export type UsageProvider = "deepseek" | "dashscope" | "deepgram" | "speechsuper" | "pixabay";

/** What a call is paid by. */
export type Meter = "tokens" | "images" | "images_free" | "audio_seconds" | "calls";

/** One paid call, as kept in data/usage/<YYYY-MM>.jsonl. */
export type UsageEntry = {
  at: string;
  purpose: UsagePurpose;
  provider: UsageProvider;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  /** Images, seconds of audio or scores - whatever the meter counts. */
  units?: number;
  costUsd: number;
  /** False when the call failed, or its answer was thrown away. */
  ok: boolean;
  studentId?: string;
  tutorId?: string;
  lessonId?: string;
};

type Env = Record<string, string | undefined>;

/**
 * USD per million tokens, PEAK international rate - check
 * https://api-docs.deepseek.com/quick_start/pricing for the current figure,
 * and PRICE_<MODEL>_IN/_OUT below for a live override. Peak is weekdays
 * 01:00-04:00 and 06:00-10:00 UTC (09:00-12:00 and 14:00-18:00 Beijing time)
 * - when a large share of tutoring and the after-lesson pipeline actually
 * run. Off-peak is exactly half (deepseek-v4-pro: 0.66/1.98; deepseek-flash:
 * 0.15/0.60 as of 14 Dec 2026), which would underestimate those calls by
 * half - this file's own rule is to "lean high, the safe side for pricing",
 * so peak is the baseline, not off-peak (Alibi's review of the earlier
 * off-peak-baseline version, 14 Dec 2026). Calls are not actually priced by
 * their timestamp - every call gets this one flat rate - so this also
 * overstates genuine off-peak calls, which is the same safe direction. Cache
 * hits are charged less than this too; every input token is priced as a
 * miss, which also leans the estimate high. Checked against the official
 * page 14 Dec 2026 (Viktor's Claude Code): peak is exactly double off-peak
 * for both models. "deepseek-chat" and "deepseek-reasoner" are gone from the
 * current pricing page entirely (likely retired names) and were never
 * actually requested by llm.ts, so removed rather than left as two more
 * unverifiable numbers; an unlisted model name still prices as the fallback
 * below, never free.
 */
const TOKEN_PRICES: Record<string, { in: number; out: number }> = {
  "deepseek-v4-pro": { in: 1.32, out: 3.96 },
  "deepseek-flash": { in: 0.3, out: 1.2 },
};
/** A model not in the table is priced as the careful one: better high than nothing. */
const TOKEN_FALLBACK = TOKEN_PRICES["deepseek-v4-pro"];

/**
 * USD per image drawn. Checked 14 Dec 2026 against Model Studio's wan2.6-t2i
 * international rate (alibabacloud.com/help/en/model-studio/wan2-6-t2i) -
 * matches exactly, no change needed.
 */
const IMAGE_PRICE = 0.03;
/**
 * USD per minute of audio. Checked 14 Dec 2026: nova-3 matches Deepgram's
 * batch/monolingual rate exactly (streaming and multilingual cost more, not
 * priced here); qwen3-asr-flash matches Model Studio's international rate
 * exactly. Both at deepgram.com/pricing and
 * alibabacloud.com/help/en/model-studio/qwen3-asr-flash.
 */
const ASR_PER_MIN: Record<string, number> = {
  "nova-3": 0.0043,
  "qwen3-asr-flash": 0.0021,
};
const ASR_FALLBACK = 0.0043;
/**
 * USD per pronunciation score. STILL A GUESS, unlike the three prices above -
 * SpeechSuper has no public per-call price (plan/quote only, checked 14 Dec
 * 2026); third-party listings suggest $0.004-0.008 per call, all higher than
 * this, none official. Needs an actual SpeechSuper quote to fix for real.
 */
const PRONOUNCE_PRICE = 0.002;

/** "deepseek-v4-pro" -> "DEEPSEEK_V4_PRO", for its env override names. */
export function envSlug(model: string): string {
  return model.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** A price from the env when it is set and a number; the default otherwise. */
function priced(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Per-million-token prices for a model, env first (PRICE_<MODEL>_IN / _OUT). */
export function tokenPrice(model: string, env: Env = process.env): { in: number; out: number } {
  const base = TOKEN_PRICES[model] ?? TOKEN_FALLBACK;
  const slug = envSlug(model);
  return {
    in: priced(env, `PRICE_${slug}_IN`, base.in),
    out: priced(env, `PRICE_${slug}_OUT`, base.out),
  };
}

/** What one call cost, in USD, by what its meter counted. */
export function costOf(
  call: { meter: Meter; model: string; inputTokens?: number; outputTokens?: number; units?: number },
  env: Env = process.env,
): number {
  const units = call.units ?? 0;
  switch (call.meter) {
    case "tokens": {
      const price = tokenPrice(call.model, env);
      return ((call.inputTokens ?? 0) * price.in + (call.outputTokens ?? 0) * price.out) / 1_000_000;
    }
    case "images":
      return units * priced(env, "PRICE_IMAGE", IMAGE_PRICE);
    // Pixabay's free tier: always nothing, not a priced meter like Wan's.
    case "images_free":
      return 0;
    case "audio_seconds":
      return (units / 60) * priced(env, "PRICE_ASR_PER_MIN", ASR_PER_MIN[call.model] ?? ASR_FALLBACK);
    case "calls":
      return units * priced(env, "PRICE_PRONOUNCE", PRONOUNCE_PRICE);
  }
}

// ---------------------------------------------------------------- summing up

export type UsageRow = {
  key: string;
  calls: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  units: number;
  costUsd: number;
  /** What the failed calls cost: paid for, used for nothing. */
  failedUsd: number;
};

export type UsageSummary = {
  total: UsageRow;
  byPurpose: UsageRow[];
  byModel: UsageRow[];
  /** Only calls made for a known student. */
  byStudent: UsageRow[];
  /** Per student per month ("2026-11:<studentId>"), for entries spanning months. */
  byStudentMonth: (UsageRow & { month: string; studentId: string })[];
};

const emptyRow = (key: string): UsageRow => ({
  key,
  calls: 0,
  failed: 0,
  inputTokens: 0,
  outputTokens: 0,
  units: 0,
  costUsd: 0,
  failedUsd: 0,
});

function add(row: UsageRow, e: UsageEntry): void {
  row.calls += 1;
  row.inputTokens += e.inputTokens ?? 0;
  row.outputTokens += e.outputTokens ?? 0;
  row.units += e.units ?? 0;
  row.costUsd += e.costUsd;
  if (!e.ok) {
    row.failed += 1;
    row.failedUsd += e.costUsd;
  }
}

/** Rows by some key, dearest first. Entries without a key are left out. */
function groupBy(entries: UsageEntry[], keyOf: (e: UsageEntry) => string | undefined): UsageRow[] {
  const rows = new Map<string, UsageRow>();
  for (const e of entries) {
    const key = keyOf(e);
    if (!key) continue;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = emptyRow(key)));
    add(row, e);
  }
  return [...rows.values()].sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
}

export function summariseUsage(entries: UsageEntry[]): UsageSummary {
  const total = emptyRow("total");
  for (const e of entries) add(total, e);
  return {
    total,
    byPurpose: groupBy(entries, (e) => e.purpose),
    byModel: groupBy(entries, (e) => `${e.provider}/${e.model}`),
    byStudent: groupBy(entries, (e) => e.studentId),
    byStudentMonth: groupBy(entries, (e) => (e.studentId ? `${e.at.slice(0, 7)}:${e.studentId}` : undefined)).map(
      (row) => {
        const [month, studentId] = [row.key.slice(0, 7), row.key.slice(8)];
        return { ...row, month, studentId };
      },
    ),
  };
}

/**
 * What one Smart Review costs on average: every smart_review call for a
 * lesson added up, failed attempts included (they are paid for), over the
 * lessons that got at least one answer through. Null when there are none.
 */
export function smartReviewCost(
  entries: UsageEntry[],
): { lessons: number; totalUsd: number; averageUsd: number } | null {
  const lessons = new Map<string, { cost: number; finished: boolean }>();
  for (const e of entries) {
    if (e.purpose !== "smart_review" || !e.lessonId) continue;
    const lesson = lessons.get(e.lessonId) ?? { cost: 0, finished: false };
    lesson.cost += e.costUsd;
    lesson.finished ||= e.ok;
    lessons.set(e.lessonId, lesson);
  }
  const finished = [...lessons.values()].filter((l) => l.finished);
  if (!finished.length) return null;
  const totalUsd = finished.reduce((sum, l) => sum + l.cost, 0);
  return { lessons: finished.length, totalUsd, averageUsd: totalUsd / finished.length };
}
