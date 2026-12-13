import {
  getCopilotConversation,
  removeCopilotConversation,
  updateCopilotConversation,
} from "../store";
import { copilotOpenTo } from "../tutorList";

/** As long as a title made from the first question (store.ts). */
export const CONVERSATION_TITLE_MAX = 80;

type Reply = { status: number; body: Record<string, unknown> };

const NOT_FOUND: Reply = { status: 404, body: { error: "No such conversation." } };

/** The tutor's own chat, on a Copilot that is open to them; otherwise nothing. */
async function own(tutorId: string, id: string) {
  if (!(await copilotOpenTo(tutorId))) return null;
  const conversation = await getCopilotConversation(id);
  return conversation && conversation.tutorId === tutorId ? conversation : null;
}

/**
 * Rename a Copilot chat, or put it away and bring it back (UI/UX V2,
 * Copilot). Only the list changes: the messages are not touched, and a chat
 * is not a record of the child.
 */
export async function manageCopilotConversation(tutorId: string, id: string, body: Record<string, unknown>): Promise<Reply> {
  if (!(await own(tutorId, id))) return NOT_FOUND;
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : undefined;
  const archived = typeof body.archived === "boolean" ? body.archived : undefined;
  if (title === undefined && archived === undefined) {
    return { status: 400, body: { error: "Say what to change: a name, or archived." } };
  }
  if (title !== undefined && !title) return { status: 400, body: { error: "A chat needs a name." } };
  if (title !== undefined && title.length > CONVERSATION_TITLE_MAX) {
    return { status: 400, body: { error: `A name is at most ${CONVERSATION_TITLE_MAX} characters.` } };
  }
  const saved = await updateCopilotConversation(id, (current) => ({
    ...(title !== undefined && { title }),
    ...(archived === true && { archivedAt: current.archivedAt ?? new Date().toISOString() }),
    ...(archived === false && { archivedAt: undefined }),
  }));
  if (!saved) return NOT_FOUND;
  return { status: 200, body: { id: saved.id, title: saved.title, archivedAt: saved.archivedAt ?? null } };
}

/** Delete a Copilot chat for good, when its tutor asks. */
export async function deleteCopilotConversation(tutorId: string, id: string): Promise<Reply> {
  if (!(await own(tutorId, id))) return NOT_FOUND;
  await removeCopilotConversation(id);
  return { status: 200, body: { deleted: id } };
}
