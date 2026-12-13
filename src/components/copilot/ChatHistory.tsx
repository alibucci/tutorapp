"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";

export type ChatRow = { id: string; title: string; studentId: string; studentName: string; archived?: boolean };

const TITLE_MAX = 80;

/**
 * The tutor's Copilot chats beside the conversation (UI/UX V2, Copilot):
 * open ones first, archived ones folded away, and on each a menu to rename,
 * archive or restore, or delete it. A chat is the tutor's own notes with the
 * assistant, not a record of the child: deleting one changes nothing else.
 */
export function ChatHistory({
  chats,
  current,
  base,
  studentId,
}: {
  chats: ChatRow[];
  current?: string;
  base: "/copilot" | "/copilot-panel";
  /** Where to go when the open chat is deleted: a new chat about the same child. */
  studentId?: string;
}) {
  const open = chats.filter((c) => !c.archived);
  const archived = chats.filter((c) => c.archived);
  const props = { current, base, studentId };
  return (
    <>
      {open.length > 0 ? (
        <ul className="v2-cp-history">
          {open.map((chat) => (
            <Chat key={chat.id} chat={chat} {...props} />
          ))}
        </ul>
      ) : (
        <p className="t-caption t-muted">No open chats.</p>
      )}
      {archived.length > 0 && (
        <details className="v2-cp-archived" open={archived.some((c) => c.id === current)}>
          <summary className="t-caption t-muted">Archived ({archived.length})</summary>
          <ul className="v2-cp-history">
            {archived.map((chat) => (
              <Chat key={chat.id} chat={chat} {...props} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Chat({ chat, current, base, studentId }: { chat: ChatRow; current?: string; base: string; studentId?: string }) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(chat.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [menu, setMenu] = useState(false);

  async function change(json: { title?: string; archived?: boolean }) {
    setBusy(true);
    setError(null);
    const result = await api(`/api/copilot/conversations/${chat.id}`, { method: "PATCH", json });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    router.refresh();
    return true;
  }

  async function remove() {
    setDeleting(false);
    setBusy(true);
    setError(null);
    const result = await api(`/api/copilot/conversations/${chat.id}`, { method: "DELETE" });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (chat.id === current) router.push(`${base}?student=${encodeURIComponent(chat.studentId || studentId || "")}`);
    router.refresh();
  }

  if (renaming) {
    return (
      <li>
        <form
          className="v2-cp-rename"
          onSubmit={(e) => {
            e.preventDefault();
            void change({ title: name }).then((ok) => ok && setRenaming(false));
          }}
        >
          <input
            className="field"
            value={name}
            maxLength={TITLE_MAX}
            onChange={(e) => setName(e.target.value)}
            aria-label="Chat name"
            autoFocus
          />
          <div className="flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
              Save
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setName(chat.title);
                setRenaming(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
          {error && <p className="t-caption text-warn">{error}</p>}
        </form>
      </li>
    );
  }

  return (
    <li className="v2-cp-chat">
      <Link href={`${base}?conversation=${chat.id}`} aria-current={chat.id === current ? "page" : undefined}>
        <span className="block truncate t-small font-medium">{chat.title}</span>
        <span className="block truncate t-caption t-muted">{chat.studentName}</span>
      </Link>
      <button
        type="button"
        className="btn btn-ghost btn-sm v2-cp-more"
        aria-label={`More for “${chat.title}”`}
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
      >
        ⋯
      </button>
      {/* In the list, not floating: the chat column scrolls and would cut a pop-up off. */}
      {menu && (
        <div className="v2-cp-chat-menu" role="group" aria-label={`Actions for “${chat.title}”`}>
          <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { setMenu(false); setRenaming(true); }}>
            Rename
          </button>
          <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { setMenu(false); void change({ archived: !chat.archived }); }}>
            {chat.archived ? "Restore" : "Archive"}
          </button>
          <button type="button" className="btn btn-quiet btn-sm text-warn" disabled={busy} onClick={() => { setMenu(false); setDeleting(true); }}>
            Delete
          </button>
        </div>
      )}
      {error && <p className="t-caption text-warn v2-cp-chat-error">{error}</p>}
      {/* On the page itself: the chat column is a sticky box the composer would cover. */}
      {deleting &&
        createPortal(
          <div className="ui-v2">
            <ConfirmDialog
              open={deleting}
              title="Delete this chat?"
              body={`“${chat.title}” and its messages are deleted for good. Nothing about ${chat.studentName} changes: lessons, plans and notes stay as they are.`}
              confirmLabel="Delete the chat"
              cancelLabel="Keep it"
              onConfirm={() => void remove()}
              onCancel={() => setDeleting(false)}
            />
          </div>,
          document.body,
        )}
    </li>
  );
}
