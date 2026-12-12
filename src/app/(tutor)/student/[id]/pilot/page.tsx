import Link from "next/link";
import { notFound } from "next/navigation";
import { PilotNote, PilotSetup } from "@/components/PilotControls";
import { studentFor } from "@/lib/access";
import { pilotMonths, pilotReport, type PilotWeek } from "@/lib/pilot";
import { PILOT_VIEWS, outOf, pilotState, readPilotView } from "@/lib/pilotView";
import { listLessons } from "@/lib/store";
import { learningOpenTo } from "@/lib/tutorList";
import { readUsage } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pilot" };

const share = (x: { right: number; total: number }) => (x.total ? `${x.right} of ${x.total}` : "-");
const usd = (n: number) => (n ? `$${n.toFixed(n >= 1 ? 2 : 3)}` : "-");
const hrs = (h: number | null) => (h === null ? "-" : h < 24 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} days`);

type Column = Omit<PilotWeek, "label" | "key">;

const ROWS: { label: string; hint: string; get: (w: Column) => string }[] = [
  { label: "Finished", hint: "of homework and Smart Reviews sent that week", get: (w) => (w.sent ? `${w.finished} of ${w.sent}` : "-") },
  { label: "Time to finish", hint: "middle value, from sent to the last game", get: (w) => hrs(w.hoursToFinish) },
  { label: "Right first time", hint: "every game, marked answers only", get: (w) => share(w.firstGo) },
  { label: "Retention", hint: "right first time in Smart Reviews - earlier material", get: (w) => share(w.retention) },
  { label: "Mistakes", hint: "and how many on a skill that had mistakes before", get: (w) => (w.mistakes ? `${w.mistakes} (${w.repeated} again)` : "-") },
  { label: "Active days", hint: "days a game was finished", get: (w) => String(w.activeDays || "-") },
  { label: "Replays", hint: "games played again by choice", get: (w) => String(w.replays || "-") },
  { label: "Your work", hint: "reviews approved · rebuilt · briefs written", get: (w) => `${w.approvals} · ${w.rebuilds} · ${w.briefs}` },
];

/**
 * A pilot of practice between lessons, measured: how many tasks a week and how
 * long, whether the child does them and likes them, whether mistakes stop
 * coming back and earlier material holds, what it asks of the tutor, and what
 * it costs. Only what the app recorded; what the parent says is in the notes.
 */
export default async function PilotPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found || !(await learningOpenTo(found.student.tutorId))) notFound();
  const { student } = found;
  const pilot = student.pilot;
  const view = readPilotView((await searchParams).view);
  const report = pilot
    ? pilotReport(
        student,
        await listLessons(id),
        (await Promise.all(pilotMonths(pilot.startedAt, pilot.weeks).map(readUsage))).flat(),
        pilot.startedAt,
        pilot.weeks,
      )
    : null;
  const columns: (Column & { label: string; key: string })[] = report
    ? [...report.weeks, { ...report.total, label: "All", key: "all" }]
    : [];
  const state = pilot ? pilotState(pilot, new Date().getTime()) : null;
  const total = report?.total;

  return (
    <div className="stack-lg max-w-5xl">
      <header className="stack-sm">
        <Link href={`/student/${id}?tab=progress`} className="t-small t-muted hover:underline">
          ← {student.name} · Progress
        </Link>
        <div className="v2-head">
          <h1 className="t-title">Pilot: practice between lessons</h1>
          {state && (
            <span className={`v2-state v2-state-${state.kind === "active" ? "info" : state.kind === "completed" ? "done" : "quiet"}`}>
              {state.kind === "planned"
                ? `Starts ${state.startsOn}`
                : state.kind === "active"
                  ? `Active · week ${report?.weeks.length || state.week} of ${state.weeks}`
                  : `Completed ${state.endedOn}`}
            </span>
          )}
        </div>
        <p className="t-small t-muted">
          What the pilot is for: how many tasks a week and how long, whether {student.name} does them and enjoys them, whether mistakes
          stop coming back and earlier material holds, what it asks of you, and what it costs. Recorded data only; what the parent says
          goes in the notes.
        </p>
      </header>

      {pilot && (
        <nav className="v2-tabs" aria-label="Pilot">
          {PILOT_VIEWS.map((v) => (
            <Link
              key={v.id}
              href={v.id === "overview" ? `/student/${id}/pilot` : `/student/${id}/pilot?view=${v.id}`}
              aria-current={view === v.id ? "page" : undefined}
            >
              {v.label}
            </Link>
          ))}
        </nav>
      )}

      {(view === "overview" || !pilot) && (
        <>
          {total && (
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="So far">
              <PilotStat label="Finished" value={total.sent ? `${total.finished} of ${total.sent}` : null} note="homework and Smart Reviews sent" />
              <PilotStat label="Right first time" value={outOf(total.firstGo)} note="marked answers, every game" />
              <PilotStat label="Retention" value={outOf(total.retention)} note="right first time on earlier material" />
              <PilotStat label="Active days" value={total.activeDays ? String(total.activeDays) : null} note="days a game was finished" />
            </section>
          )}
          {total && (
            <p className="t-caption t-muted">
              All weeks so far, counted from the records. &quot;No data yet&quot; means there was nothing to count, not zero. None of this is
              proof of learning on its own.
            </p>
          )}
          <section className="card card-pad stack-sm" aria-labelledby="setup-title">
            <h2 id="setup-title" className="t-subtitle">
              {pilot ? "Pilot dates" : "Start a pilot"}
            </h2>
            <PilotSetup studentId={id} pilot={pilot} today={new Date().toISOString().slice(0, 10)} />
          </section>
        </>
      )}

      {view === "weekly" && report && (
        <>
          <section className="card overflow-x-auto">
            <table className="w-full t-small">
              <thead>
                <tr className="text-left t-muted">
                  <th className="p-3">Week</th>
                  {columns.map((c) => (
                    <th key={c.key} className="p-3 text-right whitespace-nowrap">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.label} className="border-t border-line">
                    <td className="p-3">
                      <span className="font-medium">{r.label}</span>
                      <span className="block t-caption t-muted">{r.hint}</span>
                    </td>
                    {columns.map((c) => (
                      <td key={c.key} className="p-3 text-right tabular-nums whitespace-nowrap">
                        {r.get(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="t-caption t-muted">
            &quot;All&quot; is counted from every week&apos;s records, not averaged from the weeks.
            {state?.kind === "active" && " The current week is still running."}
          </p>
          <details className="v2-more">
            <summary>AI cost (internal)</summary>
            <div className="card overflow-x-auto mt-2">
              <table className="w-full t-small">
                <tbody>
                  <tr>
                    <td className="p-3">
                      <span className="font-medium">AI cost</span>
                      <span className="block t-caption t-muted">everything for this child (practice between lessons)</span>
                    </td>
                    {columns.map((c) => (
                      <td key={c.key} className="p-3 text-right tabular-nums whitespace-nowrap">
                        <span className="block t-caption t-muted">{c.label}</span>
                        {usd(c.costUsd)} ({usd(c.practiceCostUsd)})
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="t-caption t-muted mt-2">What the AI services cost, not the full cost of the service.</p>
          </details>
        </>
      )}

      {view === "notes" && report && (
        <section className="stack" aria-label="Notes, week by week">
          {report.weeks.length === 0 && <p className="t-small t-muted">The first week has not started yet.</p>}
          {report.weeks.map((w) => {
            const n = pilot?.notes.find((x) => x.week === w.key);
            return (
              <div key={w.key} className="card card-pad stack-sm">
                <p className="font-medium">{w.label}</p>
                <PilotNote studentId={id} week={w.key} parent={n?.parent} tutor={n?.tutor} />
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

function PilotStat({ label, value, note }: { label: string; value: string | null; note: string }) {
  return (
    <div className="card card-pad space-y-1">
      <p className="t-caption t-muted">{label}</p>
      <p className={value ? "text-2xl font-semibold tabular-nums" : "t-small t-muted py-1.5"}>{value ?? "No data yet"}</p>
      <p className="t-caption t-muted">{note}</p>
    </div>
  );
}
