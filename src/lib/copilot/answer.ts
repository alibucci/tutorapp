/**
 * One copilot turn: one model call, one validated answer, one conversation
 * append. No action is proposed and nothing is written outside the chat.
 *
 * The route is thin on purpose: it only establishes who is signed in. The
 * pilot gate, the student choice and every error the page shows live here so
 * they can be tested without a Next request.
 */
import { z } from "zod";
import { complete, InvalidOutput, MODEL_FAST, ModelUnavailable } from "../llm";
import { appendCopilotMessages, createCopilotConversation, getCopilotConversation } from "../store";
import { copilotOpenTo } from "../tutorList";
import { withUsage } from "../usage";
import type { CopilotMessage } from "../types";
import {
  copilotPrompt,
  loadCopilotContext,
  MAX_QUESTION_CHARS,
  resolveCopilotStudent,
  type StudentChoice,
} from "./context";

/**
 * What the model must return. One answer, nothing to execute: this slice is
 * read-only, so there is no action/proposal shape here (T03+ owns that).
 */
const AnswerSchema = z.object({
  answer: z.string().min(1),
});

export type CopilotTurnResult = { conversationId: string; answer: string };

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
 * Answer one question about exactly one of the tutor's own students.
 *
 * One `complete()` call, recorded as purpose "copilot". The conversation is
 * written only after the model answered, so a ModelUnavailable turn leaves no
 * half conversation behind.
 */
export async function answerCopilotTurn(input: {
  tutorId: string;
  studentId: string;
  question: string;
  conversationId?: string;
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

  const { system, user } = copilotPrompt(context, history);

  // The one and only model call for this turn.
  const raw = await withUsage(
    { purpose: "copilot", tutorId: input.tutorId, studentId: input.studentId },
    () =>
      complete({
        system,
        user,
        schema: AnswerSchema,
        schemaName: "CopilotAnswer",
        model: MODEL_FAST,
        maxTokens: 900,
        effort: "low",
        timeoutMs: 60_000,
      }),
  );

  const answer = raw.answer.trim();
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

  return { conversationId: conversation.id, answer };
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
    });
    return {
      status: 200,
      body: {
        conversationId: result.conversationId,
        answer: result.answer,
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
