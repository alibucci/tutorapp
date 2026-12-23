import { accountStatus, inviteExpiringSoon } from "./accountEmail";
import { agencyTenantsEnabled } from "./agency";
import { accessOf, billingEnabled, PARTNERS, type Access, type BillingPartner, type BillingRecord } from "./billing";
import { homeworkDone } from "./homework";
import { listAgencies, listBilling, listLessons, listStudents, listSupportMessages, listTutors } from "./store";
import type { Lesson, Student, Tutor } from "./types";

/**
 * What the internal Admin screens show (UI/UX V2, screens 26 and 29): counts
 * read from the records as they are, never estimated, and a learner named
 * only when the operator asks to see names. No interests, notes, answers,
 * transcripts, secret links or credentials ever reach these views.
 */

const DAY = 86_400_000;

export type AdminDestination = { href: string; label: string };

/** The five Admin destinations (screen 26 requirement 1). */
export function adminDestinations(): AdminDestination[] {
  return [
    { href: "/admin", label: "Tutors and agencies" },
    { href: "/admin/learning", label: "Learning" },
    { href: "/admin/usage", label: "Usage & Finance" },
    { href: "/admin/partnerships", label: "Partnerships" },
    { href: "/admin/billing", label: "Subscriptions" },
  ];
}

// ---------------------------------------------------------------- tutors

export type Onboarding = "ready" | "waiting";

export type TutorRow = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  /** Where the account's setup stands, if it is not finished. */
  setup: string | null;
  agency: string | null;
  students: number;
  lessons30: number;
  lastLessonAt: string | null;
};

const isTaught = (l: Lesson) => !l.kind || l.kind === "group";

/** One row per tutor, from their own records. */
export function tutorRows(tutors: Tutor[], students: Student[], lessons: Lesson[], agencyName: Map<string, string>, now: number): TutorRow[] {
  const tutorOf = new Map(students.map((s) => [s.id, s.tutorId]));
  const count = new Map<string, number>();
  for (const s of students) if (!s.archivedAt) count.set(s.tutorId, (count.get(s.tutorId) ?? 0) + 1);
  const recent = new Map<string, number>();
  const last = new Map<string, string>();
  for (const l of lessons) {
    if (!isTaught(l)) continue;
    const t = tutorOf.get(l.studentId);
    if (!t) continue;
    if (Date.parse(l.createdAt) >= now - 30 * DAY) recent.set(t, (recent.get(t) ?? 0) + 1);
    if (!last.has(t) || l.createdAt > last.get(t)!) last.set(t, l.createdAt);
  }
  return tutors.map((t) => ({
    id: t.id,
    name: t.name,
    // The login: the issued-link card shows it as what to sign in with.
    email: t.email,
    active: t.active,
    setup: accountStatus(t, now),
    agency: t.agencyId ? (agencyName.get(t.agencyId) ?? "an archived agency") : null,
    students: count.get(t.id) ?? 0,
    lessons30: recent.get(t.id) ?? 0,
    lastLessonAt: last.get(t.id) ?? null,
  }));
}

export type DirectoryQuery = { q: string; status: "all" | "active" | "setup" | "suspended"; sort: "name" | "students" | "recent"; page: number };

export const PAGE_SIZE = 25;

export function readDirectoryQuery(raw: Record<string, string | undefined>): DirectoryQuery {
  const status = (["all", "active", "setup", "suspended"] as const).find((s) => s === raw.status) ?? "all";
  const sort = (["name", "students", "recent"] as const).find((s) => s === raw.sort) ?? "name";
  const page = Math.max(1, Math.min(1000, Number.parseInt(raw.page ?? "1", 10) || 1));
  return { q: (raw.q ?? "").trim().slice(0, 80), status, sort, page };
}

/** Search, filter, sort and one page of the directory (screen 26 requirement 3). */
export function directory(rows: TutorRow[], query: DirectoryQuery): { rows: TutorRow[]; total: number; pages: number; page: number } {
  const q = query.q.toLowerCase();
  const found = rows.filter((r) => {
    if (q && !`${r.name} ${r.email} ${r.agency ?? ""}`.toLowerCase().includes(q)) return false;
    if (query.status === "active") return r.active && !r.setup;
    if (query.status === "setup") return r.active && Boolean(r.setup);
    if (query.status === "suspended") return !r.active;
    return true;
  });
  const sorted = [...found].sort((a, b) => {
    if (query.sort === "students") return b.students - a.students || a.name.localeCompare(b.name);
    if (query.sort === "recent") return (b.lastLessonAt ?? "").localeCompare(a.lastLessonAt ?? "") || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(query.page, pages);
  return { rows: sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: sorted.length, pages, page };
}

// ---------------------------------------------------------------- overview

export type Attention = { text: string; href: string };

export type PilotCounts = Record<Access["state"], number> & { enrolled: number };

export type AdminOverview = {
  tutors: { total: number; active: number; setup: number; suspended: number };
  learners: { active: number; archived: number };
  lessons: { last7: number; last30: number };
  support: { total: number; last7: number };
  agencies: { open: number; archived: number } | null;
  pilot: PilotCounts | null;
  attention: Attention[];
};

export function pilotCounts(states: Access["state"][]): PilotCounts {
  const counts: PilotCounts = { enrolled: states.length, waiting: 0, trial: 0, grace: 0, paid: 0, paused: 0 };
  for (const s of states) counts[s]++;
  return counts;
}

/** The verified account and organization overview (screen 26 requirement 2), with what needs attention (7). */
export async function adminOverview(now = Date.now()): Promise<{ overview: AdminOverview; rows: TutorRow[] }> {
  const tenants = agencyTenantsEnabled();
  const [tutors, students, lessons, messages, agencies, billing] = await Promise.all([
    listTutors(),
    listStudents(),
    listLessons(),
    listSupportMessages(),
    tenants ? listAgencies() : Promise.resolve([]),
    billingEnabled() ? listBilling() : Promise.resolve(null),
  ]);
  const agencyName = new Map(agencies.map((a) => [a.id, a.name]));
  const rows = tutorRows(tutors, students, lessons, agencyName, now);
  const taught = lessons.filter(isTaught);
  const pilot = billing ? pilotCounts(billing.map((r) => accessOf(r, now).state)) : null;

  const attention: Attention[] = [];
  const setup = rows.filter((r) => r.active && r.setup);
  if (setup.length) attention.push({ text: `${setup.length} ${setup.length === 1 ? "tutor has" : "tutors have"} not finished setting up`, href: "/admin?tab=tutors&status=setup" });
  const idle = rows.filter((r) => r.active && !r.setup && r.students > 0 && (!r.lastLessonAt || Date.parse(r.lastLessonAt) < now - 14 * DAY));
  if (idle.length) attention.push({ text: `${idle.length} active ${idle.length === 1 ? "tutor has" : "tutors have"} learners but no lesson in 14 days`, href: "/admin?tab=tutors&sort=recent" });
  const recentMessages = messages.filter((m) => Date.parse(m.createdAt) >= now - 7 * DAY).length;
  if (recentMessages) attention.push({ text: `${recentMessages} ${recentMessages === 1 ? "message" : "messages"} written to us this week`, href: "/admin#support-title" });
  if (pilot && pilot.grace + pilot.paused) {
    attention.push({ text: `${pilot.grace + pilot.paused} pilot ${pilot.grace + pilot.paused === 1 ? "learner is" : "learners are"} past the trial without a confirmed payment`, href: "/admin/billing" });
  }
  const expiringInvites = tutors.filter((t) => t.active && inviteExpiringSoon(t, now));
  if (expiringInvites.length) {
    attention.push({
      text: `${expiringInvites.length} invitation ${expiringInvites.length === 1 ? "link expires" : "links expire"} within 24 hours, still unused`,
      href: "/admin?tab=tutors&status=setup",
    });
  }

  return {
    rows,
    overview: {
      tutors: { total: rows.length, active: rows.filter((r) => r.active && !r.setup).length, setup: setup.length, suspended: rows.filter((r) => !r.active).length },
      learners: { active: students.filter((s) => !s.archivedAt).length, archived: students.filter((s) => s.archivedAt).length },
      lessons: {
        last7: taught.filter((l) => Date.parse(l.createdAt) >= now - 7 * DAY).length,
        last30: taught.filter((l) => Date.parse(l.createdAt) >= now - 30 * DAY).length,
      },
      support: { total: messages.length, last7: recentMessages },
      agencies: tenants ? { open: agencies.filter((a) => !a.archivedAt).length, archived: agencies.filter((a) => a.archivedAt).length } : null,
      pilot,
      attention,
    },
  };
}

// ---------------------------------------------------------------- one tutor

export const TUTOR_SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "learners", label: "Learners" },
  { id: "activity", label: "Teaching activity" },
  { id: "access", label: "Feature access" },
  { id: "onboarding", label: "Onboarding & support" },
  { id: "account", label: "Account & security" },
] as const;
export type TutorSection = (typeof TUTOR_SECTIONS)[number]["id"];

export function readTutorSection(raw: string | undefined): TutorSection {
  return TUTOR_SECTIONS.find((s) => s.id === raw)?.id ?? "overview";
}

/** "Learner 3f9a1c": who a learner is without their name, stable per learner. */
export function pseudonym(studentId: string): string {
  return `Learner ${studentId.replace(/[^a-z0-9]/gi, "").slice(0, 6)}`;
}

export type LearnerRow = {
  id: string;
  label: string;
  archived: boolean;
  lessons: number;
  lastLessonAt: string | null;
  homeworkSent: number;
  homeworkDone: number;
  signIn: boolean;
  /** Whether a recording consent is on the record; absence is not proof of none. */
  consentOnRecord: boolean;
  pilot: Access["state"] | null;
};

export type WeekCount = { from: string; lessons: number; homeworkSent: number };

/** One tutor's learners and teaching, names only when asked for (screen 29). */
export async function tutorProfile(tutor: Tutor, opts: { names: boolean }, now = Date.now()) {
  const [students, lessons, messages, billing] = await Promise.all([
    listStudents(tutor.id),
    listLessons(),
    listSupportMessages(tutor.id),
    billingEnabled() ? listBilling() : Promise.resolve(null),
  ]);
  const ids = new Set(students.map((s) => s.id));
  const theirs = lessons.filter((l) => ids.has(l.studentId) && isTaught(l));
  const withHomework = lessons.filter((l) => ids.has(l.studentId) && l.homework?.sentAt);
  const pilotOf = new Map((billing ?? []).filter((r) => ids.has(r.id)).map((r) => [r.id, accessOf(r, now).state]));

  const learners: LearnerRow[] = students
    .map((s) => {
      const own = theirs.filter((l) => l.studentId === s.id);
      const hw = withHomework.filter((l) => l.studentId === s.id);
      return {
        id: s.id,
        label: opts.names ? s.name : pseudonym(s.id),
        archived: Boolean(s.archivedAt),
        lessons: own.length,
        lastLessonAt: own.reduce<string | null>((m, l) => (!m || l.createdAt > m ? l.createdAt : m), null),
        homeworkSent: hw.length,
        homeworkDone: hw.filter((l) => homeworkDone(l.homework)).length,
        signIn: Boolean(s.login),
        consentOnRecord: Boolean(s.recordingConsent),
        pilot: pilotOf.get(s.id) ?? null,
      };
    })
    .sort((a, b) => Number(a.archived) - Number(b.archived) || (b.lastLessonAt ?? "").localeCompare(a.lastLessonAt ?? ""));

  const weeks: WeekCount[] = [];
  for (let i = 3; i >= 0; i--) {
    const from = now - (i + 1) * 7 * DAY;
    const to = now - i * 7 * DAY;
    const inWeek = (at: string | undefined) => Boolean(at) && Date.parse(at!) >= from && Date.parse(at!) < to;
    weeks.push({
      from: new Date(from).toISOString(),
      lessons: theirs.filter((l) => inWeek(l.createdAt)).length,
      homeworkSent: withHomework.filter((l) => inWeek(l.homework!.sentAt)).length,
    });
  }

  const attention: string[] = [];
  const setup = accountStatus(tutor, now);
  if (!tutor.active) attention.push("Suspended: cannot sign in.");
  if (setup) attention.push(`Setup: ${setup}.`);
  const active = learners.filter((l) => !l.archived);
  if (tutor.active && active.length && !theirs.some((l) => Date.parse(l.createdAt) >= now - 14 * DAY)) attention.push("No lesson in the last 14 days.");
  const unpaid = active.filter((l) => l.pilot === "grace" || l.pilot === "paused").length;
  if (unpaid) attention.push(`${unpaid} pilot ${unpaid === 1 ? "learner is" : "learners are"} past the trial without a confirmed payment.`);

  return {
    learners,
    weeks,
    attention,
    totals: {
      learners: active.length,
      archived: learners.length - active.length,
      lessons: theirs.length,
      homeworkSent: withHomework.length,
      homeworkDone: withHomework.filter((l) => homeworkDone(l.homework)).length,
    },
    messages: messages.map((m) => ({ id: m.id, kind: m.kind, createdAt: m.createdAt, page: m.page })),
    setup,
  };
}

// ---------------------------------------------------------------- feature access

/** Each tutor-listed feature, read-only, with the reason it is open or not (screen 29 requirement 10). */
export const FEATURES: { name: string; variable: string; needs?: string[] }[] = [
  { name: "Continuous learning (pilot)", variable: "LEARNING_TUTORS" },
  { name: "Continuous learning (core)", variable: "LEARNING_CORE_TUTORS" },
  { name: "Lesson plans and groups", variable: "LESSON_PLANS_TUTORS" },
  { name: "Plan engine", variable: "PLAN_ENGINE_TUTORS", needs: ["LESSON_PLANS_TUTORS"] },
  { name: "Character development", variable: "CHARACTER_TUTORS", needs: ["LESSON_PLANS_TUTORS"] },
  { name: "Aloudli Copilot", variable: "COPILOT_TUTORS" },
  { name: "Parent quote", variable: "PARENT_QUOTE_TUTORS" },
  { name: "Real photos of learners", variable: "STUDENT_PHOTOS_TUTORS" },
];

export type ListedHow = "everyone" | "by login" | "by email" | "by id" | "not listed" | "unset";

/** How a server list names this tutor, read from the environment; no flag is changed here. */
export function listedHow(variable: string, tutor: Pick<Tutor, "id" | "email" | "noticeEmail">, env: Record<string, string | undefined> = process.env): ListedHow {
  const list = (env[variable] ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) return "unset";
  if (list.includes("*")) return "everyone";
  if (list.includes(tutor.id.toLowerCase())) return "by id";
  if (list.includes(tutor.email.toLowerCase())) return "by login";
  return "not listed";
}

export function featureAccess(tutor: Pick<Tutor, "id" | "email" | "noticeEmail">, env: Record<string, string | undefined> = process.env) {
  const open = (v: string) => !["unset", "not listed"].includes(listedHow(v, tutor, env));
  return FEATURES.map((f) => {
    const how = listedHow(f.variable, tutor, env);
    const missing = (f.needs ?? []).filter((n) => !open(n));
    const on = open(f.variable) && missing.length === 0;
    const reason =
      how === "unset"
        ? "Off for everyone: the server list is empty."
        : how === "not listed"
          ? "Not on the server list."
          : missing.length
            ? `Listed (${how}), but it also needs ${missing.join(", ")}.`
            : how === "everyone"
              ? "Open to everyone."
              : `Listed ${how}.`;
    return { name: f.name, variable: f.variable, on, reason };
  });
}

// ---------------------------------------------------------------- partnerships

export type PartnerCount = { partner: BillingPartner | "none"; total: number; trial: number; paid: number; unpaid: number };

/** Learners per partner, from pilot records: counts only (Partnerships). */
export function countByPartner(records: Pick<BillingRecord, "referral">[], states: Access["state"][]): PartnerCount[] {
  const out = new Map<PartnerCount["partner"], PartnerCount>();
  for (const partner of Object.keys(PARTNERS) as BillingPartner[]) out.set(partner, { partner, total: 0, trial: 0, paid: 0, unpaid: 0 });
  records.forEach((r, i) => {
    const key = r.referral?.partner ?? "none";
    const row = out.get(key) ?? { partner: key, total: 0, trial: 0, paid: 0, unpaid: 0 };
    row.total += 1;
    const state = states[i];
    if (state === "trial") row.trial += 1;
    else if (state === "paid") row.paid += 1;
    else if (state === "grace" || state === "paused") row.unpaid += 1;
    out.set(key, row);
  });
  return [...out.values()].filter((r) => r.partner !== "none" || r.total > 0);
}

export async function partnershipCounts(now = Date.now()): Promise<PartnerCount[]> {
  const records = await listBilling();
  return countByPartner(records, records.map((r) => accessOf(r, now).state));
}
