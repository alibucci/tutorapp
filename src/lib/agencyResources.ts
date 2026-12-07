import { agencyActor, agencyScopeOf, agencyTenantsEnabled, canManageAgency, type Denied } from "./agency";
import type { Session } from "./auth";
import { ownResource } from "./resources";
import { getAgency, getResource, getTutor, logAgencyEvent, updateResource } from "./store";
import type { Resource } from "./types";

/**
 * Sharing one F09 resource with an agency, and revoking it (F17-T04).
 *
 * The narrowest slice of ARCH-F17's "a resource is visible to the agency's
 * tutors, never outside it": the resource record itself grows `agencyId`,
 * `sharedAt` and `sharedBy`. It is not copied, not re-uploaded and not moved
 * to a second store - the owner keeps `tutorId` and the same file.
 *
 * Who may do what:
 * - Share: only the owner, and only while they are an active member of an
 *   open agency. A resource scoped to one child or group stays personal - the
 *   narrowest fail-closed default, since its whole point is one learner.
 * - Revoke: the owner always; that agency's admin or the superadmin through
 *   the same F17-T02 door; a peer member gets a clean 403; anyone else gets
 *   the 404 that never confirms a resource exists.
 *
 * Revocation clears the agency scope and nothing else. No plan, card, source
 * reference or built slide is rewritten: a lesson that already used the
 * resource keeps its own snapshot and attribution, exactly as F09 keeps it
 * after a deleted resource. Every helper is inert while AGENCY_TENANTS is off.
 */

export type SharedResult = { resource: Resource } | Denied;

const deny = (status: Denied["status"], error: string): Denied => ({ error, status });

/** The feature being off looks like the route not existing, like every pilot door. */
const hidden = (): Denied => deny(404, "Not found.");

/**
 * Share the owner's own resource with the owner's agency. Idempotent: sharing
 * an already-shared resource to the same agency changes nothing and writes no
 * second audit line.
 */
export async function shareResourceWithAgency(session: Session, id: string): Promise<SharedResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "tutor") return deny(403, "Only a tutor can share their own resource.");

  const agencyId = await agencyScopeOf(session.id);
  if (!agencyId) {
    const me = await getTutor(session.id);
    if (!me?.agencyId) return deny(409, "You are not in an agency, so there is nobody to share with yet.");
    return deny(409, "That agency is archived, or your account is suspended.");
  }
  const agency = await getAgency(agencyId);
  if (!agency) return hidden();

  const resource = await getResource(id);
  if (!ownResource(resource, session.id)) return deny(404, "No such resource.");
  if (resource.archivedAt) return deny(409, "Restore that resource before sharing it.");
  if (resource.scope.kind !== "tutor") {
    return deny(409, "Only a resource for all your lessons can be shared with your agency. A resource for one child or group stays personal.");
  }
  if (resource.agencyId === agencyId && resource.sharedAt) return { resource };

  const now = new Date().toISOString();
  const updated = await updateResource(id, (current) =>
    ownResource(current, session.id) && !current.archivedAt
      ? { agencyId, sharedAt: now, sharedBy: agencyActor(session), updatedAt: now }
      : null,
  );
  if (!updated) return deny(409, "That resource changed. Reload and try again.");

  // Consequential agency change: append-only, ids only (F17-T05).
  await logAgencyEvent({ agencyId, actor: agencyActor(session), event: "resource.shared", resourceId: updated.id });
  return { resource: updated };
}

/**
 * Revoke a shared resource: the owner, that agency's admin, or the
 * superadmin. Clears the agency scope; the resource, its file, its text and
 * every lesson already built from it stay exactly where they are.
 */
export async function unshareResourceAs(session: Session, id: string): Promise<SharedResult> {
  if (!agencyTenantsEnabled()) return hidden();

  const resource = await getResource(id);
  if (!resource || resource.deletedAt || !resource.agencyId) return deny(404, "No such shared resource.");
  const agencyId = resource.agencyId;

  const owner = resource.tutorId === session.id;
  const admin = await canManageAgency(session, agencyId);
  if (!owner && !admin) {
    const me = session.role === "tutor" ? await getTutor(session.id) : null;
    // A peer in the same agency knows the agency; another tenant is never told
    // that this resource exists, shared or not.
    if (me?.agencyId === agencyId) return deny(403, "Only an agency admin can stop sharing another tutor's resource.");
    return hidden();
  }

  const now = new Date().toISOString();
  const updated = await updateResource(id, (current) =>
    current.agencyId
      ? { agencyId: undefined, sharedAt: undefined, sharedBy: undefined, updatedAt: now }
      : null,
  );
  if (!updated) return deny(404, "No such shared resource.");

  await logAgencyEvent({ agencyId, actor: agencyActor(session), event: "resource.unshared", resourceId: updated.id });
  return { resource: updated };
}
