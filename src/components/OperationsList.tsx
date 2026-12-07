"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ComponentType } from "react";
import { BookIcon, ChatIcon, ChevronRight, ImageIcon, MicIcon } from "@/components/ui";
import { api } from "@/lib/api";
import type { OperationIcon, OperationRow } from "@/lib/operations";

const ICONS: Record<OperationIcon, ComponentType> = {
  homework: ImageIcon,
  mic: MicIcon,
  book: BookIcon,
  chat: ChatIcon,
};

/**
 * The dashboard's needs-action list (F14-T04). Each row opens the record that
 * owns the work, and - where the tutor's own decision is the whole operation -
 * offers it in place: send the homework, approve the weekly note. Both go
 * through the routes the lesson and History pages use, so there is one rule
 * and one authorization check, not a second one here.
 *
 * A failed operation leaves the row where it is and says, plainly, what went
 * wrong; nothing claims to have gone out when it did not.
 */
export function OperationsList({ rows }: { rows: OperationRow[] }) {
  return (
    <ul className="grid gap-2.5 lg:grid-cols-2">
      {rows.map((row) => (
        <li key={row.id}>
          <OperationItem row={row} />
        </li>
      ))}
    </ul>
  );
}

function OperationItem({ row }: { row: OperationRow }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = ICONS[row.icon];
  const tone = row.tone === "warn" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent";

  async function act() {
    setBusy(true);
    setError(null);
    const result =
      row.action === "send"
        ? await api(
            `/api/lessons/${row.lessonId}/homework`,
            { method: "PATCH", json: { send: true } },
            "Could not send it. Try again.",
          )
        : await api(
            `/api/reports/${row.reportId}`,
            { method: "PATCH", json: { approved: true } },
            "Could not approve it. Try again.",
          );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const title =
    row.action === "open" ? (
      <span className="block font-semibold">{row.title}</span>
    ) : (
      <Link href={row.href} className="block font-semibold hover:underline">
        {row.title}
      </Link>
    );

  const body = (
    <>
      <span aria-hidden className={`todo-icon ${tone}`}>
        <Icon />
      </span>
      <span className="min-w-0 flex-1">
        {title}
        <span className="block t-small t-muted">{row.detail}</span>
        {row.error && <span className="mt-1 block t-small text-warn">{row.error}</span>}
        {error && (
          <span role="alert" className="mt-1 block t-small text-warn">
            {error}
          </span>
        )}
        {row.action !== "open" && (
          <button type="button" className="btn btn-soft btn-sm mt-2" disabled={busy} onClick={() => void act()}>
            {busy ? (row.action === "send" ? "Sending…" : "Approving…") : row.action === "send" ? "Send now" : "Approve"}
          </button>
        )}
      </span>
      <span className="t-muted">
        <ChevronRight />
      </span>
    </>
  );

  // A row with nothing to do in place is one link; a row with an action keeps
  // its title as the way to open and check first.
  return row.action === "open" ? (
    <Link href={row.href} className="card card-press todo">
      {body}
    </Link>
  ) : (
    <div className="card todo">{body}</div>
  );
}
