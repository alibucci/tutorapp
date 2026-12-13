/**
 * UI/UX V2 Copilot: the tutor renames, archives, restores and deletes their
 * own chats, and a learner deleted for good takes their chats with them.
 *
 * What this checks:
 * - rename and archive/restore change only the title and archivedAt;
 * - another tutor's chat, an unknown id and a tutor without the Copilot are
 *   the same "not found", and nothing changes;
 * - an empty or too long name, or no change at all, is refused;
 * - delete removes the record, and only for its own tutor;
 * - deleteStudentForever removes that learner's chats, and no one else's.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. No model is called.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-chats-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const chats = await import("../src/lib/copilot/conversations.ts");
const { deleteStudentForever } = await import("../src/lib/deleteRun.ts");

const tutorA = await store.createTutor({ email: "chats-a@example.test", name: "Tutor A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "chats-b@example.test", name: "Tutor B", passwordHash: "x" });
process.env.COPILOT_TUTORS = `${tutorA.id},${tutorB.id}`;

const kid = await store.createStudent("Pip Test", tutorA.id);
const other = await store.createStudent("Rue Test", tutorA.id);
const message = (text) => ({ role: "tutor", text, at: "2026-12-01T10:00:00.000Z" });
const chat = (studentId, title, tutorId = tutorA.id) =>
  store.createCopilotConversation({ tutorId, studentId, title, messages: [message(title)] });

test("the tutor renames a chat; the messages stay as they were", async () => {
  const c = await chat(kid.id, "What next for Pip?");
  const reply = await chats.manageCopilotConversation(tutorA.id, c.id, { title: "  Pip:   next steps " });
  assert.equal(reply.status, 200);
  const saved = await store.getCopilotConversation(c.id);
  assert.equal(saved.title, "Pip: next steps");
  assert.deepEqual(saved.messages, c.messages);
});

test("archive sets archivedAt once; restore takes it away", async () => {
  const c = await chat(kid.id, "Archive me");
  assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, { archived: true })).status, 200);
  const first = (await store.getCopilotConversation(c.id)).archivedAt;
  assert.ok(first);
  await chats.manageCopilotConversation(tutorA.id, c.id, { archived: true });
  assert.equal((await store.getCopilotConversation(c.id)).archivedAt, first, "archiving again keeps the first date");
  await chats.manageCopilotConversation(tutorA.id, c.id, { archived: false });
  assert.equal((await store.getCopilotConversation(c.id)).archivedAt, undefined);
});

test("another tutor, an unknown chat and a tutor without the Copilot get not found, and nothing changes", async () => {
  const c = await chat(kid.id, "Mine");
  assert.equal((await chats.manageCopilotConversation(tutorB.id, c.id, { title: "Theirs" })).status, 404);
  assert.equal((await chats.deleteCopilotConversation(tutorB.id, c.id)).status, 404);
  assert.equal((await chats.manageCopilotConversation(tutorA.id, "no-such-chat", { title: "x" })).status, 404);
  process.env.COPILOT_TUTORS = tutorB.id;
  try {
    assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, { title: "Off" })).status, 404);
    assert.equal((await chats.deleteCopilotConversation(tutorA.id, c.id)).status, 404);
  } finally {
    process.env.COPILOT_TUTORS = `${tutorA.id},${tutorB.id}`;
  }
  assert.equal((await store.getCopilotConversation(c.id)).title, "Mine");
});

test("an empty or too long name, or nothing to change, is refused", async () => {
  const c = await chat(kid.id, "Keep");
  assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, { title: "   " })).status, 400);
  assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, { title: "x".repeat(81) })).status, 400);
  assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, {})).status, 400);
  assert.equal((await chats.manageCopilotConversation(tutorA.id, c.id, { archived: "yes" })).status, 400);
  assert.equal((await store.getCopilotConversation(c.id)).title, "Keep");
});

test("the tutor deletes their own chat for good", async () => {
  const c = await chat(kid.id, "Delete me");
  assert.equal((await chats.deleteCopilotConversation(tutorA.id, c.id)).status, 200);
  assert.equal(await store.getCopilotConversation(c.id), null);
  assert.equal((await chats.deleteCopilotConversation(tutorA.id, c.id)).status, 404);
});

test("a learner deleted for good takes their chats with them, and no one else's", async () => {
  const gone = await store.createStudent("Gone Test", tutorA.id);
  const a = await chat(gone.id, "About Gone");
  const b = await chat(gone.id, "More about Gone");
  const kept = await chat(other.id, "About Rue");
  const counts = await deleteStudentForever(gone, { role: "tutor", id: tutorA.id });
  assert.equal(counts.conversations, 2);
  assert.equal(await store.getCopilotConversation(a.id), null);
  assert.equal(await store.getCopilotConversation(b.id), null);
  assert.ok(await store.getCopilotConversation(kept.id));
});
