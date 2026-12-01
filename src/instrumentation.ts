/**
 * Runs once when a server starts. The learning schedule's runner and the
 * transcript retention pass live in Node only; the edge runtime has no timers
 * worth the name and no files.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
    // Does nothing unless TRANSCRIPT_RETENTION_DAYS is set (retention.ts).
    const { startRetention } = await import("./lib/retentionRun");
    startRetention();
  }
}
