"use client"; // Error boundaries must be client components.

import Link from "next/link";

/**
 * The student page could not be read (a store failure, a broken record).
 * Honest and calm: nothing in its place that could be mistaken for the
 * learner's data, and nothing was saved or lost by seeing this.
 */
export default function StudentError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert" className="stack measure">
      <h1 className="t-display">This page could not be loaded</h1>
      <p className="t-muted">Nothing was changed and nothing is lost. Try again in a moment; if it keeps happening, let us know.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={() => retry()}>
          Try again
        </button>
        <Link href="/" className="btn btn-quiet">
          Back to students
        </Link>
      </div>
    </div>
  );
}
