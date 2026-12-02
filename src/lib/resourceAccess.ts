import { getSession, type Session } from "./auth";
import { ownResource } from "./resources";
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

/** One resource, for its owner only. Anyone else - by id, by URL - gets nothing. */
export async function resourceFor(id: string): Promise<{ session: Session; resource: Resource } | null> {
  const session = await resourceTutor();
  if (!session) return null;
  const resource = await getResource(id);
  return ownResource(resource, session.id) ? { session, resource } : null;
}

/** What the tutor's pages show of a resource: never the stored file name or the hash. */
export type ResourceView = Omit<Resource, "fileName" | "hash" | "tutorId"> & {
  notes: string[];
  unreadPages: number[];
  pagesApprox?: boolean;
  readMs?: number;
};

export function viewOf(r: Resource, text: ResourceText | null): ResourceView {
  const rest: Partial<Resource> = { ...r };
  delete rest.fileName;
  delete rest.hash;
  delete rest.tutorId;
  return {
    ...(rest as Omit<Resource, "fileName" | "hash" | "tutorId">),
    notes: text?.notes ?? [],
    unreadPages: text?.pages.filter((p) => !p.read).map((p) => p.n) ?? [],
    ...(text?.pagesApprox && { pagesApprox: true }),
    ...(text && { readMs: text.ms }),
  };
}

export async function viewsOf(rows: Resource[]): Promise<ResourceView[]> {
  return Promise.all(rows.map(async (r) => viewOf(r, await readResourceText(r.id))));
}
