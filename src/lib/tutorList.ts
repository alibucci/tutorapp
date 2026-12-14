import { getTutor } from "./store";

/**
 * Whether a tutor is on a release list kept in an environment variable:
 * tutor emails or ids, comma-separated, or "*" for everyone. Unset: nobody.
 *
 * By tutor id rather than a session, so work running in the background after
 * a request (a parent message, a plan being built) can ask too.
 */
export async function tutorListed(variable: string, tutorId: string): Promise<boolean> {
  const list = (process.env[variable] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return false;
  if (list.includes("*") || list.includes(tutorId.toLowerCase())) return true;
  try {
    const tutor = await getTutor(tutorId);
    return Boolean(tutor && list.includes(tutor.email.toLowerCase()));
  } catch {
    return false;
  }
}

/**
 * Lesson plans, materials and saved groups: Victor's account first, then
 * whoever he opens them to (LESSON_PLANS_TUTORS).
 */
export function plansOpenTo(tutorId: string): Promise<boolean> {
  return tutorListed("LESSON_PLANS_TUTORS", tutorId);
}

/**
 * Continuous learning - the learner's memory shown to the tutor, Smart
 * Review, the learning schedule - for the tutors listed in LEARNING_TUTORS.
 * The memory itself is kept for everyone from the start, so a tutor it opens
 * to later already has history.
 */
export function learningOpenTo(tutorId: string): Promise<boolean> {
  return tutorListed("LEARNING_TUTORS", tutorId);
}

/**
 * FF-009: continuous learning as part of the product, not a pilot - the
 * learner's memory and evidence (lessons, homework, live answers), the
 * brief, suggestions, Smart Review made by hand, the practice families see,
 * and the per-learner Automatic Smart Reviews (off until the tutor turns
 * them on for a child). Open to the pilot (LEARNING_TUTORS) and to
 * LEARNING_CORE_TUTORS ("*" for everyone). The pilot report and the internal
 * learning analytics stay on LEARNING_TUTORS alone.
 *
 * Unset LEARNING_CORE_TUTORS: exactly the pilot, as before - opening it to
 * everyone is a server setting a founder changes, not a code release.
 */
export async function learningCoreOpenTo(tutorId: string): Promise<boolean> {
  return (await learningOpenTo(tutorId)) || (await tutorListed("LEARNING_CORE_TUTORS", tutorId));
}

/**
 * Teaching resources - uploaded textbooks and worksheets that lessons are
 * built from (F09) - for the tutors who have both lesson plans and
 * continuous learning (LEARNING_TUTORS): the same small pilot list, so a
 * new feature opens with no new setting on the server. Everyone else's
 * builds are asked exactly as before.
 */
export async function resourcesOpenTo(tutorId: string): Promise<boolean> {
  return (await learningOpenTo(tutorId)) && (await plansOpenTo(tutorId));
}

/**
 * The plan engine (F08-T02): goals, milestones and objectives drafted for a
 * plan and approved by the tutor - for tutors with lesson plans open and on
 * PLAN_ENGINE_TUTORS. Unset: nobody; every plan works exactly as before.
 */
export async function planEngineOpenTo(tutorId: string): Promise<boolean> {
  return (await tutorListed("PLAN_ENGINE_TUTORS", tutorId)) && (await plansOpenTo(tutorId));
}

/**
 * Character Development (F09-T06): secular by default, for tutors with
 * lesson plans open (CHARACTER_TUTORS), the same pilot-list shape as the
 * others. Unset: nobody, same as every other pilot feature until a founder
 * opens it.
 */
export async function characterOpenTo(tutorId: string): Promise<boolean> {
  return (await tutorListed("CHARACTER_TUTORS", tutorId)) && (await plansOpenTo(tutorId));
}

/**
 * The teaching copilot (F07-T02): read-only questions about one of the
 * tutor's own students, for the tutors listed in COPILOT_TUTORS. Unset:
 * nobody; the page and the API answer "not found" and nothing else changes.
 */
export function copilotOpenTo(tutorId: string): Promise<boolean> {
  return tutorListed("COPILOT_TUTORS", tutorId);
}

/**
 * The copilot's student-intelligence mode (F07-T04): answers built from the
 * learner's memory, coverage, plan progress, debrief, homework and review
 * records. It reads the continuous-learning record, so it needs BOTH pilots
 * open - COPILOT_TUTORS for the copilot itself and LEARNING_TUTORS for the
 * evidence. Unset either: the mode is hidden, and the copilot answers exactly
 * as it did before.
 */
export async function copilotIntelligenceOpenTo(tutorId: string): Promise<boolean> {
  return (await copilotOpenTo(tutorId)) && (await learningCoreOpenTo(tutorId));
}

/**
 * Real photos of learners (F01-T14): off for everyone until the child-data
 * requirements are checked and Alibi opens it (STUDENT_PHOTOS_TUTORS).
 * Drawn faces and initials do not need it; a tutor's own photo never does.
 */
export function studentPhotosOpenTo(tutorId: string): Promise<boolean> {
  return tutorListed("STUDENT_PHOTOS_TUTORS", tutorId);
}
