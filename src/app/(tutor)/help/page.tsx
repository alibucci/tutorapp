import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { HelpSearch } from "@/components/HelpSearch";
import { HelpVideo } from "@/components/HelpVideo";
import { WriteToUs } from "@/components/WriteToUs";
import { requireSession } from "@/lib/auth";
import { CORE_CHAPTERS, CORE_FILM, HELP_CATEGORIES, categoryOf, clock, helpEntries, helpFor } from "@/lib/help";
import { helpAccess } from "@/lib/helpAccess";
import { isSupportKind } from "@/lib/support";

export const metadata = { title: "Help" };

/**
 * The Help Center (UI/UX V2, prototype 20): search first, then the whole
 * lesson cycle film every tutor should see, then the topics by category, and
 * "Write to us". Only topics for features this tutor has are listed or found.
 * Signed-in tutors only (the layout and /api/auth/media both check).
 */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ write?: string }> }) {
  const t = await getTranslations("HelpPage");
  const tCategories = await getTranslations("HelpCategories");
  const topics = helpFor(await helpAccess(await requireSession()));
  // Home's "Contact support" and "Share a suggestion" open the form on the right kind.
  const { write } = await searchParams;
  const groups = HELP_CATEGORIES.map((c) => ({ ...c, items: topics.filter((t) => categoryOf(t.id) === c.id) })).filter(
    (c) => c.items.length,
  );

  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <div>
          <h1 className="t-display">{t("title")}</h1>
          <p className="t-muted mt-2">{t("subtitle")}</p>
        </div>
        <HelpSearch entries={helpEntries(topics)} />
      </header>

      <section className="space-y-3" aria-labelledby="start-here">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="start-here" className="t-title">
            {t("startHere")} · {CORE_FILM.title}
          </h2>
          <span className="t-caption t-muted">{clock(CORE_FILM.seconds)}</span>
        </div>
        <p className="t-small t-muted">{CORE_FILM.why}</p>
        <HelpVideo src={CORE_FILM.file} poster={CORE_FILM.poster} title={CORE_FILM.title} chapters={CORE_CHAPTERS} />
        <details className="v2-more" id="core-steps">
          <summary>{t("stepByStepDetails")}</summary>
          <ol className="mt-3 grid gap-3 lg:grid-cols-2">
            {CORE_CHAPTERS.map((c) => (
              <li key={c.id} id={c.id.toLowerCase()} className="card card-pad">
                <p className="t-eyebrow">
                  {c.id} · {clock(c.at)}
                </p>
                <h3 className="font-semibold mt-1">{c.title}</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 t-small">
                  {c.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </details>
      </section>

      <section className="space-y-3" aria-labelledby="by-topic">
        <h2 id="by-topic" className="t-title">
          {t("byTopic")}
        </h2>
        <div className="v2-help-cats">
          {groups.map((g) => (
            <section key={g.id} className="card card-pad space-y-2" aria-label={tCategories(g.id)}>
              <h3 className="t-subtitle">{tCategories(g.id)}</h3>
              <ul className="space-y-1">
                {g.items.map((topic) => (
                  <li key={topic.id}>
                    <Link href={`/help/${topic.id.toLowerCase()}`} className="v2-help-link">
                      <span>{topic.title}</span>
                      <span className="t-caption t-muted">{topic.seconds ? clock(topic.seconds) : t("stepsFallback")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>

      <WriteToUs key={write ?? ""} initialKind={isSupportKind(write) ? write : "problem"} />
    </article>
  );
}
