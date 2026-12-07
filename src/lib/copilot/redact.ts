/**
 * Keeping names out of the copilot's model call.
 *
 * The copilot answers the tutor about one child. The model does not need to
 * know who that child is, so the child's name and the names of family members
 * we have on the record are swapped for stable stand-ins before the prompt is
 * sent: "the student" and "the parent". The stand-ins stay in the answer, so
 * nothing has to be un-masked on the way back.
 *
 * Case-insensitive on purpose. The existing redact.ts is case-sensitive so a
 * child called Will does not turn "I will go" into "I Learner go"; here the
 * cost of a false positive ("will" in an ordinary sentence) is a slightly odd
 * answer, and the cost of a miss is a child's name reaching a model. Privacy
 * wins. Forms come from nameForms(), so "Mia Chen", "Mia" and "Chen" are all
 * hidden.
 */
import { nameForms } from "../redact";

export const STUDENT_STAND_IN = "the student";
export const PARENT_STAND_IN = "the parent";

/** One name form and the stand-in that replaces it. */
export type NameMask = { text: string; standIn: string };

/** Scripts written without spaces between words: a name there has no word boundary. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formPattern(form: string): string {
  const body = escape(form);
  if (UNSPACED.test(form)) return body;
  return `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`;
}

/**
 * The masks for one turn: every form of the student's name, and every form of
 * each family member's name we were given. Longest first, so a full name is
 * replaced before its parts.
 */
export function nameMasks(studentName: string, familyNames: string[] = []): NameMask[] {
  const masks: NameMask[] = [];
  for (const form of nameForms(studentName)) masks.push({ text: form, standIn: STUDENT_STAND_IN });
  for (const name of familyNames) {
    for (const form of nameForms(name)) masks.push({ text: form, standIn: PARENT_STAND_IN });
  }
  return masks.sort((a, b) => b.text.length - a.text.length);
}

/** The text with every masked name replaced by its stand-in. */
export function maskNames(text: string, masks: NameMask[]): string {
  if (!text || masks.length === 0) return text;
  let out = text;
  for (const mask of masks) {
    const pattern = new RegExp(formPattern(mask.text), "giu");
    out = out.replace(pattern, mask.standIn);
  }
  return out;
}

/** A copy of a value with names masked in every string. Keys are never touched. */
function mapStrings<T>(value: T, fn: (s: string) => string): T {
  if (typeof value === "string") return fn(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)]),
    ) as T;
  }
  return value;
}

/** A copy of a value (a lesson, a plan) with names masked in every string. */
export function maskNamesDeep<T>(value: T, masks: NameMask[]): T {
  return mapStrings(value, (s) => maskNames(s, masks));
}

/**
 * The family member names the records actually hold. There is no parent-name
 * field: what exists is who signed the recording consent (typed by the tutor)
 * and the shared family login. Anything a parent's name inside a free-text
 * note cannot be known, which is a documented limitation, not a promise.
 */
export function familyMemberNames(student: {
  recordingConsent?: { grantedBy?: string };
  login?: { username?: string };
}): string[] {
  const names = new Set<string>();
  const grantedBy = student.recordingConsent?.grantedBy?.trim();
  if (grantedBy) names.add(grantedBy);
  const username = student.login?.username?.trim();
  if (username && username.length >= 3) names.add(username);
  return [...names];
}
