/**
 * The child's device remembering its live lesson (F05-T03 slice 3, resume).
 *
 * Only the session id and the time are kept, under the child's own private
 * key. The short code is never stored: "Continue" is a shortcut back to the
 * live page, which still joins with the link key and the code exactly as
 * before. There is no new door into a lesson here, and no answer machinery.
 */

export type LiveResume = { sessionId: string; at: string };

const PREFIX = "aloudli:live:";

/** One child's private link has one remembered session. */
export function liveResumeKey(linkKey: string): string {
  return `${PREFIX}${linkKey}`;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // A browser with storage blocked still gets a working live lesson.
    return null;
  }
}

export function saveLiveResume(
  linkKey: string,
  sessionId: string,
  at = new Date().toISOString(),
  store: Store | null = defaultStore(),
): void {
  if (!store) return;
  try {
    store.setItem(liveResumeKey(linkKey), JSON.stringify({ sessionId, at } satisfies LiveResume));
  } catch {
    // Private mode may refuse the write; the lesson itself carries on.
  }
}

export function readLiveResume(linkKey: string, store: Store | null = defaultStore()): LiveResume | null {
  if (!store) return null;
  try {
    const raw = store.getItem(liveResumeKey(linkKey));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<LiveResume>;
    if (typeof saved.sessionId !== "string" || !saved.sessionId) return null;
    return { sessionId: saved.sessionId, at: typeof saved.at === "string" ? saved.at : "" };
  } catch {
    return null;
  }
}

export function clearLiveResume(linkKey: string, store: Store | null = defaultStore()): void {
  if (!store) return;
  try {
    store.removeItem(liveResumeKey(linkKey));
  } catch {
    // Nothing to recover: the entry will be overwritten or rewritten next time.
  }
}
