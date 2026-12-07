/**
 * The shape of the agency oversight read model (F17-T03), and the pure
 * search/filter/pagination rules the screen uses.
 *
 * Kept in its own module so the client component can import the types and the
 * paging helper without pulling the store, the summary helpers or any server
 * code into the browser bundle. Nothing here reads data or knows a tenant: the
 * access door is agencyOversight.ts's.
 */

/** How fresh a tutor's records are. A fact about timestamps, never a risk score. */
export type OversightStatus = "recent" | "quiet" | "no_records";

/**
 * A count, or an explicit "not available" when the records cannot support it.
 * `available: false` is not zero: the metric is absent from the data, and the
 * note says so in words.
 */
export type CountMetric = {
  value: number | null;
  available: boolean;
  /** "not available: ..." whenever `available` is false; may be a caveat otherwise. */
  note?: string;
  /** True when only part of the underlying data could be placed in the window. */
  partial?: boolean;
};

/**
 * Upcoming lessons in the next seven days. The only date on a plan card is
 * `plannedDate`, so this counts planned cards that carry one; planned cards
 * without a date are counted separately rather than guessed into the window.
 */
export type UpcomingLessons = CountMetric & {
  undatedPlanned: number;
};

/**
 * Assignment counts. Handed-in is read from the existing homework records by
 * assignment.ts. Due, overdue and reviewed are "not available": no due date
 * and no tutor-review marker are stored yet (F13/F16).
 */
export type AssignmentOversight = {
  handedIn: number;
  due: CountMetric;
  overdue: CountMetric;
  reviewed: CountMetric;
};

/** Active plans, and the objectives of only those plans that objectiveProgress can read. */
export type PlanOversight = {
  active: number;
  objectivesMet: number;
  objectivesTotal: number;
};

/**
 * Lesson records by attribution, using learningEvidence.ts's rule: a group
 * lesson is the group's, and the lesson split from it is the child's own.
 * They are deliberately not added together.
 */
export type LessonRecordOversight = {
  individual: number;
  group: number;
};

export type TutorOversightRow = {
  tutorId: string;
  tutorName: string;
  status: OversightStatus;
  activeLearners: number;
  archivedLearners: number;
  /** Groups still in use. Archived groups are kept and counted separately. */
  groups: number;
  archivedGroups: number;
  upcomingLessons: UpcomingLessons;
  assignments: AssignmentOversight;
  plans: PlanOversight;
  lessonRecords: LessonRecordOversight;
  lastActivityAt: string | null;
};

/** The agency's totals. No per-child breakdown is produced anywhere. */
export type AgencyTotals = {
  tutors: number;
  activeLearners: number;
  archivedLearners: number;
  groups: number;
  archivedGroups: number;
  upcomingLessons: UpcomingLessons;
  assignments: AssignmentOversight;
  plans: PlanOversight;
  lessonRecords: LessonRecordOversight;
  lastActivityAt: string | null;
};

/** One metric the records cannot answer, so the screen can say why. */
export type MissingMetric = {
  key: string;
  label: string;
  reason: string;
};

export type AgencyOverview = {
  /** The agency record, reduced to what the screen needs. No tutor or child data. */
  agency: { id: string; name: string; archivedAt?: string };
  /** When this page read the store; every count is as of this moment. */
  generatedAt: string;
  upcomingWindowDays: number;
  totals: AgencyTotals;
  /** One row per tutor, in name order. This is a directory, not a ranking. */
  tutors: TutorOversightRow[];
  unavailable: MissingMetric[];
};

export type OversightStatusFilter = OversightStatus | "all";

export type OversightFilter = {
  /** Matches a tutor's name or id only. Child names are never searched. */
  query?: string;
  status?: OversightStatusFilter;
  page?: number;
  pageSize?: number;
};

export type OversightPage = {
  rows: TutorOversightRow[];
  /** How many rows match the search and status, before paging. */
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};

export const OVERSIGHT_PAGE_SIZE = 10;
export const OVERSIGHT_PAGE_SIZE_MAX = 50;

/** Lower-case, accents folded, whitespace collapsed, as the roster search folds. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The tutor rows the screen shows: filtered by a tutor-only search and by
 * freshness status, sorted by name, then paged. Page numbers are clamped, so a
 * stale link never shows an empty page.
 */
export function pageTutorRows(rows: TutorOversightRow[], filter: OversightFilter = {}): OversightPage {
  const query = fold(filter.query ?? "");
  const status = filter.status ?? "all";
  const matching = rows
    .filter((row) => (status === "all" || row.status === status) && (!query || fold(`${row.tutorName} ${row.tutorId}`).includes(query)))
    .sort((a, b) => a.tutorName.localeCompare(b.tutorName) || a.tutorId.localeCompare(b.tutorId));

  const wantedSize = Math.trunc(filter.pageSize ?? OVERSIGHT_PAGE_SIZE);
  const pageSize = Math.min(OVERSIGHT_PAGE_SIZE_MAX, Math.max(1, Number.isFinite(wantedSize) ? wantedSize : OVERSIGHT_PAGE_SIZE));
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  const wantedPage = Math.trunc(filter.page ?? 1);
  const page = Math.min(pages, Math.max(1, Number.isFinite(wantedPage) ? wantedPage : 1));
  const from = (page - 1) * pageSize;

  return { rows: matching.slice(from, from + pageSize), total: matching.length, page, pageSize, pages };
}
