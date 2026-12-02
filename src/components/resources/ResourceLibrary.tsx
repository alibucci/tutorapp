"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";
import type { ResourceView } from "@/lib/resourceAccess";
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
 * delete. Functional first; the look follows the other tutor pages.
 */
export function ResourceLibrary({
  resources,
  groups,
  students,
}: {
  resources: ResourceView[];
  groups: Option[];
  students: Option[];
}) {
  const router = useRouter();
  const [uploading, setUploading] = useState<{ replaces?: ResourceView } | null>(resources.length ? null : {});
  const [showArchived, setShowArchived] = useState(false);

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
  const live = books.filter((revs) => !revs[0].archivedAt);
  const archived = books.filter((revs) => revs[0].archivedAt);

  const done = () => {
    setUploading(null);
    router.refresh();
  };

  return (
    <div className="stack">
      <p className="note note-quiet">
        Files stay on Aloudli&apos;s server and are never sent to another service to be read. When a lesson uses a resource, only
        short excerpts from it go to the lesson writer, with children&apos;s names taken out. Scanned pages and pictures are kept
        but not read.
      </p>

      {uploading ? (
        <div className="card card-pad">
          <UploadForm
            replaces={uploading.replaces}
            groups={groups}
            students={students}
            onDone={done}
            onCancel={resources.length ? () => setUploading(null) : undefined}
          />
        </div>
      ) : (
        <button className="btn btn-primary self-start" onClick={() => setUploading({})}>
          Upload a resource
        </button>
      )}

      {live.length > 0 && (
        <ul className="card rows">
          {live.map((revs) => (
            <BookRow key={revs[0].family} revs={revs} scopeName={scopeName} groups={groups} students={students} onNewVersion={() => setUploading({ replaces: revs[0] })} />
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <div className="stack-sm">
          <button className="btn btn-ghost btn-sm self-start" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Hide archived resources" : `Archived resources (${archived.length})`}
          </button>
          {showArchived && (
            <ul className="card rows">
              {archived.map((revs) => (
                <BookRow key={revs[0].family} revs={revs} scopeName={scopeName} groups={groups} students={students} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function BookRow({
  revs,
  scopeName,
  groups,
  students,
  onNewVersion,
}: {
  revs: ResourceView[];
  scopeName: (s: ResourceScope) => string;
  groups: Option[];
  students: Option[];
  onNewVersion?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [older, setOlder] = useState(false);
  const r = revs[0];
  if (editing) {
    return (
      <li className="p-4">
        <EditForm r={r} groups={groups} students={students} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="p-4 stack-sm">
      <ResourceLine r={r} scopeName={scopeName} />
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-quiet btn-sm" onClick={() => setEditing(true)}>
          Change
        </button>
        {onNewVersion && (
          <button className="btn btn-quiet btn-sm" onClick={onNewVersion}>
            New version
          </button>
        )}
        <ArchiveButton r={r} />
        <a className="btn btn-ghost btn-sm" href={`/api/resources/${r.id}/file`}>
          Download
        </a>
        <DeleteButton r={r} />
      </div>
      {revs.length > 1 && (
        <div className="stack-sm">
          <button className="btn btn-ghost btn-sm self-start" onClick={() => setOlder((v) => !v)}>
            {older ? "Hide earlier versions" : `Earlier versions (${revs.length - 1})`}
          </button>
          {older &&
            revs.slice(1).map((o) => (
              <div key={o.id} className="card card-quiet p-3 stack-sm">
                <ResourceLine r={o} scopeName={scopeName} />
                <div className="flex flex-wrap gap-2">
                  <a className="btn btn-ghost btn-sm" href={`/api/resources/${o.id}/file`}>
                    Download
                  </a>
                  <DeleteButton r={o} />
                </div>
              </div>
            ))}
        </div>
      )}
    </li>
  );
}

function ResourceLine({ r, scopeName }: { r: ResourceView; scopeName: (s: ResourceScope) => string }) {
  return (
    <span className="min-w-0 block">
      <span className="block font-semibold">
        {r.title}
        {r.edition && <span className="t-muted font-normal"> · {r.edition}</span>}
      </span>
      <span className="block t-small t-muted">
        {KIND_LABEL[r.kind]} · version {r.revision} · {r.format.toUpperCase()} · {size(r.size)}
        {r.pages > 0 && ` · ${r.pages} ${r.pagesApprox ? "pages (Word's count)" : "pages"}`}
        {r.unit && ` · ${r.unit}`}
      </span>
      <span className="block t-caption t-muted mt-1">
        {scopeName(r.scope)}
        {r.source && ` · from ${r.source}`}
        {r.originalName && ` · ${r.originalName}`}
      </span>
      <span className="mt-1 flex flex-wrap gap-2">
        <TextTag r={r} />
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
}: {
  meta: { title: string; kind: ResourceKind; edition: string; unit: string; source: string };
  set: (patch: Partial<typeof meta>) => void;
}) {
  return (
    <>
      <label className="block">
        <span className="label">Title</span>
        <input className="field" value={meta.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="Farm Friends, Book 2" />
      </label>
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
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState({
    title: replaces?.title ?? "",
    kind: replaces?.kind ?? ("textbook" as ResourceKind),
    edition: "",
    unit: replaces?.unit ?? "",
    source: replaces?.source ?? "",
  });
  const [scope, setScope] = useState(replaces ? scopeKey(replaces.scope) : "tutor");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ view: ResourceView; duplicate: boolean } | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("title", meta.title);
    form.set("kind", meta.kind);
    form.set("edition", meta.edition);
    form.set("unit", meta.unit);
    form.set("source", meta.source);
    const s = scopeFromKey(scope);
    form.set("scopeKind", s.kind);
    if (s.id) form.set("scopeId", s.id);
    if (rights) form.set("rights", "yes");
    if (replaces) form.set("replaces", replaces.id);
    const res = await api<{ resource: ResourceView; duplicate: boolean }>("/api/resources", { method: "POST", body: form }, "The upload did not work. Try again.");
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
      <h2 className="t-subtitle">{replaces ? `New version of "${replaces.title}"` : "Upload a resource"}</h2>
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
      <MetaFields meta={meta} set={(p) => setMeta((m) => ({ ...m, ...p }))} />
      <ScopeSelect value={scope} onChange={setScope} groups={groups} students={students} />
      <label className="flex items-start gap-2 t-small">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" />
        <span>I may use this material for my teaching (I own it, made it, or my school or the publisher allows it).</span>
      </label>
      {error && <p className="note note-warn">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy || !file || !rights || !meta.title.trim()}>
          {busy ? "Uploading and reading…" : "Upload"}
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
