"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { api } from "@/lib/api";

export function ForgotForm() {
  const t = useTranslations("ForgotForm");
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
      t("genericError"),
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
          {t("backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="stack-sm">
      <p className="t-body t-muted">{t("intro")}</p>
      <label className="block">
        <span className="label">{t("emailLabel")}</span>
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
        {busy ? t("sending") : t("submit")}
      </button>
      <Link href="/login" className="btn btn-quiet btn-block">
        {t("backToSignIn")}
      </Link>
    </form>
  );
}
