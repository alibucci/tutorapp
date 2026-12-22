import Link from "next/link";

/**
 * A small "Watch how" link to a Help Centre tutorial, for the dashboard
 * screen the tutorial covers (H318 §2/§5: contextual, in addition to the
 * central Help Centre - not instead of it).
 */
export function HelpLink({ topicId, label = "Watch how" }: { topicId: string; label?: string }) {
  return (
    <Link href={`/help/${topicId.toLowerCase()}`} className="v2-help-link inline-flex items-center gap-1.5 t-small font-medium">
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
        <path d="M8 5v14l11-7z" fill="currentColor" />
      </svg>
      {label}
    </Link>
  );
}
