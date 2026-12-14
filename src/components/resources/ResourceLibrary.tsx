"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";
import type { ResourceView } from "@/lib/resourceAccess";
import { RESOURCE_TYPES, filterResources, resourceIcon, type ResourceSort, type ResourceType } from "@/lib/resourceList";
import { RESOURCE_KINDS, type ResourceKind, type ResourceScope } from "@/lib/types";

type Option = { id: string; name: string };

const KIND_LABEL: Record<ResourceKind, string> = {
  textbook: "Textbook",
  worksheet: "Worksheet",
  curriculum: "Curriculum",
  other: "Other",
};

const ACCEPT = ".pdf,.docx,.txt,.md,image/jpeg,image/png,image/webp,image/gif";

function size(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function scopeKey(s: ResourceScope) {
  return s.kind === "tutor" ? "tutor" : `${s.kind}:${s.id}`;
}

/** What the tutor sees about how much could be read. */
function TextTag({ r }: { r: ResourceView }) {
  if (r.format === "image") return <span className="tag tag-quiet">Picture - no text read</span>;
  if (r.text === "ok") return <span className="tag tag-done">Text read</span>;
  if (r.text === "partial") return <span className="tag tag-warn">Some pages unread</span>;
  return <span className="tag tag-warn">No text could be read</span>;
}

/**
 * The tutor's resource library: upload, change, new version, archive,
 * delete, and - inside an open agency (F17-T04) - share one resource with the
 * agency or stop sharing it. Functional first; the look follows the other
 * tutor pages. A resource another tutor shared is listed read-only, as a
 * supplement only; its owner's child/group names are never shown.
 */
export function ResourceLibrary({
  resources,
  groups,
  students,
  share,
}: {
  resources: ResourceView[];
  groups: Option[];
  students: Option[];
  /** Present only while AGENCY_TENANTS is on and the tutor is in an open agency. */
  share?: { agencyName: string; canShare: boolean; canRevokeAny: boolean; note: string };
}) {
  const router = useRouter();
  const [uploading, setUploading] = useState<{ replaces?: ResourceView } | null>(resources.length ? null : {});
  const [archivedTab, setArchivedTab] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<ResourceType | "all">("all");
  const [sort, setSort] = useState<ResourceSort>("recent");

  const scopeName = (s: ResourceScope) =>
    s.kind === "tutor"
      ? "All my lessons"
      : s.kind === "group"
        ? `Group: ${groups.find((g) => g.id === s.id)?.name ?? "(archived group)"}`
        : `Only for ${students.find((x) => x.id === s.id)?.name ?? "(archived child)"}`;

  // One row per book: its newest revision, with the earlier ones under it.
  const families = new Map<string, ResourceView[]>();
  for (const r of resources) families.set(r.family, [...(families.get(r.family) ?? []), r]);
  const books = [...families.values()].map((revs) => revs.sort((a, b) => b.revision - a.revision));
  const liveCount = books.filter((revs) => !revs[0].archivedAt).length;
  const archivedCount = books.length - liveCount;
  const shown = filterResources(books, { archived: archivedTab && archivedCount > 0, query, type, sort });
  const tools = books.length > 4;

  const done = () => {
    setUploading(null);
    router.refresh();
  };

  return (
    <div className="stack">
      {uploading ? (
        <div className="card card-focus card-pad">
          <UploadForm
            replaces={uploading.replaces}
            groups={groups}
            students={students}
            onDone={done}
            onCancel={resources.length ? () => setUploading(null) : undefined}
          />
        </div>
      ) : (
        <div className="v2-head">
          <p className="t-small t-muted">
            {liveCount} {liveCount === 1 ? "resource" : "resources"}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => setUploading({})}>
            + Add resource
          </button>
        </div>
      )}
      {share && <p className="note note-quiet">{share.note}</p>}

      {books.length > 0 && (
        <>
          {archivedCount > 0 && (
            <div className="v2-tabs" role="tablist" aria-label="Resources">
              <button type="button" role="tab" aria-selected={!archivedTab} onClick={() => setArchivedTab(false)}>
                Active ({liveCount})
              </button>
              <button type="button" role="tab" aria-selected={archivedTab} onClick={() => setArchivedTab(true)}>
                Archived ({archivedCount})
              </button>
            </div>
          )}
          {tools && (
            <div className="v2-mat-tools">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find by title, author or note"
                aria-label="Find a resource"
                className="field"
              />
              <div className="v2-seg" role="group" aria-label="Type">
                {RESOURCE_TYPES.map((t) => (
                  <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value as ResourceSort)} aria-label="Sort" className="field">
                <option value="recent">Newest first</option>
                <option value="name">By name</option>
              </select>
            </div>
          )}
          {shown.length === 0 ? (
            <p className="t-small t-muted">{query || type !== "all" ? "Nothing matches." : "Nothing here."}</p>
          ) : (
            <ul className="card rows">
              {shown.map((revs) => (
                <BookRow
                  key={revs[0].family}
                  revs={revs}
                  scopeName={scopeName}
                  groups={groups}
                  students={students}
                  share={share}
                  onNewVersion={revs[0].archivedAt ? undefined : () => setUploading({ replaces: revs[0] })}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <p className="t-caption t-muted">
        Files stay on Aloudli&apos;s server and are never sent to another service to be read. When a lesson uses a resource, only
        short excerpts from it go to the lesson writer, with children&apos;s names taken out. Scanned pages and pictures are kept
        but not read.
      </p>
    </div>
  );
}

function BookRow({
  revs,
  scopeName,
  groups,
  students,
  share,
  onNewVersion,
}: {
  revs: ResourceView[];
  scopeName: (s: ResourceScope) => string;
  groups: Option[];
  students: Option[];
  share?: { agencyName: string; canShare: boolean; canRevokeAny: boolean; note: string };
  onNewVersion?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [older, setOlder] = useState(false);
  const r = revs[0];
  // `owned` is set by the page for the viewer; absent means this is the owner's own page (always true before F17-T04).
  const owned = r.owned !== false;
  if (editing && owned) {
    return (
      <li className="p-4">
        <EditForm r={r} groups={groups} students={students} onDone={() => setEditing(false)} />
      </li>
    );
  }
  const canShare = owned && share?.canShare && r.scope.kind === "tutor" && (!r.archivedAt || Boolean(r.agencyId));
  const canRevoke = (!owned && share?.canRevokeAny) || (owned && share?.canShare && Boolean(r.agencyId));
  return (
    <li className="p-4 stack-sm">
      <div className="v2-res-row">
        <span className="v2-res-icon" aria-hidden>
          {resourceIcon(r)}
        </span>
        <ResourceLine r={r} scopeName={scopeName} share={share} owned={owned} />
      </div>
      <div className="v2-res-actions">
        {owned && (
          <>
            <button className="btn btn-quiet btn-sm" onClick={() => setEditing(true)}>
              Change
            </button>
            {onNewVersion && (
              <button className="btn btn-quiet btn-sm" onClick={onNewVersion}>
                New version
              </button>
            )}
            <ArchiveButton r={r} />
          </>
        )}
        <Link className="btn btn-soft btn-sm" href={`/resources/${r.id}`}>
          View
        </Link>
        {(r.sourceKind ?? "file") === "file" && (
          <a className="btn btn-ghost btn-sm" href={`/api/resources/${r.id}/file`}>
            Download
          </a>
        )}
        {owned && <DeleteButton r={r} />}
        {share && (canShare || canRevoke) && <ShareButton r={r} share={share} shared={Boolean(r.agencyId)} />}
      </div>
      {revs.length > 1 && (
        <div className="stack-sm">
          <button className="btn btn-ghost btn-sm self-start" onClick={() => setOlder((v) => !v)}>
            {older ? "Hide earlier versions" : `Earlier versions (${revs.length - 1})`}
          </button>
          {older &&
            revs.slice(1).map((o) => (
              <div key={o.id} className="card card-quiet p-3 stack-sm">
                <ResourceLine r={o} scopeName={scopeName} share={share} owned={o.owned !== false} />
                <div className="flex flex-wrap gap-2">
                  <Link className="btn btn-soft btn-sm" href={`/resources/${o.id}`}>
                    View
                  </Link>
                  <a className="btn btn-ghost btn-sm" href={`/api/resources/${o.id}/file`}>
                    Download
                  </a>
                  {o.owned !== false && <DeleteButton r={o} />}
                  {share && o.owned === false && share.canRevokeAny && <ShareButton r={o} share={share} shared={Boolean(o.agencyId)} />}
                </div>
              </div>
            ))}
        </div>
      )}
    </li>
  );
}

function ShareButton({
  r,
  share,
  shared,
}: {
  r: ResourceView;
  share: { agencyName: string };
  shared: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        className="btn btn-quiet btn-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await api(`/api/resources/${r.id}/share`, { method: shared ? "DELETE" : "POST" });
          setBusy(false);
          if (!res.ok) {
            setError(res.error);
            return;
          }
          router.refresh();
        }}
      >
        {shared ? "Stop sharing" : `Share with ${share.agencyName}`}
      </button>
      {error && <span className="t-caption t-muted">{error}</span>}
    </>
  );
}

function ResourceLine({
  r,
  scopeName,
  share,
  owned,
}: {
  r: ResourceView;
  scopeName: (s: ResourceScope) => string;
  share?: { agencyName: string };
  owned: boolean;
}) {
  const metaOnly = r.sourceKind === "book" || r.sourceKind === "video";
  return (
    <span className="min-w-0 block">
      <span className="block font-semibold">
        <Link href={`/resources/${r.id}`} className="hover:underline">
          {r.title}
        </Link>
        {r.edition && <span className="t-muted font-normal"> · {r.edition}</span>}
      </span>
      <span className="block t-small t-muted">
        {r.sourceKind === "book" ? (
          <>
            {r.book?.author && `by ${r.book.author}`}
            {r.book?.range && ` · ${r.book.range}`}
          </>
        ) : r.sourceKind === "video" ? (
          <>
            <a href={r.video?.url} target="_blank" rel="noopener noreferrer" className="underline">
              {r.video?.platform ?? "Video"} link
            </a>
            {r.video?.range && ` · ${r.video.range}`}
          </>
        ) : (
          <>
            {KIND_LABEL[r.kind]} · version {r.revision} · {r.format.toUpperCase()} · {size(r.size)}
            {r.pages > 0 && ` · ${r.pages} ${r.pagesApprox ? "pages (Word's count)" : "pages"}`}
            {r.unit && ` · ${r.unit}`}
          </>
        )}
      </span>
      <span className="block t-caption t-muted mt-1">
        {/* A shared resource's own scope can name another tutor's child or group: show only that it is shared. */}
        {owned ? scopeName(r.scope) : "Shared with your agency - supplement only"}
        {owned && r.source && ` · from ${r.source}`}
        {owned && r.originalName && ` · ${r.originalName}`}
        {r.resourceNotes && ` · ${r.resourceNotes}`}
      </span>
      <span className="mt-1 flex flex-wrap gap-2">
        {metaOnly ? (
          <span className="tag tag-quiet">{r.sourceKind === "book" ? "Book - details only" : "Video link - details only"}</span>
        ) : (
          <TextTag r={r} />
        )}
        {!owned && <span className="tag tag-info">Shared by your agency</span>}
        {owned && r.agencyId && share && <span className="tag tag-info">Shared with {share.agencyName}</span>}
        {r.archivedAt && <span className="tag tag-quiet">Archived</span>}
      </span>
      {r.notes.map((n) => (
        <span key={n} className="block t-caption t-muted mt-1">
          {n}
        </span>
      ))}
    </span>
  );
}

function ScopeSelect({
  value,
  onChange,
  groups,
  students,
}: {
  value: string;
  onChange: (v: string) => void;
  groups: Option[];
  students: Option[];
}) {
  return (
    <label className="block">
      <span className="label">Who it is for</span>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="tutor">All my lessons</option>
        {groups.length > 0 && (
          <optgroup label="One group only">
            {groups.map((g) => (
              <option key={g.id} value={`group:${g.id}`}>
                {g.name}
              </option>
            ))}
          </optgroup>
        )}
        {students.length > 0 && (
          <optgroup label="One child only">
            {students.map((s) => (
              <option key={s.id} value={`student:${s.id}`}>
                {s.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

function MetaFields({
  meta,
  set,
  skipTitle,
}: {
  meta: { title: string; kind: ResourceKind; edition: string; unit: string; source: string };
  set: (patch: Partial<typeof meta>) => void;
  /** The upload form shows one title field shared across file/book/video; this skips the duplicate. */
  skipTitle?: boolean;
}) {
  return (
    <>
      {!skipTitle && (
        <label className="block">
          <span className="label">Title</span>
          <input className="field" value={meta.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="Farm Friends, Book 2" />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Kind</span>
          <select className="field" value={meta.kind} onChange={(e) => set({ kind: e.target.value as ResourceKind })}>
            {RESOURCE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Edition (optional)</span>
          <input className="field" value={meta.edition} maxLength={60} onChange={(e) => set({ edition: e.target.value })} placeholder="2nd edition" />
        </label>
        <label className="block">
          <span className="label">Units or pages (optional)</span>
          <input className="field" value={meta.unit} maxLength={120} onChange={(e) => set({ unit: e.target.value })} placeholder="Units 3-4, pp. 30-52" />
        </label>
        <label className="block">
          <span className="label">Where it is from (optional)</span>
          <input className="field" value={meta.source} maxLength={160} onChange={(e) => set({ source: e.target.value })} placeholder="The school's teacher pack" />
        </label>
      </div>
    </>
  );
}

function scopeFromKey(key: string): { kind: string; id?: string } {
  const [kind, id] = key.split(":");
  return { kind, ...(id && { id }) };
}

function UploadForm({
  replaces,
  groups,
  students,
  onDone,
  onCancel,
}: {
  replaces?: ResourceView;
  groups: Option[];
  students: Option[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<"file" | "book" | "video">("file");
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState({
    title: replaces?.title ?? "",
    kind: replaces?.kind ?? ("textbook" as ResourceKind),
    edition: "",
    unit: replaces?.unit ?? "",
    source: replaces?.source ?? "",
  });
  // A physical book or a video link, held as metadata only - no file, no text read (F09-T06).
  const [book, setBook] = useState({ author: "", isbn: "", range: "", publisherUrl: "" });
  const [video, setVideo] = useState({ url: "", platform: "YouTube" as "YouTube" | "Bilibili" | "other", range: "" });
  const [resourceNotes, setTutorNotes] = useState("");
  const [scope, setScope] = useState(replaces ? scopeKey(replaces.scope) : "tutor");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ view: ResourceView; duplicate: boolean } | null>(null);

  async function upload() {
    if (mode === "file" && !file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    if (mode === "file") {
      form.set("file", file!);
      form.set("edition", meta.edition);
      form.set("unit", meta.unit);
      form.set("source", meta.source);
      if (replaces) form.set("replaces", replaces.id);
    } else {
      form.set("sourceKind", mode);
      if (mode === "book") {
        form.set("author", book.author);
        form.set("isbn", book.isbn);
        form.set("range", book.range);
        form.set("publisherUrl", book.publisherUrl);
      } else {
        form.set("url", video.url);
        form.set("platform", video.platform);
        form.set("range", video.range);
      }
      if (resourceNotes) form.set("resourceNotes", resourceNotes);
    }
    form.set("title", meta.title);
    form.set("kind", meta.kind);
    const s = scopeFromKey(scope);
    form.set("scopeKind", s.kind);
    if (s.id) form.set("scopeId", s.id);
    if (rights) form.set("rights", "yes");
    const res = await api<{ resource: ResourceView; duplicate: boolean }>("/api/resources", { method: "POST", body: form }, "That did not work. Try again.");
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult({ view: res.data.resource, duplicate: res.data.duplicate });
  }

  if (result) {
    return (
      <div className="stack-sm">
        <p className={result.duplicate ? "note note-accent" : "note note-quiet"}>
          {result.duplicate
            ? `You already have this exact file: "${result.view.title}". Nothing new was stored.`
            : `Saved "${result.view.title}"${replaces ? ` as version ${result.view.revision}. The earlier version is kept.` : "."}`}
        </p>
        {result.view.notes.map((n) => (
          <p key={n} className="note note-warn">
            {n}
          </p>
        ))}
        <button className="btn btn-primary self-start" onClick={onDone}>
          Done
        </button>
      </div>
    );
  }

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void upload();
      }}
    >
      <h2 className="t-subtitle">{replaces ? `New version of "${replaces.title}"` : "Add a resource"}</h2>
      {!replaces && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What to add">
          {(["file", "book", "video"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`btn btn-sm ${mode === m ? "btn-primary" : "btn-quiet"}`}
              onClick={() => setMode(m)}
            >
              {m === "file" ? "Upload a file" : m === "book" ? "Add a book" : "Add a video"}
            </button>
          ))}
        </div>
      )}
      {mode === "file" ? (
        <label className="block">
          <span className="label">File</span>
          <input
            type="file"
            accept={ACCEPT}
            className="field"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !meta.title) setMeta((m) => ({ ...m, title: f.name.replace(/\.[a-z0-9]{1,8}$/i, "") }));
            }}
          />
          <span className="block t-caption t-muted mt-1">
            PDF up to 25 MB, Word (.docx) up to 15 MB, text up to 2 MB, pictures (JPEG, PNG, WebP) up to 10 MB.
          </span>
        </label>
      ) : (
        <p className="note note-quiet">
          Held as {mode === "book" ? "a book's" : "a video's"} details only - never its actual pages or footage. A
          lesson that uses it points the tutor to it; nothing in it is invented.
        </p>
      )}
      <label className="block">
        <span className="label">Title</span>
        <input className="field" value={meta.title} onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))} placeholder="The book or video's title" />
      </label>
      {mode === "file" && <MetaFields meta={meta} set={(p) => setMeta((m) => ({ ...m, ...p }))} skipTitle />}
      {mode === "book" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Author</span>
            <input className="field" value={book.author} onChange={(e) => setBook((b) => ({ ...b, author: e.target.value }))} />
          </label>
          <label className="block">
            <span className="label">ISBN (optional)</span>
            <input className="field" value={book.isbn} onChange={(e) => setBook((b) => ({ ...b, isbn: e.target.value }))} />
          </label>
          <label className="block">
            <span className="label">Pages or chapter</span>
            <input className="field" value={book.range} onChange={(e) => setBook((b) => ({ ...b, range: e.target.value }))} placeholder="pp. 12-20" />
          </label>
          <label className="block">
            <span className="label">Publisher link (optional)</span>
            <input className="field" value={book.publisherUrl} onChange={(e) => setBook((b) => ({ ...b, publisherUrl: e.target.value }))} />
          </label>
        </div>
      )}
      {mode === "video" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Link</span>
            <input className="field" value={video.url} onChange={(e) => setVideo((v) => ({ ...v, url: e.target.value }))} placeholder="https://..." />
          </label>
          <label className="block">
            <span className="label">Platform</span>
            <select className="field" value={video.platform} onChange={(e) => setVideo((v) => ({ ...v, platform: e.target.value as typeof v.platform }))}>
              <option value="YouTube">YouTube</option>
              <option value="Bilibili">Bilibili</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Time range (optional)</span>
            <input className="field" value={video.range} onChange={(e) => setVideo((v) => ({ ...v, range: e.target.value }))} placeholder="2:10-5:30" />
          </label>
        </div>
      )}
      {mode !== "file" && (
        <label className="block">
          <span className="label">Your own notes (optional)</span>
          <textarea className="field" rows={2} value={resourceNotes} onChange={(e) => setTutorNotes(e.target.value)} placeholder="What it's about, in your own words - never quoted as the source text." />
        </label>
      )}
      <ScopeSelect value={scope} onChange={setScope} groups={groups} students={students} />
      <label className="flex items-start gap-2 t-small">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" />
        <span>
          {mode === "file"
            ? "I may use this material for my teaching (I own it, made it, or my school or the publisher allows it)."
            : mode === "book"
              ? "I own this book, or it is otherwise fine for me to reference it this way."
              : "I chose this video myself and it is fine for me to point tutors to it."}
        </span>
      </label>
      {error && <p className="note note-warn">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={
            busy ||
            !rights ||
            !meta.title.trim() ||
            (mode === "file" && !file) ||
            (mode === "video" && !video.url.trim())
          }
        >
          {busy ? "Saving…" : mode === "file" ? "Upload" : "Add it"}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function EditForm({ r, groups, students, onDone }: { r: ResourceView; groups: Option[]; students: Option[]; onDone: () => void }) {
  const router = useRouter();
  const [meta, setMeta] = useState({ title: r.title, kind: r.kind, edition: r.edition ?? "", unit: r.unit ?? "", source: r.source ?? "" });
  const [scope, setScope] = useState(scopeKey(r.scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const res = await api(`/api/resources/${r.id}`, { method: "PATCH", json: { ...meta, scope: scopeFromKey(scope) } });
        setBusy(false);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        onDone();
        router.refresh();
      }}
    >
      <MetaFields meta={meta} set={(p) => setMeta((m) => ({ ...m, ...p }))} />
      <ScopeSelect value={scope} onChange={setScope} groups={groups} students={students} />
      {error && <p className="note note-warn">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy || !meta.title.trim()}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onDone} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ArchiveButton({ r }: { r: ResourceView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn btn-quiet btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api(`/api/resources/${r.id}`, { method: "PATCH", json: { archived: !r.archivedAt } });
        setBusy(false);
        router.refresh();
      }}
    >
      {r.archivedAt ? "Restore" : "Archive"}
    </button>
  );
}

function DeleteButton({ r }: { r: ResourceView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        Delete
      </button>
      {error && <span className="t-caption t-muted">{error}</span>}
      <ConfirmDialog
        open={open}
        title={`Delete "${r.title}"${r.revision > 1 ? ` (version ${r.revision})` : ""}?`}
        body="The file and the text read from it are removed for good. Lessons that used it keep their slides, and say a deleted resource was used. This cannot be undone."
        confirmLabel="Delete for good"
        cancelLabel="Keep it"
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          setOpen(false);
          const res = await api(`/api/resources/${r.id}`, { method: "DELETE", json: { confirm: true } });
          if (!res.ok) setError(res.error);
          router.refresh();
        }}
      />
    </>
  );
}
