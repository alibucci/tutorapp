"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function LoginForm() {
  const t = useTranslations("LoginForm");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
    });

    if (!res.ok) {
      const body = (await res.json()) as { error?: string };
      setError(body.error ?? t("genericError"));
      setBusy(false);
      return;
    }

    const { next } = (await res.json()) as { next: string };
    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="stack">
      <div>
        <span
          aria-hidden
          className="grid h-12 w-12 place-items-center rounded-[var(--radius-lg)] bg-accent text-2xl font-bold text-white"
        >
          A
        </span>
        <h1 className="t-display mt-4">{t("brand")}</h1>
        <p className="t-body t-muted mt-2">{t("intro")}</p>
      </div>

      <div className="field-group">
        <label className="block">
          <span className="label">{t("emailLabel")}</span>
          {/* Plain text, not type=email: children and parents sign in with a
              username. Phones must not capitalise or "correct" it. */}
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

        <label className="block">
          <span className="label">{t("passwordLabel")}</span>
          <span className="relative block">
            <input
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              className="field pr-16"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute inset-y-0 right-0 px-4 t-small font-semibold text-accent"
            >
              {show ? t("hide") : t("show")}
            </button>
          </span>
        </label>
      </div>

      {error && (
        <p role="alert" className="note note-warn">
          {error} {t("passwordHint")}
        </p>
      )}

      <button type="submit" disabled={busy} className="btn btn-primary btn-lg btn-block">
        {busy ? t("submitting") : t("submit")}
      </button>

      <p className="t-small t-muted text-center">
        <Link href="/forgot" className="font-semibold text-accent touch-link">
          {t("forgot")}
        </Link>
        <br />
        {t("familyHint")}
      </p>

      <div className="text-center">
        <LanguageSwitcher />
      </div>
    </form>
  );
}
