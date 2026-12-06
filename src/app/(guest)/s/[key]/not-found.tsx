/**
 * A child's link that opens nothing (F15-T04): an unknown, replaced or
 * archived link, or homework that is not this child's. One kind message for
 * all of them, so the page never says whether a link or a homework exists.
 */
export default function LinkNotFound() {
  return (
    <div className="space-y-4">
      <h1 className="t-title">This page can&rsquo;t be opened</h1>
      <p className="t-body t-muted measure">
        If this link worked before, it may have been changed. Ask your tutor for your new link.
      </p>
    </div>
  );
}
