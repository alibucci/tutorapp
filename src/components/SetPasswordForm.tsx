"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PasswordField } from "@/components/PasswordField";
import { api } from "@/lib/api";

export function SetPasswordForm({ token, login }: { token: string; login: string }) {
  const t = useTranslations("SetPasswordForm");
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api<{ next: string }>(
      "/api/auth/password",
      { method: "POST", json: { token, password } },
      t("genericError"),
    );
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.push(result.data.next);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card card-pad stack-sm">
      {/* Lets a password manager file the new password under the right name. */}
      <input type="text" name="username" value={login} autoComplete="username" readOnly hidden />
      <p className="t-small t-muted">
        {t("loginLabel")} <strong className="break-all">{login}</strong>
      </p>
      <PasswordField value={password} onChange={setPassword} label={t("passwordLabel")} isNew />
      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn btn-primary btn-lg btn-block">
        {busy ? t("saving") : t("submit")}
      </button>
    </form>
  );
}
