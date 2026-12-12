"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api<{ message: string }>(
      "/api/auth/forgot",
      { method: "POST", json: { email: email.trim() } },
      "Could not send the link. Try again.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSent(result.data.message);
  }

  if (sent) {
    return (
      <div className="stack-sm">
        <p className="note note-accent">{sent}</p>
        <Link href="/login" className="btn btn-quiet btn-block">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="stack-sm">
      <p className="t-body t-muted">
        Type your email or login. We send a link to the email you confirmed on
        your account.
      </p>
      <label className="block">
        <span className="label">Email or login</span>
        <input
          type="text"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          className="field"
        />
      </label>
      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn btn-primary btn-lg btn-block">
        {busy ? "Sending…" : "Send me a link"}
      </button>
      <Link href="/login" className="btn btn-quiet btn-block">
        Back to sign in
      </Link>
    </form>
  );
}
