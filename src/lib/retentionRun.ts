import { RETENTION_ENV, clearedTranscript, retentionDays, transcriptDue } from "./retention";
import { listGroupLessons, listLessons, updateLesson } from "./store";

/**
 * The retention rule (retention.ts) applied to the store: once a day, and
 * only when TRANSCRIPT_RETENTION_DAYS is set. Started from instrumentation.ts
 * beside the learning schedule.
 *
 * Each lesson is decided again under its lock, so a summary being rewritten
 * at that moment is never left without its words halfway through.
 */

const EVERY_MS = 24 * 60 * 60 * 1000;

/** One pass. Returns how many lessons were cleared; logs the count, never content. */
export async function clearOldTranscripts(now = Date.now(), env = process.env[RETENTION_ENV]): Promise<number> {
  const days = retentionDays(env);
  if (days === null) return 0;
  const lessons = [...(await listLessons()), ...(await listGroupLessons())];
  const at = new Date(now).toISOString();
  let cleared = 0;
  for (const lesson of lessons) {
    if (!transcriptDue(lesson, now, days)) continue;
    const saved = await updateLesson(lesson.id, (current) =>
      transcriptDue(current, now, days) ? clearedTranscript(at) : null,
    );
    if (saved?.transcriptClearedAt === at) cleared++;
  }
  if (cleared) console.log(`[retention] cleared the transcripts of ${cleared} lesson(s) older than ${days} days`);
  return cleared;
}

const started = globalThis as unknown as { __aloudliRetention?: boolean };

/** Start the daily pass, once per server process, only when the rule is on. */
export function startRetention(): void {
  if (started.__aloudliRetention || retentionDays(process.env[RETENTION_ENV]) === null) return;
  started.__aloudliRetention = true;
  const run = () => void clearOldTranscripts().catch((e) => console.error("[retention]", e instanceof Error ? e.message : "failed"));
  // A few minutes after start, so a restart is not slowed by it, then daily.
  setTimeout(run, 5 * 60_000).unref?.();
  setInterval(run, EVERY_MS).unref?.();
}
