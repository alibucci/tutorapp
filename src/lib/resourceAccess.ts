import { getSession, type Session } from "./auth";
import { agencySharedPool, ownResource } from "./resources";
import { getResource, readResourceText } from "./store";
import { resourcesOpenTo } from "./tutorList";
import type { Resource, ResourceText } from "./types";

/**
 * Who may reach the resource routes: a signed-in tutor with resources open.
 * Kept apart from resources.ts so that file stays free of request handling
 * and its rules can be tested as they are.
 */
export async function resourceTutor(): Promise<Session | null> {
  const session = await getSession();
  if (session?.role !== "tutor") return null;
  return (await resourcesOpenTo(session.id)) ? session : null;
}

/** One resource, for its owner only: changing it is never another tutor's. */
export async function resourceFor(id: string): Promise<{ session: Session; resource: Resource } | null> {
  const session = await resourceTutor();
  if (!session) return null;
  const resource = await getResource(id);
  return ownResource(resource, session.id) ? { session, resource } : null;
}

/**
 * One resource for reading: its owner, or - while AGENCY_TENANTS is on - a
 * tutor in the open agency it is shared with (F17-T04). The same record and
 * the same file store; another tenant still gets nothing. `owned` tells the
 * page which controls are the owner's and which are the shared view's.
 */
export async function resourceReaderFor(
  id: string,
): Promise<{ session: Session; resource: Resource; owned: boolean } | null> {
  const session = await resourceTutor();
  if (!session) return null;
  const resource = await getResource(id);
  if (!resource || resource.deletedAt) return null;
  if (resource.tutorId === session.id) return { session, resource, owned: true };
  const shared = await agencySharedPool(session.id);
  if (shared?.rows.some((r) => r.id === resource.id)) return { session, resource, owned: false };
  return null;
}

/** What the tutor's pages show of a resource: never the stored file name, the hash or another tutor's id. */
export type ResourceView = Omit<Resource, "fileName" | "hash" | "tutorId" | "sharedBy"> & {
  notes: string[];
  unreadPages: number[];
  pagesApprox?: boolean;
  readMs?: number;
  /** Present when the viewer was named: true for their own, false for a resource shared with their agency. */
  owned?: boolean;
};

export function viewOf(r: Resource, text: ResourceText | null, viewerTutorId?: string): ResourceView {
  const rest: Partial<Resource> = { ...r };
  delete rest.fileName;
  delete rest.hash;
  delete rest.tutorId;
  delete rest.sharedBy;
  return {
    ...(rest as Omit<Resource, "fileName" | "hash" | "tutorId" | "sharedBy">),
    notes: text?.notes ?? [],
    unreadPages: text?.pages.filter((p) => !p.read).map((p) => p.n) ?? [],
    ...(text?.pagesApprox && { pagesApprox: true }),
    ...(text && { readMs: text.ms }),
    ...(viewerTutorId ? { owned: r.tutorId === viewerTutorId } : {}),
  };
}

export async function viewsOf(rows: Resource[], viewerTutorId?: string): Promise<ResourceView[]> {
  return Promise.all(rows.map(async (r) => viewOf(r, await readResourceText(r.id), viewerTutorId)));
}
