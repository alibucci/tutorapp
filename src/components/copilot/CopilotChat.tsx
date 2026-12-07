"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";

type StudentOption = { id: string; name: string };
type ConversationRow = { id: string; title: string; studentId: string; studentName: string };
type Message = { role: "tutor" | "copilot"; text: string; at: string };

/**
 * The copilot screen (F07-T02): pick one student, start or resume a
 * conversation, read the history, ask a question. Functional only - the
 * visual language is the app's existing cards and buttons.
 */
export function CopilotChat({
  students,
  studentId,
  conversations,
  conversationId,
  messages,
}: {
  students: StudentOption[];
  studentId: string;
  conversations: ConversationRow[];
  conversationId?: string;
  messages: Message[];
}) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Turns sent in this visit, before the page is reloaded from the store.
  const [sent, setSent] = useState<Message[]>([]);
  const shown = [...messages, ...sent];
  const active = students.find((s) => s.id === studentId);

  async function send() {
    const text = question.trim();
    if (!text || busy || !active) return;
    setBusy(true);
    setError(null);
    const result = await api<{ conversationId: string; answer: string }>(
      "/api/copilot",
      {
        method: "POST",
        json: {
          studentId: active.id,
          question: text,
          ...(conversationId ? { conversationId } : {}),
        },
      },
      "The copilot could not answer. Try again.",
    );
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    if (!conversationId) {
      // First turn: the server made the conversation, so read it back.
      router.push(`/copilot?conversation=${result.data.conversationId}`);
      router.refresh();
      return;
    }
    setSent((current) => [
      ...current,
      { role: "tutor", text, at: new Date().toISOString() },
      { role: "copilot", text: result.data.answer, at: new Date().toISOString() },
    ]);
    setQuestion("");
    setBusy(false);
  }

  return (
    <div className="stack-lg max-w-3xl">
      <header className="space-y-2">
        <h1 className="t-display">Copilot</h1>
        <p className="t-body t-muted">
          Ask about one of your students. It reads their profile, plan and last few lessons, and
          answers only from those records. It cannot change anything or send anything.
        </p>
      </header>

      <section className="card card-pad space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1">
            <span className="t-eyebrow mb-1 block">Talking about</span>
            <select
              className="field"
              value={active?.id ?? ""}
              onChange={(e) => router.push(`/copilot?student=${encodeURIComponent(e.target.value)}`)}
              aria-label="Choose a student"
            >
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name}
                </option>
              ))}
            </select>
          </label>
          <Link href={`/copilot?student=${encodeURIComponent(active?.id ?? "")}`} className="btn btn-quiet btn-sm">
            New conversation
          </Link>
        </div>
        <p className="t-small t-muted">
          Only {active?.name ?? "this student"}&rsquo;s records are used. No other child, family or
          recording is included.
        </p>
      </section>

      {conversations.length > 0 && (
        <section className="space-y-2">
          <h2 className="t-eyebrow">Conversations</h2>
          <ul className="card rows">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Link href={`/copilot?conversation=${conversation.id}`} className="row row-link py-3">
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${conversation.id === conversationId ? "text-accent" : ""}`}>
                      {conversation.title}
                    </span>
                    <span className="block truncate t-small t-muted">{conversation.studentName}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card card-pad space-y-3">
        <h2 className="t-title">Conversation</h2>
        {shown.length === 0 ? (
          <p className="t-small t-muted">
            Nothing yet. Ask what this student needs next, what the last lesson showed, or how the
            plan is going.
          </p>
        ) : (
          <ul className="space-y-3">
            {shown.map((message, index) => (
              <li key={`${message.at}-${index}`} className={message.role === "tutor" ? "text-right" : ""}>
                <p className="t-caption t-muted">{message.role === "tutor" ? "You" : "Copilot"}</p>
                <p
                  className={`mt-1 inline-block max-w-full whitespace-pre-wrap rounded-[var(--radius)] px-3 py-2 text-left ${
                    message.role === "tutor" ? "bg-sunken" : "bg-accent-soft"
                  }`}
                >
                  {message.text}
                </p>
              </li>
            ))}
          </ul>
        )}

        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            className="field"
            rows={3}
            maxLength={2000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="What should I focus on with this student next lesson?"
            required
            disabled={busy}
          />
          {error && <p className="note note-warn">{error}</p>}
          <button className="btn btn-primary" disabled={busy || question.trim().length < 3}>
            {busy ? "Thinking…" : "Ask"}
          </button>
        </form>
      </section>

      {conversations.length === 0 && !conversationId && (
        <p className="t-small t-muted">
          This is a short chat, not a record of the child. Conversations are kept only so you can
          come back to them; they are not part of the student&rsquo;s history.
        </p>
      )}
    </div>
  );
}
