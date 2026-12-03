import { hash } from "./deckCompose";
import type { Slide, SlidePart } from "./types";

/**
 * Editing a lesson's slides (F06-T02), the part the editor and the server
 * share. The editor keeps a working copy (drafts) and sends what changed as
 * small operations; each one names the slide as the tutor last saw it
 * (`was`), so the server can refuse a change to a slide that changed since -
 * the app shortened it, the tutor's other tab saved it - instead of writing
 * over it (F06 safeguard D). Manual edits, the AI and later the Copilot all
 * use the same operations (F06 PE-01).
 *
 * Nothing here reaches the server's files or a model: the browser runs it too.
 */

/** A slide as the editor holds it: `key` is its own and never changes; `id` is the server's, once it has one. */
export type Draft = Omit<Slide, "id" | "editedAt"> & {
  id?: string;
  key: string;
  removeImage?: boolean;
  /** A copy of this slide (Duplicate): the server gives it the source's pictures and plan activity. */
  from?: string;
};

/** What the tutor may change on a slide: what an operation carries. */
export type SlideFields = {
  part: SlidePart;
  title: string;
  text?: string;
  say?: string;
  emoji?: string;
  notes?: string;
  harder?: Slide["harder"] | null;
  image?: string;
  removeImage?: boolean;
  layout?: Slide["layout"];
  points?: string[];
  terms?: Slide["terms"];
  passage?: string;
  lines?: Slide["lines"];
  table?: Slide["table"] | null;
  answers?: string[];
  check?: { exercise: unknown } | null;
  variant?: string;
  icon?: string;
};

export type SlideOp =
  | { op: "set"; id: string; was: string; slide: SlideFields }
  | {
      op: "add";
      key: string;
      after: string | null;
      id?: string;
      from?: string;
      restore?: { id: string; version: number; mode: "practice" | "check"; objectiveIds?: string[]; exercise: unknown };
      slide: SlideFields;
    }
  | { op: "delete"; id: string; was?: string }
  | { op: "order"; refs: string[] };

/** The server's answer to a batch of operations. */
export type SlidesSaved = {
  slides: Slide[];
  updatedAt: string;
  /** The id each new slide got, by the editor's key. */
  keys: Record<string, string>;
  /** Changes not made, because the slide changed since or is gone. */
  refused: { id: string; reason: "changed" | "gone" }[];
};

/** JSON with keys in order and undefined left out: the same slide reads the same in the browser and on the server. */
export function canon(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : canon(x))).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
    .join(",")}}`;
}

/** A slide's fingerprint, as stored. */
export function slideHash(s: Slide): string {
  return hash(canon(s)).toString(36);
}

export function draftOf(s: Slide, key = s.id): Draft {
  const { editedAt: _edited, ...rest } = s;
  void _edited;
  return { ...rest, key };
}

/** The part of a draft an operation carries. A quiz goes back as its exercise only: its id and version are the server's. */
export function fieldsOf(d: Draft): SlideFields {
  return {
    part: d.part,
    title: d.title ?? "",
    text: d.text,
    say: d.say,
    emoji: d.emoji,
    notes: d.notes,
    harder: d.harder,
    image: d.image,
    removeImage: d.removeImage,
    layout: d.layout,
    points: d.points,
    terms: d.terms,
    passage: d.passage,
    lines: d.lines,
    table: d.table,
    answers: d.answers,
    check: d.check ? { exercise: d.check.exercise } : undefined,
    variant: d.variant,
    icon: d.icon,
  };
}

const fingerprint = (d: Draft) => canon(fieldsOf(d));

/**
 * The working copy and what the server has: everything the editor needs to
 * send the next batch, undo a step, and take in changes made elsewhere.
 */
export type EditState = {
  drafts: Draft[];
  /** The slides as the server last said they are. */
  server: Slide[];
  /** When the server's slides were last changed (the card's updatedAt): older news is ignored. */
  stamp: string;
  /** Each draft as last saved, by key: a draft that differs has changes to send. */
  sent: Record<string, string>;
  /** Ids the server gave new slides, by key. */
  ids: Record<string, string>;
  /** Earlier working copies, newest last, and the ones undone. */
  past: Draft[][];
  future: Draft[][];
  /** The slide shown, by key. */
  selected: string;
  /** Goes up whenever drafts are replaced from outside the fields (undo, a change made elsewhere): the fields read them afresh. */
  epoch: number;
  /** When the last step went on the undo list, and on which slide: typing in one slide is one step. */
  lastStep: { key: string; at: number } | null;
};

export const UNDO_MAX = 50;
/** Typing in one slide within this long is one step to undo. */
export const STEP_MS = 1500;

export function startEditing(slides: Slide[], stamp: string): EditState {
  const drafts = slides.map((s) => draftOf(s));
  return {
    drafts,
    server: slides,
    stamp,
    sent: Object.fromEntries(drafts.map((d) => [d.key, fingerprint(d)])),
    ids: {},
    past: [],
    future: [],
    selected: drafts[0]?.key ?? "",
    epoch: 0,
    lastStep: null,
  };
}

export const idOf = (st: Pick<EditState, "ids">, d: Draft): string | undefined => d.id ?? st.ids[d.key];

/** Whether a slide has changes the server does not have yet. */
export function unsaved(st: EditState, d: Draft): boolean {
  const id = idOf(st, d);
  return !id || !st.server.some((s) => s.id === id) || st.sent[d.key] !== fingerprint(d);
}

/** The operations that make the server's slides into the working copy. */
export function opsFor(st: EditState): SlideOp[] {
  const byId = new Map(st.server.map((s) => [s.id, s]));
  const ops: SlideOp[] = [];
  const kept = new Set<string>();
  let prev: string | null = null;
  for (const d of st.drafts) {
    const id = idOf(st, d);
    const s = id ? byId.get(id) : undefined;
    if (s && id && !kept.has(id)) {
      kept.add(id);
      if (st.sent[d.key] !== fingerprint(d)) ops.push({ op: "set", id, was: slideHash(s), slide: fieldsOf(d) });
      prev = id;
    } else {
      // New, a copy, or one put back by Undo after it was deleted: it keeps its old id if that is free.
      const back = Boolean(id && !byId.has(id));
      ops.push({
        op: "add",
        key: d.key,
        after: prev,
        ...(back && { id }),
        ...(d.from && { from: d.from }),
        ...(back &&
          d.check && {
            restore: { id: d.check.id, version: d.check.version, mode: d.check.mode, ...(d.check.objectiveIds && { objectiveIds: d.check.objectiveIds }), exercise: d.check.exercise },
          }),
        slide: fieldsOf(d),
      });
      prev = d.key;
    }
  }
  // Deletes first: a slide that replaces one taken out (an accepted AI proposal) can then keep its quiz.
  ops.unshift(...st.server.filter((s) => !kept.has(s.id)).map((s): SlideOp => ({ op: "delete", id: s.id, was: slideHash(s) })));
  const want = st.drafts.map((d) => idOf(st, d)).filter((id): id is string => Boolean(id && kept.has(id)));
  const have = st.server.map((s) => s.id).filter((id) => kept.has(id));
  if (want.join("|") !== have.join("|")) {
    ops.push({ op: "order", refs: st.drafts.map((d) => (kept.has(idOf(st, d) ?? "") ? idOf(st, d)! : d.key)) });
  }
  return ops;
}

/**
 * Take in the server's slides after a change made elsewhere: the app wrote a
 * slide shorter, a rewrite landed, the lesson was rebuilt. A slide the tutor
 * has unsaved changes to is left as they have it (the next save says whether
 * it still can be); `own` are the slides this editor just saved, kept as typed
 * so the cursor does not jump when the server tidies a space away.
 */
export function takeServer(st: EditState, slides: Slide[], stamp: string, own: Set<string> = new Set()): EditState {
  if (stamp < st.stamp) return st;
  const before = new Map(st.server.map((s) => [s.id, slideHash(s)]));
  const next = new Map(slides.map((s) => [s.id, s]));
  const sent = { ...st.sent };
  let replaced = false;
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  for (const d of st.drafts) {
    const id = idOf(st, d);
    const s = id ? next.get(id) : undefined;
    if (id) seen.add(id);
    const clean = !unsaved(st, d);
    if (s) {
      if (!own.has(s.id) && clean && before.get(s.id) !== slideHash(s)) {
        const fresh = draftOf(s, d.key);
        drafts.push(fresh);
        sent[d.key] = fingerprint(fresh);
        replaced = true;
      } else drafts.push(d);
    } else if (id && before.has(id) && clean) {
      // Taken away elsewhere, and nothing of the tutor's in it: gone here too.
      delete sent[d.key];
      replaced = true;
    } else drafts.push(d);
  }
  // Slides the server has that this editor never saw: in their place.
  slides.forEach((s, at) => {
    if (seen.has(s.id) || before.has(s.id)) return;
    const fresh = draftOf(s);
    drafts.splice(Math.min(at, drafts.length), 0, fresh);
    sent[fresh.key] = fingerprint(fresh);
    replaced = true;
  });
  const selected = drafts.some((d) => d.key === st.selected) ? st.selected : (drafts[0]?.key ?? "");
  return { ...st, drafts, server: slides, stamp, sent, selected, epoch: replaced ? st.epoch + 1 : st.epoch };
}

/** The server's answer to a batch: new ids, the slides as saved, and changes it refused put back to the server's. */
export function takeSaved(st: EditState, sentDrafts: Draft[], done: SlidesSaved): EditState {
  const ids = { ...st.ids, ...done.keys };
  const refused = new Set(done.refused.map((r) => r.id));
  const sent = { ...st.sent };
  const own = new Set<string>();
  for (const d of sentDrafts) {
    const id = d.id ?? ids[d.key];
    if (id && refused.has(id)) continue;
    sent[d.key] = fingerprint(d);
    if (id) own.add(id);
  }
  const next = takeServer({ ...st, ids, sent }, done.slides, done.updatedAt, own);
  if (!refused.size) return next;
  // Refused: the slide changed on the server since the tutor last saw it, and the server's stands.
  const byId = new Map(done.slides.map((s) => [s.id, s]));
  const sent2 = { ...next.sent };
  const drafts = next.drafts.map((d) => {
    const id = idOf(next, d);
    const s = id && refused.has(id) ? byId.get(id) : undefined;
    if (!s) return d;
    const fresh = draftOf(s, d.key);
    sent2[d.key] = fingerprint(fresh);
    return fresh;
  });
  return { ...next, drafts, sent: sent2, epoch: next.epoch + 1 };
}

/** A change to the working copy, put on the undo list (typing in one slide is one step). */
export function change(st: EditState, drafts: Draft[], opts: { key?: string; now?: number } = {}): EditState {
  const now = opts.now ?? Date.now();
  const sameStep = opts.key && st.lastStep && st.lastStep.key === opts.key && now - st.lastStep.at < STEP_MS;
  const past = sameStep ? st.past : [...st.past, st.drafts].slice(-UNDO_MAX);
  return { ...st, drafts, past, future: [], lastStep: opts.key ? { key: opts.key, at: now } : null };
}

export function undo(st: EditState): EditState {
  const prev = st.past.at(-1);
  if (!prev) return st;
  const selected = prev.some((d) => d.key === st.selected) ? st.selected : (prev[0]?.key ?? "");
  return { ...st, drafts: prev, past: st.past.slice(0, -1), future: [...st.future, st.drafts], selected, epoch: st.epoch + 1, lastStep: null };
}

export function redo(st: EditState): EditState {
  const next = st.future.at(-1);
  if (!next) return st;
  const selected = next.some((d) => d.key === st.selected) ? st.selected : (next[0]?.key ?? "");
  return { ...st, drafts: next, future: st.future.slice(0, -1), past: [...st.past, st.drafts], selected, epoch: st.epoch + 1, lastStep: null };
}

/**
 * An AI proposal accepted (F06-T03): the lesson as the AI would have it,
 * taken into the working copy as one step to undo, and saved like the
 * tutor's own changes. Slides it does not touch stay as the tutor has them,
 * in their place. Refused when a slide it changes or takes out is not as it
 * was when the AI was asked (`base`): the tutor typed in it since, or the app
 * changed it - the proposal was written from an older slide and would undo
 * that work.
 */
export function acceptLesson(st: EditState, p: { base: Record<string, string>; slides: Slide[]; added: string[] }): EditState | { error: string } {
  const byId = new Map<string, Draft>();
  for (const d of st.drafts) {
    const id = idOf(st, d);
    if (id) byId.set(id, d);
  }
  for (const [id, was] of Object.entries(p.base)) {
    const stored = st.server.find((s) => s.id === id);
    const d = byId.get(id);
    if (!stored || !d) return { error: "A slide this change is for is no longer in the lesson. Ask again." };
    if (unsaved(st, d)) return { error: "You changed a slide here while the AI was writing. Ask again to get a version with your changes." };
    if (slideHash(stored) !== was) return { error: "A slide here changed while the AI was writing (for example, the app made it shorter). Ask again." };
  }
  const added = new Set(p.added);
  const out: Draft[] = [];
  const used = new Set<string>();
  let first: string | undefined;
  for (const s of p.slides) {
    const d = byId.get(s.id);
    if (d && !used.has(d.key)) {
      const fresh = s.id in p.base;
      out.push(fresh ? draftOf(s, d.key) : d);
      used.add(d.key);
      if (fresh) first ??= d.key;
    } else if (added.has(s.id) && !byId.has(s.id)) {
      // The AI's new slide: it keeps the id the server holds it under, so it comes back whole.
      const n = draftOf(s, `ai-${s.id}`);
      out.push(n);
      first ??= n.key;
    }
  }
  // The tutor's slides the proposal did not know about (made since): after the slide they followed.
  st.drafts.forEach((d, i) => {
    const id = idOf(st, d);
    if (used.has(d.key) || (id && id in p.base)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((x) => x.key === st.drafts[j].key);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, d);
  });
  if (!out.length) return { error: "That would leave the lesson with no slides." };
  return { ...change(st, out), selected: first ?? st.selected, epoch: st.epoch + 1 };
}

/** Move the slide with `key` to position `to`. */
export function moved(drafts: Draft[], key: string, to: number): Draft[] {
  const from = drafts.findIndex((d) => d.key === key);
  if (from < 0) return drafts;
  const j = Math.max(0, Math.min(drafts.length - 1, to));
  if (j === from) return drafts;
  const next = [...drafts];
  const [d] = next.splice(from, 1);
  next.splice(j, 0, d);
  return next;
}

/** A copy of a slide, right after it: its own key, no id yet, its quiz a new one. */
export function duplicate(st: EditState, key: string, newKey: string): Draft[] {
  const at = st.drafts.findIndex((d) => d.key === key);
  if (at < 0) return st.drafts;
  const src = st.drafts[at];
  const from = idOf(st, src);
  const copy: Draft = { ...structuredClone(src), key: newKey, id: undefined, ...(from && { from }) };
  const next = [...st.drafts];
  next.splice(at + 1, 0, copy);
  return next;
}
