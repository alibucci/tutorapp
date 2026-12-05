"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isActivityPoint } from "@/lib/coverage";
import type { Delivery, DeliveryPoint, DeliverySlide, Taught } from "@/lib/lessonDelivery";
import type { PlanCheck } from "@/lib/types";

/**
 * What of the plan the lesson reached, and the one question it leaves: carry
 * the rest into the next planned lesson, or not.
 *
 * With `delivery` (a lesson that kept what it was taught from, F10-T02):
 * planned, shown and taught side by side, and the slides as taught. Shown is
 * never taught: the "Taught" column is the after-lesson check's alone.
 */
export function PlanCheckPanel({
  lessonId,
  check,
  planHref,
  delivery,
  deckHref,
}: {
  lessonId: string;
  check?: PlanCheck;
  planHref: string;
  delivery?: Delivery | null;
  /** The card's deck, for "the slides as taught" (?version=). */
  deckHref?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Written in the background: look again until it is there.
  useEffect(() => {
    if (check) return;
    const t = window.setInterval(() => router.refresh(), 4000);
    return () => window.clearInterval(t);
  }, [check, router]);

  if (!check && !delivery) {
    return <p className="note note-quiet">Checking the lesson against its plan…</p>;
  }
  // An activity is this lesson's only: it is not carried (carryOver).
  const rest = check ? [...check.missed, ...check.partial, ...(check.unclear ?? [])].filter((p) => !isActivityPoint(p)) : [];

  async function answer(carry: boolean) {
    setBusy(true);
    const result = await api<{ to?: string }>(`/api/lessons/${lessonId}/plan`, { method: "POST", json: { carry } });
    setBusy(false);
    if (!result.ok) setNote(result.error);
    else if (carry) setNote(result.data.to ? `Added to "${result.data.to}".` : "There is no planned lesson to add it to.");
    router.refresh();
  }

  const list = (label: string, items: string[], tag: string) =>
    items.length > 0 && (
      <div>
        <span className={`tag ${tag}`}>{label}</span>
        <ul className="mt-1 list-disc pl-5 t-small">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    );

  return (
    <section className="card card-pad stack-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Against the plan</h2>
        <a href={planHref} className="t-small underline">Open the plan</a>
      </div>
      {delivery && <Delivered d={delivery} deckHref={deckHref} checked={Boolean(check)} />}
      {!check && <p className="note note-quiet">Checking the lesson against its plan…</p>}
      {check && !delivery && (
        <>
          {list("Done", check.done, "tag-done")}
          {list("Partly", check.partial, "tag-info")}
          {list("Not reached", check.missed, "tag-warn")}
          {list("Needs confirmation", check.unclear ?? [], "tag-quiet")}
        </>
      )}
      {check && rest.length > 0 && !check.carried && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="t-small">Carry what was not done into the next lesson?</span>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void answer(true)}>
            Carry it over
          </button>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void answer(false)}>
            Leave it
          </button>
        </div>
      )}
      {check?.carried && <p className="t-small t-muted">{check.carried === "yes" ? "Carried to the next lesson." : "Left as it is."}</p>}
      {note && <p className="t-small">{note}</p>}
    </section>
  );
}

const TAUGHT: Record<Taught, { label: string; tag: string }> = {
  done: { label: "Done", tag: "tag-done" },
  partial: { label: "Partly", tag: "tag-info" },
  missed: { label: "Not reached", tag: "tag-warn" },
  unclear: { label: "Needs confirmation", tag: "tag-quiet" },
  unchecked: { label: "Not checked yet", tag: "tag-quiet" },
};

const SEEN: Record<DeliverySlide["seen"], string> = {
  class: "On the class's screen",
  tutor: "On your screen only",
  no: "Not shown",
  unknown: "Not known",
};

const versionLink = (deckHref: string | undefined, id: string | undefined, label: string) =>
  deckHref && id ? (
    <a href={`${deckHref}?version=${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" className="underline">
      {label}
    </a>
  ) : null;

/** Planned, shown and taught, for a lesson that kept what it was taught from. */
function Delivered({ d, deckHref, checked }: { d: Delivery; deckHref?: string; checked: boolean }) {
  const v = d.version;
  const shownCell = (p: DeliveryPoint) =>
    d.shown !== "recorded" ? "Not known" : p.slides ? `${p.slides.shown} of ${p.slides.total} slides` : "-";
  return (
    <div className="stack-sm">
      <div className="t-small space-y-1">
        {v ? (
          <p>
            Taught from the slides as they were when the lesson started ({v.slides} slides).{" "}
            {versionLink(deckHref, v.revisionId, "See them")}
          </p>
        ) : (
          <p>Taught without the app&rsquo;s slides.</p>
        )}
        {v?.changed && v.end && (
          <p>
            {v.changed === "teaching"
              ? "Changed during the lesson, including what was taught: "
              : "Changed during the lesson, only how it looked: "}
            it ended with {v.end.slides} slides. {versionLink(deckHref, v.end.revisionId, "See the slides it ended with")}
          </p>
        )}
        {d.shown === "recorded" && (
          <p>
            Shown: {d.counts.shown} of {d.counts.slides} slides
            {d.counts.onClass > 0 ? `, ${d.counts.onClass} of them on the class's screen` : ""}.
          </p>
        )}
        {d.shown === "unknown" && (
          <p className="t-muted">
            Which slides were shown is not known: they were not open in the app during the lesson (for example, the
            saved offline file).
          </p>
        )}
        {d.shown === "no_slides" && <p className="t-muted">Which slides were shown is not known.</p>}
      </div>

      {d.points.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full t-small">
            <thead>
              <tr className="text-left t-muted">
                <th className="py-2 pr-3 font-medium">Planned</th>
                <th className="py-2 pr-3 font-medium whitespace-nowrap">Shown</th>
                <th className="py-2 font-medium whitespace-nowrap">Taught</th>
              </tr>
            </thead>
            <tbody>
              {d.points.map((p, k) => (
                <tr key={`${k}-${p.text}`} className="border-t border-line align-top">
                  <td className="py-2 pr-3">{p.text}</td>
                  <td className="py-2 pr-3 whitespace-nowrap t-muted">{shownCell(p)}</td>
                  <td className="py-2 whitespace-nowrap">
                    <span className={`tag ${TAUGHT[p.taught].tag}`}>{TAUGHT[p.taught].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {d.shown === "recorded" && d.slides.length > 0 && (
        <details className="t-small">
          <summary className="cursor-pointer">Each slide</summary>
          <ol className="mt-2 space-y-1">
            {d.slides.map((s) => (
              <li key={s.id} className="flex gap-2">
                <span className="t-muted tabular-nums w-6 shrink-0">{s.removed ? "-" : s.n}</span>
                <span className="min-w-0 flex-1">
                  {s.title}
                  {s.removed && <span className="t-muted"> (taken out during the lesson)</span>}
                </span>
                <span className={s.seen === "no" ? "t-muted" : ""}>{SEEN[s.seen]}</span>
              </li>
            ))}
          </ol>
        </details>
      )}

      <p className="t-caption t-muted">
        Shown means on screen for at least five seconds; it is not the same as taught.
        {checked ? " Taught comes from the after-lesson check of the recording and your notes." : ""}
      </p>
    </div>
  );
}
