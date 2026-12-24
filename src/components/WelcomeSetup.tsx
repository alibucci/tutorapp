"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PasswordField } from "@/components/PasswordField";
import { api } from "@/lib/api";

type Props = {
  name: string;
  login: string;
  needsPassword: boolean;
  needsEmail: boolean;
  /** An address the link was sent to and not opened yet. */
  pending: string | null;
  note?: string;
};

/**
 * The steps of /welcome, one at a time. The server decides which are left;
 * each one done refreshes the page, which shows the next or lets them in.
 */
export function WelcomeSetup({ name, login, needsPassword, needsEmail, pending, note }: Props) {
  const t = useTranslations("WelcomeSetup");
  const router = useRouter();
  const first = name.split(" ")[0] || name;

  return (
    <div className="stack">
      <header>
        <p className="t-eyebrow">{t("brand")}</p>
        <h1 className="t-display mt-2">{t("greeting", { firstName: first })}</h1>
        <p className="t-body t-muted mt-2">{needsPassword ? t("twoSteps") : t("oneStep")}</p>
      </header>

      {needsPassword ? (
        <PasswordStep onDone={() => router.refresh()} />
      ) : needsEmail ? (
        <EmailStep login={login} pending={pending} note={note} />
      ) : null}

      <SignOut />
    </div>
  );
}

function PasswordStep({ onDone }: { onDone: () => void }) {
  const t = useTranslations("WelcomeSetup");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api("/api/account/setup", { method: "POST", json: { password } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone();
  }

  return (
    <form onSubmit={submit} className="card card-pad stack-sm">
      <h2 className="t-title">{t("passwordStepTitle")}</h2>
      <p className="t-small t-muted">{t("passwordStepHint")}</p>
      <PasswordField value={password} onChange={setPassword} label={t("newPasswordLabel")} isNew />
      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn btn-primary btn-lg btn-block">
        {busy ? t("saving") : t("savePassword")}
      </button>
    </form>
  );
}

function EmailStep({ login, pending, note }: { login: string; pending: string | null; note?: string }) {
  const t = useTranslations("WelcomeSetup");
  const router = useRouter();
  const [editing, setEditing] = useState(!pending);
  // A login that is an address may well be theirs: offer it, but let them change it.
  const [address, setAddress] = useState(pending ?? (login.includes("@") ? login : ""));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    note ? { ok: false, text: note } : null,
  );

  // The link is often opened on a phone: when they come back to this tab,
  // look again, and the page moves on by itself if it was confirmed.
  useEffect(() => {
    if (editing) return;
    const look = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", look);
    const timer = window.setInterval(look, 8000);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.clearInterval(timer);
    };
  }, [editing, router]);

  async function send(to: string) {
    setBusy(true);
    setMessage(null);
    const result = await api<{ address: string }>(
      "/api/account/email",
      { method: "PUT", json: { address: to } },
      t("genericError"),
    );
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: result.error });
      return;
    }
    setEditing(false);
    setMessage({ ok: true, text: t("sentTo", { address: result.data.address }) });
    router.refresh();
  }

  if (editing) {
    return (
      <form
        className="card card-pad stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void send(address);
        }}
      >
        <h2 className="t-title">{t("emailStepTitle")}</h2>
        <p className="t-small t-muted">{t("emailStepHint")}</p>
        <label className="block">
          <span className="label">{t("emailLabel")}</span>
          <input
            type="email"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            className="field"
          />
        </label>
        {message && (
          <p role={message.ok ? undefined : "alert"} className={`note ${message.ok ? "note-accent" : "note-warn"}`}>
            {message.text}
          </p>
        )}
        <button disabled={busy} className="btn btn-primary btn-lg btn-block">
          {busy ? t("sending") : t("sendLink")}
        </button>
        {pending && (
          <button type="button" onClick={() => setEditing(false)} className="btn btn-quiet btn-block">
            {t("cancel")}
          </button>
        )}
      </form>
    );
  }

  return (
    <section className="card card-pad stack-sm">
      <h2 className="t-title">{t("checkEmailTitle")}</h2>
      <p className="t-body">
        {t.rich("checkEmailBody", {
          address: pending ?? "",
          strong: (chunks) => <strong className="break-all">{chunks}</strong>,
        })}
      </p>
      <p className="t-small t-muted">{t("checkSpam")}</p>
      {message && (
        <p role={message.ok ? undefined : "alert"} className={`note ${message.ok ? "note-accent" : "note-warn"}`}>
          {message.text}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void send(pending ?? address)} disabled={busy} className="btn btn-quiet btn-sm">
          {busy ? t("sending") : t("sendAgain")}
        </button>
        <button onClick={() => setEditing(true)} disabled={busy} className="btn btn-quiet btn-sm">
          {t("useDifferent")}
        </button>
      </div>
    </section>
  );
}

function SignOut() {
  const t = useTranslations("WelcomeSetup");
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() =>
        void fetch("/api/auth", { method: "DELETE" }).finally(() => {
          router.push("/login");
          router.refresh();
        })
      }
      className="btn btn-quiet btn-block t-small"
    >
      {t("signOut")}
    </button>
  );
}
