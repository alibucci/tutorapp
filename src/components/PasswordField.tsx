"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-constants";

/**
 * A password input with Show. On a phone a typo in a new password, typed
 * blind, is a locked account; Show is the cheap fix.
 */
export function PasswordField({
  value,
  onChange,
  label,
  isNew = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** A password being chosen: the browser may suggest one, and the rule is shown. */
  isNew?: boolean;
}) {
  const t = useTranslations("PasswordField");
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="label">{label}</span>
      <span className="relative block">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={isNew ? "new-password" : "current-password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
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
      {isNew && <span className="hint">{t("minLength", { min: MIN_PASSWORD_LENGTH })}</span>}
    </label>
  );
}
