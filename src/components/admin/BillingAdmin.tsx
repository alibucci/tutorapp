"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Access } from "@/lib/billing";
import type { BillingRow } from "@/lib/billingAdmin";


const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Shanghai" });
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai" });
const day = (iso: string) => DAY.format(new Date(iso));
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });

const STATE: Record<Access["state"], string> = {
  waiting: "Waiting for the first lesson",
  trial: "Free trial",
  grace: "Trial ended, 48 hours' grace",
  paid: "Paid",
  paused: "Paused",
};

function stateLine(a: Access): string {
  switch (a.state) {
    case "trial":
      return `until ${day(a.endsAt)}`;
    case "grace":
      return `pauses ${WHEN.format(new Date(a.pausesAt))}`;
    case "paid":
      return `until ${day(a.paidThrough)}`;
    case "paused":
      return a.why === "operator" ? "by an operator" : a.why === "lapsed" ? "paid month ran out" : "trial not paid";
    default:
      return "";
  }
}

async function post(url: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return "The server did not answer.";
  if (res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? "That did not work.";
}

/** Enrol, then per learner: payment, refund, pause/restore, referral, history. */
export function BillingAdmin({ rows, candidates }: { rows: BillingRow[]; candidates: { id: string; label: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    const problem = await post(url, body);
    setBusy(false);
    if (problem) {
      setError(problem);
      return false;
    }
    router.refresh();
    return true;
  }

  return (
    <div className="stack-lg">
      {error && (
        <p className="note note-warn" role="alert">
          {error}
        </p>
      )}

      <form
        className="card space-y-4 p-5"
        aria-labelledby="enrol-title"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const form = e.currentTarget;
          const ok = await act("/api/admin/billing", {
            studentId: String(f.get("studentId") ?? ""),
            partner: f.get("partner") === "cheerplay" ? "cheerplay" : null,
            code: String(f.get("code") ?? ""),
          });
          if (ok) form.reset();
        }}
      >
        <h2 id="enrol-title" className="t-subtitle">
          Enrol a learner
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="label">Learner</span>
            <select name="studentId" className="field" required defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Came from</span>
            <select name="partner" className="field" defaultValue="cheerplay">
              <option value="cheerplay">CheerPlay</option>
              <option value="">No partner</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Partner code (optional)</span>
            <input name="code" className="field" maxLength={40} pattern="[A-Za-z0-9_\-]*" />
          </label>
        </div>
        <button className="btn btn-primary" disabled={busy}>
          Enrol
        </button>
      </form>

      {rows.length === 0 ? (
        <p className="card border-dashed p-8 text-center t-small t-muted">Nobody is enrolled yet.</p>
      ) : (
        rows.map((r) => <Learner key={r.id} row={r} busy={busy} act={act} />)
      )}
    </div>
  );
}

function Learner({ row: r, busy, act }: { row: BillingRow; busy: boolean; act: (url: string, body: unknown) => Promise<boolean> }) {
  const url = `/api/admin/billing/${r.id}`;
  const payments = r.payments.filter((p) => p.kind === "payment");
  return (
    <section className="card space-y-4 p-5" aria-labelledby={`b-${r.id}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`b-${r.id}`} className="t-subtitle">
          {r.learner} <span className="t-small t-muted">· {r.tutor}</span>
        </h2>
        <span className={`${r.access.state === "paused" ? "tag tag-warn" : r.access.state === "paid" ? "tag tag-done" : "tag tag-info"} max-w-full whitespace-normal`}>
          {STATE[r.access.state]} {stateLine(r.access)}
        </span>
      </header>
      <dl className="v2-facts">
        <dt>Came from</dt>
        <dd>{r.partner ? `${r.partner}${r.code ? ` (code ${r.code})` : ""}` : "No partner"}</dd>
        <dt>Quote</dt>
        <dd>¥{r.price} a month</dd>
        <dt>Trial</dt>
        <dd>{r.trial ? `${day(r.trial.startedAt)} – ${day(r.trial.endsAt)}, from a ${r.trial.via}` : "Not started"}</dd>
        <dt>Paid through</dt>
        <dd>{r.paidThrough ? day(r.paidThrough) : "—"}</dd>
        <dt>Notices</dt>
        <dd>{r.notices.length ? r.notices.map((n) => `${n.key}: ${n.state}`).join("; ") : "None yet"}</dd>
      </dl>

      <details>
        <summary className="t-small font-medium">Record a payment</summary>
        <form
          className="grid gap-3 sm:grid-cols-4 mt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const form = e.currentTarget;
            const ok = await act(url, {
              action: "payment",
              reference: String(f.get("reference") ?? ""),
              amount: Number(f.get("amount")),
              receivedOn: String(f.get("receivedOn") ?? ""),
              verified: f.get("verified") === "on" ? true : false,
            });
            if (ok) form.reset();
          }}
        >
          <label className="block">
            <span className="label">Reference</span>
            <input name="reference" className="field" required maxLength={80} />
          </label>
          <label className="block">
            <span className="label">Amount (¥)</span>
            <input name="amount" className="field" type="number" min="0.01" step="0.01" required defaultValue={r.price} />
          </label>
          <label className="block">
            <span className="label">Arrived on</span>
            <input name="receivedOn" className="field" type="date" required defaultValue={today()} />
          </label>
          <label className="flex items-end gap-2 t-small">
            <input name="verified" type="checkbox" required /> I saw the money arrive
          </label>
          <button className="btn btn-primary sm:col-span-4 justify-self-start" disabled={busy}>
            Record and extend by a month
          </button>
        </form>
      </details>

      {payments.some((p) => p.left > 0) && (
        <details>
          <summary className="t-small font-medium">Record a refund</summary>
          <form
            className="grid gap-3 sm:grid-cols-4 mt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const form = e.currentTarget;
              const ok = await act(url, {
                action: "refund",
                of: String(f.get("of") ?? ""),
                reference: String(f.get("reference") ?? ""),
                amount: Number(f.get("amount")),
                receivedOn: String(f.get("receivedOn") ?? ""),
                endAccess: f.get("endAccess") === "on",
              });
              if (ok) form.reset();
            }}
          >
            <label className="block">
              <span className="label">Of payment</span>
              <select name="of" className="field" required>
                {payments
                  .filter((p) => p.left > 0)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.reference} (¥{p.left} left)
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Refund reference</span>
              <input name="reference" className="field" required maxLength={80} />
            </label>
            <label className="block">
              <span className="label">Amount (¥)</span>
              <input name="amount" className="field" type="number" min="0.01" step="0.01" required />
            </label>
            <label className="block">
              <span className="label">Went back on</span>
              <input name="receivedOn" className="field" type="date" required defaultValue={today()} />
            </label>
            <label className="flex items-center gap-2 t-small sm:col-span-4">
              <input name="endAccess" type="checkbox" /> End the paid access now
            </label>
            <button className="btn btn-quiet sm:col-span-4 justify-self-start" disabled={busy}>
              Record the refund
            </button>
          </form>
        </details>
      )}

      <details>
        <summary className="t-small font-medium">Correct where they came from</summary>
        <form
          className="grid gap-3 sm:grid-cols-3 mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void act(url, { action: "referral", partner: f.get("partner") === "cheerplay" ? "cheerplay" : null, code: String(f.get("code") ?? "") });
          }}
        >
          <label className="block">
            <span className="label">Came from</span>
            <select name="partner" className="field" defaultValue={r.partner ? "cheerplay" : ""}>
              <option value="cheerplay">CheerPlay</option>
              <option value="">No partner</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Partner code</span>
            <input name="code" className="field" maxLength={40} defaultValue={r.code ?? ""} pattern="[A-Za-z0-9_\-]*" />
          </label>
          <button className="btn btn-quiet self-end justify-self-start" disabled={busy}>
            Save the correction
          </button>
        </form>
      </details>

      <div className="flex flex-wrap gap-2">
        {r.access.state === "paused" && r.access.why === "operator" ? (
          <button className="btn btn-quiet" disabled={busy} onClick={() => void act(url, { action: "restore" })}>
            Lift the pause
          </button>
        ) : (
          <button className="btn btn-quiet" disabled={busy} onClick={() => void act(url, { action: "pause" })}>
            Pause by hand
          </button>
        )}
      </div>

      {r.payments.length > 0 && (
        <table className="w-full t-small">
          <caption className="text-left t-small font-medium">Payments and refunds</caption>
          <thead>
            <tr className="text-left t-muted">
              <th>Kind</th>
              <th>Reference</th>
              <th>Amount</th>
              <th>Arrived</th>
              <th>Month bought</th>
            </tr>
          </thead>
          <tbody>
            {r.payments.map((p) => (
              <tr key={p.id}>
                <td>{p.kind}</td>
                <td>{p.reference}</td>
                <td>{p.kind === "refund" ? "−" : ""}¥{p.amount}</td>
                <td>{p.receivedOn}</td>
                <td>{p.period ? `${day(p.period.start)} – ${day(p.period.end)}` : p.endedAccess ? "access ended" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {r.history.length > 0 && (
        <details>
          <summary className="t-small font-medium">History</summary>
          <ol className="t-small mt-2 space-y-1">
            {r.history.map((h, i) => (
              <li key={i}>
                <span className="t-muted">{WHEN.format(new Date(h.at))}</span> · {h.event}
                {h.detail && <span className="t-muted"> · {h.detail}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
