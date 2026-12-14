import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceViewer } from "@/components/resources/ResourceViewer";
import { resourceReaderFor } from "@/lib/resourceAccess";
import { visibleLibraryOf } from "@/lib/resources";
import { readResourceText } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = { title: "Resource" };

const KIND: Record<string, string> = { textbook: "Textbook", worksheet: "Worksheet", curriculum: "Curriculum", other: "Resource" };
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * One teaching resource, looked at in the app (FF-007, section 18 req. 10).
 *
 * The same door as its download: the owner, or a tutor of the agency it is
 * shared with while that share is open (resourceReaderFor). Nothing here is a
 * public URL and nothing goes to an outside viewer. A PDF is drawn page by
 * page in the browser with its scripts never run; a picture is a picture; a
 * text file is shown as text. A Word file shows the text already read from
 * it, said plainly. Looking is not extraction: no model is asked anything.
 */
export default async function ResourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found = await resourceReaderFor(id);
  if (!found) notFound();
  const { resource: r, owned } = found;
  // Every version of this book the tutor can see, newest first.
  const versions = (await visibleLibraryOf(found.session.id))
    .filter((v) => v.family === r.family && !v.deletedAt)
    .sort((a, b) => b.revision - a.revision);
  const kindOf = r.sourceKind ?? "file";
  const text = kindOf === "file" && r.format === "docx" ? await readResourceText(r.id) : null;
  const facts = [
    KIND[r.kind] ?? "Resource",
    r.edition,
    r.unit,
    r.source,
    kindOf === "file" && r.pages ? `${r.pages} ${r.pages === 1 ? "page" : "pages"}` : "",
    `version ${r.revision}`,
    `added ${DATE.format(new Date(r.createdAt))}`,
  ].filter(Boolean);

  return (
    <div className="stack-lg max-w-5xl">
      <div className="stack-sm">
        <Link href="/resources" className="t-small underline underline-offset-2">
          &larr; Resources
        </Link>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="t-display">{r.title}</h1>
            <p className="t-small t-muted mt-1">{facts.join(" · ")}</p>
            {!owned && <p className="t-small t-muted mt-1">Shared with your agency: a supplement for your lessons, not yours to change.</p>}
            {r.archivedAt && <p className="note note-quiet t-small mt-2">Archived: not offered for new lessons.</p>}
          </div>
          {kindOf === "file" && (
            <a className="btn btn-ghost" href={`/api/resources/${r.id}/file`}>
              Download
            </a>
          )}
        </header>
      </div>

      {versions.length > 1 && (
        <nav className="flex flex-wrap items-center gap-2" aria-label="Versions">
          <span className="t-small t-muted">Versions:</span>
          {versions.map((v) => (
            <Link
              key={v.id}
              href={`/resources/${v.id}`}
              aria-current={v.id === r.id ? "page" : undefined}
              className={`btn btn-sm ${v.id === r.id ? "btn-soft" : "btn-quiet"}`}
            >
              {v.revision}
              {v.edition ? ` · ${v.edition}` : ""}
            </Link>
          ))}
        </nav>
      )}

      {kindOf === "book" ? (
        <section className="card card-pad stack-sm">
          <h2 className="t-title">A book you own</h2>
          <p className="t-small t-muted">
            Held as details only: the app has none of its text, so there is nothing to show here.
          </p>
          <dl className="v2-rows t-small">
            {r.book?.author && (
              <div>
                <dt>Author</dt>
                <dd>{r.book.author}</dd>
              </div>
            )}
            {r.book?.range && (
              <div>
                <dt>Part</dt>
                <dd>{r.book.range}</dd>
              </div>
            )}
            {r.resourceNotes && (
              <div>
                <dt>Your notes</dt>
                <dd>{r.resourceNotes}</dd>
              </div>
            )}
          </dl>
        </section>
      ) : kindOf === "video" ? (
        <section className="card card-pad stack-sm">
          <h2 className="t-title">A video you linked</h2>
          <p className="t-small t-muted">
            The app keeps only your link{r.video?.range ? ` and the part you chose (${r.video.range})` : ""}. It opens on{" "}
            {r.video?.platform ?? "its own site"}, not here.
          </p>
          {r.video?.url && (
            <a href={r.video.url} target="_blank" rel="noopener noreferrer" className="btn btn-soft self-start">
              Open the video
            </a>
          )}
          {r.resourceNotes && <p className="t-small">{r.resourceNotes}</p>}
        </section>
      ) : (
        <ResourceViewer
          id={r.id}
          format={r.format}
          pages={r.pages}
          title={r.title}
          docText={text ? text.chunks.map((c) => ({ page: c.page, section: c.section, text: c.text })) : undefined}
        />
      )}
    </div>
  );
}
