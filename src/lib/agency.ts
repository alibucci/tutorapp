import type { Session } from "./auth";
import { inviteHoursFor, newPasswordLink, passwordLinkUrl } from "./accountEmail";
import {
  createAgency,
  getAgency,
  getStudent,
  getTutor,
  listStudents,
  listTutors,
  logAgencyEvent,
  logAgencyMove,
  logReportAccess,
  revokeStudentReports,
  updateAgency,
  updateStudent,
  updateTutor,
} from "./store";
import { canActOnBackgroundRecord, canUseAgencyDoor } from "./tenantDoors";
import { AGENCY_NAME_MAX, type Agency, type AgencyRole, type Student, type Tutor } from "./types";

/**
 * Agencies (F17-T02): the tenant rules for the doors this slice adds.
 *
 * ARCH-F17 keeps it small. A tutor belongs to one agency at most; a student,
 * group, lesson and plan belong to a tutor, so they inherit the tenant through
 * it. The superadmin sees everything; an agency admin - a tutor with
 * `agencyRole: "admin"` - may act only inside their own agency. Nobody may
 * read or move a record that hangs off another agency's tutor.
 *
 * Deliberately NOT here: owns() in access.ts keeps its exact meaning, and the
 * existing student and lesson routes are not widened. The cross-route matrix
 * is T05. These helpers are used only by the new agency routes, and every one
 * of them is inert while AGENCY_TENANTS is off.
 */

/** AGENCY_TENANTS: "1" or "true" opens the feature. Unset or anything else: off. */
export function agencyTenantsEnabled(): boolean {
  const value = (process.env.AGENCY_TENANTS ?? "").trim().toLowerCase();
  return value === "1" || value === "true";
}

/** "admin:superadmin", "tutor:<id>": the same shape as a memory change's `by`. */
export function agencyActor(session: Pick<Session, "id" | "role">): string {
  return `${session.role === "admin" ? "admin" : "tutor"}:${session.id}`;
}

export type Denied = {
  error: string;
  status: 400 | 403 | 404 | 409;
};

const deny = (status: Denied["status"], error: string): Denied => ({ error, status });

/** The feature being off looks like the route not existing, like every pilot door. */
const hidden = (): Denied => deny(404, "Not found.");

type Door = { ok: true } | Denied;
type ReadDoor = { ok: true; agency: Agency } | Denied;

/** A signed-in tutor's own record. A superadmin has none. */
async function actingTutor(session: Session): Promise<Tutor | null> {
  return session.role === "tutor" ? getTutor(session.id) : null;
}

/**
 * May this session manage this agency and everything under it?
 *
 * The superadmin: yes, while the agency is not archived. An agency admin: only
 * their own agency, and only while it is not archived - an archived agency is
 * inert. A member, a tutor of another agency, or no session: no.
 */
export async function canManageAgency(session: Session, agencyId: string): Promise<boolean> {
  if (!agencyTenantsEnabled() || !agencyId) return false;
  const agency = await getAgency(agencyId);
  if (!agency) return false;
  const me = await actingTutor(session);
  return canUseAgencyDoor(session, me, agencyId, Boolean(agency.archivedAt), "manage");
}

/**
 * The read door for one agency's roster: a clean 403 for the wrong role, a
 * 404 for another tenant (never confirming that its agency exists), and the
 * record itself. Unlike managing, reading an archived agency is allowed - the
 * records are kept, only the lifecycle doors go inert.
 */
export async function agencyReadDoor(session: Session, agencyId: string): Promise<ReadDoor> {
  if (!agencyTenantsEnabled()) return hidden();
  const agency = await getAgency(agencyId);
  if (!agency) return hidden();
  const me = await actingTutor(session);
  if (canUseAgencyDoor(session, me, agencyId, Boolean(agency.archivedAt), "read")) return { ok: true, agency };
  // A wrong role is a clean 403; another tenant stays a 404 that never
  // confirms its agency exists.
  if (!me || me.agencyRole !== "admin") return deny(403, "You cannot read this agency.");
  return hidden();
}

/**
 * May this session read the agency's roster? The superadmin sees all; an
 * agency admin sees their own, archived included (the records are kept). A
 * member does not get the roster: an admin sees counts and statuses, not a
 * tutor's private material (ARCH-F17).
 */
export async function canReadAgency(session: Session, agencyId: string): Promise<boolean> {
  return "ok" in (await agencyReadDoor(session, agencyId));
}

/**
 * The management door shared by the agency routes: a clean 403 for the wrong
 * role, a 404 for another tenant (never confirming that its agency exists),
 * and a 409 once the agency is archived.
 */
async function agencyAdminDoor(session: Session, agencyId: string): Promise<Door> {
  if (!agencyTenantsEnabled()) return hidden();

  let me: Tutor | null = null;
  if (session.role !== "admin") {
    me = await actingTutor(session);
    if (!me || me.agencyRole !== "admin") return deny(403, "You cannot manage this agency.");
    if (me.agencyId !== agencyId) return hidden();
  }

  const agency = await getAgency(agencyId);
  if (!agency) return hidden();
  if (agency.archivedAt) return deny(409, "That agency is archived.");
  return { ok: true };
}

/**
 * May this session manage this tutor? The superadmin always may; an agency
 * admin only for a tutor in their own active agency. The archive and the
 * tenant checks live in canManageAgency, so this stays one rule.
 */
export async function canManageTutor(session: Session, tutor: Tutor): Promise<boolean> {
  if (!agencyTenantsEnabled()) return false;
  if (session.role === "admin") return true;
  if (!tutor.agencyId) return false;
  return canManageAgency(session, tutor.agencyId);
}

/**
 * The agency whose shared resources this tutor may see (F17-T04).
 *
 * Undefined means "no agency-shared material": the feature is off, the tutor
 * is not in an agency (the implicit single tenant), the tutor is suspended, or
 * the agency is archived. Their own library is unaffected - `tutorId` stays
 * the owner's always. Fail-closed: a stale `agencyId` on a resource is never
 * enough on its own; the viewer and the resource's owner must both still be
 * active members of an open agency.
 */
export async function agencyScopeOf(tutorId: string): Promise<string | undefined> {
  if (!agencyTenantsEnabled() || !tutorId) return undefined;
  const tutor = await getTutor(tutorId);
  if (!tutor || !tutor.active || !tutor.agencyId) return undefined;
  const agency = await getAgency(tutor.agencyId);
  if (!agency || agency.archivedAt) return undefined;
  return agency.id;
}

/** The tutors of one agency. Empty while the feature is off. */
export async function agencyTutorIds(agencyId: string): Promise<string[]> {
  if (!agencyTenantsEnabled() || !agencyId) return [];
  const tutors = await listTutors();
  return tutors.filter((t) => t.agencyId === agencyId).map((t) => t.id);
}

/** The active students who belong to the agency through their tutor. */
export async function agencyStudents(agencyId: string): Promise<Student[]> {
  const ids = new Set(await agencyTutorIds(agencyId));
  if (!ids.size) return [];
  const students = await listStudents();
  return students.filter((s) => ids.has(s.tutorId));
}

/**
 * The tenant check a background job makes before it acts on a record (F17-T05).
 *
 * The job has no session: the record names its owner. While AGENCY_TENANTS is
 * off this is true, so every job behaves exactly as it did. With it on, a
 * record whose tutor is missing or suspended, or whose agency is archived or
 * gone, is not acted on - revocation at execution, not only at the next request.
 */
export async function backgroundRecordOpen(tutorId: string): Promise<boolean> {
  if (!agencyTenantsEnabled()) return true;
  const tutor = await getTutor(tutorId);
  if (!tutor) return false;
  const agency = tutor.agencyId ? await getAgency(tutor.agencyId) : null;
  const agencyGone = Boolean(tutor.agencyId && !agency);
  return canActOnBackgroundRecord(
    { tutorActive: Boolean(tutor.active), agencyArchived: Boolean(agency?.archivedAt) || agencyGone },
    true,
  );
}

// --- the agency record -------------------------------------------------------

function readAgencyName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length > 0 && name.length <= AGENCY_NAME_MAX ? name : null;
}

export type AgencyResult = { agency: Agency } | Denied;

/** Superadmin only: a new agency. No tutors until they are attached. */
export async function createAgencyAs(session: Session, name: unknown): Promise<AgencyResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can create an agency.");
  const clean = readAgencyName(name);
  if (!clean) {
    return deny(400, `Give the agency a name of up to ${AGENCY_NAME_MAX} characters.`);
  }
  return { agency: await createAgency(clean) };
}

/** Superadmin only: a new name. An archived agency is inert, so it is refused. */
export async function renameAgencyAs(session: Session, id: string, name: unknown): Promise<AgencyResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can rename an agency.");
  const clean = readAgencyName(name);
  if (!clean) {
    return deny(400, `Give the agency a name of up to ${AGENCY_NAME_MAX} characters.`);
  }
  const agency = await getAgency(id);
  if (!agency) return hidden();
  if (agency.archivedAt) return deny(409, "That agency is archived.");
  const updated = await updateAgency(id, { name: clean });
  return updated ? { agency: updated } : hidden();
}

/**
 * Superadmin only: archive an agency. Nothing is deleted - tutors keep their
 * agencyId, students keep their tutor - but every agency-scoped door refuses
 * while the agency is archived. Archiving twice keeps the first time.
 */
export async function archiveAgencyAs(session: Session, id: string): Promise<AgencyResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can archive an agency.");
  const agency = await getAgency(id);
  if (!agency) return hidden();
  if (agency.archivedAt) return { agency };
  const updated = await updateAgency(id, { archivedAt: new Date().toISOString() });
  if (!updated) return hidden();
  // Consequential agency change: append-only, ids only (F17-T05).
  await logAgencyEvent({ agencyId: id, actor: agencyActor(session), event: "agency.archived" });
  return { agency: updated };
}

// --- a tutor's place in an agency -------------------------------------------

export type TutorResult = { tutor: Tutor; invite?: { link: string; expiresAt: string } } | Denied;

function readRole(value: unknown): AgencyRole | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value === "admin" || value === "member" ? value : undefined;
}

/**
 * Superadmin only: put a tutor in an agency, optionally as its admin. A tutor
 * already in another agency is refused rather than silently moved: detach is
 * its own deliberate action. Re-attaching to the same agency only sets the
 * role.
 */
export async function attachTutorToAgency(
  session: Session,
  agencyId: string,
  tutorId: string,
  role: unknown,
): Promise<TutorResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can attach a tutor to an agency.");
  if (role !== undefined && role !== null && role !== "admin" && role !== "member") {
    return deny(400, "An agency role is either admin, member, or empty.");
  }
  const agency = await getAgency(agencyId);
  if (!agency) return hidden();
  if (agency.archivedAt) return deny(409, "That agency is archived.");
  const tutor = await getTutor(tutorId);
  if (!tutor) return deny(404, "No such tutor.");
  if (tutor.agencyId && tutor.agencyId !== agencyId) {
    return deny(409, "That tutor already belongs to another agency. Detach them first.");
  }
  // Re-attaching with no role must not silently demote an existing admin.
  if (tutor.agencyId === agencyId && role === undefined) return { tutor };
  const alreadyIn = tutor.agencyId === agencyId;
  const nextRole = readRole(role) ?? "member";

  // A tutor invited before anyone knew they'd be agency staff got the longer
  // independent length. Mid-onboarding and newly attached, that unused
  // invitation is reissued now at the agency's own 7 days, not left to run on
  // the 14 it started with until someone happens to resend it. Decided from
  // `current` inside this one write, under the record's own lock: a password
  // set between the read above and this write leaves `current.mustChangePassword`
  // false, so it is never overwritten with a live invitation link on an
  // account that is already active.
  let invite: { link: string; expiresAt: string } | undefined;
  const updated = await updateTutor(tutorId, (current) => {
    const patch: Partial<Tutor> = { agencyId, agencyRole: nextRole };
    if (!current.agencyId && current.passwordLink?.kind === "invite" && current.mustChangePassword) {
      // The agency length, not current's (still independent, pre-patch).
      const { token, record } = newPasswordLink("invite", inviteHoursFor({ agencyId }) * 3600_000);
      patch.passwordLink = record;
      invite = { link: passwordLinkUrl(token), expiresAt: record.expiresAt };
    }
    return patch;
  });
  if (!updated) return deny(404, "No such tutor.");
  await logAgencyEvent({
    agencyId,
    actor: agencyActor(session),
    event: alreadyIn ? "tutor.role" : "tutor.attached",
    tutorId,
  });
  return invite ? { tutor: updated, invite } : { tutor: updated };
}

/**
 * Superadmin only: set or clear a tutor's role inside the agency they are
 * already in. `null` clears it; the tutor stays in the agency as a member.
 */
export async function setTutorAgencyRole(
  session: Session,
  agencyId: string,
  tutorId: string,
  role: unknown,
): Promise<TutorResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can change an agency role.");
  if (role !== null && role !== "admin" && role !== "member") {
    return deny(400, "An agency role is either admin, member, or empty.");
  }
  const agency = await getAgency(agencyId);
  if (!agency) return hidden();
  if (agency.archivedAt) return deny(409, "That agency is archived.");
  const tutor = await getTutor(tutorId);
  if (!tutor) return deny(404, "No such tutor.");
  if (tutor.agencyId !== agencyId) return deny(409, "That tutor is not in this agency.");
  const updated = await updateTutor(tutorId, { agencyRole: readRole(role) ?? undefined });
  if (!updated) return deny(404, "No such tutor.");
  await logAgencyEvent({ agencyId, actor: agencyActor(session), event: "tutor.role", tutorId });
  return { tutor: updated };
}

/**
 * Superadmin only: take a tutor out of an agency. The tutor's students stay
 * theirs, so they leave the tenant with the tutor (the tenant is inherited,
 * never copied); their history is untouched. The caller decides when that is
 * the right thing to do.
 */
export async function detachTutorFromAgency(session: Session, agencyId: string, tutorId: string): Promise<TutorResult> {
  if (!agencyTenantsEnabled()) return hidden();
  if (session.role !== "admin") return deny(403, "Only the superadmin can detach a tutor from an agency.");
  const agency = await getAgency(agencyId);
  if (!agency) return hidden();
  if (agency.archivedAt) return deny(409, "That agency is archived.");
  const tutor = await getTutor(tutorId);
  if (!tutor) return deny(404, "No such tutor.");
  if (tutor.agencyId !== agencyId) return deny(409, "That tutor is not in this agency.");
  const updated = await updateTutor(tutorId, { agencyId: undefined, agencyRole: undefined });
  if (!updated) return deny(404, "No such tutor.");
  await logAgencyEvent({ agencyId, actor: agencyActor(session), event: "tutor.detached", tutorId });
  return { tutor: updated };
}

// --- moving one student between two tutors of the same agency ----------------

export type MoveResult = { student: Student } | Denied;

/**
 * Move one student from one tutor to another inside the same agency
 * (F17-T02). The superadmin or that agency's admin may do it.
 *
 * The student's id never changes, so lessons, attempts and history stay
 * exactly where they are: they point at the student, not at the tutor. The
 * old tutor loses access through the ordinary owns() rule as soon as
 * `tutorId` changes, and the new tutor gains it - no second record, nothing
 * copied.
 *
 * `fromTutorId` is the caller's expectation, not a hint: if the student has
 * moved since the form was opened (or a second move raced this one) the move
 * is refused with 409 and nothing is written. The check and the write happen
 * in one update, under the student's own lock.
 */
export async function moveStudentWithinAgency(
  session: Session,
  input: { agencyId: string; studentId: string; fromTutorId: string; toTutorId: string },
): Promise<MoveResult> {
  if (!agencyTenantsEnabled()) return hidden();
  const { agencyId, studentId, fromTutorId, toTutorId } = input;
  if (![agencyId, studentId, fromTutorId, toTutorId].every((v) => typeof v === "string" && v.length > 0)) {
    return deny(400, "An agency, a student and both tutors are required.");
  }

  const door = await agencyAdminDoor(session, agencyId);
  if (!("ok" in door)) return door;

  // The student is only reachable through a tutor of this agency: another
  // tenant's student is a 404 here, exactly like a made-up id.
  const student = await getStudent(studentId);
  if (!student) return hidden();
  const from = await getTutor(student.tutorId);
  if (!from || from.agencyId !== agencyId) return hidden();

  if (student.archivedAt) return deny(409, "That student is archived. Restore them first.");
  if (student.tutorId !== fromTutorId) {
    return deny(409, "That student's tutor has changed. Reload and try again.");
  }
  if (toTutorId === student.tutorId) {
    return deny(400, "That student is already with that tutor.");
  }
  const to = await getTutor(toTutorId);
  if (!to || to.agencyId !== agencyId) return hidden();
  if (!to.active) return deny(409, "That tutor is suspended.");

  let stale = false;
  const moved = await updateStudent(student.id, (current) => {
    if (current.archivedAt || current.tutorId !== fromTutorId) {
      stale = true;
      return null;
    }
    return { tutorId: toTutorId };
  });
  if (stale) return deny(409, "That student's tutor has changed. Reload and try again.");
  if (!moved) return hidden();

  await logAgencyMove({
    agencyId,
    studentId: moved.id,
    fromTutorId,
    toTutorId,
    by: agencyActor(session),
  });

  // The child's weekly notes were published for the family link while the old
  // tutor taught them (F16-T04). The move revokes that visibility; the notes
  // and their publication lines stay, and the new tutor publishes again by
  // approving. Nothing is sent anywhere (D42).
  if (await revokeStudentReports(moved.id, "tutor-changed")) {
    await logReportAccess({
      event: "report.revoked",
      studentId: moved.id,
      reason: "tutor-changed",
      by: agencyActor(session),
    });
  }
  return { student: moved };
}
