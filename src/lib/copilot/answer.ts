/**
 * One copilot turn: one model call that either answers or prepares one
 * proposal. Nothing is applied by the turn - a proposal the tutor keeps is
 * applied later through an existing save (F07-T03).
 *
 * The route is thin on purpose: it only establishes who is signed in. The
 * pilot gate, the student choice and every error the page shows live here so
 * they can be tested without a Next request.
 */
import { z } from "zod";
import { complete, InvalidOutput, MODEL_FAST, ModelUnavailable } from "../llm";
import {
  appendCopilotMessages,
  createCopilotConversation,
  getCopilotConversation,
  updateCopilotConversation,
} from "../store";
import { copilotIntelligenceOpenTo, copilotOpenTo, resourcesOpenTo } from "../tutorList";
import { withUsage } from "../usage";
import { tutorToday } from "../scheduleService";
import type { CopilotMessage, CopilotProposal, CopilotScheduleProposal, LessonPlan, PlanCard } from "../types";
import {
  copilotActionsOpenTo,
  proposeLessonCreation,
  proposeLessonEdit,
  type ActionOutcome,
  type CreateExtract,
  type EditExtract,
} from "./actions";
import {
  copilotPrompt,
  loadCopilotContext,
  MAX_QUESTION_CHARS,
  resolveCopilotStudent,
  type StudentChoice,
} from "./context";
import {
  intelligenceOutcome,
  intelligencePrompt,
  IntelligenceTurnSchema,
  isIntelligenceQuestion,
  loadIntelligenceBrief,
  type IntelligenceAnswer,
} from "./intelligence";
import { findMaterials, type FoundMaterials } from "./materials";
import { nameMasks } from "./redact";
import { groupsOf, proposeSchedule, scheduleBlock, ScheduleIntentSchema } from "./schedule";

/**
 * What the model returns for one turn. One answer, and what it read from the
 * tutor's words: whether they asked for a question answered or for one of the
 * two changes the copilot may prepare. Old read-only answers (`{answer}`)
 * still validate, as a plain answer.
 */
const LessonIntentSchema = z.object({
  topic: z.string(),
  level: z.string(),
  durationMinutes: z.number(),
  objectives: z.array(z.string()),
  wishes: z.string(),
});

const EditIntentSchema = z.object({
  scope: z.enum(["slide", "slides", "lesson", "card"]),
  slideNumbers: z.array(z.number()),
  wish: z.string(),
  card: z.object({ topic: z.string(), goal: z.string(), words: z.array(z.string()) }),
});

const TurnSchema = z.object({
  answer: z.string().min(1),
  intent: z.enum(["answer", "create_lesson", "edit_lesson", "schedule", "find_materials"]).default("answer"),
  lesson: LessonIntentSchema.optional(),
  edit: EditIntentSchema.optional(),
  schedule: ScheduleIntentSchema.optional(),
  find: z.object({ topic: z.string().nullish() }).nullish(),
});

export type CopilotTurnResult = {
  conversationId: string;
  answer: string;
  /** What the copilot prepared, when the tutor asked for a change. */
  proposal?: CopilotProposal;
  /** A prepared schedule change, waiting for the tutor's Confirm (FF-001). */
  scheduleProposal?: CopilotScheduleProposal;
  /** The labelled evidence, interpretation and recommendation (F07-T04). */
  intelligence?: IntelligenceAnswer;
  /** What the app found in the tutor's own materials (FF-008); never written by the model. */
  materials?: FoundMaterials;
};

/** A turn that cannot start, with the HTTP status the route should use. */
export class CopilotRefused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "CopilotRefused";
    this.status = status;
  }
}

/**
 * The lesson an edit is about: the one the page's selector names, or the
 * plan's only editable lesson. A story or Character Development card is
 * rebuilt whole from its own card and is never edited here. Null when the
 * tutor did not name one and the plan has more than one - the copilot asks
 * rather than guessing.
 */
function workingCardFor(plan: LessonPlan | null, cardId: string | undefined): PlanCard | undefined {
  if (!plan) return undefined;
  const editable = plan.cards.filter((card) => !card.story && !card.character);
  if (cardId) return editable.find((card) => card.id === cardId);
  return editable.length === 1 ? editable[0] : undefined;
}

function createExtract(raw: z.infer<typeof LessonIntentSchema> | undefined): CreateExtract {
  return {
    topic: raw?.topic ?? "",
    level: raw?.level ?? "",
    durationMinutes: raw?.durationMinutes ?? 0,
    objectives: raw?.objectives ?? [],
    wishes: raw?.wishes ?? "",
  };
}

function editExtract(raw: z.infer<typeof EditIntentSchema> | undefined): EditExtract {
  return {
    scope: raw?.scope ?? "slide",
    slideNumbers: raw?.slideNumbers ?? [],
    wish: raw?.wish ?? "",
    card: { topic: raw?.card?.topic ?? "", goal: raw?.card?.goal ?? "", words: raw?.card?.words ?? [] },
  };
}

/** A failed action leaves nothing behind and says so in plain words. */
async function runAction(run: () => Promise<ActionOutcome>): Promise<ActionOutcome> {
  try {
    return await run();
  } catch (e) {
    console.error("[copilot] action failed:", e);
    return { say: "The lesson could not be written just now. Nothing was changed. Try again in a minute." };
  }
}

/**
 * Answer one question about exactly one of the tutor's own students, or
 * prepare one proposal for them.
 *
 * One interpretation `complete()` call, recorded as purpose "copilot". When
 * the tutor asked for a change, the chosen existing operation makes its own
 * calls under its own purpose (the slide proposal records "regeneration"; a
 * drafted lesson makes the build's two calls under "copilot"). The
 * conversation is written only after the model answered, so a ModelUnavailable
 * turn leaves no half conversation behind.
 */
export async function answerCopilotTurn(input: {
  tutorId: string;
  studentId: string;
  question: string;
  conversationId?: string;
  /** The lesson the page's selector is on, when it has one. */
  cardId?: string;
  /**
   * "intelligence" asks for the student-intelligence answer (F07-T04). Absent,
   * a clearly-worded evidence question uses it too, but only while both
   * pilots are open; otherwise the copilot answers exactly as before.
   */
  mode?: "intelligence";
  /** The tutor's own date (YYYY-MM-DD), for "next Sunday"; checked against the server's. */
  today?: string;
}): Promise<CopilotTurnResult> {
  const question = input.question.trim();
  if (!question) throw new CopilotRefused(400, "Type a question first.");
  if (question.length > MAX_QUESTION_CHARS) {
    throw new CopilotRefused(400, `Keep the question under ${MAX_QUESTION_CHARS} characters.`);
  }

  const context = await loadCopilotContext(input.tutorId, input.studentId, question);
  if (!context) throw new CopilotRefused(404, "No such student.");

  let history: CopilotMessage[] = [];
  if (input.conversationId) {
    const existing = await getCopilotConversation(input.conversationId);
    if (
      !existing ||
      existing.tutorId !== input.tutorId ||
      existing.studentId !== input.studentId
    ) {
      throw new CopilotRefused(404, "No such conversation.");
    }
    history = existing.messages;
  }

  // F07-T04: the intelligence mode reads the learning record, so it needs both
  // pilots. An explicit request behind a closed gate is "not found"; a
  // plainly-worded question simply falls back to the ordinary copilot.
  const intelligenceOpen = await copilotIntelligenceOpenTo(input.tutorId);
  if (input.mode === "intelligence" && !intelligenceOpen) {
    throw new CopilotRefused(404, "Not found.");
  }
  const wantsIntelligence =
    input.mode === "intelligence" || (intelligenceOpen && isIntelligenceQuestion(question));
  if (wantsIntelligence) {
    const brief = await loadIntelligenceBrief(input.tutorId, input.studentId);
    if (!brief) throw new CopilotRefused(404, "No such student.");
    const masks = nameMasks(context.student.name, context.familyNames);
    const { system, user } = intelligencePrompt(brief, question, masks);

    // One interpretation call, as in every copilot turn.
    const raw = await withUsage(
      { purpose: "copilot", tutorId: input.tutorId, studentId: input.studentId },
      () =>
        complete({
          system,
          user,
          schema: IntelligenceTurnSchema,
          schemaName: "CopilotIntelligence",
          model: MODEL_FAST,
          maxTokens: 1200,
          effort: "low",
          timeoutMs: 60_000,
        }),
    );

    const outcome = intelligenceOutcome(brief, raw);
    const at = new Date().toISOString();
    const conversation = input.conversationId
      ? await appendCopilotMessages(input.conversationId, [
          { role: "tutor", text: question, at },
          { role: "copilot", text: outcome.answer, at },
        ])
      : await createCopilotConversation({
          tutorId: input.tutorId,
          studentId: input.studentId,
          title: question,
          messages: [
            { role: "tutor", text: question, at },
            { role: "copilot", text: outcome.answer, at },
          ],
        });
    if (!conversation) throw new CopilotRefused(404, "No such conversation.");
    return { conversationId: conversation.id, answer: outcome.answer, intelligence: outcome.intelligence };
  }

  // The tutor may act only when the copilot's own pilot and the lesson-plan
  // pilot are both open: the operations a proposal uses are the plan ones.
  const actionable = await copilotActionsOpenTo(input.tutorId);
  const plan = actionable ? context.plan : null;
  const card = workingCardFor(plan, input.cardId);
  const today = tutorToday(input.today);
  const schedule = actionable
    ? scheduleBlock(context.student, await groupsOf(context.student), today)
    : undefined;
  const { system, user } = copilotPrompt(
    context,
    history,
    actionable ? { actions: { plan, ...(card && { card }), schedule } } : {},
  );

  // The one and only interpretation call for this turn.
  const raw = await withUsage(
    { purpose: "copilot", tutorId: input.tutorId, studentId: input.studentId },
    () =>
      complete({
        system,
        user,
        schema: TurnSchema,
        schemaName: "CopilotTurn",
        model: MODEL_FAST,
        maxTokens: 1200,
        effort: "low",
        timeoutMs: 60_000,
      }),
  );

  let proposal: CopilotProposal | undefined;
  let scheduleProposal: CopilotScheduleProposal | undefined;
  let say: string | undefined;
  let materials: FoundMaterials | undefined;
  if (actionable && raw.intent === "create_lesson") {
    if (!plan) {
      say = "This student has no lesson plan yet. Make one first, and then I can draft a lesson on it.";
    } else {
      ({ proposal, say } = await runAction(() =>
        proposeLessonCreation({ ctx: context, plan, extract: createExtract(raw.lesson) }),
      ));
    }
  } else if (actionable && raw.intent === "edit_lesson") {
    if (!plan) {
      say = "This student has no lesson plan yet, so there is no lesson to change.";
    } else if (!raw.edit) {
      say = "What should I change? Name the lesson and the slide, and say what you want changed.";
    } else {
      ({ proposal, say } = await runAction(() =>
        proposeLessonEdit({ plan, card: card ?? null, extract: editExtract(raw.edit), request: question }),
      ));
    }
  } else if (actionable && raw.intent === "find_materials") {
    const topic = raw.find?.topic?.trim();
    if (!topic) {
      say = "What should I look for? Name a topic, the words to teach or the goal.";
    } else if (!(await resourcesOpenTo(input.tutorId))) {
      say = "Resources are not open on your account yet, so I cannot look through them.";
    } else {
      ({ say, materials } = await findMaterials(input.tutorId, input.studentId, topic));
    }
  } else if (actionable && raw.intent === "schedule") {
    if (!raw.schedule) {
      say = "What should change? Say the day and time, and whether it is every week or one date.";
    } else {
      try {
        ({ say, proposal: scheduleProposal } = await proposeSchedule({
          tutorId: input.tutorId,
          student: context.student,
          intent: raw.schedule,
          today,
        }));
      } catch (e) {
        console.error("[copilot] schedule failed:", e);
        say = "The schedule could not be prepared just now. Nothing was changed. Try again in a minute.";
      }
    }
  }

  const answer = (say ?? raw.answer).trim();
  const at = new Date().toISOString();
  const messages: CopilotMessage[] = [
    { role: "tutor", text: question, at },
    { role: "copilot", text: answer, at },
  ];

  const conversation = input.conversationId
    ? await appendCopilotMessages(input.conversationId, messages)
    : await createCopilotConversation({
        tutorId: input.tutorId,
        studentId: input.studentId,
        title: question,
        messages,
      });
  if (!conversation) throw new CopilotRefused(404, "No such conversation.");
  if (scheduleProposal) {
    // Kept on the chat so Confirm applies exactly what was shown; an older
    // pending change in this chat is set aside by the newer one.
    const kept = scheduleProposal;
    await updateCopilotConversation(conversation.id, (current) => ({
      scheduleProposals: [
        ...(current.scheduleProposals ?? [])
          .map((p) => (p.state === "pending" ? { ...p, state: "discarded" as const, decidedAt: kept.createdAt } : p))
          .slice(-19),
        kept,
      ],
    }));
  }

  return {
    conversationId: conversation.id,
    answer,
    ...(proposal && { proposal }),
    ...(scheduleProposal && { scheduleProposal }),
    ...(materials && { materials }),
  };
}

/** A ready response for the route, without coupling this module to Next. */
export type CopilotReply = { status: number; body: Record<string, unknown> };

/**
 * The whole POST body's work: pilot gate, student choice (by id or by name,
 * asking rather than guessing on a duplicate), the turn, and the error a
 * tutor can act on.
 */
export async function handleCopilotTurn(
  tutorId: string,
  body: Record<string, unknown>,
): Promise<CopilotReply> {
  if (!(await copilotOpenTo(tutorId))) {
    return { status: 404, body: { error: "Not found." } };
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return { status: 400, body: { error: "Type a question first." } };
  if (question.length > MAX_QUESTION_CHARS) {
    return {
      status: 400,
      body: { error: `Keep the question under ${MAX_QUESTION_CHARS} characters.` },
    };
  }

  const studentId = typeof body.studentId === "string" ? body.studentId.trim() || undefined : undefined;
  const studentName =
    typeof body.studentName === "string" ? body.studentName.trim() || undefined : undefined;
  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() || undefined : undefined;
  const cardId = typeof body.cardId === "string" ? body.cardId.trim().slice(0, 80) || undefined : undefined;
  const mode = body.mode === "intelligence" ? ("intelligence" as const) : undefined;
  const today = typeof body.today === "string" ? body.today.slice(0, 10) : undefined;

  let conversation = null;
  if (conversationId) {
    conversation = await getCopilotConversation(conversationId);
    // Another tutor's conversation is the same "no such conversation".
    if (!conversation || conversation.tutorId !== tutorId) {
      return { status: 404, body: { error: "No such conversation." } };
    }
  }

  let choice: StudentChoice;
  if (studentId || studentName) {
    choice = await resolveCopilotStudent(tutorId, { studentId, studentName });
  } else if (conversation) {
    // Resuming: the conversation already says which child it is.
    choice = await resolveCopilotStudent(tutorId, { studentId: conversation.studentId });
  } else {
    return { status: 400, body: { error: "Choose a student first." } };
  }

  if (choice.kind === "ambiguous") {
    return {
      status: 409,
      body: {
        error: `Two of your students are called ${choice.candidates[0].name}. Which one do you mean?`,
        candidates: choice.candidates.map((c) => ({ id: c.id, name: c.name })),
      },
    };
  }
  if (choice.kind === "archived") {
    return { status: 409, body: { error: "This child is archived. Restore them first." } };
  }
  if (choice.kind === "missing" || choice.kind === "not_found") {
    return { status: 404, body: { error: "No such student." } };
  }

  if (conversation && conversation.studentId !== choice.student.id) {
    return {
      status: 409,
      body: { error: "That conversation is about another student. Start a new one." },
    };
  }

  try {
    const result = await answerCopilotTurn({
      tutorId,
      studentId: choice.student.id,
      question,
      conversationId,
      ...(cardId && { cardId }),
      ...(mode && { mode }),
      ...(today && { today }),
    });
    return {
      status: 200,
      body: {
        conversationId: result.conversationId,
        answer: result.answer,
        ...(result.proposal && { proposal: result.proposal }),
        ...(result.scheduleProposal && { scheduleProposal: result.scheduleProposal }),
        ...(result.materials && { materials: result.materials }),
        ...(result.intelligence && { intelligence: result.intelligence }),
        student: { id: choice.student.id, name: choice.student.name },
      },
    };
  } catch (e) {
    if (e instanceof CopilotRefused) {
      return { status: e.status, body: { error: e.message } };
    }
    if (e instanceof ModelUnavailable) {
      return {
        status: 503,
        body: {
          error: "The model is unavailable right now. Nothing was saved. Try again in a minute.",
        },
      };
    }
    if (e instanceof InvalidOutput) {
      return { status: 502, body: { error: "The model's answer could not be read. Try again." } };
    }
    console.error("[copilot] turn failed:", e);
    return { status: 500, body: { error: "The copilot could not answer. Try again." } };
  }
}
