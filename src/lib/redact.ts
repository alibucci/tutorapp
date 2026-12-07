/**
 * Keeping a learner's name out of model calls that do not need it.
 *
 * The lesson summary, the skill proposals and the tutor's brief are read only
 * by the tutor, so the model does not need to know who the child is. Before
 * such a call the name is swapped for a stand-in, in every string that goes
 * out (the transcript says "Well done, Mia" as often as the header does), and
 * swapped back in what comes back, so the tutor still reads the child's name.
 *
 * Calls whose output must name the child (the parent message, the weekly
 * note, the homework a child reads) keep sending it: see docs/privacy-data-map.md.
 *
 * Pure, so the tests run it as it is.
 */

/**
 * The stand-in. A word a model writes naturally ("Learner struggled with…")
 * and that means this one child in every output it is used for, so turning
 * it back into the name is right even where the model chose it by itself.
 * Lower-case "the learner" is ordinary English and is left alone.
 */
export const NAME_STAND_IN = "Learner";

/** Scripts written without spaces between words: a name there has no word boundary. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The forms of a name worth hiding: the whole name, then each part of two
 * letters or more ("Mia Chen" -> "Mia Chen", "Chen", "Mia"), longest first so
 * the whole name is replaced before its parts.
 */
export function nameForms(name: string): string[] {
  const whole = name.trim().replace(/\s+/g, " ");
  if (!whole) return [];
  const parts = whole.split(/[\s-]+/).filter((p) => [...p].length >= 2);
  return [...new Set([whole, ...parts])].sort((a, b) => [...b].length - [...a].length);
}

function formPattern(form: string): string {
  const body = escape(form);
  // Inside a Chinese sentence there are no spaces around a name.
  if (UNSPACED.test(form)) return body;
  return `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`;
}

/**
 * One pattern for every form of the name, as written and in capitals (a
 * transcript's speaker label is upper case). Case-sensitive on purpose: a
 * child called Will must not turn "I will go" into "I Learner go".
 */
function namePattern(name: string): RegExp | null {
  const forms = nameForms(name);
  if (!forms.length) return null;
  const variants = [...new Set(forms.flatMap((f) => [f, f.toUpperCase()]))].sort(
    (a, b) => [...b].length - [...a].length,
  );
  return new RegExp(variants.map(formPattern).join("|"), "gu");
}

/** The text with every form of the name replaced by the stand-in. */
export function maskName(text: string, name: string, standIn = NAME_STAND_IN): string {
  const pattern = namePattern(name);
  return pattern ? text.replace(pattern, standIn) : text;
}

/**
 * Like maskName, but case-insensitive. For a transcript an outside service
 * reads, a lower-case occurrence of the name is still the child's name, and
 * the cost of a false positive ("will" in an ordinary sentence) is a slightly
 * odd label - privacy wins. Prompt paths that write the tutor's name back out
 * keep the case-sensitive maskName.
 */
export function maskNameLoose(text: string, name: string, standIn = NAME_STAND_IN): string {
  const forms = nameForms(name);
  if (!forms.length) return text;
  const pattern = new RegExp(forms.map(formPattern).join("|"), "giu");
  return text.replace(pattern, standIn);
}

/** The text with the stand-in (as written or in capitals) turned back into the name. */
export function unmaskName(text: string, name: string, standIn = NAME_STAND_IN): string {
  const whole = name.trim().replace(/\s+/g, " ");
  if (!whole) return text;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${escape(standIn)}|${escape(standIn.toUpperCase())})(?![\\p{L}\\p{N}])`, "gu");
  return text.replace(pattern, whole);
}

/** Every string inside a value, changed by `fn`. Keys are never touched. */
function mapStrings<T>(value: T, fn: (s: string) => string): T {
  if (typeof value === "string") return fn(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)])) as T;
  }
  return value;
}

/** A copy of a value (a lesson, a list of skills) with the name masked in every string. */
export function maskNameDeep<T>(value: T, name: string, standIn = NAME_STAND_IN): T {
  return mapStrings(value, (s) => maskName(s, name, standIn));
}

/** A copy of a model's answer with the name put back in every string. */
export function unmaskNameDeep<T>(value: T, name: string, standIn = NAME_STAND_IN): T {
  return mapStrings(value, (s) => unmaskName(s, name, standIn));
}
