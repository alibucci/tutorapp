import type { Role } from "./auth";
import type { AgencyRole } from "./types";

/**
 * F17-T05: every tenant door, declared once, and the central rules they use.
 *
 * ARCH-F17 says the tenant is checked at every door - page render, API route,
 * and any background job that acts on a record. This file is the inventory of
 * those doors. It is deliberately data, not documentation: the matrix test
 * (scripts/tenantMatrix.test.mjs) reads src/app from disk and fails when a
 * route or a page is missing here, or when a route file grows an HTTP method
 * no entry covers. A new route - including F17-T04's future resource and
 * policy routes - therefore has to declare its tenant policy or CI goes red.
 *
 * The five policies are the ones the task names:
 *
 * - `public`: no tenant at all. Sign-in, the device check, a family's own
 *   sign-in, and the private links by key (the key is the whole credential;
 *   keys are never tenant-scoped, per ARCH-F17).
 * - `tutor-own`: the signed-in tutor's own records. This is access.ts's
 *   owns(): the owning tutor or the superadmin, never another tutor. An
 *   agency admin does NOT get another tutor's private records through this
 *   door - their wider sight is the agency aggregate/roster doors only
 *   (ARCH-F17: "counts and statuses, not a tutor's private notes"). This is
 *   the fail-closed reading of the tenancy decision.
 * - `superadmin`: the administrator only.
 * - `agency-admin`: the agency in the URL/record, read by that agency's admin
 *   or the superadmin. A member is refused; another tenant is a 404 that does
 *   not confirm the agency exists; an archived agency is inert for management
 *   and still readable (the records are kept).
 * - `background-by-record`: a job with no request session. It derives the
 *   tenant from the record it is acting on, and refuses the record when its
 *   tutor is missing or suspended, or its agency is archived, while
 *   AGENCY_TENANTS is on. While the flag is off the check is true, so no
 *   individual workflow changes.
 *
 * AGENCY_TENANTS off: every rule below returns exactly what it returned before
 * F17. The flag decides whether the agency dimension is enforced at all; it
 * never weakens tutor-own.
 */

export type TenantPolicy =
  | "public"
  | "tutor-own"
  | "superadmin"
  | "agency-admin"
  | "background-by-record";

export const TENANT_POLICIES: readonly TenantPolicy[] = [
  "public",
  "tutor-own",
  "superadmin",
  "agency-admin",
  "background-by-record",
];

/** The central decision a door relies on. Each one is exercised by the matrix test. */
export type TenantCheck =
  | "public"
  | "tutor-record"
  | "admin"
  | "agency-read"
  | "agency-manage"
  | "background-record";

/** Which checks a policy may use. A door can be both tutor-own and keyed. */
const CHECKS_FOR_POLICY: Record<TenantPolicy, readonly TenantCheck[]> = {
  public: ["public"],
  "tutor-own": ["tutor-record"],
  superadmin: ["admin"],
  "agency-admin": ["agency-read", "agency-manage"],
  "background-by-record": ["background-record"],
};

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export type DoorKind = "route" | "page" | "job";

export type TenantDoor = {
  /** Repo-relative path, exactly as the matrix test finds it on disk. */
  file: string;
  kind: DoorKind;
  /** Route doors: the HTTP methods this entry accounts for. */
  methods?: readonly HttpMethod[];
  /** Job doors: the exported function that runs in the background. */
  job?: string;
  policies: readonly TenantPolicy[];
  check: TenantCheck;
  /** The concrete guard, in prose, for a reader and the report. */
  guard: string;
  /** A literal the matrix test looks for in the file, so a stale guard is caught. */
  token: string;
};

function route(
  file: string,
  methods: readonly HttpMethod[],
  policies: readonly TenantPolicy[],
  check: TenantCheck,
  guard: string,
  token: string,
): TenantDoor {
  return { file, kind: "route", methods, policies, check, guard, token };
}

function page(
  file: string,
  policy: TenantPolicy,
  check: TenantCheck,
  guard: string,
  token: string,
): TenantDoor {
  return { file, kind: "page", policies: [policy], check, guard, token };
}

function job(file: string, name: string, guard: string, token = "backgroundRecordOpen"): TenantDoor {
  return {
    file,
    kind: "job",
    job: name,
    policies: ["background-by-record"],
    check: "background-record",
    guard,
    token,
  };
}

const APP = "src/app";

export const TENANT_DOORS: readonly TenantDoor[] = [
  // --- API routes: public ----------------------------------------------------
  route(
    `${APP}/api/auth/route.ts`,
    ["POST", "DELETE"],
    ["public"],
    "public",
    "login and sign-out: credentials, or ending this browser's session",
    "checkAdmin",
  ),
  route(
    `${APP}/api/auth/media/route.ts`,
    ["GET"],
    ["public"],
    "public",
    "forward_auth for the help films: any signed-in staff session",
    "getSession",
  ),
  route(
    `${APP}/api/account/email/confirm/route.ts`,
    ["GET", "POST"],
    ["public"],
    "public",
    "email confirmation token; no session, the token is the credential (GET only forwards to the page)",
    "emailByConfirmToken",
  ),
  route(
    `${APP}/api/auth/password/route.ts`,
    ["POST"],
    ["public"],
    "public",
    "a password chosen from an invitation or reset link; the link's token is the credential",
    "tutorByPasswordToken",
  ),
  route(
    `${APP}/api/auth/forgot/route.ts`,
    ["POST"],
    ["public"],
    "public",
    "forgot password: mails a link to the account's confirmed address, same answer for every name",
    "confirmedEmail",
  ),
  route(
    `${APP}/(guest)/p/[key]/app.webmanifest/route.ts`,
    ["GET"],
    ["public"],
    "public",
    "a private link's manifest; no records are read",
    "linkManifest",
  ),
  route(
    `${APP}/(guest)/s/[key]/app.webmanifest/route.ts`,
    ["GET"],
    ["public"],
    "public",
    "a private link's manifest; no records are read",
    "linkManifest",
  ),
  route(
    `${APP}/api/preferences/locale/route.ts`,
    ["POST"],
    ["tutor-own", "public"],
    "public",
    "the interface language cookie, open to anyone including signed-out guests and family links; a signed-in tutor's own uiLocale is also saved on their own record, by session, never by a request-supplied id",
    "getSession",
  ),

  // --- API routes: the signed-in tutor's own account -------------------------
  route(`${APP}/api/account/route.ts`, ["PATCH", "DELETE"], ["tutor-own"], "tutor-record", "the tutor's own password and sessions", "getSession"),
  route(
    `${APP}/api/account/email/route.ts`,
    ["PUT", "PATCH", "DELETE", "POST"],
    ["tutor-own"],
    "tutor-record",
    "the tutor's own email: PUT also from /welcome, through the setup session (own record only)",
    "getSetupSession",
  ),
  route(
    `${APP}/api/account/setup/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "/welcome's first step: the tutor's own new password, setup session only",
    "getSetupSession",
  ),
  route(
    `${APP}/api/support/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "Write to us: the signed-in tutor's own message to the team, saved under their own id",
    "getSession",
  ),
  route(
    `${APP}/api/avatar/route.ts`,
    ["PUT", "POST"],
    ["tutor-own"],
    "tutor-record",
    "the signed-in tutor's own picture (FF-014): their session only",
    "getSession",
  ),
  route(
    `${APP}/api/avatar/[kind]/[id]/route.ts`,
    ["GET"],
    ["tutor-own", "public"],
    "public",
    "a profile photo: avatarPhotoFor - the tutor themselves; a learner's tutor or family session, while learner photos are open",
    "avatarPhotoFor",
  ),
  route(
    `${APP}/api/account/teaching/route.ts`,
    ["PUT", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "the tutor's own teaching defaults",
    "getSession",
  ),
  route(
    `${APP}/api/account/telegram/route.ts`,
    ["POST", "GET", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "the tutor's own Telegram link",
    "getSession",
  ),

  // --- API routes: superadmin only ------------------------------------------
  route(
    `${APP}/api/admin/billing/route.ts`,
    ["POST"],
    ["superadmin"],
    "admin",
    "the operator enrols a learner in the pilot (E1/E5); absent while PILOT_BILLING is off",
    "getSession",
  ),
  route(
    `${APP}/api/admin/billing/[studentId]/route.ts`,
    ["POST"],
    ["superadmin"],
    "admin",
    "the operator records payments, refunds, pauses and referral changes (E4/E5)",
    "getSession",
  ),
  route(
    `${APP}/api/admin/learning/route.ts`,
    ["PUT"],
    ["superadmin"],
    "admin",
    "the administrator sets the learning policy",
    "getSession",
  ),
  route(
    `${APP}/api/agencies/route.ts`,
    ["GET"],
    ["superadmin"],
    "admin",
    "list every agency: administrator only",
    "listAgencies",
  ),
  route(
    `${APP}/api/agencies/route.ts`,
    ["POST"],
    ["superadmin"],
    "admin",
    "create an agency: createAgencyAs checks the administrator role",
    "createAgencyAs",
  ),
  route(
    `${APP}/api/agencies/[id]/route.ts`,
    ["GET"],
    ["agency-admin"],
    "agency-read",
    "one agency's roster and students: agencyReadDoor",
    "agencyReadDoor",
  ),
  route(
    `${APP}/api/agencies/[id]/route.ts`,
    ["PATCH"],
    ["superadmin"],
    "admin",
    "rename/archive/attach/detach/role: the *As helpers check the administrator",
    "renameAgencyAs",
  ),
  route(
    `${APP}/api/agencies/[id]/move/route.ts`,
    ["POST"],
    ["agency-admin"],
    "agency-manage",
    "move a student inside one agency: moveStudentWithinAgency and its door",
    "moveStudentWithinAgency",
  ),
  route(
    `${APP}/api/tutors/route.ts`,
    ["GET", "POST"],
    ["superadmin"],
    "admin",
    "tutor accounts: administrator only",
    "getSession",
  ),
  route(
    `${APP}/api/tutors/[id]/route.ts`,
    ["PATCH"],
    ["superadmin"],
    "admin",
    "change one tutor account: administrator only",
    "getSession",
  ),

  // --- API routes: tutor-own -------------------------------------------------
  route(`${APP}/api/copilot/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "handleCopilotTurn resolves the child from the tutor's own roster", "handleCopilotTurn"),
  route(`${APP}/api/copilot/conversations/[id]/route.ts`, ["PATCH", "DELETE"], ["tutor-own"], "tutor-record", "a chat is changed only by the tutor who owns it, on a Copilot open to them", "manageCopilotConversation"),
  route(`${APP}/api/copilot/schedule/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "a schedule change stored on the tutor's own chat; changeSchedule re-checks the student or group is theirs", "decideScheduleProposal"),
  route(`${APP}/api/copilot/proposal/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "a stored proposal: approval.ts re-checks the plan, student and both pilots", "applyCopilotProposal"),
  route(`${APP}/api/groups/route.ts`, ["GET", "POST"], ["tutor-own"], "tutor-record", "the tutor's own saved groups", "getSession"),
  route(`${APP}/api/groups/[id]/route.ts`, ["GET", "PATCH"], ["tutor-own"], "tutor-record", "one saved group: groupFor", "groupFor"),
  route(`${APP}/api/schedule/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "one student's or group's lessons: studentFor / groupFor, then changeSchedule re-checks the owner", "studentFor"),
  route(`${APP}/api/lessons/route.ts`, ["GET", "POST"], ["tutor-own"], "tutor-record", "lessons of the tutor's own students: studentFor and listStudents(session.id)", "studentFor"),
  route(
    `${APP}/api/lessons/[id]/route.ts`,
    ["GET", "PATCH", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "one lesson: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/group/labels/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "a group lesson's speakers: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/group/split/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "split a group lesson: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/answers/route.ts`,
    ["POST"],
    ["tutor-own", "public"],
    "public",
    "the child's answers: homeworkFor, by tutor, family session or private key",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/auto/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "run homework automatically: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/copy/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "copy homework to another of the tutor's students: lessonFor and studentFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/draw/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "draw a homework picture: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/exercises/route.ts`,
    ["POST", "PUT"],
    ["tutor-own"],
    "tutor-record",
    "build or edit games: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/exercises/ask/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "ask the model about one exercise: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/image/route.ts`,
    ["GET"],
    ["tutor-own", "public"],
    "public",
    "a homework picture: homeworkFor, tutor, family session or key",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/reading/route.ts`,
    ["PUT", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "set or clear a reading task: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/reading/route.ts`,
    ["POST"],
    ["tutor-own", "public"],
    "public",
    "the child confirms a reading task: homeworkFor",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/redo/route.ts`,
    ["POST", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "reopen homework: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/results/route.ts`,
    ["POST"],
    ["tutor-own", "public"],
    "public",
    "the child's game results: homeworkFor",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/route.ts`,
    ["POST", "PATCH"],
    ["tutor-own"],
    "tutor-record",
    "send, take back or edit homework: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/speech/route.ts`,
    ["POST"],
    ["tutor-own", "public"],
    "public",
    "a spoken answer: homeworkFor",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/homework/voice/route.ts`,
    ["PUT", "POST"],
    ["tutor-own", "public"],
    "public",
    "voice consent and scoring: homeworkFor",
    "homeworkFor",
  ),
  route(
    `${APP}/api/lessons/[id]/parent-message/route.ts`,
    ["PATCH", "PUT"],
    ["tutor-own"],
    "tutor-record",
    "the parent message: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/plan/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "link homework to a plan card: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/review/route.ts`,
    ["PATCH"],
    ["tutor-own"],
    "tutor-record",
    "review state: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/skills/route.ts`,
    ["POST", "PUT", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "skills seen in one lesson: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/skip-debrief/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "skip the debrief: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/student/route.ts`,
    ["PUT"],
    ["tutor-own"],
    "tutor-record",
    "move a lesson to another of the tutor's students: lessonFor and studentFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/summary/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "summarise a lesson: lessonFor",
    "lessonFor",
  ),
  route(
    `${APP}/api/lessons/[id]/transcript/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "save a transcript: lessonFor",
    "lessonFor",
  ),
  route(`${APP}/api/library/pack/route.ts`, ["GET"], ["tutor-own"], "tutor-record", "a week's offline pack: planFor for every plan", "planFor"),
  route(`${APP}/api/plan-images/[name]/route.ts`, ["GET"], ["tutor-own"], "tutor-record", "a plan's picture: planFor", "planFor"),
  route(
    `${APP}/api/live/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "open a live session for the tutor's own lesson: getSession, then openSession checks the lesson owner",
    "getSession",
  ),
  route(
    `${APP}/api/live/[id]/route.ts`,
    ["PATCH"],
    ["tutor-own"],
    "tutor-record",
    "a live session's controls: the signed-in tutor owns the session",
    "getSession",
  ),
  route(
    `${APP}/api/live/[id]/state/route.ts`,
    ["GET"],
    ["tutor-own", "public"],
    "tutor-record",
    "poll a live session: the owning tutor sees the roster, a child's own key gets stateFor only",
    "getSession",
  ),
  route(
    `${APP}/api/live/[id]/join/route.ts`,
    ["POST"],
    ["public"],
    "public",
    "a child joins with their own private link key and the short code: joinSession",
    "joinSession",
  ),
  route(
    `${APP}/api/live/[id]/answers/route.ts`,
    ["POST"],
    ["public"],
    "public",
    "a child answers with their own link key: submitAnswer authorises and marks on the server",
    "submitAnswer",
  ),
  route(`${APP}/api/plans/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "open a plan for the tutor's own child or group", "getSession"),
  route(
    `${APP}/api/plans/[id]/route.ts`,
    ["GET", "PATCH"],
    ["tutor-own"],
    "tutor-record",
    "one plan: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/adaptation/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "plan adaptation: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "a new plan card: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/build/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "build a lesson: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/deck/route.ts`,
    ["GET"],
    ["tutor-own"],
    "tutor-record",
    "the card's deck: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/live/route.ts`,
    ["POST", "PATCH", "GET"],
    ["tutor-own"],
    "tutor-record",
    "live slides: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/rendered/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "store rendered slides: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/resources/route.ts`,
    ["PUT"],
    ["tutor-own"],
    "tutor-record",
    "attach resources to a card: planFor (and only the plan's own tutor's resources)",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/route.ts`,
    ["PATCH", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "edit or remove a card: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/shown/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "slides shown in a lesson: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/slides/route.ts`,
    ["PATCH"],
    ["tutor-own"],
    "tutor-record",
    "edit slides: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/cards/[cardId]/versions/route.ts`,
    ["GET", "POST"],
    ["tutor-own"],
    "tutor-record",
    "kept versions of a deck: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/draft/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "draft a plan structure: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/proposal/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "approve or discard a proposal: planFor",
    "planFor",
  ),
  route(
    `${APP}/api/plans/[id]/steps/route.ts`,
    ["GET", "PUT"],
    ["tutor-own"],
    "tutor-record",
    "book and video steps: planFor",
    "planFor",
  ),
  route(`${APP}/api/reports/[id]/route.ts`, ["PATCH"], ["tutor-own"], "tutor-record", "a parent report: studentFor through the report's student", "studentFor"),
  route(
    `${APP}/api/resources/route.ts`,
    ["GET", "POST"],
    ["tutor-own"],
    "tutor-record",
    "the tutor's own resource library plus what their open agency shares with them (F17-T04); an upload is the tutor's own",
    "resourceTutor",
  ),
  route(
    `${APP}/api/resources/discover/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "find materials (FF-008): the tutor's own resources and lessons plus what their agency shares; a learner id goes through learnerContext",
    "resourceTutor",
  ),
  route(
    `${APP}/api/resources/[id]/route.ts`,
    ["GET"],
    ["tutor-own"],
    "tutor-record",
    "one resource: its owner, or an agency tutor while it is shared to their open agency (resourceReaderFor)",
    "resourceReaderFor",
  ),
  route(
    `${APP}/api/resources/[id]/route.ts`,
    ["PATCH", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "change or delete one resource: only its owner (resourceFor), never the agency",
    "resourceFor",
  ),
  route(
    `${APP}/api/resources/[id]/file/route.ts`,
    ["GET"],
    ["tutor-own"],
    "tutor-record",
    "a resource's file: its owner, or an agency tutor while it is shared to their open agency; the same file checks",
    "resourceReaderFor",
  ),
  route(
    `${APP}/api/resources/[id]/share/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "share the owner's own resource with the owner's open agency: shareResourceWithAgency",
    "shareResourceWithAgency",
  ),
  route(
    `${APP}/api/resources/[id]/share/route.ts`,
    ["DELETE"],
    ["tutor-own", "agency-admin"],
    "agency-manage",
    "revoke a shared resource: the owner, that agency's admin, or the superadmin - unshareResourceAs and canManageAgency",
    "unshareResourceAs",
  ),
  route(`${APP}/api/students/route.ts`, ["GET", "POST"], ["tutor-own"], "tutor-record", "the tutor's own students", "getSession"),
  route(
    `${APP}/api/students/[id]/route.ts`,
    ["GET", "PATCH", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "one student: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/brief/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "a student's brief: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/christianity/route.ts`,
    ["PATCH", "POST"],
    ["tutor-own"],
    "tutor-record",
    "the Christianity programme for a student: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/logins/route.ts`,
    ["POST", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "a student's family sign-in: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/pilot/route.ts`,
    ["PUT"],
    ["tutor-own"],
    "tutor-record",
    "pilot fields for a student: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/practice/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "extra practice for a student: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/materials/route.ts`,
    ["PATCH"],
    ["tutor-own"],
    "tutor-record",
    "rename or archive a student's material: studentFor, and the record must be that student's",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/reports/route.ts`,
    ["GET", "POST"],
    ["tutor-own"],
    "tutor-record",
    "a student's reports: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/review/route.ts`,
    ["GET", "POST"],
    ["tutor-own"],
    "tutor-record",
    "a student's Smart Reviews: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/schedule/route.ts`,
    ["PUT"],
    ["tutor-own"],
    "tutor-record",
    "a student's learning schedule: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/schedule/group/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "a group's learning schedule: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/skills/correct/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "correct a skill: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/skills/tidy/route.ts`,
    ["POST", "PUT"],
    ["tutor-own"],
    "tutor-record",
    "tidy a student's skills: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/suggestions/route.ts`,
    ["POST"],
    ["tutor-own"],
    "tutor-record",
    "a student's suggestions: studentFor",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/avatar/route.ts`,
    ["PUT", "POST"],
    ["tutor-own"],
    "tutor-record",
    "a learner's picture (FF-003): studentFor; a photo also needs STUDENT_PHOTOS_TUTORS and the guardian's consent",
    "studentFor",
  ),
  route(
    `${APP}/api/students/[id]/teaching/route.ts`,
    ["PUT", "DELETE"],
    ["tutor-own"],
    "tutor-record",
    "a student's teaching defaults: studentFor",
    "studentFor",
  ),
  route(`${APP}/api/transcribe/route.ts`, ["POST"], ["tutor-own"], "tutor-record", "paid transcription: any signed-in staff session; a named lesson is used for cost attribution only when lessonFor says it is the tutor's own", "getSession"),

  // --- pages: public ---------------------------------------------------------
  page(`${APP}/login/page.tsx`, "public", "public", "sign-in", "getSession"),
  page(`${APP}/forgot/page.tsx`, "public", "public", "forgot password form", "ForgotForm"),
  page(`${APP}/confirm-email/page.tsx`, "public", "public", "confirm an email from a link; the token is the credential, the button confirms", "emailByConfirmToken"),
  page(`${APP}/password/page.tsx`, "public", "public", "choose a password from a link; the token is the credential", "tutorByPasswordToken"),
  page(`${APP}/welcome/page.tsx`, "tutor-own", "tutor-record", "the signed-in tutor's own setup: getSetupSession", "getSetupSession"),
  page(`${APP}/check/page.tsx`, "public", "public", "device check, deliberately before any login", "MicCheck"),
  page(`${APP}/(guest)/p/[key]/page.tsx`, "public", "public", "the parent's private link: getStudentByKey", "getStudentByKey"),
  page(`${APP}/(guest)/s/[key]/page.tsx`, "public", "public", "the child's private link: getStudentByKey", "getStudentByKey"),
  page(
    `${APP}/(guest)/s/[key]/quest/[lessonId]/page.tsx`,
    "public",
    "public",
    "a quest through the child's link: QuestPage calls homeworkFor with the key",
    "QuestPage",
  ),
  page(
    `${APP}/(guest)/s/[key]/live/[sessionId]/page.tsx`,
    "public",
    "public",
    "a live lesson through the child's link: getStudentByKey, then studentInLesson",
    "getStudentByKey",
  ),
  page(`${APP}/(family)/family/page.tsx`, "public", "public", "the signed-in family's own page: requireFamily", "requireFamily"),
  page(`${APP}/(family)/family/account/page.tsx`, "public", "public", "the signed-in family's own account: requireFamily", "requireFamily"),
  page(`${APP}/(family)/me/page.tsx`, "public", "public", "the signed-in child's own page: requireFamily", "requireFamily"),
  page(
    `${APP}/(family)/me/quest/[lessonId]/page.tsx`,
    "public",
    "public",
    "a quest for the signed-in family: requireFamily",
    "requireFamily",
  ),

  // --- pages: superadmin -----------------------------------------------------
  page(`${APP}/(admin)/admin/page.tsx`, "superadmin", "admin", "the administrator's console: requireAdmin", "requireAdmin"),
  page(`${APP}/(admin)/admin/agencies/[id]/page.tsx`, "superadmin", "admin", "agency oversight: requireAdmin and agencyOverview", "requireAdmin"),
  page(`${APP}/(admin)/admin/learning/page.tsx`, "superadmin", "admin", "the learning policy: requireAdmin", "requireAdmin"),
  page(`${APP}/(admin)/admin/tutors/[id]/page.tsx`, "superadmin", "admin", "one tutor's account: requireAdmin", "requireAdmin"),
  page(`${APP}/(admin)/admin/usage/page.tsx`, "superadmin", "admin", "usage: requireAdmin", "requireAdmin"),
  page(`${APP}/(admin)/admin/billing/page.tsx`, "superadmin", "admin", "the pilot's billing records: requireAdmin", "requireAdmin"),
  page(`${APP}/(admin)/admin/partnerships/page.tsx`, "superadmin", "admin", "partner referral counts: requireAdmin", "requireAdmin"),

  // --- pages: agency admin ---------------------------------------------------
  page(
    `${APP}/(tutor)/agency/page.tsx`,
    "agency-admin",
    "agency-read",
    "the agency overview: requireSession, the tutor's own admin role, then agencyOverview",
    "agencyOverview",
  ),

  // --- pages: tutor-own ------------------------------------------------------
  page(`${APP}/(tutor)/page.tsx`, "tutor-own", "tutor-record", "the tutor's own home: requireSession and listStudents(session.id)", "requireSession"),
  page(`${APP}/(tutor)/account/page.tsx`, "tutor-own", "tutor-record", "the tutor's own account", "requireSession"),
  page(`${APP}/(tutor)/copilot/page.tsx`, "tutor-own", "tutor-record", "the tutor's own copilot: requireSession and their own students", "requireSession"),
  page(`${APP}/(panel)/copilot-panel/page.tsx`, "tutor-own", "tutor-record", "the same copilot in a side panel: requireSession and their own students", "requireSession"),
  page(`${APP}/(tutor)/groups/page.tsx`, "tutor-own", "tutor-record", "the tutor's own groups", "requireSession"),
  page(`${APP}/(tutor)/groups/[id]/page.tsx`, "tutor-own", "tutor-record", "one saved group: groupFor", "groupFor"),
  page(`${APP}/(tutor)/help/page.tsx`, "tutor-own", "tutor-record", "help, for a signed-in tutor", "requireSession"),
  page(`${APP}/(tutor)/help/[topic]/page.tsx`, "tutor-own", "tutor-record", "one help topic, for a signed-in tutor", "requireSession"),
  page(`${APP}/(tutor)/lesson/new/page.tsx`, "tutor-own", "tutor-record", "a new lesson for the tutor's own students", "requireSession"),
  page(
    `${APP}/(tutor)/lesson/[id]/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one lesson: lessonFor",
    "lessonFor",
  ),
  page(
    `${APP}/(tutor)/lesson/[id]/debrief/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one lesson's debrief: lessonFor",
    "lessonFor",
  ),
  page(
    `${APP}/(tutor)/lesson/[id]/group/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one group lesson: lessonFor",
    "lessonFor",
  ),
  page(
    `${APP}/(tutor)/lesson/[id]/review/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one lesson's review: lessonFor",
    "lessonFor",
  ),
  page(
    `${APP}/(embed)/preview/homework/[lessonId]/page.tsx`,
    "tutor-own",
    "tutor-record",
    "the homework as the child sees it, framed in the tutor's review: lessonFor",
    "lessonFor",
  ),
  page(`${APP}/(tutor)/library/page.tsx`, "tutor-own", "tutor-record", "the tutor's own plans", "requireSession"),
  page(`${APP}/(tutor)/plans/page.tsx`, "tutor-own", "tutor-record", "the tutor's own plans", "requireSession"),
  page(`${APP}/(tutor)/plans/[id]/page.tsx`, "tutor-own", "tutor-record", "one plan: planFor", "planFor"),
  page(
    `${APP}/(tutor)/plans/[id]/[cardId]/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one plan card: planFor",
    "planFor",
  ),
  page(`${APP}/(tutor)/resources/page.tsx`, "tutor-own", "tutor-record", "the tutor's own resources", "requireSession"),
  page(`${APP}/(tutor)/resources/[id]/page.tsx`, "tutor-own", "tutor-record", "one resource, looked at: the owner's or one shared with their agency", "resourceReaderFor"),
  page(`${APP}/(tutor)/student/new/page.tsx`, "tutor-own", "tutor-record", "the add-student form: requireSession", "requireSession"),
  page(`${APP}/(tutor)/student/[id]/page.tsx`, "tutor-own", "tutor-record", "one student: studentFor", "studentFor"),
  page(
    `${APP}/(tutor)/student/[id]/pilot/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one student's pilot report: studentFor",
    "studentFor",
  ),
  page(
    `${APP}/(tutor)/student/[id]/progress/page.tsx`,
    "tutor-own",
    "tutor-record",
    "one student's progress: studentFor",
    "studentFor",
  ),

  // --- background jobs: no session, the record names its tenant -------------
  job("src/lib/scheduler.ts", "runSchedule", "the learning scheduler: the student's own tutor and agency"),
  job("src/lib/scheduler.ts", "runSchedules", "the scheduler's pass: each learner through runSchedule"),
  job("src/lib/billingService.ts", "sendDay11Email", "the trial's Day 11 email: the learner's own tutor"),
  job("src/lib/notices.ts", "noticeHomeworkDone", "homework notices: the lesson's student's tutor"),
  job("src/lib/notices.ts", "noticeReviewWaiting", "waiting-review notice: the lesson's student's tutor"),
  job("src/lib/autoHomework.ts", "runAutoHomework", "the homework pipeline: the lesson's own student and tutor"),
  job("src/lib/autoHomework.ts", "autoHomeworkAfter", "the homework pipeline after a response, per lesson"),
  job("src/lib/plans.ts", "startMonth", "suggesting a month of cards: the plan's own tutor"),
  job("src/lib/plans.ts", "startDraft", "drafting a plan structure: the plan's own tutor"),
  job("src/lib/plans.ts", "startBuild", "building a lesson: the plan's own tutor"),
  job("src/lib/plans.ts", "startFit", "shortening slides: the plan's own tutor"),
  job("src/lib/plans.ts", "startRedraw", "drawing a new picture: the plan's own tutor"),
  job("src/lib/programmes.ts", "continueProgrammes", "the Bible-story programme: the learner's own tutor"),
  job("src/lib/programmes.ts", "programmesAfter", "programme continuation after a response"),
  job("src/lib/programmes.ts", "startNextAfter", "the next programme item: the learner's own tutor"),
];

/** The door for one repo file, or undefined. A route file may have several entries. */
export function doorsFor(file: string): TenantDoor[] {
  return TENANT_DOORS.filter((door) => door.file === file);
}

/** Whether a policy may use this check. */
export function checkAllowed(policy: TenantPolicy, check: TenantCheck): boolean {
  return CHECKS_FOR_POLICY[policy].includes(check);
}

// --- the central rules -------------------------------------------------------
//
// Pure decisions: they take data, not cookies, so the matrix test can try every
// tenant without a request. The cookie-reading helpers (access.ts, agency.ts)
// call these, so there is one implementation of each rule.

export type Actor = Pick<{ role: Role; id: string }, "role" | "id">;

/**
 * The record door (access.ts owns()). Its exact meaning before F17: the
 * record's own tutor, or the superadmin. Another tutor - in this agency or
 * any other - is refused. AGENCY_TENANTS does not widen it.
 */
export function canOpenTutorRecord(actor: Actor, ownerTutorId: string): boolean {
  return actor.role === "admin" || actor.id === ownerTutorId;
}

/** The administrator door. */
export function isSuperadmin(actor: Actor): boolean {
  return actor.role === "admin";
}

/**
 * The agency door. `me` is the signed-in tutor's record (null for the
 * superadmin). Read: any role of that agency's admin, another tenant is
 * refused, an archived agency is still readable. Manage: same, but an
 * archived agency is inert.
 *
 * A member is never an agency admin, and an agency admin is never an admin of
 * another agency. There is no widening into another tutor's records here.
 */
export function canUseAgencyDoor(
  actor: Actor,
  me: { agencyId?: string; agencyRole?: AgencyRole } | null,
  agencyId: string,
  archived: boolean,
  mode: "read" | "manage",
): boolean {
  if (!agencyId) return false;
  if (mode === "manage" && archived) return false;
  if (actor.role === "admin") return true;
  if (!me || me.agencyRole !== "admin" || me.agencyId !== agencyId) return false;
  return true;
}

/** What a background job may know of the record's owner. */
export type BackgroundRecordOwner = {
  tutorActive: boolean;
  /** Absent: the implicit single tenant (ARCH-F17). */
  agencyArchived: boolean;
};

/**
 * The background door. The job has no session: the record says whose it is.
 * While AGENCY_TENANTS is off this is always true, so jobs behave exactly as
 * before. With it on, a record whose tutor is suspended, or whose agency is
 * archived, is not acted on - revocation takes effect at execution, not only
 * at the next request.
 */
export function canActOnBackgroundRecord(owner: BackgroundRecordOwner, tenantsEnabled: boolean): boolean {
  if (!tenantsEnabled) return true;
  if (!owner.tutorActive) return false;
  if (owner.agencyArchived) return false;
  return true;
}

/**
 * Which checks each policy maps to, exported so the matrix test can prove the
 * door inventory uses only rules it actually exercises.
 */
export function checkIsKnown(check: string): check is TenantCheck {
  return (
    check === "public" ||
    check === "tutor-record" ||
    check === "admin" ||
    check === "agency-read" ||
    check === "agency-manage" ||
    check === "background-record"
  );
}
