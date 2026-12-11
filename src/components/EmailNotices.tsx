"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PasswordField } from "@/components/PasswordField";
import { api } from "@/lib/api";

type Props = {
  /** The confirmed address. */
  address: string | null;
  /** A new address waiting for its link. */
  changing: string | null;
  /** Homework notices by email: on unless the tutor switched them off. */
  notices: boolean;
  /** Whether this server sends real mail (test message, notices). */
  canSend: boolean;
  just?: "confirmed" | "expired" | "taken";
};

const JUST = {
  confirmed: { ok: true, text: "Address confirmed. Password resets and notices go there now." },
  expired: { ok: false, text: "That link has expired or was replaced. Send a new one." },
  taken: { ok: false, text: "That address is already used by another account." },
} as const;

/**
 * The tutor's own email: shown, changed (password asked, the old address
 * working until the new one is confirmed), and homework notices on or off.
 */
export function EmailNotices({ address, changing, notices, canSend, just }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(just ? JUST[just] : null);

  async function run<T>(call: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (data: T) => string | null) {
    setBusy(true);
    setNote(null);
    const result = await call();
    setBusy(false);
    if (!result.ok) {
      setNote({ ok: false, text: result.error });
      return false;
    }
    const text = done(result.data);
    if (text) setNote({ ok: true, text });
    router.refresh();
    return true;
  }

  const change = (to: string) =>
    run(
      () => api<{ address: string }>("/api/account/email", { method: "PUT", json: { address: to, password } }, "Could not send the link. Try again."),
      (data) => {
        setEditing(false);
        setPassword("");
        setNext("");
        return `Link sent to ${data.address}. Your current address works until you open it.`;
      },
    );

  return (
    <section className="card card-pad space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-semibold">Email</span>
          <span className="block t-small t-muted truncate">{address ?? "Not confirmed yet"}</span>
        </span>
      </div>
      <p className="t-small t-muted">
        You can sign in with it, and a forgotten password is reset through it.
      </p>

      {changing && !editing && (
        <div className="note">
          Waiting for you to open the link sent to <strong className="break-all">{changing}</strong>.{" "}
          <button
            onClick={() => void run(() => api("/api/account/email", { method: "DELETE" }), () => null)}
            disabled={busy}
            className="t-small font-semibold text-accent"
          >
            Cancel the change
          </button>
        </div>
      )}

      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void change(next);
          }}
        >
          <label className="block">
            <span className="label">New email</span>
            <input
              type="email"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              className="field"
            />
          </label>
          <PasswordField value={password} onChange={setPassword} label="Your password" />
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="btn btn-primary btn-sm">
              {busy ? "Sending…" : "Send a confirmation link"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-quiet btn-sm">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        address && (
          <button onClick={() => setEditing(true)} disabled={busy} className="btn btn-quiet btn-sm">
            Change email
          </button>
        )
      )}

      {canSend && address && (
        <div className="space-y-2 border-t border-line pt-3">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={notices}
              disabled={busy}
              onChange={(e) =>
                void run(
                  () => api("/api/account/email", { method: "PATCH", json: { notices: e.target.checked } }),
                  () => null,
                )
              }
              className="mt-1"
            />
            <span className="t-small">
              <span className="block font-medium">Homework notices by email</span>
              <span className="t-muted">
                When a child finishes their homework, and when one struggles badly enough to be worth a second look.
              </span>
            </span>
          </label>
          {notices && (
            <button
              onClick={() =>
                void run(
                  () => api<{ sentTo: string }>("/api/account/email", { method: "POST" }),
                  (data) => `Sent to ${data.sentTo}. Not there in a minute? Look in spam.`,
                )
              }
              disabled={busy}
              className="btn btn-quiet btn-sm"
            >
              Send a test email
            </button>
          )}
        </div>
      )}

      {note && <p className={`note ${note.ok ? "note-accent" : "note-warn"}`}>{note.text}</p>}
    </section>
  );
}
