import type {
  IntelligenceAnswer,
  IntelligenceBrief,
  ObservedEvidence,
} from "@/lib/copilot/intelligence";

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function dateOf(at?: string): string | null {
  if (!at) return null;
  const parsed = Date.parse(at);
  return Number.isNaN(parsed) ? null : DATE.format(parsed);
}

function SourceLine({ source, at }: { source: string; at?: string }) {
  const when = dateOf(at);
  return (
    <span className="t-caption t-muted">
      {" "}
      · {source}
      {when ? ` · ${when}` : ""}
    </span>
  );
}

/**
 * "What the evidence says" (F07-T04): the compact, read-only panel on the
 * copilot page. Three kinds of statement are visibly separate, each with its
 * own label, so the tutor never reads an AI reading as a recorded fact or an
 * observation as evidence.
 *
 * The panel shows the deterministic brief on page load. The AI section fills
 * in only after an intelligence turn; until then it says so, because no model
 * is called to render a page.
 */
export function IntelligencePanel({ view }: { view: IntelligenceBrief | IntelligenceAnswer }) {
  const answer = "ai" in view ? view : null;
  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-title">What the evidence says</h2>
        <span className="t-caption t-muted">read-only · one student</span>
      </div>
      <p className="t-small t-muted">
        Three kinds of statement, kept apart. A recorded result is evidence; your own words are your
        observation; the copilot&rsquo;s reading is an interpretation, not a fact.
      </p>

      <div>
        <p className="t-eyebrow flex flex-wrap items-center gap-2">
          <span className="tag tag-done">Observed</span> Recorded evidence
        </p>
        {view.observed.length ? (
          <ul className="t-small mt-1 space-y-1">
            {view.observed.map((item) => (
              <ObservedRow key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          <p className="t-small t-muted mt-1">No recorded result yet.</p>
        )}
      </div>

      <div>
        <p className="t-eyebrow flex flex-wrap items-center gap-2">
          <span className="tag tag-quiet">Your observation</span> Your own words, not fact
        </p>
        {view.tutor.length ? (
          <ul className="t-small mt-1 space-y-1">
            {view.tutor.map((item) => (
              <li key={item.id}>
                <span className="italic">&ldquo;{item.text}&rdquo;</span>
                <SourceLine source={item.source} {...(item.at && { at: item.at })} />
                {item.detail ? <span className="t-caption t-muted"> · {item.detail}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-small t-muted mt-1">Nothing written yet in a debrief or the profile.</p>
        )}
      </div>

      {view.gaps.length > 0 && (
        <div>
          <p className="t-eyebrow">Not recorded yet - not a weakness</p>
          <ul className="t-small mt-1 space-y-0.5">
            {view.gaps.map((gap) => (
              <li key={`${gap.topic}-${gap.text}`}>
                <span className="font-medium">{gap.topic}</span>
                <span className="t-muted"> · {gap.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="t-eyebrow flex flex-wrap items-center gap-2">
          <span className="tag tag-info">AI interpretation</span> Not a fact
        </p>
        {answer?.ai ? (
          <>
            <p className="t-small mt-1">{answer.ai.text}</p>
            <p className="t-caption t-muted">
              Confidence: {answer.ai.confidence}
              {answer.ai.uses.length
                ? ` · based on ${answer.ai.uses.length} recorded ${answer.ai.uses.length === 1 ? "item" : "items"}`
                : " · no record cited"}
            </p>
            {answer.ai.missing.length > 0 && (
              <div className="mt-2">
                <p className="t-eyebrow">What is missing</p>
                <ul className="t-small mt-1 list-disc pl-5 space-y-0.5">
                  {answer.ai.missing.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {answer.ai.recommendation && (
              <div className="note note-accent t-small mt-2">
                <b>Recommendation (AI):</b> {answer.ai.recommendation.text}
                <span className="t-muted"> · {answer.ai.recommendation.activity}</span>
              </div>
            )}
            {!answer.sufficient && answer.question && (
              <div className="note note-warn t-small mt-2">
                <b>Not enough evidence to recommend.</b> {answer.question}
              </div>
            )}
          </>
        ) : (
          <p className="t-small t-muted mt-1">
            No interpretation yet. Ask with the question type set to &ldquo;What the evidence says&rdquo; -
            the copilot reads only these records.
          </p>
        )}
      </div>

      {!answer && view.limits.length > 0 && <p className="hint">{view.limits[0]}</p>}
    </section>
  );
}

function ObservedRow({ item }: { item: ObservedEvidence }) {
  return (
    <li>
      <span>{item.text}</span>
      <SourceLine source={item.source} at={item.at} />
      {item.uncertain && <span className="tag tag-quiet ml-2">old evidence</span>}
      {item.unresolved && <span className="tag tag-warn ml-2">held back</span>}
      {item.detail ? <span className="block t-caption t-muted">{item.detail}</span> : null}
    </li>
  );
}
