import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HelpVideo } from "@/components/HelpVideo";
import { requireSession } from "@/lib/auth";
import { CORE_FILM, categoryOf, clock, helpFor } from "@/lib/help";
import { helpAccess } from "@/lib/helpAccess";

type Params = { params: Promise<{ topic: string }> };

async function topics() {
  return helpFor(await helpAccess(await requireSession()));
}

export async function generateMetadata({ params }: Params) {
  const t = await getTranslations("HelpTopicPage");
  const topic = (await params).topic.toLowerCase();
  const f = (await topics()).find((x) => x.id.toLowerCase() === topic);
  return { title: f ? t("metadataTitle", { title: f.title }) : t("breadcrumbHelp") };
}

/**
 * One topic (UI/UX V2, prototype 21): the way back to Help and its category,
 * the film (where there is one), the steps written out, related topics from
 * the same category, and the way on.
 */
export default async function HelpTopicPage({ params }: Params) {
  const t = await getTranslations("HelpTopicPage");
  const tCategories = await getTranslations("HelpCategories");
  const list = await topics();
  const topic = (await params).topic.toLowerCase();
  const i = list.findIndex((x) => x.id.toLowerCase() === topic);
  // A topic for a feature this tutor does not have is not there at all.
  if (i < 0) notFound();
  const f = list[i];
  const prev = i > 0 ? list[i - 1] : null;
  const next = list[i + 1] ?? null;
  const category = categoryOf(f.id);
  const related = list.filter((x) => x.id !== f.id && categoryOf(x.id) === category).slice(0, 4);

  return (
    <article className="space-y-6">
      <header>
        <nav aria-label="Breadcrumb" className="t-small t-muted">
          <Link href="/help" className="underline">
            {t("breadcrumbHelp")}
          </Link>{" "}
          › {tCategories(category)}
          {f.seconds ? ` · ${clock(f.seconds)}` : ` · ${t("stepsFallback")}`}
        </nav>
        <h1 className="t-display mt-2">{f.title}</h1>
        <p className="t-muted mt-2 max-w-[42rem]">{f.why}</p>
      </header>

      {f.file && f.poster && <HelpVideo src={f.file} poster={f.poster} title={f.title} />}

      <section className="card card-pad space-y-3">
        <h2 className="t-title">{t("stepByStep")}</h2>
        <ol className="list-decimal space-y-1.5 pl-5">
          {f.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {f.tip && (
          <p className="note note-accent t-small">
            <span className="font-semibold">{t("tipLabel")}</span>
            {f.tip}
          </p>
        )}
      </section>

      {related.length > 0 && (
        <section className="space-y-2" aria-labelledby="related">
          <h2 id="related" className="t-subtitle">
            {t("moreIn", { category: tCategories(category) })}
          </h2>
          <ul className="card rows">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={`/help/${r.id.toLowerCase()}`} className="row row-link py-3">
                  <span className="min-w-0 flex-1 font-medium">{r.title}</span>
                  <span aria-hidden className="t-muted">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label="More help" className="grid gap-3 sm:grid-cols-2">
        <Link
          href={prev ? `/help/${prev.id.toLowerCase()}` : "/help"}
          className="card card-pad card-press block"
        >
          <span className="t-eyebrow block">← {t("previous")}</span>
          <span className="font-semibold">{prev ? prev.title : CORE_FILM.title}</span>
        </Link>
        {next && (
          <Link href={`/help/${next.id.toLowerCase()}`} className="card card-pad card-press block text-right">
            <span className="t-eyebrow block">{t("next")} →</span>
            <span className="font-semibold">{next.title}</span>
          </Link>
        )}
      </nav>
    </article>
  );
}
