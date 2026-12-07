"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IntelligencePanel } from "@/components/copilot/IntelligencePanel";
import { ProposalCard } from "@/components/copilot/ProposalCard";
import { api } from "@/lib/api";
import type { IntelligenceAnswer, IntelligenceBrief } from "@/lib/copilot/intelligence";
import type { CopilotProposal } from "@/lib/types";

type StudentOption = { id: string; name: string };
type ConversationRow = { id: string; title: string; studentId: string; studentName: string };
type Message = { role: "tutor" | "copilot"; text: string; at: string };
type LessonOption = { id: string; topic: string; slides: number };

/**
 * The copilot screen (F07-T02/T03): pick one student, start or resume a
 * conversation, read the history, ask a question. When the tutor asks for a
 * lesson or a change to one, the answer comes with a proposal card: what will
 * change, a real preview, and keep/discard - nothing happens until one is
 * clicked. Functional only - the visual language is the app's existing cards
 * and buttons.
 */
export function CopilotChat({
  students,
  studentId,
  conversations,
  conversationId,
  messages,
  lessons = [],
  lessonId,
  actionable = false,
  initialProposal,
  intelligence,
  intelligenceOpen = false,
}: {
  students: StudentOption[];
  studentId: string;
  conversations: ConversationRow[];
  conversationId?: string;
  messages: Message[];
  /** The plan's lessons the tutor may work on; empty when there is no plan. */
  lessons?: LessonOption[];
  /** The lesson the page starts on (the next one planned). */
  lessonId?: string;
  /** Whether the copilot may prepare changes (both pilots open, a plan exists). */
  actionable?: boolean;
  /** A draft lesson waiting on the plan for this student. */
  initialProposal?: CopilotProposal;
  /** The deterministic evidence brief, when the intelligence mode is open. */
  intelligence?: IntelligenceBrief;
  /** Both pilots open: show the evidence panel and offer the intelligence mode. */
  intelligenceOpen?: boolean;
}) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The conversation this visit is on, once the first turn has made one.
  const [cid, setCid] = useState(conversationId);
  const [workingOn, setWorkingOn] = useState(lessonId ?? lessons[0]?.id ?? "");
  // Turns sent in this visit, before the page is reloaded from the store.
  const [sent, setSent] = useState<Message[]>([]);
  const [proposals, setProposals] = useState<CopilotProposal[]>(initialProposal ? [initialProposal] : []);
  const [mode, setMode] = useState<"answer" | "intelligence">("answer");
  // The latest intelligence turn, until the page is reloaded from the store.
  // It is not kept as a record: the conversation stays words, not a new record.
  const [intel, setIntel] = useState<IntelligenceAnswer | null>(null);
  const shown = [...messages, ...sent];
  const active = students.find((s) => s.id === studentId);
  const working = lessons.find((lesson) => lesson.id === workingOn);

  /** One turn, in the tutor's own words. Returns whether it reached the store. */
  async function sendText(
    text: string,
    cardId?: string,
    opts: { mode?: "answer" | "intelligence" } = {},
  ): Promise<boolean> {
    if (!text || busy || !active) return false;
    setBusy(true);
    setError(null);
    const result = await api<{
      conversationId: string;
      answer: string;
      proposal?: CopilotProposal;
      intelligence?: IntelligenceAnswer;
    }>(
      "/api/copilot",
      {
        method: "POST",
        json: {
          studentId: active.id,
          question: text,
          ...(cid ? { conversationId: cid } : {}),
          ...(actionable && (cardId ?? workingOn) ? { cardId: cardId ?? workingOn } : {}),
          ...(opts.mode === "intelligence" && intelligenceOpen ? { mode: "intelligence" } : {}),
        },
      },
      "The copilot could not answer. Try again.",
    );
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return false;
    }
    setCid(result.data.conversationId);
    if (result.data.intelligence) setIntel(result.data.intelligence);
    if (!conversationId && !cid && !result.data.proposal && !result.data.intelligence) {
      // First turn with nothing to show: the server made the conversation, so
      // read it back. With a proposal, stay here so it is not lost on the way;
      // an intelligence answer is shown in place the same way.
      router.push(`/copilot?conversation=${result.data.conversationId}`);
      router.refresh();
      return true;
    }
    setSent((current) => [
      ...current,
      { role: "tutor", text, at: new Date().toISOString() },
      { role: "copilot", text: result.data.answer, at: new Date().toISOString() },
    ]);
    if (result.data.proposal) {
      const proposal = result.data.proposal;
      // A fresh preview replaces the stale card it was asked for; other
      // pending proposals stay until they are decided.
      setProposals((current) => [
        ...current.filter((row) => row.id !== proposal.id && row.state !== "stale"),
        proposal,
      ]);
    }
    setBusy(false);
    return true;
  }

  async function send() {
    const text = question.trim();
    if (await sendText(text, undefined, { mode })) setQuestion("");
  }

  return (
    <div className="stack-lg max-w-3xl">
      <header className="space-y-2">
        <h1 className="t-display">Copilot</h1>
        <p className="t-body t-muted">
          Ask about one of your students. It reads their profile, plan and last few lessons, and
          answers only from those records.{" "}
          {actionable
            ? "It can also draft a lesson, or prepare a change to one slide, a few slides or a lesson card - you see the change and keep or discard it yourself. It never sends or publishes anything."
            : "It cannot change anything or send anything."}
          {intelligenceOpen
            ? " It can also read the learner's whole record and keep what was observed separate from your own words and its own interpretation."
            : ""}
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
          {actionable && lessons.length > 0 && (
            <label className="min-w-0 flex-1">
              <span className="t-eyebrow mb-1 block">Working on</span>
              <select
                className="field"
                value={workingOn}
                onChange={(e) => setWorkingOn(e.target.value)}
                aria-label="Choose the lesson to work on"
              >
                {lessons.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.topic}
                    {lesson.slides ? ` (${lesson.slides} slides)` : " (no slides yet)"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {intelligenceOpen && (
            <label className="min-w-0 flex-1">
              <span className="t-eyebrow mb-1 block">Question type</span>
              <select
                className="field"
                value={mode}
                onChange={(e) => setMode(e.target.value === "intelligence" ? "intelligence" : "answer")}
                aria-label="Choose the question type"
              >
                <option value="answer">Any question</option>
                <option value="intelligence">What the evidence says</option>
              </select>
            </label>
          )}
          <Link href={`/copilot?student=${encodeURIComponent(active?.id ?? "")}`} className="btn btn-quiet btn-sm">
            New conversation
          </Link>
        </div>
        <p className="t-small t-muted">
          Only {active?.name ?? "this student"}&rsquo;s records are used. No other child, family or
          recording is included.
        </p>
      </section>

      {intelligenceOpen && intelligence && <IntelligencePanel view={intel ?? intelligence} />}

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
            Nothing yet. Ask what this student needs next, what the last lesson showed, how the plan
            is going{actionable ? ", or ask for a lesson to be made or changed" : ""}.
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

        {proposals.length > 0 && (
          <div className="space-y-2">
            <h3 className="t-eyebrow">Proposals</h3>
            <ul className="space-y-3">
              {proposals.map((proposal) => (
                <li key={proposal.id}>
                  <ProposalCard
                    proposal={proposal}
                    // Kept in place, with its result and the link to the lesson;
                    // the page refresh brings the plan's own state up to date.
                    onResolved={() => router.refresh()}
                    // A stale preview is asked for again in the tutor's own
                    // words - a fresh, readable preview, never a silent apply.
                    onRepreview={(request, cardId) => void sendText(request, cardId)}
                  />
                </li>
              ))}
            </ul>
          </div>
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
            placeholder={
              mode === "intelligence" && intelligenceOpen
                ? "What does this student need next, and why?"
                : actionable
                  ? "Plan a lesson on animals for this student, or make slide 2 shorter…"
                  : "What should I focus on with this student next lesson?"
            }
            required
            disabled={busy}
          />
          {error && <p className="note note-warn">{error}</p>}
          <button className="btn btn-primary" disabled={busy || question.trim().length < 3}>
            {busy ? "Thinking…" : "Ask"}
          </button>
          {actionable && working && (
            <span className="hint">
              Changes you ask for are made to &ldquo;{working.topic}&rdquo; unless you name another lesson.
            </span>
          )}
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
