import Link from "next/link";

/**
 * Homework a signed-in child cannot open (F15-T04): not theirs, or not there.
 * The same words either way, and always a way back to their own page.
 */
export default function MineNotFound() {
  return (
    <div className="space-y-4">
      <h1 className="t-title">This page can&rsquo;t be opened</h1>
      <Link href="/me" className="btn btn-soft">
        Back to my page
      </Link>
    </div>
  );
}
