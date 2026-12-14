"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChatHistory, type ChatRow } from "@/components/copilot/ChatHistory";
import { IntelligencePanel } from "@/components/copilot/IntelligencePanel";
import { ProposalCard } from "@/components/copilot/ProposalCard";
import { MaterialsCard } from "@/components/copilot/MaterialsCard";
import { ScheduleProposalCard } from "@/components/copilot/ScheduleProposalCard";
import { api } from "@/lib/api";
import type { IntelligenceAnswer, IntelligenceBrief } from "@/lib/copilot/intelligence";
import type { FoundMaterials } from "@/lib/copilot/materials";
import type { CopilotProposal, CopilotScheduleProposal } from "@/lib/types";

type StudentOption = { id: string; name: string };
type ConversationRow = ChatRow;
type Message = { role: "tutor" | "copilot"; text: string; at: string };
type LessonOption = { id: string; topic: string; slides: number };

/**
 * The copilot screen (F07-T02/T03): pick one student, start or resume a
 * conversation, read the history, ask a question. When the tutor asks for a
 * lesson or a change to one, the answer comes with a proposal card: what will
 * change, a real preview, and keep/discard - nothing happens until one is
 * clicked. UI/UX V2 (prototype 15): a conversation-first page - chats on the
 * left, the context on top, plain answers, one rounded composer.
 */
/** The tutor's own date, for "next Sunday"; the server checks it is within a day of its own. */
function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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
  initialSchedule,
  initialQuestion = "",
  intelligence,
  intelligenceOpen = false,
  base = "/copilot",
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
  /** A schedule change this chat prepared and the tutor has not decided on. */
  initialSchedule?: CopilotScheduleProposal;
  /** A question typed in for the tutor (a Home shortcut); nothing is sent until they press Send. */
  initialQuestion?: string;
  /** The deterministic evidence brief, when the intelligence mode is open. */
  intelligence?: IntelligenceBrief;
  /** Both pilots open: show the evidence panel and offer the intelligence mode. */
  intelligenceOpen?: boolean;
  /** The full page, or the side panel opened from another page (UI/UX V2). */
  base?: "/copilot" | "/copilot-panel";
}) {
  const router = useRouter();
  const [question, setQuestion] = useState(initialQuestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The conversation this visit is on, once the first turn has made one.
  const [cid, setCid] = useState(conversationId);
  const [workingOn, setWorkingOn] = useState(lessonId ?? lessons[0]?.id ?? "");
  // Turns sent in this visit, before the page is reloaded from the store.
  const [sent, setSent] = useState<Message[]>([]);
  const [proposals, setProposals] = useState<CopilotProposal[]>(initialProposal ? [initialProposal] : []);
  const [schedule, setSchedule] = useState<CopilotScheduleProposal | undefined>(initialSchedule);
  const [mode, setMode] = useState<"answer" | "intelligence">("answer");
  const [materials, setMaterials] = useState<FoundMaterials | undefined>(undefined);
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
      scheduleProposal?: CopilotScheduleProposal;
      intelligence?: IntelligenceAnswer;
      materials?: FoundMaterials;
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
          today: localDay(),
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
    if (result.data.scheduleProposal) setSchedule(result.data.scheduleProposal);
    setMaterials(result.data.materials);
    if (
      !conversationId &&
      !cid &&
      !result.data.proposal &&
      !result.data.scheduleProposal &&
      !result.data.intelligence &&
      !result.data.materials
    ) {
      // First turn with nothing to show: the server made the conversation, so
      // read it back. With a proposal, stay here so it is not lost on the way;
      // an intelligence answer is shown in place the same way.
      router.push(`${base}?conversation=${result.data.conversationId}`);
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

  // Starters from what this page actually has: the student, their plan's
  // lessons when the copilot may work on them, the evidence mode when it is
  // open. A starter only fills the box; nothing is sent until the tutor does.
  const name = active?.name ?? "this student";
  const starters: { text: string; mode?: "intelligence" }[] = [
    { text: `What should I focus on with ${name} next lesson?` },
    { text: `What did the last lesson show about ${name}?` },
    ...(lessons.length > 0 ? [{ text: `How is ${name}'s plan going?` }] : []),
    ...(actionable && working ? [{ text: `Make "${working.topic}" a little easier for ${name}.` }] : []),
    ...(intelligenceOpen ? [{ text: `What does the evidence say ${name} needs next, and why?`, mode: "intelligence" as const }] : []),
  ];
  // "auto": shown beside the chat on a wide screen, tucked away on a phone.
  const [side, setSide] = useState<"auto" | "open" | "closed">("auto");
  const [find, setFind] = useState("");
  const listed = find.trim()
    ? conversations.filter((c) => `${c.title} ${c.studentName}`.toLowerCase().includes(find.trim().toLowerCase()))
    : conversations;

  return (
    <div className={`v2-cp v2-cp-${side}${base === "/copilot-panel" ? " v2-cp-in-panel" : ""}`}>
      <aside className="v2-cp-side" aria-label="Conversations">
        <div className="flex items-center justify-between gap-2">
          <Link href={`${base}?student=${encodeURIComponent(active?.id ?? "")}`} className="btn btn-primary btn-sm">
            + New chat
          </Link>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setSide("closed")} aria-label="Hide conversations">
            Hide
          </button>
        </div>
        {conversations.length > 5 && (
          <input
            type="search"
            className="field"
            placeholder="Search chats"
            aria-label="Search chats"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
        )}
        {conversations.length === 0 ? (
          <p className="t-caption t-muted">
            Your chats appear here. They are kept so you can come back to them; they are not part of the
            student&rsquo;s history.
          </p>
        ) : listed.length === 0 ? (
          <p className="t-caption t-muted">No chat matches.</p>
        ) : (
          <ChatHistory chats={listed} current={conversationId} base={base} studentId={active?.id} />
        )}
      </aside>

      <section className="v2-cp-main">
        <div className="v2-cp-ctx">
          {side !== "open" && (
            <button type="button" className="btn btn-quiet btn-sm v2-cp-chats" onClick={() => setSide("open")}>
              Chats
            </button>
          )}
          <label className="v2-cp-pick">
            <span>Student</span>
            <select
              value={active?.id ?? ""}
              onChange={(e) => router.push(`${base}?student=${encodeURIComponent(e.target.value)}`)}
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
            <label className="v2-cp-pick">
              <span>Lesson</span>
              <select value={workingOn} onChange={(e) => setWorkingOn(e.target.value)} aria-label="Choose the lesson to work on">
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
            <label className="v2-cp-pick">
              <span>Answer from</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value === "intelligence" ? "intelligence" : "answer")}
                aria-label="Choose the question type"
              >
                <option value="answer">Any question</option>
                <option value="intelligence">The evidence</option>
              </select>
            </label>
          )}
        </div>

        {intelligenceOpen && intelligence && (
          <details className="v2-more">
            <summary>Evidence for {name}</summary>
            <div className="mt-3">
              <IntelligencePanel view={intel ?? intelligence} />
            </div>
          </details>
        )}

        <div className="v2-cp-canvas">
          {shown.length === 0 ? (
            <div className="v2-cp-welcome">
              <h1 className="t-title">What can I help with for {name}?</h1>
              <p className="t-small t-muted">
                I read {name}&rsquo;s profile, plan and last few lessons, and answer only from those records.{" "}
                {actionable
                  ? "I can also draft a lesson or prepare a change to one - you see it and keep or discard it. I never send or publish anything."
                  : "I cannot change or send anything."}
              </p>
              <ul className="v2-cp-starters">
                {starters.map((starter) => (
                  <li key={starter.text}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuestion(starter.text);
                        setMode(starter.mode ?? "answer");
                      }}
                    >
                      {starter.text}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <h1 className="sr-only">Copilot</h1>
              <ul className="v2-cp-msgs">
                {shown.map((message, index) => (
                  <li key={`${message.at}-${index}`} className={message.role === "tutor" ? "v2-cp-me" : "v2-cp-ai"}>
                    <span className="sr-only">{message.role === "tutor" ? "You:" : "Copilot:"}</span>
                    <p className="whitespace-pre-wrap">{message.text}</p>
                  </li>
                ))}
                {busy && (
                  <li className="v2-cp-ai t-muted" aria-live="polite">
                    Thinking…
                  </li>
                )}
              </ul>
            </>
          )}

          {materials && <MaterialsCard found={materials} />}

          {schedule && cid && (
            <ScheduleProposalCard
              key={schedule.id}
              proposal={schedule}
              conversationId={cid}
              onResolved={() => router.refresh()}
            />
          )}

          {proposals.length > 0 && (
            <ul className="space-y-3" aria-label="Proposals">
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
          )}
        </div>

        <form
          className="v2-cp-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {error && <p className="note note-warn">{error}</p>}
          <div className="v2-cp-compose">
            <textarea
              rows={2}
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter starts a new line.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              aria-label="Message the copilot"
              placeholder={
                mode === "intelligence" && intelligenceOpen
                  ? `What does ${name} need next, and why?`
                  : actionable
                    ? `Ask about ${name}, or ask for a lesson to be made or changed…`
                    : `Ask about ${name}…`
              }
              required
              disabled={busy}
            />
            <button
              className="v2-cp-send"
              disabled={busy || question.trim().length < 3}
              aria-label={busy ? "Thinking" : "Send"}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </div>
          <p className="t-caption t-muted">
            Only {name}&rsquo;s records are used - no other child, family or recording.
            {actionable && working && <> Changes go to &ldquo;{working.topic}&rdquo; unless you name another lesson.</>}
          </p>
        </form>
      </section>
    </div>
  );
}
