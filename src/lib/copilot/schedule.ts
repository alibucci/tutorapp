/**
 * Copilot scheduling (FF-001): the tutor says in their own words how a
 * student's - or one of the student's groups' - lessons should change; the
 * copilot reads that into schedule operations, and the server prepares the
 * exact change with any clashes. Nothing is saved by the turn: the tutor sees
 * the change line by line and confirms it, and only then does it go through
 * the same door as the settings page (scheduleService.ts).
 *
 * Privacy: the model never sees a name. The chat is about one student (named
 * "the student" in the prompt); a group is "group 1", "group 2". Times and
 * dates are sent, nothing else about the schedule's owner.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addDays, lessonTimesText, occurrencesBetween, weekdayOf } from "../lessonTimes";
import { describeScheduleOp, dateWords, readScheduleOp, type ScheduleOp } from "../scheduleOps";
import { changeSchedule, type ScheduleTarget } from "../scheduleService";
import { copilotActionsOpenTo } from "./actions";
import { appendCopilotMessages, getCopilotConversation, listGroups, updateCopilotConversation } from "../store";
import type { CopilotScheduleProposal, LessonTimes, Student, StudentGroup } from "../types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What the model reads from the tutor's words for a schedule change. */
export const ScheduleIntentSchema = z.object({
  target: z.enum(["student", "group"]).default("student"),
  /** "1", "2" - the group's number in the list given, when target is "group". */
  group: z.string().default(""),
  ops: z
    .array(
      z.object({
        op: z.enum(["set_weekly", "add_slot", "remove_slot", "set_length", "set_per_week", "cancel_once", "move_once", "add_once", "restore_once"]),
        day: z.number().nullish(),
        time: z.string().nullish(),
        minutes: z.number().nullish(),
        date: z.string().nullish(),
        toDate: z.string().nullish(),
        toTime: z.string().nullish(),
        from: z.string().nullish(),
        perWeek: z.number().nullish(),
        slots: z.array(z.object({ day: z.number(), time: z.string(), minutes: z.number().nullish() })).nullish(),
      }),
    )
    .default([]),
  /** A short question back, when the request is not clear enough to prepare. */
  ask: z.string().default(""),
});
export type ScheduleIntent = z.infer<typeof ScheduleIntentSchema>;

/** The student's groups that have this student in them, not archived, in a fixed order. */
export async function groupsOf(student: Pick<Student, "id" | "tutorId">): Promise<StudentGroup[]> {
  return (await listGroups(student.tutorId))
    .filter((g) => !g.archivedAt && g.studentIds.includes(student.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function timesLines(t: LessonTimes | undefined, today: string): string {
  if (!t) return "no lessons set";
  const soon = occurrencesBetween(t, today, addDays(today, 27))
    .filter((o) => o.kind !== "usual")
    .map((o) => `${o.date} ${o.time}-${o.end} (this date only)`);
  const cancelled = (t.cancelled ?? []).filter((c) => c.date >= today).map((c) => `${c.date} ${c.time} cancelled`);
  return [
    `weekly: ${lessonTimesText(t)}${t.slots.length ? `, usual length ${t.minutes} min` : ""}`,
    t.next ? `from ${t.next.from}: ${t.next.slots.map((s) => `${DAYS[s.day]} ${s.time}`).join(", ") || "no fixed days"}` : "",
    ...soon,
    ...cancelled,
  ]
    .filter(Boolean)
    .join("; ");
}

/** The schedule facts the model needs: today, and the current lessons. No names. */
export function scheduleBlock(student: Pick<Student, "lessonTimes">, groups: Pick<StudentGroup, "lessonTimes">[], today: string): string {
  return [
    `Today is ${DAYS[weekdayOf(today)]} ${today}, on the tutor's own clock. Times below are that clock, 24-hour.`,
    `The student's lessons now: ${timesLines(student.lessonTimes, today)}.`,
    ...groups.map((g, i) => `Group ${i + 1} (a group the student is in) meets: ${timesLines(g.lessonTimes, today)}.`),
  ].join("\n");
}

export type ScheduleOutcome = { say: string; proposal?: CopilotScheduleProposal };

/**
 * Turn the model's reading into a prepared change, or say plainly why not.
 * The preview is the real operation run without saving, so what the tutor
 * confirms is exactly what will be written.
 */
export async function proposeSchedule(input: {
  tutorId: string;
  student: Student;
  intent: ScheduleIntent;
  today: string;
}): Promise<ScheduleOutcome> {
  const { intent, student, today } = input;
  if (intent.ask.trim()) return { say: intent.ask.trim() };
  const ops: ScheduleOp[] = [];
  for (const raw of intent.ops) {
    const op = readScheduleOp(raw);
    if (!op) return { say: "I could not read that change. Say the day, the time and how long, for example: every Sunday 15:30 to 16:40." };
    ops.push(op);
  }
  if (!ops.length) return { say: "What should change? Say the day and time, and whether it is every week or one date." };

  let target: ScheduleTarget = { kind: "student", id: student.id };
  let usual = student.lessonTimes;
  if (intent.target === "group") {
    const groups = await groupsOf(student);
    const n = Number(intent.group);
    const group = Number.isInteger(n) && n >= 1 ? groups[n - 1] : groups.length === 1 ? groups[0] : undefined;
    if (!group) {
      return {
        say: groups.length
          ? `Which group? ${student.name} is in ${groups.map((g) => g.name).join(", ")}.`
          : `${student.name} is not in a saved group. Make one under Groups first.`,
      };
    }
    target = { kind: "group", id: group.id };
    usual = group.lessonTimes;
  }

  const preview = await changeSchedule({ tutorId: input.tutorId, target, ops, today, save: false });
  if (!preview.ok) return { say: `I could not prepare that: ${preview.error}` };
  const lines = ops.map((op) => describeScheduleOp(op, usual?.minutes));
  const conflicts = preview.conflicts.slice(0, 6).map((c) => `${dateWords(c.date)} ${c.time}–${c.end} overlaps ${c.with} (${c.withTime}–${c.withEnd})`);
  const proposal: CopilotScheduleProposal = {
    id: randomUUID(),
    target,
    name: preview.name,
    ops,
    lines,
    conflicts,
    base: usual?.updatedAt ?? null,
    today,
    state: "pending",
    createdAt: new Date().toISOString(),
  };
  const say = [
    `I prepared the change to ${preview.name}'s lessons below. Nothing is saved until you confirm it.`,
    conflicts.length
      ? `It overlaps ${conflicts.length === preview.conflicts.length ? "" : "at least "}${preview.conflicts.length} other lesson${preview.conflicts.length === 1 ? "" : "s"}; the card shows which.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { say, proposal };
}

export type ScheduleDecision = { status: number; body: Record<string, unknown> };

/**
 * The tutor's Confirm or Discard on a prepared change. Applying runs the
 * same operations against the schedule as it is now, refused if it moved on
 * since the preview; a second Confirm of one already applied is a no-op.
 */
export async function decideScheduleProposal(
  tutorId: string,
  conversationId: string,
  proposalId: string,
  decision: "apply" | "discard",
): Promise<ScheduleDecision> {
  if (!(await copilotActionsOpenTo(tutorId))) return { status: 404, body: { error: "Not found." } };
  const conversation = await getCopilotConversation(conversationId);
  if (!conversation || conversation.tutorId !== tutorId) return { status: 404, body: { error: "No such conversation." } };
  const proposal = conversation.scheduleProposals?.find((p) => p.id === proposalId);
  if (!proposal) return { status: 404, body: { error: "No such proposal." } };
  if (proposal.state === "applied") return { status: 200, body: { state: "applied", already: true } };
  if (proposal.state === "discarded") return { status: 409, body: { error: "This change was discarded. Ask again for a new one." } };

  const mark = async (state: "applied" | "discarded", note: string) => {
    await updateCopilotConversation(conversationId, (current) => ({
      scheduleProposals: (current.scheduleProposals ?? []).map((p) =>
        p.id === proposalId && p.state === "pending" ? { ...p, state, decidedAt: new Date().toISOString() } : p,
      ),
    }));
    await appendCopilotMessages(conversationId, [{ role: "copilot", text: note, at: new Date().toISOString() }]);
  };

  if (decision === "discard") {
    await mark("discarded", `Discarded: nothing changed in ${proposal.name}'s lessons.`);
    return { status: 200, body: { state: "discarded" } };
  }
  const ops = proposal.ops.map(readScheduleOp);
  if (ops.some((op) => !op)) return { status: 400, body: { error: "This change can no longer be read. Ask again." } };
  // The day it was prepared on, unless that has passed: then today.
  const today = new Date().toISOString().slice(0, 10) > proposal.today ? new Date().toISOString().slice(0, 10) : proposal.today;
  const result = await changeSchedule({ tutorId, target: proposal.target, ops: ops as ScheduleOp[], today, base: proposal.base, save: true });
  if (!result.ok) {
    // A second Confirm racing the first finds the schedule already moved on.
    const now = (await getCopilotConversation(conversationId))?.scheduleProposals?.find((p) => p.id === proposalId);
    if (now?.state === "applied") return { status: 200, body: { state: "applied", already: true } };
    return { status: result.status, body: { error: result.error } };
  }
  await mark("applied", `Saved: ${proposal.name}'s lessons are changed. ${proposal.lines.join(" ")}`);
  return { status: 200, body: { state: "applied", lessonTimes: result.after ?? null } };
}
