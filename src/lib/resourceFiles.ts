import { inflateRawSync } from "zlib";
import type { ResourceChunk, ResourceFormat, ResourceText } from "./types";

/**
 * Reading an uploaded teaching resource (F09 TR-01, TR-03): what the file is,
 * whether it may be kept, and the text in it with page and section references.
 *
 * Everything happens here, on our own server. No file is sent anywhere to be
 * read - an upload may hold a child's work - so a scanned page or a photo
 * stays unread and is marked so, rather than guessed at.
 *
 * Pure apart from the PDF reader, which is loaded only when a PDF arrives.
 */

// ---------------------------------------------------------------------------
// What may be uploaded
// ---------------------------------------------------------------------------

/** Per kind of file. A textbook PDF is the large one; a phone photo is well under its limit. */
export const RESOURCE_LIMITS: Record<ResourceFormat, number> = {
  pdf: 25 * 1024 * 1024,
  docx: 15 * 1024 * 1024,
  text: 2 * 1024 * 1024,
  image: 10 * 1024 * 1024,
};

/** The request ceiling: the largest file plus room for the form around it. */
export const UPLOAD_CEILING = RESOURCE_LIMITS.pdf + 256 * 1024;

/** Pages read from one PDF. A longer book is read up to here and the tutor told. */
export const MAX_PDF_PAGES = 600;

/** A Word file unpacks to at most this: a zip bomb stops here instead of filling memory. */
const MAX_DOCX_XML = 40 * 1024 * 1024;

/** Text kept from one file: about 1,500 dense textbook pages. Past it, the tutor is told. */
const MAX_TEXT_CHARS = 3_000_000;

/** A chunk of text: big enough to hold an exercise, small enough to quote. */
const CHUNK_CHARS = 700;

/** Fewer letters than this on a page and it counts as unread (a scan, a picture, page numbers only). */
const MIN_PAGE_LETTERS = 15;

export const MB = (bytes: number) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

export type Sniffed =
  | { ok: true; format: ResourceFormat; mime: string; ext: "pdf" | "docx" | "txt" | "jpg" | "png" | "webp" | "gif" }
  | { ok: false; status: number; error: string };

const startsWith = (bytes: Uint8Array, sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/**
 * What a file is, from its first bytes. The name and the browser's declared
 * type only decide between the formats that have no signature (plain text),
 * and are checked against the bytes: a .pdf that is not a PDF is refused.
 */
export function sniffResource(bytes: Uint8Array, name: string): Sniffed {
  const ext = (name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? "").replace("jpeg", "jpg");
  if (bytes.length === 0) return { ok: false, status: 400, error: "That file is empty." };

  let found: Sniffed | null = null;
  if (ascii(bytes, 0, 5) === "%PDF-") found = { ok: true, format: "pdf", mime: "application/pdf", ext: "pdf" };
  else if (startsWith(bytes, [0xff, 0xd8, 0xff])) found = { ok: true, format: "image", mime: "image/jpeg", ext: "jpg" };
  else if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) found = { ok: true, format: "image", mime: "image/png", ext: "png" };
  else if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") found = { ok: true, format: "image", mime: "image/webp", ext: "webp" };
  else if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") found = { ok: true, format: "image", mime: "image/gif", ext: "gif" };
  else if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    // A zip: a Word document only if it holds one (checked again when read).
    if (ext !== "docx") {
      return { ok: false, status: 415, error: "Only Word documents (.docx) are read from zipped Office files. Save slides or spreadsheets as PDF first." };
    }
    found = { ok: true, format: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  } else if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    return { ok: false, status: 415, error: "That is an old Word (.doc) file or a password-protected one. Save it as .docx or PDF and upload that." };
  } else if (ascii(bytes, 4, 8) === "ftyp" && /^(heic|heix|mif1|heif)/.test(ascii(bytes, 8, 12))) {
    return { ok: false, status: 415, error: "iPhone photos (HEIC) cannot be stored. Share the photo as JPEG (Most Compatible) and upload that." };
  } else if (ext === "txt" || ext === "md" || ext === "") {
    if (!readableText(bytes)) return { ok: false, status: 415, error: "That file could not be read as text." };
    found = { ok: true, format: "text", mime: "text/plain", ext: "txt" };
  }

  // The name must not claim another kind: a renamed file is refused, not guessed at.
  const claims: Record<string, ResourceFormat> = { pdf: "pdf", docx: "docx", txt: "text", md: "text", jpg: "image", png: "image", webp: "image", gif: "image" };
  if (!found && claims[ext]) {
    return { ok: false, status: 415, error: `That file is called .${ext} but is not one. Check it opens on your computer and upload it again.` };
  }
  if (!found) {
    return { ok: false, status: 415, error: "That kind of file is not supported. Upload a PDF, a Word document (.docx), a plain text file or a picture (JPEG, PNG, WebP)." };
  }
  if (found.ok && ext && claims[ext] && claims[ext] !== found.format) {
    return { ok: false, status: 415, error: `That file is called .${ext} but is not one. Check it opens on your computer and upload it again.` };
  }
  if (found.ok && bytes.length > RESOURCE_LIMITS[found.format]) {
    return {
      ok: false,
      status: 413,
      error: `That file is ${MB(bytes.length)}; the limit for this kind is ${MB(RESOURCE_LIMITS[found.format])}. Upload only the units you need, or a smaller copy.`,
    };
  }
  return found;
}

/** Text: no NUL bytes, and valid UTF-8 or a UTF-16 file with its byte-order mark. */
function readableText(bytes: Uint8Array): boolean {
  return decodeText(bytes) !== null;
}

export function decodeText(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pages and blocks into chunks
// ---------------------------------------------------------------------------

/** A run of text as read: a paragraph, a heading, or a table row, on a page if the file has pages. */
type Block = { text: string; page?: number; heading?: boolean; table?: boolean };

/** Lines that open a part of a book: "Unit 3: Animals", "Lesson 4", "CHAPTER TWO". */
const HEADING = /^(unit|chapter|lesson|module|part|section|topic|theme|exercise|activity|page)\b[\s\w.:'-]{0,60}$/i;

function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 70) return false;
  if (HEADING.test(t)) return true;
  // A short line in capitals, with letters in it.
  return t.length >= 4 && t.length <= 40 && /\p{Lu}/u.test(t) && t === t.toUpperCase() && !/[.!?]$/.test(t);
}

const clean = (text: string) =>
  text
    // Control characters other than line breaks and tabs say nothing a reader needs.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/[ \t ]+/g, " ")
    .trim();

/**
 * Blocks into chunks of about CHUNK_CHARS, never across a page or a heading,
 * each with the page and the nearest heading above it. A table stays apart
 * from the prose around it.
 */
export function chunkBlocks(blocks: Block[]): ResourceChunk[] {
  const chunks: ResourceChunk[] = [];
  let section: string | undefined;
  let current: { lines: string[]; page?: number; table?: boolean; section?: string } | null = null;
  const flush = () => {
    if (current?.lines.length) {
      chunks.push({
        id: `c${chunks.length + 1}`,
        ...(current.page !== undefined && { page: current.page }),
        ...(current.section && { section: current.section }),
        ...(current.table && { table: true }),
        text: current.lines.join("\n"),
      });
    }
    current = null;
  };
  for (const block of blocks) {
    const text = clean(block.text);
    if (!text) continue;
    if (block.heading) {
      flush();
      section = text.slice(0, 80);
    }
    const size = current ? current.lines.join("\n").length : 0;
    if (
      !current ||
      current.page !== block.page ||
      Boolean(current.table) !== Boolean(block.table) ||
      size + text.length > CHUNK_CHARS
    ) {
      flush();
      current = { lines: [], page: block.page, table: block.table, section };
    }
    // One very long paragraph is cut at sentence ends rather than kept whole.
    for (const piece of splitLong(text)) {
      if (current.lines.length && current.lines.join("\n").length + piece.length > CHUNK_CHARS) {
        flush();
        current = { lines: [], page: block.page, table: block.table, section };
      }
      current.lines.push(piece);
    }
  }
  flush();
  return chunks;
}

function splitLong(text: string): string[] {
  if (text.length <= CHUNK_CHARS) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > CHUNK_CHARS) {
    const window = rest.slice(0, CHUNK_CHARS);
    const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf("\n"));
    const at = cut > CHUNK_CHARS / 3 ? cut + 1 : CHUNK_CHARS;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** One page's or one file's lines as blocks: paragraphs split at blank lines, headings on their own. */
function linesToBlocks(text: string, page?: number): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const end = () => {
    if (para.length) blocks.push({ text: para.join(" "), page });
    para = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      end();
      continue;
    }
    if (looksLikeHeading(line)) {
      end();
      blocks.push({ text: line, page, heading: true });
      continue;
    }
    para.push(line);
  }
  end();
  return blocks;
}

const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Cut the text kept from one file at MAX_TEXT_CHARS, and say so. */
function capped(chunks: ResourceChunk[], notes: string[]): ResourceChunk[] {
  let total = 0;
  const kept: ResourceChunk[] = [];
  for (const c of chunks) {
    total += c.text.length;
    if (total > MAX_TEXT_CHARS) {
      const where = c.page ? ` from page ${c.page} on` : " at the end";
      notes.push(`This file holds more text than one resource keeps; the text${where} was not read. Upload the units you need as their own file.`);
      break;
    }
    kept.push(c);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Each format
// ---------------------------------------------------------------------------

export type Extracted = Omit<ResourceText, "resourceId" | "extractedAt" | "ms"> & { pageCount: number };

/** Plain text: pages where the file has form feeds, sections from its headings. */
export function extractPlainText(text: string): Extracted {
  const notes: string[] = [];
  const pageTexts = text.includes("\f") ? text.split("\f") : null;
  const blocks = pageTexts
    ? pageTexts.flatMap((p, i) => linesToBlocks(p, i + 1))
    : linesToBlocks(text);
  const chunks = capped(chunkBlocks(blocks), notes);
  if (!chunks.length) notes.push("No text was found in this file.");
  return {
    pageCount: pageTexts?.length ?? 0,
    pages: pageTexts ? pageTexts.map((p, i) => ({ n: i + 1, read: letters(p) >= MIN_PAGE_LETTERS })) : [],
    chunks,
    notes,
  };
}

/** A picture is kept as it is. Nothing reads the words in it (that would mean sending it away). */
export function extractImage(): Extracted {
  return { pageCount: 0, pages: [], chunks: [], notes: ["No text was read from this picture: pictures are stored, not read. Type the parts you need into a text file if the lesson should use them."] };
}

// --- Word ------------------------------------------------------------------

/**
 * One file out of a zip, by name, from its central directory. Enough of the
 * format for Word documents: stored or deflated entries, no zip64, no
 * encryption - anything else is refused as unreadable rather than guessed.
 */
export function unzipEntry(zip: Uint8Array, wanted: string, maxBytes: number): Buffer | null {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end-of-directory record sits in the last 64 KB (its comment can be that long).
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return null;
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packedSize = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (name !== wanted) continue;
    if (flags & 1) return null; // encrypted
    if (size > maxBytes || packedSize === 0xffffffff) return null;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) return null;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + packedSize);
    if (method === 0) return Buffer.from(data);
    if (method !== 8) return null;
    try {
      return inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch {
      return null;
    }
  }
  return null;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code] ?? whole;
  });
}

/**
 * A Word document's text: paragraphs, headings (Word's heading and title
 * styles), tables row by row, and pages where Word left its page breaks -
 * the ones typed in, and the ones it laid out last time it saved. Those
 * pages are close to the printed ones but not certain, and are marked so.
 */
export function extractDocx(bytes: Uint8Array): Extracted | null {
  const xml = unzipEntry(bytes, "word/document.xml", MAX_DOCX_XML)?.toString("utf8");
  if (!xml || !xml.includes("<w:body")) return null;
  const body = xml.slice(xml.indexOf("<w:body"));

  const blocks: Block[] = [];
  let page = 1;
  let breaks = 0;
  let tableDepth = 0;
  let row: string[] | null = null;
  let cell: string[] | null = null;
  let para: string[] = [];
  let heading = false;
  let inPara = false;

  const TOKEN = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<(\/?)w:(p|tbl|tr|tc)(?:\s[^>]*)?(\/?)>|<w:(tab|br|cr|lastRenderedPageBreak|pStyle)\b([^>]*)\/?>/g;
  for (const m of body.matchAll(TOKEN)) {
    if (m[1] !== undefined) {
      para.push(decodeXml(m[1]));
      continue;
    }
    if (m[3]) {
      const closing = m[2] === "/";
      const selfClosing = m[4] === "/";
      const tag = m[3];
      if (tag === "p") {
        if (!closing && !selfClosing) {
          inPara = true;
          para = [];
          heading = false;
        } else if (closing && inPara) {
          inPara = false;
          const text = para.join("");
          if (cell) cell.push(text);
          else if (text.trim()) blocks.push({ text, page, heading });
        }
      } else if (tag === "tbl") {
        tableDepth += closing ? -1 : selfClosing ? 0 : 1;
      } else if (tag === "tr" && tableDepth === 1) {
        if (!closing) row = [];
        else if (row) {
          const text = row.map((c) => c.trim()).filter(Boolean).join(" | ");
          if (text) blocks.push({ text, page, table: true });
          row = null;
        }
      } else if (tag === "tc" && tableDepth === 1) {
        if (!closing) cell = [];
        else if (cell) {
          row?.push(cell.join(" "));
          cell = null;
        }
      }
      continue;
    }
    const tag = m[5];
    const attrs = m[6] ?? "";
    if (tag === "tab") para.push("\t");
    else if (tag === "cr") para.push("\n");
    else if (tag === "br") {
      if (/w:type="page"/.test(attrs)) {
        page += 1;
        breaks += 1;
      } else para.push("\n");
    } else if (tag === "lastRenderedPageBreak") {
      page += 1;
      breaks += 1;
    } else if (tag === "pStyle") {
      heading = /w:val="(Heading\d*|Title|Subtitle)"/i.test(attrs);
    }
  }

  const notes: string[] = [];
  const paged = breaks > 0;
  const chunks = capped(chunkBlocks(paged ? blocks : blocks.map((b) => ({ ...b, page: undefined }))), notes);
  if (!chunks.length) notes.push("No text was found in this document. Pictures in it are not read.");
  const pageCount = paged ? page : 0;
  const readPages = new Set(chunks.map((c) => c.page));
  return {
    pageCount,
    pages: paged ? Array.from({ length: pageCount }, (_, i) => ({ n: i + 1, read: readPages.has(i + 1) })) : [],
    ...(paged && { pagesApprox: true }),
    chunks,
    notes,
  };
}

// --- PDF -------------------------------------------------------------------

/**
 * A PDF's text layer, page by page, with pdf.js (through unpdf: pure
 * JavaScript, no native code, nothing leaves the server). A page with no
 * text layer - a scan, a photo of a page - is kept and marked "could not
 * read text from this page"; nothing is made up for it. Throws when the file
 * cannot be opened at all (damaged, or locked with a password).
 */
export async function extractPdf(bytes: Uint8Array): Promise<Extracted> {
  const { getDocumentProxy } = await import("unpdf");
  // A copy: pdf.js takes ownership of the buffer it is given.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    // No fonts loaded into anything, no system fonts looked up: text only.
    // (This pdf.js no longer compiles fonts into code at all.)
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const total = pdf.numPages;
    const reading = Math.min(total, MAX_PDF_PAGES);
    const blocks: Block[] = [];
    const pages: { n: number; read: boolean }[] = [];
    for (let n = 1; n <= reading; n++) {
      let text = "";
      try {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        text = content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
          .join("");
        page.cleanup();
      } catch {
        text = ""; // one broken page is unread, not the whole book
      }
      const read = letters(text) >= MIN_PAGE_LETTERS;
      pages.push({ n, read });
      if (read) blocks.push(...linesToBlocks(text, n));
    }
    const notes: string[] = [];
    const unread = pages.filter((p) => !p.read).map((p) => p.n);
    if (unread.length === pages.length && pages.length) {
      notes.push("Could not read text from any page: this looks like a scan or photos of pages. It is stored, but lessons cannot quote it. A PDF with selectable text works.");
    } else if (unread.length) {
      notes.push(`Could not read text from ${unread.length === 1 ? "page" : "pages"} ${pageList(unread)} (scanned or pictures only). Lessons will not quote ${unread.length === 1 ? "it" : "them"}.`);
    }
    if (total > reading) notes.push(`Only the first ${reading} of ${total} pages were read. Upload the units you need as their own file.`);
    return { pageCount: total, pages, chunks: capped(chunkBlocks(blocks), notes), notes };
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

/** "3, 5-7, 12" from [3, 5, 6, 7, 12]. */
export function pageList(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : `${sorted[i]}`);
    i = j;
  }
  return parts.join(", ");
}

/** "34-36, 40" into [34, 35, 36, 40]; null when it is not a page list. At most 200 pages. */
export function parsePages(text: string | undefined): number[] | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const out = new Set<number>();
  for (const part of t.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(?:p+\.?)?(\d{1,5})(?:[-–](\d{1,5}))?$/i);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    if (from < 1 || to < from || to - from > 200) return null;
    for (let p = from; p <= to; p++) out.add(p);
    if (out.size > 200) return null;
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Any supported file into its text record. Null when the file says it is a
 * Word document or a PDF and cannot be opened as one: the upload is refused
 * with a plain reason rather than stored unreadable.
 */
export async function extractResource(format: ResourceFormat, bytes: Uint8Array): Promise<Extracted | { error: string }> {
  if (format === "image") return extractImage();
  if (format === "text") {
    const text = decodeText(bytes);
    return text === null ? { error: "That file could not be read as text." } : extractPlainText(text);
  }
  if (format === "docx") {
    return extractDocx(bytes) ?? { error: "That Word document could not be opened. It may be damaged or password-protected. Open it in Word, save it again as .docx, or save it as PDF." };
  }
  try {
    return await extractPdf(bytes);
  } catch (e) {
    const locked = e instanceof Error && /password/i.test(e.name + e.message);
    return {
      error: locked
        ? "That PDF is locked with a password. Upload a copy without one."
        : "That PDF could not be opened. It may be damaged. Check it opens on your computer and upload it again.",
    };
  }
}
