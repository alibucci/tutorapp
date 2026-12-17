/**
 * Where a clip goes to be read. With the lesson's id, the server can put the
 * paid recognition down against that lesson and its child (V3 cost
 * measurement) rather than only against the tutor. Pure, so the browser and
 * the tests share it.
 */
export function transcribeUrl(language: string, { lines = false, lessonId }: { lines?: boolean; lessonId?: string } = {}): string {
  const query = new URLSearchParams({ lang: language });
  if (lines) query.set("lines", "1");
  if (lessonId) query.set("lesson", lessonId);
  return `/api/transcribe?${query}`;
}
