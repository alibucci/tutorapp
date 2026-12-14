import Link from "next/link";
import type { FoundMaterials } from "@/lib/copilot/materials";

/**
 * What the Copilot's "find materials" turned up (FF-008): the app's own
 * search of the tutor's materials, each with the reason it came up, a View
 * (FF-007) and the way onto the learner's next lesson. Nothing here was
 * written by the model.
 */
export function MaterialsCard({ found }: { found: FoundMaterials }) {
  return (
    <section className="v2-finder" aria-label={`Materials for ${found.topic}`}>
      {found.resources.length > 0 && (
        <div className="stack-sm">
          <h3 className="t-eyebrow">Resources</h3>
          <ul className="v2-finder-list">
            {found.resources.map((r) => (
              <li key={r.id} className="v2-finder-hit">
                <div className="min-w-0 space-y-1">
                  <Link href={`/resources/${r.id}`} className="font-semibold hover:underline" target="_blank" rel="noopener">
                    {r.title}
                    {r.edition && <span className="t-muted font-normal"> · {r.edition}</span>}
                  </Link>
                  <p className="t-small t-muted">
                    {r.access === "shared" ? "Shared with your agency · supplement only" : "Yours"} · version {r.revision}
                    {r.place && ` · best match ${r.place}`}
                  </p>
                  <p className="t-small">{r.why}</p>
                </div>
                <Link className="btn btn-soft btn-sm" href={`/resources/${r.id}`} target="_blank" rel="noopener">
                  View
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {found.lessons.length > 0 && (
        <div className="stack-sm">
          <h3 className="t-eyebrow">Lessons you already have</h3>
          <ul className="v2-finder-list">
            {found.lessons.map((l) => (
              <li key={`${l.planId}-${l.cardId}`} className="v2-finder-hit">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">{l.topic}</p>
                  <p className="t-small t-muted">
                    {l.slides} slides{l.level && ` · ${l.level}`}
                  </p>
                  <p className="t-small">{l.why}</p>
                </div>
                <Link className="btn btn-soft btn-sm" href={`/plans/${l.planId}/${l.cardId}`}>
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="t-small t-muted">
        {found.next ? (
          <>
            To use one, attach it on the next lesson,{" "}
            <Link className="underline" href={`/plans/${found.next.planId}/${found.next.cardId}`}>
              &ldquo;{found.next.topic}&rdquo;
            </Link>
            , or from{" "}
          </>
        ) : (
          <>To use one, attach it on a lesson of the plan, or from </>
        )}
        <Link className="underline" href="/resources">
          Resources
        </Link>
        .
      </p>
    </section>
  );
}
