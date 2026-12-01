import Link from "next/link";

/**
 * A student id that is not the tutor's own, or no longer exists. Both read
 * the same on purpose (access.ts): the page never says whether another
 * tutor's child exists.
 */
export default function StudentNotFound() {
  return (
    <div className="stack measure">
      <h1 className="t-display">Student not found</h1>
      <p className="t-muted">
        This student may have been deleted, or is not one of yours. Their details are only shown to their own tutor.
      </p>
      <Link href="/" className="btn btn-quiet">
        Back to students
      </Link>
    </div>
  );
}
