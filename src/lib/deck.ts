import { videoSearchUrl } from "./planShared";
import { type GameStyle } from "./gameStyles";
import { LIVE_SCRIPT, type DeckLive } from "./deckLive";
import { artFor, validArt, variantsFor } from "./deckCompose";
import { artPalette, deckPalette, isDeckTheme } from "./deckTheme";
import { ICON_PATHS, isIconName } from "./icons";
import { SLIDE_LAYOUTS, type DeckArt, type DeckTheme, type PlanCard, type Sheet, type Slide, type VideoIdea } from "./types";

/**
 * A lesson's slides as one self-contained HTML document.
 *
 * The same document is what the tutor opens in the app and what they save
 * for a lesson without internet: in the app its pictures are links to the
 * server, in the pack they are written into the file itself. Nothing else
 * differs, so what was checked online is what runs offline.
 *
 * The page the tutor opens is theirs: the slide, their notes, the next slide.
 * "Child's screen" opens a second window with the slide alone - that is the
 * one shared on a video call or put on the projector. The tutor's notes are
 * never drawn into it.
 *
 * A slide is one of a closed set of components (Slide.layout, F04 PG-01):
 * the page script below has one drawing function for each, all built from
 * text set as text - never HTML from the model or the tutor. A slide
 * without a layout is drawn by exactly the code every slide had before, so
 * older lessons look as they did. Check slides are drawn by the live script
 * (deckLive.ts) when it is in the page, otherwise as the task alone.
 *
 * The look (DeckTheme, deckTheme.ts) is a class on each slide: sizes,
 * spacing, fonts and how big pictures are change; the content does not.
 *
 * A deck with a look is also composed (F04 v1.1 stage 0, deckCompose.ts):
 * each slide is drawn in one of its layout's compositions (Slide.variant),
 * and the whole lesson shares one art direction - a palette, corners, a
 * repeated decoration, a type pairing (DeckArt). Both are worked out by code
 * from the slides and the lesson; no model is asked. A deck without a look
 * has neither and is drawn by exactly the code it always was.
 */

export type DeckInput = {
  title: string;
  /** `id` (with the topic) picks the lesson's art direction; without it the topic alone does. */
  card: Pick<PlanCard, "topic" | "words" | "goal"> & { id?: string };
  slides: Slide[];
  sheets: Sheet[];
  /**
   * A lesson word (lower case) to the emoji that shows it, from the lesson's
   * match list. Drawn on word cards and on a young child's choices; absent
   * or without a word, the card is the word alone, as it always was.
   */
  wordPictures?: Record<string, string>;
  videos: VideoIdea[];
  style: Pick<GameStyle, "palette" | "name">;
  /** Picture file name to what an <img> loads: a server URL, or a data: URI. */
  imageSrc: (name: string) => string | undefined;
  /** A ready-made picture's public path to what an <img> loads. */
  artSrc?: (path: string) => string | undefined;
  offline: boolean;
  /** "2026-11-20 14:05" - shown in a saved pack, so the tutor knows which it is. */
  savedAt?: string;
  /** Who the deck is drawn for (F04 PG-03). Absent: the look decks always had. */
  theme?: DeckTheme;
  /** Opened in the app: where live answers go (deckLive.ts). Absent in a saved pack. */
  live?: DeckLive;
  /** Another art direction for the look, for a preview; one the look does not have is ignored. */
  art?: DeckArt;
  /**
   * Opened in the app: where the slides shown are reported, and after how
   * long on screen a slide counts (F10-T02, shownSlides.ts). Absent in a saved
   * pack, the editor's measured copy and a kept version's preview.
   */
  shown?: { endpoint: string; dwellMs: number };
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** JSON that cannot close the script element it sits in. */
const LINE_BREAKS = new RegExp("[\\u2028\\u2029]", "g");
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(LINE_BREAKS, " ");

/** Only strings, whatever a model or an older file put there. */
const texts = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
  return out.length ? out : undefined;
};
const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v : undefined);

/**
 * One slide as the page script reads it. The fields every slide had come
 * first and always; the component fields only when the slide has them, so an
 * older slide is the same data it always was. `notes` and `answers` are the
 * tutor's: the script puts them in the notes panel and nowhere else.
 */
function slideData(s: Slide, input: DeckInput, variant?: string) {
  const layout = s.layout && s.layout !== "focus" && (SLIDE_LAYOUTS as readonly string[]).includes(s.layout) ? s.layout : undefined;
  const terms = Array.isArray(s.terms)
    ? s.terms
        .filter((t) => t && typeof t.word === "string" && t.word.trim() !== "")
        .map((t) => ({ word: t.word, meaning: text(t.meaning) ?? "", emoji: text(t.emoji) ?? "", say: text(t.say) ?? "" }))
    : [];
  const lines = Array.isArray(s.lines)
    ? s.lines
        .filter((l) => l && typeof l.line === "string" && l.line.trim() !== "")
        .map((l) => ({ who: typeof l.who === "string" ? l.who : "", line: l.line }))
    : [];
  const head = Array.isArray(s.table?.head) ? s.table.head.map((c) => (typeof c === "string" ? c : "")) : [];
  const rows = Array.isArray(s.table?.rows)
    ? s.table.rows.filter(Array.isArray).map((r) => r.map((c) => (typeof c === "string" ? c : "")))
    : [];
  const points = texts(s.points);
  const answers = texts(s.answers);
  const passage = text(s.passage);
  const image = s.image ? input.imageSrc(s.image) ?? "" : s.art ? input.artSrc?.(s.art) ?? "" : "";
  return {
    id: s.id,
    part: s.part,
    title: s.title,
    text: s.text ?? "",
    say: s.say ?? "",
    emoji: s.emoji ?? "",
    image,
    notes: s.notes ?? "",
    harder: s.harder ?? null,
    // A Pixabay photo (F04-T04 stage 1), never a drawn one: a small, visible credit.
    ...(image && s.imageCredit?.name && { credit: s.imageCredit.name }),
    ...(layout && { layout }),
    ...(points && { points }),
    ...(terms.length && { terms }),
    ...(passage && { passage }),
    ...(lines.length && { lines }),
    ...(rows.length && { table: { head, rows } }),
    ...(s.check && typeof s.check === "object" && { check: s.check }),
    ...(answers && { answers }),
    // Composed decks only (a look): which composition, and a drawn icon the
    // bundled set has. A deck without a look never carries either.
    ...(variant && { variant }),
    ...(variant && isIconName(s.icon) && { icon: s.icon }),
  };
}

/** The live script as a script element's content: nothing in it can end the element early. */
const scriptText = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");

/** The icons a composed deck draws: each slide's own, and the Listen speaker. */
function usedIcons(slides: { icon?: string }[]): Record<string, string> {
  const out: Record<string, string> = { "volume-2": ICON_PATHS["volume-2"] };
  for (const s of slides) if (isIconName(s.icon)) out[s.icon] = ICON_PATHS[s.icon];
  return out;
}

export function renderDeck(input: DeckInput): string {
  // Text sits on the panel colour, checked to read at 4.5:1; so does the
  // tint cards and table rows sit on.
  const theme: DeckTheme | undefined = isDeckTheme(input.theme) ? input.theme : undefined;
  // A look brings its art direction, and with it its own palette in place
  // of the child's game colours: the deck is designed as one piece.
  const art = theme ? (validArt(input.art, theme) ?? artFor(input.card, theme)) : undefined;
  const ap = art && theme ? artPalette(theme, art.palette) : undefined;
  const p = ap ?? deckPalette(input.style.palette);
  const variants = art ? variantsFor(input.slides, theme) : undefined;
  const slides = input.slides.map((s, k) => slideData(s, input, variants?.[k]));
  // The drawings of the icons this deck uses, and the speaker of its Listen
  // buttons: only names from the bundled set, so only our own markup.
  const icons = art ? usedIcons(slides) : undefined;
  const data = { title: input.title, slides, ...(theme && { theme }), ...(art && { art, icons }) };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(input.title)}</title>
<style>
:root{--ground:${p.ground};--panel:${p.panel};--ink:${p.ink};--accent:${p.accent};--accent-ink:${p.accentInk};${
  ap ? `\n--muted:${ap.muted};--pop:${ap.pop};--deep:${ap.deep};--deep-ink:${ap.deepInk};` : ""
}
--font:ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold","Nunito","Segoe UI",system-ui,sans-serif;
--soft:${p.soft};--line:${p.line};--font-ed:system-ui,-apple-system,"Segoe UI","Helvetica Neue",Arial,sans-serif;
--font-serif:Georgia,"Iowan Old Style","Times New Roman",serif}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{font-family:var(--font);background:#eef1f4;color:#1c2430}
button{font:inherit;cursor:pointer}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:#fff;border-bottom:1px solid #dfe3e8}
.bar h1{font-size:17px;margin:0 auto 0 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn{border:1px solid #cfd5dc;background:#fff;border-radius:10px;padding:8px 12px;font-weight:600;font-size:14px;color:#1c2430}
.btn.on,.btn.primary{background:#1c2430;color:#fff;border-color:#1c2430}
.wrap{display:grid;gap:14px;padding:14px;grid-template-columns:minmax(0,1fr) 340px;max-width:1400px;margin:0 auto}
@media (max-width:900px){.wrap{grid-template-columns:1fr}}
.frame{aspect-ratio:16/9;width:100%;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.12);container-type:size}
.side{display:flex;flex-direction:column;gap:12px}
.panel{background:#fff;border:1px solid #dfe3e8;border-radius:14px;padding:14px}
.panel h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#6b7684;margin:0 0 6px}
.notes{white-space:pre-wrap;font-size:16px;line-height:1.5}
.next .frame{box-shadow:none;border:1px solid #dfe3e8}
/* A live check on the tutor's own slide: a taller box, so its controls fit without scrolling. */
.frame.tall{aspect-ratio:4/3}
.nav{display:flex;gap:8px;align-items:center}.nav .count{margin:0 auto;font-weight:700}
.videos a{color:#1c2430}.videos li{margin:6px 0}.hint{font-size:13px;color:#6b7684}
/* The slide itself: the same markup on the tutor's page and the child's screen. */
.slide{position:relative;width:100%;height:100%;background:var(--panel);color:var(--ink);box-shadow:inset 0 0 0 1.6cqh var(--ground);display:flex;flex-direction:column;
align-items:center;justify-content:center;text-align:center;gap:2.5cqh;padding:5cqh 6cqw;font-family:var(--font)}
.slide .part{position:absolute;top:4cqh;left:4cqw;font-size:2.6cqh;font-weight:700;opacity:.55;text-transform:uppercase;letter-spacing:.08em}
/* A Pixabay photo's credit (F04-T04 stage 1): small, in the corner, never on a drawn picture. */
.slide .credit{position:absolute;bottom:1.4cqh;right:1.6cqw;font-size:1.8cqh;opacity:.5;pointer-events:none}
.slide .t{font-size:11cqh;font-weight:800;line-height:1.05;margin:0;overflow-wrap:anywhere}
.slide .x{font-size:6cqh;line-height:1.25;margin:0;max-width:90%;overflow-wrap:anywhere}
.slide .pic{max-height:45cqh;max-width:70cqw;border-radius:2cqh;background:#fff;object-fit:contain}
.slide .emo{font-size:22cqh;line-height:1}
.slide .say{border:0;border-radius:99px;background:var(--accent);color:var(--accent-ink);font-size:4.6cqh;font-weight:800;padding:1.6cqh 4cqh}
.slide.online .t{font-size:14cqh}.slide.online .x{font-size:7.5cqh}.slide.online .emo{font-size:26cqh}.slide.online .pic{max-height:40cqh}
.slide .harder{display:flex;flex-direction:column;align-items:center;gap:1.4cqh;background:color-mix(in srgb,var(--accent) 10%,var(--panel));border:.5cqh solid var(--accent);border-radius:3cqh;padding:2cqh 4cqw;max-width:92%}
.slide .harder .tag{font-size:2.6cqh;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--accent)}
.slide .harder .t2{font-size:7cqh;font-weight:800;margin:0;line-height:1.1;overflow-wrap:anywhere}
.slide .harder .x{font-size:4.6cqh}.slide .harder .say{font-size:3.6cqh;padding:1.2cqh 3cqh}
.slide.up{gap:1.6cqh}.slide.up .t,.slide.online.up .t{font-size:8cqh}.slide.up .x,.slide.online.up .x{font-size:4.6cqh}
.slide.up .emo,.slide.online.up .emo{font-size:11cqh}.slide.up .pic{max-height:22cqh}.btn[hidden]{display:none}
.screen{position:fixed;inset:0;container-type:size;background:var(--panel)}
.here{position:fixed;inset:0;z-index:9;container-type:size}.here[hidden]{display:none}
a.btn{text-decoration:none;display:inline-block}
/* Out of full screen without a keyboard: a quiet corner button, brighter on hover. */
.exit{position:fixed;top:12px;right:12px;z-index:10;width:44px;height:44px;border-radius:99px;border:0;background:rgba(0,0,0,.35);
color:#fff;font-size:22px;line-height:44px;text-align:center;opacity:.55}.exit:hover,.exit:focus-visible{opacity:1}.exit[hidden]{display:none}
.notes .ans{margin-top:10px;padding-top:8px;border-top:1px solid #dfe3e8;white-space:normal}.notes .ans ol{margin:4px 0 0;padding-left:20px}
.notes .qnote{margin-top:10px;padding:8px 10px;border-radius:8px;background:#fff4d6;color:#5c4400;font-size:14px;line-height:1.4;white-space:normal}
/* Slide components (F04). Every size is in units of the slide's own box, so
   the tutor's small preview and a projector show the same slide; --fit is
   turned down by the script when a long text would not fit, before anything
   is cut off. --m is the online boost: a shared screen on a call is small. */
.slide{--fit:1;--m:1;--hd:7cqh;--bd:4.4cqh;--sm:3.4cqh;--rad:2cqh;--emo:1;--hal:center}
.slide.online{--m:1.12}
.slide.lay{justify-content:flex-start;align-items:stretch;text-align:left;gap:calc(2.2cqh*var(--fit));padding:9cqh 6cqw 5cqh;overflow:hidden}
.slide.lay.scroll{overflow:auto}
.lay .hd{font-size:calc(var(--hd)*var(--fit)*var(--m));font-weight:800;line-height:1.08;margin:0;overflow-wrap:anywhere;text-align:var(--hal)}
.lay .lede{font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;margin:0;overflow-wrap:anywhere;text-align:var(--hal)}
.lay>:nth-child(2){margin-top:auto}.lay>:last-child{margin-bottom:auto}
.lay .body{flex:0 1 auto;display:flex;gap:3cqw;align-items:center;justify-content:center;min-width:0}
.lay .body.cols{align-items:flex-start}
.lay .main{flex:0 1 auto;min-width:0;display:flex;flex-direction:column;gap:calc(1.6cqh*var(--fit))}
.lay img.vis{flex:none;max-height:calc(46cqh*var(--fit));max-width:34cqw;border-radius:var(--rad);object-fit:contain;background:#fff}
.lay div.vis{flex:none;font-size:calc(20cqh*var(--emo)*var(--fit));line-height:1}
.lay ul,.lay ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:calc(1.6cqh*var(--fit));min-width:0}
.lay li{font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere;min-width:0}
.lay .dense li{font-size:calc(var(--bd)*.84*var(--fit)*var(--m))}
.lay li.more,.lay .more{font-size:calc(var(--sm)*var(--fit));font-weight:700;background:none;padding:0}
.lay li.more::before{content:none}
.lay .say{align-self:center;flex:none;font-size:calc(4.2cqh*var(--fit))}
.lay .say.mini{font-size:calc(2.8cqh*var(--fit));padding:.6cqh 1.4cqh;align-self:auto}
.lay .term .say.mini{align-self:center}
.pts li{position:relative;padding-left:1.1em}
.pts li::before{content:"";position:absolute;left:.2em;top:.5em;width:.42em;height:.42em;border-radius:50%;background:var(--accent)}
.recap li,.prompts li{display:flex;align-items:flex-start;gap:.6em;background:var(--soft);border-radius:var(--rad);padding:calc(1.2cqh*var(--fit)) 1.6cqw}
.recap li::before,.prompts li::before{flex:none;display:grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-size:.72em;font-weight:800;margin-top:.1em}
.recap li::before{content:"\\2713"}
.prompts{counter-reset:p}.prompts li::before{counter-increment:p;content:counter(p)}
.terms{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:calc(2cqh*var(--fit));width:100%;--tk:1}
.terms.dense{--tk:.78}.terms.denser{--tk:.62}
.term{background:var(--soft);border-radius:var(--rad);padding:calc(2cqh*var(--fit)*var(--tk)) 1.4cqw;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:calc(.8cqh*var(--fit));min-width:0}
.term .te{font-size:calc(12cqh*var(--emo)*var(--fit)*var(--tk));line-height:1}
.term .tw{font-size:calc(5.6cqh*var(--fit)*var(--m)*var(--tk));font-weight:800;line-height:1.1;overflow-wrap:anywhere;max-width:100%}
.term .tm{font-size:calc(var(--sm)*var(--fit)*var(--m)*var(--tk));line-height:1.25;overflow-wrap:anywhere;max-width:100%}
.lay .pass{flex:1.7 1 0;min-width:0;background:var(--soft);border-radius:var(--rad);padding:calc(2.4cqh*var(--fit)) 2.4cqw;font-size:calc(var(--bd)*var(--fit)*var(--m)*var(--pk,1));
line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;margin:0}
.pass.long{--pk:.84}.pass.longer{--pk:.7}
.lay .qs,.lay .chk{flex:1 1 0}
.chat{display:flex;flex-direction:column;gap:calc(1.4cqh*var(--fit));width:100%}
.ln{display:flex;align-items:center;gap:1.2cqw;max-width:82%;min-width:0}
.ln.b{align-self:flex-end;flex-direction:row-reverse}
.ln .who{flex:none;max-width:16cqw;font-weight:800;font-size:calc(var(--sm)*var(--fit)*var(--m));overflow-wrap:anywhere}
.ln .bub{min-width:0;background:var(--soft);border-radius:var(--rad);padding:calc(1.2cqh*var(--fit)) 1.6cqw;font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere;text-align:left}
.ln.b .bub{background:var(--panel);box-shadow:inset 0 0 0 .4cqh var(--accent)}
.chat.dense .bub{font-size:calc(var(--bd)*.84*var(--fit)*var(--m))}
.cmp{border-collapse:collapse;width:100%;table-layout:fixed}
.cmp th,.cmp td{padding:calc(1.2cqh*var(--fit)) 1.2cqw;font-size:calc(var(--bd)*.9*var(--fit)*var(--m));line-height:1.25;text-align:left;vertical-align:top;overflow-wrap:anywhere;border-bottom:.3cqh solid var(--line)}
.cmp th{background:var(--accent);color:var(--accent-ink);font-weight:800}
.cmp tbody tr:nth-child(even) td{background:var(--soft)}
.cmp.dense th,.cmp.dense td{font-size:calc(var(--bd)*.74*var(--fit)*var(--m));padding:calc(.8cqh*var(--fit)) 1cqw}
.chk .how{font-weight:700;text-align:var(--hal)}
.rounds li{background:var(--soft);border-radius:var(--rad);padding:calc(1.2cqh*var(--fit)) 1.6cqw}
.opts{display:flex;flex-wrap:wrap;gap:1cqh 1.2cqw;margin-top:calc(1cqh*var(--fit))}
.opts span{border:.35cqh solid var(--accent);background:var(--panel);border-radius:99px;padding:.4cqh 1.6cqw;font-size:.86em;overflow-wrap:anywhere}
${art ? ART_CSS : ""}
.sheets{display:none}
@media print{
  @page{size:A4;margin:14mm}
  body{background:#fff}.app,.here{display:none!important}
  .sheets{display:block}.sheet{page-break-after:always;break-after:page;font-family:var(--font);color:#000}
  .sheet:last-child{page-break-after:auto;break-after:auto}
}
.sheet h3{font-size:24pt;margin:0 0 4mm}.sheet .who{font-size:12pt;margin-bottom:8mm}
/* The sheets follow the look lightly: the font and the heading. Black on white still. */
.sheets.th-young .sheet h3{font-size:30pt}
.sheets.th-teen .sheet,.sheets.th-adult .sheet{font-family:var(--font-ed)}
.sheets.th-teen .sheet h3,.sheets.th-adult .sheet h3{border-bottom:1.5pt solid #000;padding-bottom:2mm}
.sheets.th-adult .sheet h3{font-size:20pt;font-weight:700}
.sheets.th-adult .read{font-family:var(--font-serif);font-size:15pt;border-width:1pt}.sheets.th-teen .read{font-size:17pt}
.sheets.th-adult .line,.sheets.th-adult .q,.sheets.th-adult .ord{font-size:14pt}
.cards{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
.wcard{border:2px dashed #555;border-radius:4mm;height:58mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3mm}
.wcard b{font-size:26pt}.wcard span{font-size:34pt}.wcard img{max-height:32mm;max-width:70mm}
.sheets.th-young .wcard span{font-size:52pt}.sheets.th-young .wcard b{font-size:30pt}
.sheets.th-young .pick{font-size:22pt}.sheets.th-young .pick span{border:1.5pt solid #000;border-radius:99px;padding:1.5mm 5mm}
.pick i{font-style:normal;margin-right:2mm}
.line{font-size:18pt;margin:0 0 9mm;line-height:1.6}
.colour{display:flex;flex-direction:column;align-items:center;gap:8mm}
.colour img{max-width:100%;max-height:200mm}
.outline{font-size:72pt;font-weight:900;color:#fff;-webkit-text-stroke:2px #000;text-align:center}
.answers{font-size:11pt;color:#555;margin-top:10mm;border-top:1px solid #aaa;padding-top:4mm}
.hint-line{font-size:14pt;margin:0 0 8mm}
.match{display:grid;grid-template-columns:1fr 30mm 1fr;row-gap:9mm;align-items:center}
.match .w{font-size:24pt;font-weight:700;display:flex;justify-content:space-between;align-items:center}
.match .e{font-size:40pt;display:flex;gap:6mm;align-items:center}
.match .dot{display:inline-block;width:5mm;height:5mm;border-radius:50%;background:#000}
.grid{border-collapse:collapse;margin:0 auto 8mm}
.grid td{width:13mm;height:13mm;border:1px solid #888;text-align:center;font-size:20pt;font-weight:700;font-family:ui-monospace,Menlo,Consolas,monospace}
.find{display:flex;flex-wrap:wrap;gap:4mm 10mm;font-size:18pt;font-weight:700}
.find span::before{content:"";display:inline-block;width:5mm;height:5mm;border:2px solid #000;margin-right:3mm;vertical-align:middle}
.read{font-size:20pt;line-height:1.6;border:2px solid #000;border-radius:4mm;padding:6mm;margin-bottom:10mm}
.q{font-size:17pt;margin:0 0 4mm}.q+.write{border-bottom:2px solid #888;height:10mm;margin-bottom:8mm}
.pick{display:flex;flex-wrap:wrap;gap:4mm 12mm;font-size:17pt;margin:0 0 9mm 8mm}.pick span{padding:1mm 3mm}
.ord{display:flex;align-items:center;gap:6mm;font-size:20pt;line-height:1.4;margin:0 0 9mm}
.ord .box{flex:none;width:14mm;height:14mm;border:2px solid #000;border-radius:2mm}
</style>
</head>
<body>
<div class="app">
  <div class="bar">
    <h1>${esc(input.title)}${input.offline && input.savedAt ? ` <span class="hint">· saved ${esc(input.savedAt)}</span>` : ""}</h1>
    <button class="btn" data-mode="online">Online</button>
    <button class="btn" data-mode="room">In the room</button>
    <button class="btn primary" id="open" title="The slide alone in a second window: share it on the call or put it on the projector. Your notes stay here.">Child's screen</button>
    <button class="btn" id="full" title="One screen only: the slide fills this screen, without your notes. Esc or ✕ brings them back.">Full screen here</button>
    ${input.sheets.length ? `<button class="btn" id="print">Print sheets</button>` : ""}
    ${input.offline ? "" : `<a class="btn" href="?pack=1" download>Save for offline</a>`}
  </div>
  <div class="wrap">
    <div>
      <div class="frame" id="cur"></div>
      <div class="nav" style="margin-top:10px">
        <button class="btn" id="prev">&larr; Back</button>
        <button class="btn" id="up" hidden>Harder &#9650;</button>
        <span class="count" id="count"></span>
        <button class="btn primary" id="next">Next &rarr;</button>
      </div>
      <p class="hint"><b>Child's screen</b> - a second window, for a video call or a projector. <b>Full screen here</b> - one screen only, the slide without your notes; Esc or &#10005; brings them back.</p>
      <p class="hint">Arrow keys or space move the slides, in either window. Notes and the next slide are on this page only.<span id="uphint" hidden> This slide has a harder step for the stronger children: "Harder" or the H key shows it on the child's screen.</span></p>
    </div>
    <div class="side">
      <div class="panel"><h2>Your notes</h2><div class="notes" id="notes"></div></div>
      <div class="panel next"><h2>Next</h2><div class="frame" id="nextf"></div></div>
      <div class="panel"><h2>Words</h2><div>${esc(input.card.words.join(" · ") || "-")}</div>
        ${input.card.goal ? `<p class="hint" style="margin:6px 0 0">${esc(input.card.goal)}</p>` : ""}</div>
      ${
        input.videos.length
          ? `<div class="panel videos"><h2>Videos to look up</h2><ul style="padding-left:18px;margin:0">${input.videos
              .map(
                (v) =>
                  `<li><a href="${esc(videoSearchUrl(v))}" target="_blank" rel="noopener noreferrer">${esc(v.platform)}: ${esc(v.query)}</a><br><span class="hint">${esc(v.what)}</span></li>`,
              )
              .join("")}</ul><p class="hint">Search ideas, not checked videos: watch one before you show it. They need the internet${
              input.offline ? " and are not in this file" : ""
            }.</p></div>`
          : ""
      }
    </div>
  </div>
</div>
<div class="here" id="here" hidden></div>
<button class="exit" id="exit" type="button" aria-label="Leave full screen" title="Leave full screen (Esc)" hidden>&#10005;</button>
<div class="sheets${theme ? ` th-${theme}` : ""}${art ? ` art ty-${art.type}` : ""}">${input.sheets.map((s) => renderSheet(s, input)).join("")}</div>
<script type="application/json" id="deck">${safeJson(data)}</script>
${input.live ? `<script>window.ALOUDLI_LIVE=${safeJson(input.live)};</script>\n` : ""}${input.shown ? `<script>window.ALOUDLI_SHOWN=${safeJson(input.shown)};</script>\n` : ""}${LIVE_SCRIPT ? `<script data-live>${scriptText(LIVE_SCRIPT)}</script>\n` : ""}<script>
(function(){
  var D=JSON.parse(document.getElementById("deck").textContent);
  var S=D.slides, i=0, mode="room", child=null, up=false, TH=D.theme?" th-"+D.theme:"";
  try{var m=localStorage.getItem("aloudli-deck-mode");if(m==="online"||m==="room")mode=m}catch(e){}
  function h(tag,cls,text){var el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el}
  var PART={warmup:"Warm-up",words:"New words",activity:"Game",speaking:"Speaking",wrapup:"Today"};
  function speak(text){try{var u=new SpeechSynthesisUtterance(text);u.lang="en-US";u.rate=.85;speechSynthesis.cancel();speechSynthesis.speak(u)}catch(e){}}
  // --- Components (F04). Everything below sets text as text: nothing a model
  // or a tutor wrote is ever read as HTML.
  function e(doc,tag,cls,text){var el=doc.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el}
  function size(a){return a&&a.length?a.length:0}
  // A layout needs its content; without it the slide is drawn as it always was.
  var HAS={concept:function(s){return size(s.points)||s.text},vocab:function(s){return size(s.terms)},reading:function(s){return s.passage},
    dialogue:function(s){return size(s.lines)},compare:function(s){return s.table&&size(s.table.rows)},discussion:function(s){return size(s.points)||s.text},
    check:function(s){return s.check&&s.check.exercise},recap:function(s){return size(s.points)||s.text}};
  function kind(s){var L=s&&s.layout;return L&&HAS[L]&&HAS[L](s)?L:"focus"}
  function live(){var L=window.AloudliLive;return L&&typeof L.draw==="function"?L:null}
  function liveLeave(){var L=window.AloudliLive;if(L&&typeof L.leave==="function"){try{L.leave()}catch(x){}}}
  function sayBtn(doc,text,mini){var b=doc.createElement("button");b.className=mini?"say mini":"say";b.textContent=mini?"\\u{1F50A}":"\\u{1F50A} Listen";
    if(mini)b.setAttribute("aria-label","Listen: "+text);b.onclick=function(ev){ev.stopPropagation();speak(text)};return b}
  function visual(doc,s){
    if(s.image){var img=doc.createElement("img");img.className="vis";img.alt="";img.src=s.image;
      img.onload=function(){fit(img.closest&&img.closest(".slide"))};
      img.onerror=function(){if(s.emoji)img.replaceWith(e(doc,"div","vis",s.emoji));else img.remove()};return img}
    return s.emoji?e(doc,"div","vis",s.emoji):null;
  }
  // A Pixabay photo's small, visible credit (F04-T04 stage 1): one per slide,
  // in the slide's own corner - never on a drawn picture, which has none.
  function credit(doc,s){return s.credit?e(doc,"div","credit","Photo: "+s.credit):null}
  // Long lists are cut with "+ N more" rather than squeezed past reading size.
  function list(doc,tag,cls,items,max,dense,ref){var l=e(doc,tag,cls+(items.length>dense?" dense":""));
    items.slice(0,max).forEach(function(t,k){var li=e(doc,"li",null,t);li.setAttribute("data-el",ref+"."+k);l.appendChild(li)});
    if(items.length>max)l.appendChild(e(doc,"li","more","+ "+(items.length-max)+" more"));return l}
  function withVisual(doc,s,main){var b=e(doc,"div","body"),v=visual(doc,s);b.appendChild(main);if(v)b.appendChild(v);return b}
  // A stable order that is never the right one: an answer is not shown by its order.
  function hashOf(t){var x=2166136261;for(var k=0;k<t.length;k++)x=Math.imul(x^t.charCodeAt(k),16777619)>>>0;return x}
  function mixed(a){var b=a.map(function(t,k){return{t:t,k:k}}).sort(function(p,q){return hashOf(String(p.t))-hashOf(String(q.t))||p.k-q.k});
    if(b.length>1&&b.every(function(x,k){return x.k===k}))b.push(b.shift());return b.map(function(x){return x.t})}
  var HOW={choose:"Pick the word that fits.",words:"Which word is it?",questions:"Answer the questions.",build:"Put the words in order.",
    catch:"Which words fit the rule?",order:"Put these in the order they happened."};
  var DRAW={
    concept:function(doc,s){var m=e(doc,"div","main");if(size(s.points))m.appendChild(list(doc,"ul","pts",s.points,8,4,"points"));return withVisual(doc,s,m)},
    discussion:function(doc,s){var m=e(doc,"div","main");if(size(s.points))m.appendChild(list(doc,"ol","prompts",s.points,6,3,"points"));return withVisual(doc,s,m)},
    recap:function(doc,s){var m=e(doc,"div","main");if(size(s.points))m.appendChild(list(doc,"ul","recap",s.points,7,4,"points"));return withVisual(doc,s,m)},
    vocab:function(doc,s){var t=s.terms,max=12,c=t.length<=4?t.length:t.length<=6?3:4;
      var g=e(doc,"div","terms"+(t.length>8?" denser":t.length>4?" dense":""));g.style.setProperty("--cols",String(Math.min(c,t.length)));
      t.slice(0,max).forEach(function(x,k){var c2=e(doc,"div","term");c2.setAttribute("data-el","terms."+k);
        if(x.emoji)c2.appendChild(e(doc,"div","te",x.emoji));c2.appendChild(e(doc,"div","tw",x.word));
        if(x.meaning)c2.appendChild(e(doc,"div","tm",x.meaning));c2.appendChild(sayBtn(doc,x.say||x.word,true));g.appendChild(c2)});
      var b=e(doc,"div","body");b.appendChild(g);if(t.length>max)b.appendChild(e(doc,"p","more","+ "+(t.length-max)+" more"));
      if(t.length>max)b.style.flexDirection="column";return b},
    reading:function(doc,s){var b=e(doc,"div","body cols"),len=s.passage.length;
      b.appendChild(e(doc,"p","pass"+(len>800?" longer":len>400?" long":""),s.passage));
      if(size(s.points)){var q=e(doc,"div","main qs");q.appendChild(list(doc,"ol","pts",s.points,5,3,"points"));b.appendChild(q)}return b},
    dialogue:function(doc,s){var c=e(doc,"div","chat"+(s.lines.length>6?" dense":"")),first=s.lines[0].who,max=10;
      s.lines.slice(0,max).forEach(function(l,k){var r=e(doc,"div","ln "+(l.who===first?"a":"b"));r.setAttribute("data-el","lines."+k);
        if(l.who)r.appendChild(e(doc,"span","who",l.who));r.appendChild(e(doc,"span","bub",l.line));r.appendChild(sayBtn(doc,l.line,true));c.appendChild(r)});
      if(s.lines.length>max)c.appendChild(e(doc,"p","more","+ "+(s.lines.length-max)+" more"));
      var b=e(doc,"div","body");b.appendChild(c);return b},
    compare:function(doc,s){var hd=s.table.head||[],rows=s.table.rows,cols=Math.min(4,Math.max(size(hd),rows.reduce(function(a,r){return Math.max(a,r.length)},0))),max=8;
      var t=e(doc,"table","cmp"+(rows.length>5||cols>3?" dense":""));
      if(hd.some(function(x){return x})){var tr=e(doc,"tr");for(var c=0;c<cols;c++)tr.appendChild(e(doc,"th",null,hd[c]||""));var th=e(doc,"thead");th.appendChild(tr);t.appendChild(th)}
      var tb=e(doc,"tbody");rows.slice(0,max).forEach(function(r,k){var tr2=e(doc,"tr");tr2.setAttribute("data-el","table.rows."+k);
        for(var c=0;c<cols;c++)tr2.appendChild(e(doc,"td",null,r[c]||""));tb.appendChild(tr2)});t.appendChild(tb);
      var b=e(doc,"div","body cols");b.style.flexDirection="column";b.appendChild(t);if(rows.length>max)b.appendChild(e(doc,"p","more","+ "+(rows.length-max)+" more"));return b},
    // Without the live script: the task as it would be set, never its answer.
    check:function(doc,s){var x=s.check.exercise,m=e(doc,"div","main chk"),rs=(x.rounds||[]).slice(0,6),items=[];
      m.appendChild(e(doc,"p","lede how",HOW[x.kind]||""));
      if(x.kind==="catch"&&x.rule)m.appendChild(e(doc,"p","lede",x.rule));
      if(x.kind==="catch"){var o=e(doc,"div","opts");mixed((x.rounds||[]).map(function(r){return r.word||""})).forEach(function(w){if(w)o.appendChild(e(doc,"span",null,w))});m.appendChild(o);return withVisual(doc,{},m)}
      var l=e(doc,"ol","rounds"+(rs.length>3?" dense":""));
      rs.forEach(function(r,k){var li=e(doc,"li",null,r.sentence||r.meaning||r.question||r.situation||"");li.setAttribute("data-el","check.rounds."+k);
        var opts=r.options||(r.answer&&r.answer.length&&typeof r.answer!=="number"?mixed(r.answer):null)||(r.events?mixed(r.events):null);
        if(opts){var o=e(doc,"div","opts");opts.forEach(function(w){o.appendChild(e(doc,"span",null,String(w)))});li.appendChild(o)}
        if(li.textContent)l.appendChild(li)});
      if(size(x.rounds)>rs.length)l.appendChild(e(doc,"li","more","+ "+(x.rounds.length-rs.length)+" more"));
      m.appendChild(l);return withVisual(doc,{},m)}
  };
  // Turn the text down until the slide fits its box, then let it scroll:
  // a long passage is never cut off, on a laptop or a projector.
  // What it took is kept on the slide (data-fit), for the tutor's note below.
  function fit(el){
    if(!el||!el.classList||!(el.classList.contains("lay")||el.classList.contains("art"))||!el.clientHeight)return;
    var f=1;el.style.setProperty("--fit","1");el.classList.remove("scroll");
    while((el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)&&f>.56){f=Math.round((f-.06)*100)/100;el.style.setProperty("--fit",String(f))}
    if(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)el.classList.add("scroll");
    el.setAttribute("data-fit",String(f));
  }
  // --- Composed slides (F04 v1.1 stage 0). A deck with a look is drawn by
  // the code below: each slide in its composition (s.variant), the whole
  // lesson in one art direction (D.art). Text is still only ever set as text.
  // The one piece of markup put in is an icon's drawing, and those come from
  // the deck's own bundled set (icons.ts): the server writes into D.icons
  // only names that set has, so nothing a model or a tutor wrote gets here.
  var A=D.art||null,IC=D.icons||{},PLAIN=D.theme==="teen"||D.theme==="adult";
  var ART=A?" art sh-"+A.shape+" ac-"+A.accent+" ty-"+A.type:"";
  function icon(doc,name,cls){if(!name||!Object.prototype.hasOwnProperty.call(IC,name))return null;var w=e(doc,"span",cls);w.setAttribute("aria-hidden","true");
    w.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+IC[name]+"</svg>";return w}
  // Teens and adults see the drawn icon in place of the emoji; younger
  // children keep their emoji, and get the icon only when there is none.
  // Two emoji ("one or two" may be asked for) sit side by side at a smaller
  // size: at full size the pair wraps onto two lines and runs into the title.
  function glyphs(t){try{if(typeof Intl!=="undefined"&&Intl.Segmenter)return Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(t)).filter(function(g){return g.segment.trim()}).length}catch(x){}return Array.from(t.replace(/\s|\uFE0F|\u200D/g,"")).length}
  function glyph(doc,s,cls){var g=s.icon&&(PLAIN||!s.emoji)?icon(doc,s.icon,cls+" ic"):null;return g||(s.emoji?e(doc,"div",cls+" emo2"+(glyphs(s.emoji)>1?" pair":""),s.emoji):null)}
  function artVis(doc,s,cls){
    if(s.image){var img=doc.createElement("img");img.className=cls;img.alt="";img.src=s.image;
      img.onload=function(){var sl=img.closest&&img.closest(".slide");fit(sl);qnote()};
      img.onerror=function(){var g=glyph(doc,s,cls);if(g)img.replaceWith(g);else img.remove()};return img}
    return glyph(doc,s,cls)}
  // A word's own picture on a card. Adults get the word alone: a card of
  // emoji reads as a children's lesson.
  function termGlyph(doc,x,cls){return x.emoji&&D.theme!=="adult"?e(doc,"div",cls+" emo2",x.emoji):null}
  function aSay(doc,text,mini){var b=doc.createElement("button");b.className=mini?"say mini":"say";
    b.appendChild(icon(doc,"volume-2","sico")||e(doc,"span","sico","\\u{1F50A}"));if(!mini)b.appendChild(e(doc,"span",null,"Listen"));
    b.setAttribute("aria-label",mini?"Listen: "+text:"Listen");b.onclick=function(ev){ev.stopPropagation();speak(text)};return b}
  function aHead(doc,s,cls){var hd=e(doc,"div","head"+(cls?" "+cls:""));if(s.title)hd.appendChild(e(doc,"p","hd",s.title));
    if(s.text)hd.appendChild(e(doc,"p","lede",s.text));return hd}
  function item(doc,tag,cls,t,ref){var x=e(doc,tag,cls,t);if(ref)x.setAttribute("data-el",ref);return x}
  function aList(doc,tag,cls,items,max,dense){var l=e(doc,tag,cls+(items.length>dense?" dense":""));
    items.slice(0,max).forEach(function(t,k){l.appendChild(item(doc,"li",null,t,"points."+k))});
    if(items.length>max)l.appendChild(e(doc,"li","more","+ "+(items.length-max)+" more"));return l}
  // Cards a row: two, three, or four short ones (two rows of two when they are long).
  function cards(doc,items,mark,cls){var n=Math.min(items.length,4),long=items.slice(0,4).some(function(t){return t.length>26});
    var g=e(doc,"div","cards2"+(cls?" "+cls:""));g.style.setProperty("--c",String(n===4&&long?2:n));
    items.slice(0,4).forEach(function(t,k){var c=item(doc,"div","cd",null,"points."+k);c.appendChild(e(doc,"span","k",mark(k)));c.appendChild(e(doc,"span","tx",t));g.appendChild(c)});
    return g}
  function two(k){return(k<9?"0":"")+(k+1)}
  function body(doc,cls){return e(doc,"div","body"+(cls?" "+cls:""))}
  var COMPOSE={
    focus:function(doc,s,V,el){
      if(V==="split"){var c=e(doc,"div","copy");c.appendChild(aHead(doc,s));if(s.say)c.appendChild(aSay(doc,s.say));el.appendChild(c);
        var m=e(doc,"div","media"),v=artVis(doc,s,"mv");if(v)m.appendChild(v);el.appendChild(m);return}
      if(V==="statement"){var g=artVis(doc,s,"sv");if(g)el.appendChild(g);el.appendChild(aHead(doc,s,"disp"));if(s.say)el.appendChild(aSay(doc,s.say));return}
      var v2=artVis(doc,s,"hv");if(v2){var st=e(doc,"div","stage"+(s.image?"":" blob"));st.appendChild(v2);el.appendChild(st)}
      el.appendChild(aHead(doc,s,"disp"));if(s.say)el.appendChild(aSay(doc,s.say))},
    concept:function(doc,s,V,el){var p=s.points||[],b=body(doc);el.appendChild(aHead(doc,s));
      if(V==="steps"&&p.length){var o=e(doc,"ol","steps");o.style.setProperty("--n",String(Math.min(p.length,4)));
        p.slice(0,4).forEach(function(t,k){var x=item(doc,"li",null,null,"points."+k);x.appendChild(e(doc,"span","num",String(k+1)));x.appendChild(e(doc,"span","tx",t));o.appendChild(x)});
        b.appendChild(o);if(p.length>4){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(p.length-4)+" more"))}}
      else if(V==="cards"&&p.length){b.appendChild(cards(doc,p,two));if(p.length>4){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(p.length-4)+" more"))}}
      else if(V==="rule"&&p.length){var r=e(doc,"div","rulebox");r.appendChild(e(doc,"span","tag","The rule"));r.appendChild(item(doc,"p","rx",p[0],"points.0"));b.appendChild(r);
        if(p.length>1){var x2=e(doc,"ul","ex");p.slice(1,6).forEach(function(t,k){x2.appendChild(item(doc,"li",null,t,"points."+(k+1)))});
          if(p.length>6)x2.appendChild(e(doc,"li","more","+ "+(p.length-6)+" more"));b.appendChild(x2)}}
      else{if(p.length)b.appendChild(aList(doc,"ul","pts2",p,8,5));var v=artVis(doc,s,"tile");if(v)b.appendChild(v)}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    vocab:function(doc,s,V,el){var t=s.terms,b=body(doc);el.appendChild(aHead(doc,s));
      if(V==="spotlight"){var n=Math.min(t.length,3),g=e(doc,"div","spot n"+n);g.style.setProperty("--n",String(n));
        t.slice(0,3).forEach(function(x,k){var c=item(doc,"div","sp",null,"terms."+k),gl=termGlyph(doc,x,"sg");if(gl)c.appendChild(gl);
          c.appendChild(e(doc,"div","tw",x.word));if(x.meaning)c.appendChild(e(doc,"div","tm",x.meaning));c.appendChild(aSay(doc,x.say||x.word,true));g.appendChild(c)});
        b.appendChild(g);if(t.length>3){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(t.length-3)+" more"))}}
      else if(V==="rows"){var plain=!t.slice(0,8).some(function(x){return termGlyph(doc,x,"vg")});var r=e(doc,"div","vrows"+(t.length>5?" dense":"")+(plain?" plain":""));
        t.slice(0,8).forEach(function(x,k){var row=item(doc,"div","vr",null,"terms."+k);if(!plain)row.appendChild(termGlyph(doc,x,"vg")||e(doc,"span","vg"));
          row.appendChild(e(doc,"div","tw",x.word));row.appendChild(e(doc,"div","tm",x.meaning||""));row.appendChild(aSay(doc,x.say||x.word,true));r.appendChild(row)});
        b.appendChild(r);if(t.length>8){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(t.length-8)+" more"))}}
      else{var max=12,c=t.length<=4?t.length:t.length<=6?3:4,gr=e(doc,"div","terms2"+(t.length>8?" denser":t.length>4?" dense":""));
        gr.style.setProperty("--cols",String(Math.min(c,t.length)));
        t.slice(0,max).forEach(function(x,k){var cd=item(doc,"div","term2",null,"terms."+k),gl=termGlyph(doc,x,"tg");if(gl)cd.appendChild(gl);
          cd.appendChild(e(doc,"div","tw",x.word));if(x.meaning)cd.appendChild(e(doc,"div","tm",x.meaning));cd.appendChild(aSay(doc,x.say||x.word,true));gr.appendChild(cd)});
        b.appendChild(gr);if(t.length>max){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(t.length-max)+" more"))}}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    reading:function(doc,s,V,el){var b=body(doc),len=s.passage.length;el.appendChild(aHead(doc,s));
      var pg=e(doc,"div","page"+(len>800?" longer":len>400?" long":""));pg.appendChild(e(doc,"p","pass2",s.passage));b.appendChild(pg);
      if(size(s.points)){var q=e(doc,"div","qs2");q.appendChild(e(doc,"p","lbl","Questions"));q.appendChild(aList(doc,"ol","qn",s.points,5,3));b.appendChild(q)}
      el.appendChild(b);el.appendChild(aSay(doc,s.say||s.passage))},
    dialogue:function(doc,s,V,el){var first=s.lines[0].who,max=10,b=body(doc),sc=V==="script",c=e(doc,"div",(sc?"script":"chat2")+(s.lines.length>6?" dense":""));
      el.appendChild(aHead(doc,s));
      s.lines.slice(0,max).forEach(function(l,k){var r=item(doc,"div","ln2 "+(l.who===first?"a":"b"),null,"lines."+k);
        if(sc){r.appendChild(e(doc,"span","who",l.who));r.appendChild(e(doc,"span","lt",l.line))}
        else{if(l.who)r.appendChild(e(doc,"span","who",l.who));r.appendChild(e(doc,"span","bub",l.line))}
        r.appendChild(aSay(doc,l.line,true));c.appendChild(r)});
      b.appendChild(c);if(s.lines.length>max){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(s.lines.length-max)+" more"))}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    compare:function(doc,s,V,el){var hd=s.table.head||[],rows=s.table.rows,b=body(doc);el.appendChild(aHead(doc,s));
      if(V==="versus"){var R=rows.slice(0,4),heads=hd.some(function(x){return x}),g=e(doc,"div","vs");g.style.setProperty("--r2",String(R.length+(heads?1:0)));
        if(heads){g.appendChild(e(doc,"div","va vh top",hd[0]||""));g.appendChild(e(doc,"div","vb vh top",hd[1]||""))}
        R.forEach(function(r,k){var pos=(!heads&&k===0?" top":"")+(k===R.length-1?" end":"")+(heads||k>0?" row":"");
          g.appendChild(item(doc,"div","va"+pos,r[0]||"","table.rows."+k));g.appendChild(e(doc,"div","vb"+pos,r[1]||""))});
        var vm=e(doc,"div","vm");vm.setAttribute("aria-hidden","true");g.appendChild(vm);b.appendChild(g);
        if(rows.length>4){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(rows.length-4)+" more"))}}
      else{var cols=Math.min(4,Math.max(size(hd),rows.reduce(function(a,r){return Math.max(a,r.length)},0))),max=8,t=e(doc,"table","cmp2"+(rows.length>5||cols>3?" dense":""));
        if(hd.some(function(x){return x})){var tr=e(doc,"tr");for(var ci=0;ci<cols;ci++)tr.appendChild(e(doc,"th",null,hd[ci]||""));var th=e(doc,"thead");th.appendChild(tr);t.appendChild(th)}
        var tb=e(doc,"tbody");rows.slice(0,max).forEach(function(r,k){var tr2=item(doc,"tr",null,null,"table.rows."+k);for(var cj=0;cj<cols;cj++)tr2.appendChild(e(doc,"td",null,r[cj]||""));tb.appendChild(tr2)});
        t.appendChild(tb);b.classList.add("col");b.appendChild(t);if(rows.length>max)b.appendChild(e(doc,"p","more","+ "+(rows.length-max)+" more"))}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    discussion:function(doc,s,V,el){var p=s.points||[],b=body(doc);
      if(V==="lead"&&(p.length||s.text)){var hd=e(doc,"div","head");if(s.title)hd.appendChild(e(doc,"p","hd",s.title));if(p.length&&s.text)hd.appendChild(e(doc,"p","lede",s.text));
        el.appendChild(hd);var q=e(doc,"div","lead");q.appendChild(item(doc,"p","q1",p[0]||s.text,p.length?"points.0":null));
        if(p[1])q.appendChild(item(doc,"p","q2",p[1],"points.1"));b.appendChild(q);var v=artVis(doc,s,"tile");if(v)b.appendChild(v)}
      else{el.appendChild(aHead(doc,s));
        if(V==="cards"&&p.length){b.appendChild(cards(doc,p,function(){return "\\u201C"},"quote"));if(p.length>4){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(p.length-4)+" more"))}}
        else{if(p.length)b.appendChild(aList(doc,"ol","prom",p,6,4));var v3=artVis(doc,s,"tile");if(v3)b.appendChild(v3)}}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    recap:function(doc,s,V,el){var p=s.points||[],b=body(doc);el.appendChild(aHead(doc,s));
      if(V==="checklist"&&p.length){var l=aList(doc,"ul","checks",p,7,99);l.style.setProperty("--c",p.length>3?"2":"1");b.appendChild(l)}
      else if(V==="cards"&&p.length){b.appendChild(cards(doc,p,two));if(p.length>4){b.classList.add("col");b.appendChild(e(doc,"p","more","+ "+(p.length-4)+" more"))}}
      else{if(p.length)b.appendChild(aList(doc,"ul","pts2",p,7,5));var v=artVis(doc,s,"tile");if(v)b.appendChild(v)}
      el.appendChild(b);if(s.say)el.appendChild(aSay(doc,s.say))},
    check:function(doc,s,V,el){el.appendChild(aHead(doc,{title:s.title||s.check.exercise.title}));el.appendChild(DRAW.check(doc,s))}
  };
  function artEl(doc,k,withUp){
    var s=S[k],el=doc.createElement("div");el.className="slide "+mode+TH+ART;if(!s)return el;
    var L=kind(s),V=s.variant||"";el.className+=" L-"+L+(V?" V-"+V:"")+(withUp&&s.harder?" up":"");
    if(s.id)el.setAttribute("data-slide",s.id);
    el.appendChild(e(doc,"div","part",PART[s.part]||""));el.appendChild(e(doc,"div","folio",two(k)));
    COMPOSE[L](doc,s,V,el);
    if(withUp&&s.harder){var hd=e(doc,"div","harder");hd.appendChild(e(doc,"div","tag","Harder"));
      if(s.harder.title)hd.appendChild(e(doc,"p","t2",s.harder.title));if(s.harder.text)hd.appendChild(e(doc,"p","x",s.harder.text));
      if(s.harder.say)hd.appendChild(aSay(doc,s.harder.say));el.appendChild(hd)}
    var ct=credit(doc,s);if(ct)el.appendChild(ct);
    return el;
  }
  // A slide whose text had to be turned down a long way, or that still
  // scrolls: worth shortening. Said to the tutor beside their notes only.
  function measured(el){var f=parseFloat(el&&el.getAttribute?el.getAttribute("data-fit"):"");
    return{fit:isFinite(f)?f:1,scrolls:!!(el&&el.classList&&el.classList.contains("scroll"))}}
  function qnote(){var nt=document.getElementById("notes"),old=nt.querySelector&&nt.querySelector(".qnote");if(old)old.remove();
    var cur=document.getElementById("cur").firstChild,q=measured(cur);
    if(cur&&!(cur.classList&&cur.classList.contains("live"))&&(q.fit<.8||q.scrolls))
      nt.appendChild(h("div","qnote","The text on this slide had to be made smaller to fit \\u2014 shorten it in the editor."))}
  // Every slide measured in a box the size of the tutor's: for automated checks.
  function quality(){var cur=document.getElementById("cur"),w=cur.clientWidth||1280,box=document.createElement("div");
    box.className="frame";box.setAttribute("style","position:fixed;left:-30000px;top:0;width:"+w+"px");document.body.appendChild(box);
    var out=S.map(function(s,k){box.replaceChildren(slideEl(document,k,false));fit(box.firstChild);var q=measured(box.firstChild);
      return{id:(s&&s.id)||"",fit:q.fit,scrolls:q.scrolls}});
    box.remove();return out}
  function layEl(doc,s,L,el,withUp){
    if(s.title||(L==="check"&&s.check.exercise.title))el.appendChild(e(doc,"p","hd",s.title||s.check.exercise.title));
    if(s.text&&L!=="check")el.appendChild(e(doc,"p","lede",s.text));
    el.appendChild(DRAW[L](doc,s));
    var say=s.say||(L==="reading"?s.passage:"");if(say&&L!=="check")el.appendChild(sayBtn(doc,say));
    if(withUp&&s.harder){var hd=e(doc,"div","harder");hd.appendChild(e(doc,"div","tag","Harder"));
      if(s.harder.title)hd.appendChild(e(doc,"p","t2",s.harder.title));if(s.harder.text)hd.appendChild(e(doc,"p","x",s.harder.text));
      if(s.harder.say)hd.appendChild(sayBtn(doc,s.harder.say));el.appendChild(hd)}
    var ct=credit(doc,s);if(ct)el.appendChild(ct);
    return el;
  }
  function slideEl(doc,k,withUp){
    if(A)return artEl(doc,k,withUp);
    var s=S[k],el=doc.createElement("div"),L=kind(s);el.className="slide "+mode+TH+(L!=="focus"?" lay L-"+L:"")+(withUp&&s&&s.harder?" up":"");
    if(!s)return el;
    if(s.id)el.setAttribute("data-slide",s.id);
    el.appendChild(Object.assign(doc.createElement("div"),{className:"part",textContent:PART[s.part]||""}));
    if(L!=="focus")return layEl(doc,s,L,el,withUp);
    if(s.image){var img=doc.createElement("img");img.className="pic";img.alt="";img.src=s.image;
      img.onerror=function(){var e=doc.createElement("div");e.className="emo";e.textContent=s.emoji||"";img.replaceWith(e)};el.appendChild(img)}
    else if(s.emoji){el.appendChild(Object.assign(doc.createElement("div"),{className:"emo",textContent:s.emoji}))}
    if(s.title)el.appendChild(Object.assign(doc.createElement("p"),{className:"t",textContent:s.title}));
    if(s.text)el.appendChild(Object.assign(doc.createElement("p"),{className:"x",textContent:s.text}));
    if(s.say){var b=doc.createElement("button");b.className="say";b.textContent="\\u{1F50A} Listen";
      b.onclick=function(ev){ev.stopPropagation();speak(s.say)};el.appendChild(b)}
    if(withUp&&s.harder){var hd=doc.createElement("div");hd.className="harder";
      hd.appendChild(Object.assign(doc.createElement("div"),{className:"tag",textContent:"Harder"}));
      if(s.harder.title)hd.appendChild(Object.assign(doc.createElement("p"),{className:"t2",textContent:s.harder.title}));
      if(s.harder.text)hd.appendChild(Object.assign(doc.createElement("p"),{className:"x",textContent:s.harder.text}));
      if(s.harder.say){var hb=doc.createElement("button");hb.className="say";hb.textContent="\\u{1F50A} Listen";
        hb.onclick=function(ev){ev.stopPropagation();speak(s.harder.say)};hd.appendChild(hb)}
      el.appendChild(hd)}
    var ct=credit(doc,s);if(ct)el.appendChild(ct);
    return el;
  }
  // role: "tutor" for the tutor's own slide, "child" for whatever the class
  // sees (the child's window, full screen here); none for the small "next"
  // preview, which never runs a live check.
  function put(box,doc,k,withUp,role){
    var s=S[k],L=live();
    if(role&&L&&s&&kind(s)==="check"){
      // The live script owns this box: the deck draws nothing else in it.
      var el=doc.createElement("div");el.className="slide "+mode+TH+ART+" L-check live";if(s.id)el.setAttribute("data-slide",s.id);
      box.replaceChildren(el);
      try{L.draw(doc,el,s,role);return}catch(x){}
    }
    box.replaceChildren(slideEl(doc,k,withUp));fit(box.firstChild);
  }
  function refit(){[document.getElementById("cur"),document.getElementById("nextf"),document.getElementById("here"),
    child&&!child.closed?child.document.getElementById("screen"):null].forEach(function(b){if(b)fit(b.firstChild)});qnote()}
  function draw(){
    document.getElementById("cur").classList.toggle("tall",!!(live()&&S[i]&&kind(S[i])==="check"));
    put(document.getElementById("cur"),document,i,up,"tutor");
    var has=!!(S[i]&&S[i].harder),ub=document.getElementById("up");
    ub.hidden=!has;ub.classList.toggle("on",up);ub.innerHTML=up?"Easier &#9660;":"Harder &#9650;";
    document.getElementById("uphint").hidden=!has;
    var n=document.getElementById("nextf");if(i+1<S.length)put(n,document,i+1);else n.replaceChildren(h("div","slide "+mode+TH+ART,"End of the lesson"));
    // The tutor's notes and expected answers: on this page only, never on a slide.
    var nt=document.getElementById("notes"),cs=S[i];
    nt.textContent=(cs&&cs.notes)||"No notes for this slide.";
    if(cs&&cs.answers&&cs.answers.length){var ab=h("div","ans");ab.appendChild(h("b",null,"Answers"));var ol=h("ol");
      cs.answers.forEach(function(a){ol.appendChild(h("li",null,a))});ab.appendChild(ol);nt.appendChild(ab)}
    qnote();
    document.getElementById("count").textContent=(i+1)+" / "+S.length;
    var here=document.getElementById("here");if(!here.hidden)put(here,document,i,up,"child");
    if(child&&!child.closed){var box=child.document.getElementById("screen");if(box)put(box,child.document,i,up,"child")}
    document.querySelectorAll("[data-mode]").forEach(function(b){b.classList.toggle("on",b.dataset.mode===mode)});
    watchSlide();
  }
  // Slides shown (F10-T02): in the app only, a slide that stays on screen a
  // few seconds is reported once - on the class's screen when the child's
  // window or full screen is up, else on the tutor's. Flicking past reports
  // nothing; a redraw of the same slide (a live answer, the harder step)
  // does not restart the wait. Shown is not taught: the server keeps it
  // apart, and only while a lesson from these slides is running.
  var SH=window.ALOUDLI_SHOWN||null,seen={},queue=[],sending=false,watch=null,watchT=null,tries=0;
  if(SH&&/[?&]print=1/.test(location.search))SH=null;
  function onClass(){return !!((child&&!child.closed)||!document.getElementById("here").hidden)}
  function watchSlide(){
    if(!SH)return;var s=S[i];if(!s||!s.id)return;
    var scr=onClass()?"class":"tutor",key=s.id+" "+scr;
    if(watch===key)return;
    watch=key;if(watchT){clearTimeout(watchT);watchT=null}
    if(seen[key])return;
    watchT=setTimeout(function(){watchT=null;if(watch!==key)return;
      // The screen changed without a redraw (the child's window closed, full screen left): wait again on that one.
      if((onClass()?"class":"tutor")!==scr){watch=null;watchSlide();return}
      seen[key]=1;if(scr==="class")seen[s.id+" tutor"]=1;queue.push({id:s.id,screen:scr,t:Date.now()});send()},SH.dwellMs);
  }
  function send(){
    if(sending||!queue.length||typeof window.fetch!=="function")return;
    var batch=queue.splice(0,20);sending=true;
    function later(){sending=false;if(++tries>60)return;queue=batch.concat(queue);setTimeout(send,5000)}
    function forget(){batch.forEach(function(b){delete seen[b.id+" "+b.screen];if(b.screen==="class")delete seen[b.id+" tutor"]})}
    // "ago": how long since it finished its wait, so a report sent late still says when.
    var now=Date.now(),out=batch.map(function(b){return {id:b.id,screen:b.screen,ago:Math.max(0,Math.min(600000,now-b.t))}});
    try{window.fetch(SH.endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({slides:out}),keepalive:true,credentials:"same-origin"})
      .then(function(r){if(r.status>=500){later();return}
        // 409: no lesson from these slides is running - shown again later, it is reported again.
        if(r.status===409)forget();sending=false;tries=0;send()},later)}catch(x){later()}
  }
  // The editor's preview (F06-T02): one slide as the class sees it, laid
  // over the tutor's page - no notes, no step up, no live check. By id, so a
  // reorder never shows the wrong slide.
  var pv=null;
  function view(id){var k=-1;for(var n=0;n<S.length;n++)if(S[n]&&S[n].id===id){k=n;break}
    if(!pv){pv=document.createElement("div");pv.className="screen";pv.style.zIndex="20";document.body.appendChild(pv);
      window.addEventListener("resize",function(){fit(pv.firstChild)})}
    if(k<0){pv.replaceChildren();return false}
    pv.replaceChildren(slideEl(document,k,false));fit(pv.firstChild);return true}
  window.AloudliDeck={redraw:draw,quality:quality,view:view};
  // A click on the class's screen moves on - except on a control, or on a
  // check slide, where a click is an answer.
  function advance(ev){var t=ev&&ev.target;if(t&&t.closest&&t.closest("button,input,select,textarea,a,label,.live"))return;
    if(S[i]&&kind(S[i])==="check")return;go(1)}
  function go(d){var j=Math.max(0,Math.min(S.length-1,i+d));if(j!==i){up=false;liveLeave()}i=j;draw()}
  function toggleUp(){if(S[i]&&S[i].harder){up=!up;draw()}}
  function keys(ev){
    if(ev.target&&/INPUT|TEXTAREA/.test(ev.target.tagName))return;
    if(ev.key==="ArrowRight"||ev.key===" "||ev.key==="PageDown"){ev.preventDefault();go(1)}
    else if(ev.key==="ArrowLeft"||ev.key==="PageUp"){ev.preventDefault();go(-1)}
    else if(ev.key==="h"||ev.key==="H"||ev.key==="ArrowUp"||ev.key==="ArrowDown"){if(S[i]&&S[i].harder){ev.preventDefault();toggleUp()}}
    else if(ev.key==="Escape"){leave()}
  }
  // Full screen, with Safari's older webkit names. The slide is an overlay on
  // the page whether or not the browser grants full screen, so leaving always
  // takes the overlay away - not only when the browser says it left.
  function fsEl(){return document.fullscreenElement||document.webkitFullscreenElement||null}
  function fsEnter(el){try{var r=el.requestFullscreen?el.requestFullscreen():el.webkitRequestFullscreen?el.webkitRequestFullscreen():null;if(r&&r.catch)r.catch(function(){})}catch(e){}}
  function fsExit(){try{var r=document.exitFullscreen?document.exitFullscreen():document.webkitExitFullscreen?document.webkitExitFullscreen():null;if(r&&r.catch)r.catch(function(){})}catch(e){}}
  function shown(on){document.getElementById("here").hidden=!on;document.getElementById("exit").hidden=!on}
  function leave(){shown(false);if(fsEl())fsExit()}
  function fsChanged(){if(!fsEl())shown(false)}
  document.addEventListener("fullscreenchange",fsChanged);
  document.addEventListener("webkitfullscreenchange",fsChanged);
  document.addEventListener("keydown",keys);
  document.getElementById("prev").onclick=function(){go(-1)};
  document.getElementById("next").onclick=function(){go(1)};
  document.getElementById("up").onclick=toggleUp;
  document.querySelectorAll("[data-mode]").forEach(function(b){b.onclick=function(){mode=b.dataset.mode;try{localStorage.setItem("aloudli-deck-mode",mode)}catch(e){}draw()}});
  document.getElementById("open").onclick=function(){
    if(child&&!child.closed){child.focus();return}
    child=window.open("","aloudli-child","width=1280,height=720");
    if(!child){alert("The browser blocked the second window. Allow pop-ups for this page, or use Full screen here.");return}
    var d=child.document;d.open();
    d.write('<!doctype html><html><head><meta charset="utf-8"><title>'+document.title.replace(/</g,"&lt;")+'</title><style>'+document.querySelector("style").textContent+'</style></head><body><div class="screen" id="screen"></div></body></html>');
    d.close();
    d.addEventListener("keydown",keys);
    d.getElementById("screen").addEventListener("click",advance);
    d.addEventListener("dblclick",function(){var r=d.documentElement;if(r.requestFullscreen)r.requestFullscreen().catch(function(){})});
    child.addEventListener("resize",refit);
    child.addEventListener("pagehide",liveLeave);
    draw();
  };
  window.addEventListener("resize",refit);
  document.getElementById("full").onclick=function(){
    var here=document.getElementById("here");shown(true);draw();
    here.onclick=advance;
    // The whole page goes full screen, so the exit button is in it too.
    fsEnter(document.documentElement);
  };
  document.getElementById("exit").onclick=function(ev){ev.stopPropagation();leave()};
  var pr=document.getElementById("print");if(pr)pr.onclick=function(){window.print()};
  if(pr&&/[?&]print=1/.test(location.search))setTimeout(function(){window.print()},400);
  window.addEventListener("beforeunload",function(){if(child&&!child.closed)child.close()});
  draw();
})();
</script>
</body>
</html>`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/**
 * A young child's choices under a line: the answer and up to two other
 * words, in an order that is the same every time for the same line. Empty
 * when there is nothing to choose between.
 */
export function choicesFor(answer: string, pool: readonly string[], seed: string): string[] {
  const a = answer.trim();
  const others = [...new Set(pool.map((w) => w.trim()).filter((w) => w && w.toLowerCase() !== a.toLowerCase()))]
    .sort((x, y) => hash(seed + x) - hash(seed + y))
    .slice(0, 2);
  if (!a || !others.length) return [];
  return [a, ...others].sort((x, y) => hash(seed + "|" + x) - hash(seed + "|" + y));
}

/**
 * One A4 page. A picture that is missing becomes a word to colour in, never a hole.
 *
 * For young children (the "young" look) the pages that ask for writing ask
 * for a circle instead: a fill-the-gaps line and a reading question get the
 * words to choose from under them. Word cards for children (young and
 * primary) carry the word's picture when the lesson has one.
 */
function renderSheet(sheet: Sheet, input: DeckInput): string {
  const img = sheet.image ? input.imageSrc(sheet.image) : undefined;
  const head = `<h3>${esc(sheet.title)}</h3><div class="who">Name: ______________________</div>`;
  const young = input.theme === "young";
  const child = young || input.theme === "primary";
  const pic = (w: string) => input.wordPictures?.[w.trim().toLowerCase()];
  const picks = (options: string[]) =>
    `<p class="pick">${options.map((o) => `<span>${young && pic(o) ? `<i>${esc(pic(o)!)}</i>` : ""}${esc(o)}</span>`).join("")}</p>`;
  if (sheet.kind === "wordcards") {
    return `<section class="sheet">${head}<div class="cards">${sheet.items
      .map((w) => `<div class="wcard">${child && pic(w) ? `<span>${esc(pic(w)!)}</span>` : ""}<b>${esc(w)}</b></div>`)
      .join("")}</div></section>`;
  }
  // The lesson's own fill-the-gaps page; a check slide's page already lists its options.
  if (sheet.kind === "worksheet" && young && !sheet.id.startsWith("check-") && sheet.answers?.length === sheet.items.length) {
    const lines = sheet.items.map((line, n) => ({ line, options: choicesFor(sheet.answers![n], input.card.words, line) }));
    if (lines.every((l) => l.options.length)) {
      return `<section class="sheet">${head}<p class="hint-line">Circle the right word.</p>${lines
        .map(({ line, options }, n) => `<p class="line">${n + 1}. ${esc(line).replace(/_{2,}/g, "______________")}</p>${picks(options)}`)
        .join("")}<div class="answers">For the tutor: ${sheet.answers!.map((a, n) => `${n + 1}. ${esc(a)}`).join(" &nbsp; ")}</div></section>`;
    }
  }
  if (sheet.kind === "worksheet") {
    return `<section class="sheet">${head}${sheet.items
      .map((line, n) => `<p class="line">${n + 1}. ${esc(line).replace(/_{2,}/g, "______________")}</p>`)
      .join("")}${
      sheet.answers?.length
        ? `<div class="answers">For the tutor: ${sheet.answers.map((a, n) => `${n + 1}. ${esc(a)}`).join(" &nbsp; ")}</div>`
        : ""
    }</section>`;
  }
  if (sheet.kind === "match") {
    const pairs = sheet.pairs ?? [];
    // The pictures in another order, the same every time for the same words.
    const right = pairs.map((p, k) => ({ p, k })).sort((a, b) => hash(a.p.word) - hash(b.p.word));
    if (right.every((r, k) => r.k === k) && right.length > 1) right.push(right.shift()!);
    return `<section class="sheet">${head}<p class="hint-line">Draw a line from each word to its picture.</p><div class="match">${pairs
      .map(
        (p, k) =>
          `<div class="w">${esc(p.word)}<span class="dot"></span></div><div></div><div class="e"><span class="dot"></span>${esc(right[k].p.emoji)}</div>`,
      )
      .join("")}</div></section>`;
  }
  if (sheet.kind === "wordsearch") {
    const rows = sheet.grid ?? [];
    return `<section class="sheet">${head}<p class="hint-line">Find the words. They go &rarr; or &darr;. Tick each one you find.</p><table class="grid">${rows
      .map((r) => `<tr>${[...r].map((ch) => `<td>${esc(ch)}</td>`).join("")}</tr>`)
      .join("")}</table><div class="find">${sheet.items.map((w) => `<span>${esc(w)}</span>`).join("")}</div></section>`;
  }
  if (sheet.kind === "order") {
    return `<section class="sheet">${head}<p class="hint-line">What happened first? Write 1, 2, 3 in the boxes.</p>${sheet.items
      .map((line) => `<p class="ord"><span class="box"></span>${esc(line)}</p>`)
      .join("")}${
      sheet.answers?.length
        ? `<div class="answers">For the tutor: ${sheet.items
            .map((line, n) => ({ line, at: Number(sheet.answers![n]) }))
            .sort((a, b) => a.at - b.at)
            .map((x) => `${x.at}. ${esc(x.line)}`)
            .join(" &nbsp; ")}</div>`
        : ""
    }</section>`;
  }
  if (sheet.kind === "reading") {
    // A story's questions come with answers to circle: a beginner can read
    // them long before writing one.
    //
    // A relevant distractor only ever comes from two places: the sheet's own
    // authored choices, or - when the answer is itself one of the lesson's
    // words (a vocabulary-recall question, "which animal said moo?") - the
    // lesson's own word list, the same proven source fill-the-gaps uses.
    // Another question's answer on the same page is never used as a
    // distractor: nothing says it is a plausible wrong answer here, and nearby
    // questions are often about unrelated facts ("is the cow big?" next to
    // "does the sheep have wool?"), where that produces a nonsense choice.
    // Without a relevant source, the question falls back to a line to write
    // on - never a circle among unrelated words.
    const own = sheet.answers ?? [];
    const isLessonWord = (w: string) => input.card.words.some((x) => x.trim().toLowerCase() === w.trim().toLowerCase());
    const made =
      !sheet.choices?.length && young && own.length === sheet.items.length
        ? own.map((a, n) => (isLessonWord(a) ? choicesFor(a, input.card.words, sheet.items[n]) : []))
        : undefined;
    const choices = sheet.choices?.length ? sheet.choices : made;
    const anyChoices = choices?.some((c) => c.length) ?? false;
    const under = (n: number) => (choices?.[n]?.length ? picks(choices[n]) : `<div class="write"></div>`);
    return `<section class="sheet">${head}<div class="read">${esc(sheet.text ?? "")}</div>${
      anyChoices ? `<p class="hint-line">Circle the answer.</p>` : ""
    }${sheet.items
      .map((q, n) => `<p class="q">${n + 1}. ${esc(q)}</p>${under(n)}`)
      .join("")}${
      sheet.answers?.length
        ? `<div class="answers">For the tutor: ${sheet.answers.map((a, n) => `${n + 1}. ${esc(a)}`).join(" &nbsp; ")}</div>`
        : ""
    }</section>`;
  }
  return `<section class="sheet">${head}<div class="colour">${
    img ? `<img src="${esc(img)}" alt="">` : ""
  }<div class="outline">${esc(sheet.items[0] ?? input.card.topic)}</div></div></section>`;
}

/**
 * The composed look (F04 v1.1 stage 0), only in a deck that has one. A slide
 * carries its art direction as classes - sh-(corners), ac-(decoration),
 * ty-(type) - with its look (th-) and composition (V-); the palette is the
 * :root colours. Every size is in units of the slide's own box and scaled by
 * --fit, so the script can turn a long slide down before anything is cut.
 *
 * One spacing scale (--s1..--s5) and one type scale per look (--hd title,
 * --bd body, --sm small, --disp display, --num numerals). Fonts are system
 * fonts only, each with Chinese and Japanese fallbacks: nothing is fetched,
 * so the deck looks the same offline and behind any firewall.
 */
const ART_CSS = String.raw`
:root{--cjk:"PingFang SC","Hiragino Sans","Hiragino Kaku Gothic ProN","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC";
--sans:system-ui,-apple-system,"Segoe UI","Helvetica Neue",Arial,var(--cjk),sans-serif;
--round:"Nunito","Varela Round",ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold",system-ui,var(--cjk),sans-serif;
--serif:Georgia,"Iowan Old Style","Times New Roman","Songti SC","Noto Serif CJK SC","Noto Serif SC",serif;
--cond:"Avenir Next Condensed","Helvetica Neue Condensed","Roboto Condensed","Arial Narrow","Bahnschrift SemiCondensed",system-ui,var(--cjk),sans-serif}
.slide.art{--s1:1.2cqh;--s2:2.4cqh;--s3:3.6cqh;--s4:5.4cqh;--s5:8cqh;--px:6.4cqw;--py:6.4cqh;--top:13.5cqh;
--r:1.4cqh;--pill:1.2cqh;--hw:800;--ls:-.02em;--tt:none;--fh:var(--sans);--fb:var(--sans);
--hd:7.4cqh;--bd:4.3cqh;--sm:3.1cqh;--disp:12cqh;--num:11cqh;--g:1;--font:var(--fb);
display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;text-align:left;gap:calc(var(--s3)*var(--fit));
padding:var(--top) var(--px) var(--py);box-shadow:none;background:var(--panel);color:var(--ink);font-family:var(--fb);overflow:hidden}
.slide.art.scroll{overflow:auto}
.slide.art>*{position:relative;z-index:1;margin:0}
.slide.art::before,.slide.art::after{content:"";position:absolute;pointer-events:none;z-index:0}
.art.th-young{--hd:8.8cqh;--bd:5.3cqh;--sm:3.8cqh;--disp:14.5cqh;--num:11cqh;--g:1.3}
.art.th-primary{--hd:8cqh;--bd:4.8cqh;--sm:3.5cqh;--disp:13cqh;--num:11cqh;--g:1.1}
.art.th-teen{--hd:7.6cqh;--bd:4.6cqh;--sm:3.1cqh;--disp:13cqh;--num:13cqh;--g:.9}
.art.th-adult{--hd:6.8cqh;--bd:4.2cqh;--sm:2.9cqh;--disp:10.5cqh;--num:10cqh;--g:.8}
.art.ty-sans{--fh:var(--sans);--fb:var(--sans)}
.art.ty-rounded{--fh:var(--round);--fb:var(--round)}
.art.ty-serif-head{--fh:var(--serif);--hw:700;--ls:-.012em}
.art.ty-condensed-head{--fh:var(--cond);--hw:800;--ls:-.005em}
.art.sh-sharp{--r:0px;--pill:0px}.art.sh-soft{--r:1.4cqh;--pill:1.2cqh}.art.sh-round{--r:3.2cqh;--pill:99px}
/* The frame of every slide: what it is for (top left), its number (top right, teens and adults). */
.art>.part{position:absolute;top:5.4cqh;left:var(--px);display:flex;align-items:center;gap:1.2cqh;font-family:var(--fb);font-size:2.3cqh;font-weight:800;
letter-spacing:.16em;text-transform:uppercase;color:var(--accent);opacity:1;line-height:1}
.art>.part::before{content:"";width:1.3cqh;height:1.3cqh;border-radius:var(--pill);background:currentColor}
.art>.part:empty{display:none}
.art>.folio{position:absolute;top:5.4cqh;right:var(--px);font-size:2.3cqh;font-weight:700;letter-spacing:.12em;line-height:1;color:var(--ink);font-variant-numeric:tabular-nums}
.art.th-young>.folio,.art.th-primary>.folio,.art.V-split>.folio{display:none}
.art .head{display:flex;flex-direction:column;gap:calc(var(--s1)*var(--fit));flex:none;min-width:0}
.art .hd{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--hd)*var(--fit));line-height:1.06;letter-spacing:var(--ls);text-transform:var(--tt);
margin:0;overflow-wrap:anywhere;text-wrap:balance}
.art .lede{font-size:calc(var(--bd)*.9*var(--fit)*var(--m));line-height:1.32;color:var(--muted);margin:0;overflow-wrap:anywhere;max-width:82cqw;text-wrap:pretty}
.art .disp .hd{font-size:calc(var(--disp)*var(--fit));line-height:1}
.art .body{flex:1 0 auto;min-width:0;display:flex;align-items:flex-start;gap:calc(var(--s4)*var(--fit))}
/* Centred while there is room, from the top when there is not: nothing is ever pushed up out of sight. */
.slide.art .body>*{margin-top:auto;margin-bottom:auto}
.art .body.col,.art.V-rule .body,.art.V-page .body{flex-direction:column;align-items:stretch}
.slide.art .body.col>*,.slide.art.V-rule .body>*,.slide.art.V-page .body>*{margin-top:0;margin-bottom:0}
.slide.art .body.col>:first-child,.slide.art.V-rule .body>:first-child,.slide.art.V-page .body>:first-child{margin-top:auto}
.slide.art .body.col>:last-child,.slide.art.V-rule .body>:last-child,.slide.art.V-page .body>:last-child{margin-bottom:auto}
.art .more{font-size:calc(var(--sm)*var(--fit));font-weight:700;color:var(--muted);margin:0;flex:none}
.art li.more{background:none!important;border:0!important;box-shadow:none!important;padding-left:0}.art li.more::before{content:none!important}
.art .ic{display:inline-flex;color:var(--accent);flex:none}.art .ic svg{width:100%;height:100%;display:block}
.art .emo2{line-height:1;flex:none;white-space:nowrap}.art .emo2.pair{--pr:.58;letter-spacing:.04em}
/* Decoration, one kind per lesson (DeckArt.accent): behind the text, and never a colour text cannot be read on. */
.art.ac-bar .head::before{content:"";display:block;width:7cqw;height:1cqh;border-radius:var(--pill);background:var(--accent);margin-bottom:calc(var(--s2)*var(--fit))}
.art.ac-band::before{left:0;top:0;bottom:0;width:1.4cqw;background:var(--accent)}
.art.th-young.ac-band::before,.art.th-primary.ac-band::before{top:auto;right:0;width:auto;height:2.8cqh;background:var(--pop)}
.art.th-young.ac-band::after,.art.th-primary.ac-band::after{left:0;right:0;bottom:2.8cqh;height:1cqh;background:var(--accent)}
/* Shapes that run off the edge are backgrounds, not boxes: a box past the edge would make the slide scroll. */
.art.ac-dots::before{right:2.4cqw;top:3cqh;width:17cqw;height:21cqh;background-image:radial-gradient(var(--pop) 26%,transparent 28%);background-size:3.4cqh 3.4cqh;opacity:.6}
.art.ac-dots{background:radial-gradient(circle at 0 100%,color-mix(in srgb,var(--pop) 35%,var(--panel)) 17cqh,transparent calc(17cqh + 1px)),var(--panel)}
.art.ac-corner{background:radial-gradient(circle at 100% 0,var(--ground) 37cqh,transparent calc(37cqh + 1px)),var(--panel)}
.art.sh-sharp.ac-corner{background:linear-gradient(to bottom left,var(--ground) 15%,transparent calc(15% + 1px)),var(--panel)}
.art.ac-corner::after{right:24.5cqh;top:24.5cqh;width:3.4cqh;height:3.4cqh;border-radius:50%;background:var(--pop)}
.art.sh-sharp.ac-corner::after{display:none}
.art.V-split.ac-dots::before,.art.V-split.ac-corner::after{display:none}
/* Listen: the drawn speaker on the palette's button. */
.art .say{display:inline-flex;align-items:center;justify-content:center;gap:1.2cqh;align-self:flex-start;flex:none;border:0;border-radius:var(--pill);
background:var(--accent);color:var(--accent-ink);font-family:var(--fb);font-size:calc(var(--sm)*var(--fit));font-weight:800;line-height:1;
padding:calc(1.5cqh*var(--fit)) calc(2.8cqh*var(--fit))}
.art .harder .say{font-size:calc(var(--sm)*.9*var(--fit));padding:calc(1.2cqh*var(--fit)) calc(2.4cqh*var(--fit))}
.art .say .sico{display:inline-flex;width:1.25em;height:1.25em;color:inherit}
.art .say.mini{width:calc(5.4cqh*var(--fit));height:calc(5.4cqh*var(--fit));padding:0;align-self:center;font-size:calc(2.6cqh*var(--fit))}
.art.sh-round .say.mini{border-radius:50%}
.art .say.mini .sico{width:1.3em;height:1.3em}
.art.th-young .say:not(.mini){font-size:calc(4.2cqh*var(--fit));padding:calc(1.9cqh*var(--fit)) calc(3.8cqh*var(--fit))}
.art .harder{display:flex;flex-direction:column;align-items:flex-start;gap:calc(var(--s1)*var(--fit));flex:none;max-width:100%;text-align:left;
background:var(--panel);color:var(--ink);border:.4cqh solid var(--accent);border-radius:var(--r);padding:calc(var(--s2)*var(--fit)) calc(var(--s3)*var(--fit))}
.art .harder .tag{font-size:calc(2.3cqh*var(--fit));font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
.art .harder .t2{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--hd)*.66*var(--fit));line-height:1.1;margin:0;overflow-wrap:anywhere}
.art .harder .x{font-size:calc(var(--bd)*.84*var(--fit));line-height:1.3;margin:0;max-width:none;overflow-wrap:anywhere}
/* focus: hero - one big idea in the middle; teens and adults read it as a cover, left and low. */
.art.V-hero{justify-content:center;align-items:center;text-align:center}
.art.V-hero .head{align-items:center}.art.V-hero .lede{max-width:72cqw}.art.V-hero .say,.art.V-hero .harder{align-self:center}
.art .stage{display:grid;place-items:center;flex:none}
.art .stage.blob{width:calc(36cqh*var(--g)*var(--fit));height:calc(36cqh*var(--g)*var(--fit));border-radius:50%;background:var(--soft);box-shadow:0 0 0 2.2cqh var(--ground)}
.art.sh-sharp .stage.blob{border-radius:0}
.art .stage .emo2{font-size:calc(21cqh*var(--g)*var(--fit)*var(--pr,1))}
.art .stage .ic{width:calc(19cqh*var(--g)*var(--fit));height:calc(19cqh*var(--g)*var(--fit))}
.art .stage img{max-height:calc(44cqh*var(--fit));max-width:62cqw;border-radius:var(--r);object-fit:contain;background:#fff}
.art.V-hero.th-teen,.art.V-hero.th-adult{align-items:flex-start;text-align:left;justify-content:flex-end;padding-bottom:11cqh}
.art.V-hero.th-teen .head,.art.V-hero.th-adult .head{align-items:flex-start}
.art.V-hero.th-teen .say,.art.V-hero.th-adult .say,.art.V-hero.th-teen .harder,.art.V-hero.th-adult .harder{align-self:flex-start}
.art.V-hero.th-teen .stage.blob,.art.V-hero.th-adult .stage.blob{width:auto;height:auto;background:none;box-shadow:none}
.art.V-hero.th-teen .stage .ic,.art.V-hero.th-adult .stage .ic{width:calc(15cqh*var(--fit));height:calc(15cqh*var(--fit))}
.art.V-hero.th-teen .stage .emo2,.art.V-hero.th-adult .stage .emo2{font-size:calc(13cqh*var(--fit)*var(--pr,1))}
/* focus: split - the words on the left, the picture on a full-height panel on the right. */
.art.V-split{justify-content:center;padding-right:calc(44cqw + var(--px))}
.art .copy{display:flex;flex-direction:column;gap:calc(var(--s3)*var(--fit));min-width:0}
.art .copy .hd{font-size:calc(var(--hd)*1.18*var(--fit))}
.art .media{position:absolute;top:0;right:0;bottom:0;width:44cqw;background:var(--soft);display:grid;place-items:center;overflow:hidden}
.art.sh-round .media,.art.sh-soft .media{top:4.4cqh;bottom:4.4cqh;right:2.6cqw;width:41cqw;border-radius:calc(var(--r)*1.6)}
.art .media img{max-width:86%;max-height:84%;object-fit:contain;border-radius:var(--r);background:#fff}
.art .media .emo2{font-size:calc(34cqh*var(--g)*var(--pr,1))}
.art .media .ic{width:30cqh;height:30cqh}
.art.th-teen .media,.art.th-adult .media{background:var(--accent)}
.art.th-teen .media .ic,.art.th-adult .media .ic{color:var(--accent-ink)}
/* focus: statement - a short line set large on the lesson's strong colour. */
.art.V-statement{justify-content:center;align-items:center;text-align:center;background:var(--accent);color:var(--accent-ink)}
.art.V-statement.th-teen,.art.V-statement.th-adult{background:var(--deep);color:var(--deep-ink);align-items:flex-start;text-align:left}
.art.V-statement>.part,.art.V-statement>.folio{color:inherit}
.art.V-statement .head{align-items:inherit}
.art.V-statement .disp .hd{font-size:calc(var(--disp)*1.15*var(--fit))}
.art.V-statement .head::before{background:currentColor!important}
.art.V-statement .ic{color:inherit}.art.V-statement .sv.ic{width:calc(12cqh*var(--fit));height:calc(12cqh*var(--fit))}
.art.V-statement .sv.emo2{font-size:calc(14cqh*var(--g)*var(--fit)*var(--pr,1))}
.art.V-statement img.sv{max-height:calc(32cqh*var(--fit));max-width:50cqw;object-fit:contain;border-radius:var(--r);background:#fff}
.art.V-statement .say{background:var(--panel);color:var(--ink);align-self:inherit}
.art.V-statement .harder{align-self:inherit}
.art.V-statement.ac-band::before,.art.V-statement.ac-band::after{background:var(--pop)}
.art.V-statement.ac-dots::before{opacity:.45}
/* Lists with the palette's marker. */
.art .pts2{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit));flex:1 1 0;min-width:0}
.art .pts2 li{position:relative;padding-left:1.25em;font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere}
.art .pts2 li::before{content:"";position:absolute;left:.1em;top:.4em;width:.52em;height:.52em;border-radius:var(--pill);background:var(--accent)}
.art .pts2.dense li{font-size:calc(var(--bd)*.84*var(--fit)*var(--m))}
.art.L-recap .pts2 li::before{content:"\2713";top:.05em;width:auto;height:auto;background:none;color:var(--accent);font-weight:900}
.art .tile{flex:none;display:grid;place-items:center;width:calc(38cqh*var(--g)*var(--fit));height:calc(38cqh*var(--g)*var(--fit));max-width:36cqw;background:var(--soft);border-radius:var(--r)}
.art .tile.emo2{font-size:calc(19cqh*var(--g)*var(--fit)*var(--pr,1))}
.art .tile.ic{padding:calc(9cqh*var(--g)*var(--fit))}
.art img.tile{width:auto;height:auto;max-height:calc(48cqh*var(--fit));max-width:36cqw;object-fit:contain;background:#fff}
/* concept: steps - big numerals over a rule, a column a step. */
.art .steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:calc(var(--s4)*var(--fit));width:100%}
.art .steps li{display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit));min-width:0}
.art .steps .num{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--num)*var(--fit));line-height:.9;color:var(--accent);font-variant-numeric:tabular-nums}
.art .steps .num::after{content:"";display:block;height:.5cqh;margin-top:calc(var(--s2)*var(--fit));background:linear-gradient(to right,var(--accent) 30%,var(--line) 30%)}
.art .steps .tx{font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere}
.art.th-young .steps .num,.art.th-primary .steps .num{display:grid;place-items:center;width:1.6em;height:1.6em;border-radius:var(--pill);background:var(--accent);color:var(--accent-ink);font-size:calc(var(--num)*.6*var(--fit))}
.art.sh-round.th-young .steps .num,.art.sh-round.th-primary .steps .num{border-radius:50%}
.art.th-young .steps .num::after,.art.th-primary .steps .num::after{content:none}
.art.th-young .steps li,.art.th-primary .steps li{background:var(--soft);border-radius:var(--r);padding:calc(var(--s3)*var(--fit))}
/* Cards: concept points, discussion prompts, recap. */
.art .cards2{display:grid;grid-template-columns:repeat(var(--c),minmax(0,1fr));gap:calc(var(--s3)*var(--fit));width:100%}
.art .cards2 .cd{display:flex;flex-direction:column;justify-content:flex-start;gap:calc(var(--s2)*var(--fit));min-width:0;background:var(--soft);border-radius:var(--r);
padding:calc(var(--s3)*var(--fit));min-height:calc(22cqh*var(--fit))}
.art .cards2 .k{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--num)*.55*var(--fit));line-height:1;color:var(--accent);font-variant-numeric:tabular-nums}
.art .cards2 .tx{font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.28;font-weight:600;overflow-wrap:anywhere}
.art .cards2.quote .k{font-family:Georgia,"Times New Roman",serif;font-size:calc(var(--num)*.9*var(--fit));line-height:.7;height:.42em}
.art.th-teen .cards2 .cd,.art.th-adult .cards2 .cd{background:var(--panel);border-top:.7cqh solid var(--accent);box-shadow:inset 0 0 0 .25cqh var(--line)}
.art.th-teen.sh-sharp .cards2 .cd,.art.th-adult.sh-sharp .cards2 .cd{box-shadow:none;background:var(--soft)}
/* concept: rule - the rule on the strong colour, its examples as chips below. */
.art .rulebox{display:flex;flex-direction:column;gap:calc(var(--s1)*var(--fit));background:var(--deep);color:var(--deep-ink);border-radius:var(--r);padding:calc(var(--s4)*var(--fit))}
.art.th-young .rulebox,.art.th-primary .rulebox{background:var(--accent);color:var(--accent-ink)}
.art .rulebox .tag{font-size:calc(var(--sm)*.78*var(--fit));font-weight:800;letter-spacing:.16em;text-transform:uppercase}
.art .rulebox .rx{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--hd)*.78*var(--fit));line-height:1.14;margin:0;overflow-wrap:anywhere}
.art .ex{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:calc(var(--s2)*var(--fit))}
.art .ex li{background:var(--soft);border-radius:var(--pill);padding:calc(1.3cqh*var(--fit)) calc(2.8cqh*var(--fit));font-size:calc(var(--bd)*.92*var(--fit)*var(--m));line-height:1.25;overflow-wrap:anywhere;
box-shadow:inset .6cqh 0 0 var(--accent)}
.art.sh-round .ex li{box-shadow:none}
/* vocab: grid - word cards. */
.art .terms2{display:grid;grid-template-columns:repeat(var(--cols,3),minmax(0,1fr));gap:calc(var(--s3)*var(--fit)*var(--tk));width:100%;--tk:1}
.art .terms2.dense{--tk:.8}.art .terms2.denser{--tk:.64}
.art .term2{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:calc(var(--s1)*var(--fit)*var(--tk));min-width:0;
background:var(--soft);border-radius:var(--r);padding:calc(var(--s3)*var(--fit)*var(--tk)) calc(var(--s2)*var(--fit))}
.art .term2 .tg.emo2{font-size:calc(11cqh*var(--g)*var(--fit)*var(--tk)*var(--pr,1))}
.art .term2 .tw{font-family:var(--fh);font-weight:var(--hw);font-size:calc(5.6cqh*var(--fit)*var(--m)*var(--tk));line-height:1.06;overflow-wrap:anywhere;max-width:100%}
.art .term2 .tm{font-size:calc(var(--sm)*var(--fit)*var(--m)*var(--tk));line-height:1.25;color:var(--muted);overflow-wrap:anywhere;max-width:100%}
.art .term2 .say.mini{position:absolute;top:calc(1.4cqh*var(--tk));right:calc(1.4cqh*var(--tk));width:calc(4.8cqh*var(--fit)*var(--tk));height:calc(4.8cqh*var(--fit)*var(--tk))}
.art.th-teen .term2,.art.th-adult .term2{align-items:flex-start;text-align:left;justify-content:flex-end;min-height:calc(20cqh*var(--fit)*var(--tk));border-bottom:.7cqh solid var(--accent)}
/* vocab: rows - a glossary, word and meaning on one line. */
.art .vrows{display:flex;flex-direction:column;width:100%}
.art .vr{display:grid;grid-template-columns:calc(8cqh*var(--fit)) minmax(0,.85fr) minmax(0,1.6fr) auto;align-items:center;column-gap:calc(var(--s3)*var(--fit));
padding:calc(var(--s2)*var(--fit)) 0;border-bottom:.3cqh solid var(--line)}
.art .vrows.plain .vr{grid-template-columns:minmax(0,.85fr) minmax(0,1.6fr) auto}
.art .vr:first-child{border-top:.3cqh solid var(--line)}
.art .vr .vg{display:grid;place-items:center;font-size:calc(6cqh*var(--fit))}
.art .vr .vg.ic{width:calc(6cqh*var(--fit));height:calc(6cqh*var(--fit))}
.art .vr .tw{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--bd)*1.12*var(--fit)*var(--m));line-height:1.1;overflow-wrap:anywhere}
.art .vr .tm{font-size:calc(var(--bd)*.88*var(--fit)*var(--m));line-height:1.3;color:var(--muted);overflow-wrap:anywhere}
.art .vrows.dense .vr{padding:calc(1.3cqh*var(--fit)) 0}
.art .vrows.dense .tw{font-size:calc(var(--bd)*.95*var(--fit)*var(--m))}.art .vrows.dense .tm{font-size:calc(var(--bd)*.78*var(--fit)*var(--m))}
/* vocab: spotlight - one to three words, each as large as the slide allows. */
.art .spot{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:calc(var(--s5)*var(--fit));width:100%;--sz:1}
.art .spot.n1{--sz:1.5}.art .spot.n2{--sz:1.15}
.art .sp{display:flex;flex-direction:column;align-items:center;text-align:center;gap:calc(var(--s2)*var(--fit));min-width:0}
.art .sp .sg{display:grid;place-items:center;width:calc(20cqh*var(--sz)*var(--g)*var(--fit));height:calc(20cqh*var(--sz)*var(--g)*var(--fit));border-radius:50%;background:var(--soft)}
.art.sh-sharp .sp .sg{border-radius:0}
.art .sp .sg.emo2{font-size:calc(11cqh*var(--sz)*var(--g)*var(--fit)*var(--pr,1))}
.art .sp .sg.ic{padding:calc(4.4cqh*var(--sz)*var(--fit))}
.art .sp .tw{font-family:var(--fh);font-weight:var(--hw);font-size:calc(7cqh*var(--sz)*var(--fit)*var(--m));line-height:1;letter-spacing:var(--ls);overflow-wrap:anywhere;max-width:100%}
.art .sp .tm{font-size:calc(var(--bd)*.9*var(--fit)*var(--m));line-height:1.3;color:var(--muted);overflow-wrap:anywhere;max-width:100%}
.art.th-teen .sp,.art.th-adult .sp{align-items:flex-start;text-align:left;border-top:.7cqh solid var(--accent);padding-top:calc(var(--s3)*var(--fit))}
.art.th-teen .sp .sg,.art.th-adult .sp .sg{width:auto;height:auto;background:none;padding:0}
.art.th-teen .sp .sg.ic,.art.th-adult .sp .sg.ic{width:calc(8cqh*var(--sz)*var(--fit));height:calc(8cqh*var(--sz)*var(--fit))}
.art.th-teen .sp .say,.art.th-adult .sp .say{align-self:flex-start}
/* reading: cols - the text as a page, the questions beside it. */
.art.L-reading .body{align-items:stretch}
.art .page{flex:1.7 1 0;min-width:0;display:flex;align-items:center;background:var(--soft);border-radius:var(--r);padding:calc(var(--s3)*var(--fit)) calc(var(--s4)*var(--fit))}
.art .pass2{margin:0;font-size:calc(var(--bd)*var(--fit)*var(--m)*var(--pk,1));line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.art .page.long{--pk:.86}.art .page.longer{--pk:.72}
.art.th-teen .pass2,.art.th-adult .pass2{font-family:var(--serif)}
.art .qs2{flex:1 1 0;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:calc(var(--s2)*var(--fit))}
.art .lbl{margin:0;font-size:calc(var(--sm)*.8*var(--fit));font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
.art .qn{list-style:none;margin:0;padding:0;counter-reset:q;display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit))}
.art .qn li{counter-increment:q;display:grid;grid-template-columns:1.3em minmax(0,1fr);gap:calc(var(--s1)*var(--fit));font-size:calc(var(--bd)*.9*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere}
.art .qn li::before{content:counter(q);font-family:var(--fh);font-weight:var(--hw);color:var(--accent)}
.art .qn.dense li{font-size:calc(var(--bd)*.78*var(--fit)*var(--m))}
/* reading: page - the text alone, set like a book page with a drop capital. */
.art.V-page .body{align-items:center}
.art.V-page .page{flex:none;width:100%;max-width:76cqw;background:none;border-radius:0;padding:0 0 0 calc(var(--s3)*var(--fit));box-shadow:inset .6cqh 0 0 var(--accent)}
.art.V-page .pass2{font-size:calc(var(--bd)*1.1*var(--fit)*var(--m)*var(--pk,1));line-height:1.55}
.art.V-page .pass2::first-letter{float:left;font-family:var(--fh);font-weight:var(--hw);color:var(--accent);font-size:3.1em;line-height:.82;margin:.08em .1em 0 0}
.art.V-page .qs2{flex:none;width:100%;max-width:76cqw}
.art.V-page .qn{flex-direction:row;flex-wrap:wrap;gap:calc(var(--s1)*var(--fit)) calc(var(--s4)*var(--fit))}
.art.V-page .qn li{display:flex;gap:.5em}
/* dialogue: chat - speech bubbles, the first speaker left, the other right. */
.art .chat2{display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit));width:100%}
.art .ln2{display:flex;align-items:center;gap:calc(var(--s2)*var(--fit));max-width:84%;min-width:0}
.art .chat2 .ln2.b{align-self:flex-end;flex-direction:row-reverse}
.art .chat2 .who{flex:none;max-width:18cqw;padding:calc(.8cqh*var(--fit)) calc(1.6cqh*var(--fit));border-radius:var(--pill);background:var(--deep);color:var(--deep-ink);
font-size:calc(var(--sm)*.72*var(--fit));font-weight:800;letter-spacing:.08em;text-transform:uppercase;line-height:1.1;overflow-wrap:anywhere;text-align:center}
.art .chat2 .ln2.a .who{background:var(--accent);color:var(--accent-ink)}
.art .bub{min-width:0;background:var(--soft);border-radius:var(--r);padding:calc(1.2cqh*var(--fit)) calc(2.4cqh*var(--fit));
font-size:calc(var(--bd)*.94*var(--fit)*var(--m));line-height:1.25;overflow-wrap:anywhere}
.art .chat2 .ln2.a .bub{border-bottom-left-radius:.5cqh}
.art .chat2 .ln2.b .bub{background:var(--panel);box-shadow:inset 0 0 0 .35cqh var(--accent);border-bottom-right-radius:.5cqh}
.art .chat2 .say.mini{background:none;color:var(--accent);box-shadow:inset 0 0 0 .3cqh var(--line);width:calc(4.6cqh*var(--fit));height:calc(4.6cqh*var(--fit))}
.art .chat2.dense .bub{font-size:calc(var(--bd)*.8*var(--fit)*var(--m));padding:calc(.9cqh*var(--fit)) calc(2cqh*var(--fit))}
.art .chat2.dense{gap:calc(var(--s1)*var(--fit))}
/* dialogue: script - names in a column, lines beside them, like a play. */
.art .script{display:grid;grid-template-columns:auto minmax(0,1fr) auto;column-gap:calc(var(--s4)*var(--fit));width:100%}
.art .script .ln2{display:contents}
.art .script .who,.art .script .lt{padding:calc(var(--s2)*var(--fit)) 0;border-bottom:.25cqh solid var(--line)}
.art .script .who{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--bd)*.74*var(--fit));letter-spacing:.08em;text-transform:uppercase;color:var(--accent);text-align:right;line-height:1.75}
.art .script .ln2.b .who{color:var(--ink)}
.art .script .lt{font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere}
.art .script .say.mini{background:none;color:var(--accent);box-shadow:inset 0 0 0 .3cqh var(--line)}
.art .script.dense .who,.art .script.dense .lt{padding:calc(1.1cqh*var(--fit)) 0}
.art .script.dense .lt{font-size:calc(var(--bd)*.82*var(--fit)*var(--m))}
/* compare: table. */
.art .cmp2{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;border-radius:var(--r);overflow:hidden}
.art .cmp2 th{background:var(--deep);color:var(--deep-ink);font-family:var(--fh);font-weight:var(--hw);text-align:left;font-size:calc(var(--bd)*.86*var(--fit)*var(--m));
padding:calc(1.8cqh*var(--fit)) calc(2.6cqh*var(--fit));line-height:1.2;overflow-wrap:anywhere}
.art.th-young .cmp2 th,.art.th-primary .cmp2 th{background:var(--accent);color:var(--accent-ink)}
.art .cmp2 td{padding:calc(1.6cqh*var(--fit)) calc(2.6cqh*var(--fit));font-size:calc(var(--bd)*.9*var(--fit)*var(--m));line-height:1.25;vertical-align:top;overflow-wrap:anywhere;border-bottom:.25cqh solid var(--line)}
.art .cmp2 tbody tr:nth-child(odd) td{background:var(--soft)}
.art .cmp2 td:first-child{font-weight:700}
.art .cmp2.dense th,.art .cmp2.dense td{font-size:calc(var(--bd)*.74*var(--fit)*var(--m));padding:calc(1cqh*var(--fit)) calc(1.8cqh*var(--fit))}
/* compare: versus - two sides, paired row by row, an arrow between. */
.art .vs{display:grid;grid-template-columns:minmax(0,1fr) calc(10cqh*var(--fit)) minmax(0,1fr);grid-template-rows:repeat(var(--r2),auto);width:100%}
.art .vs .va,.art .vs .vb{padding:calc(var(--s2)*var(--fit)) calc(var(--s4)*var(--fit));font-size:calc(var(--bd)*1.05*var(--fit)*var(--m));line-height:1.25;overflow-wrap:anywhere}
.art .vs .va{grid-column:1;background:var(--soft)}
.art .vs .vb{grid-column:3;background:var(--accent);color:var(--accent-ink);font-weight:600}
.art .vs .vh{font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--hd)*.74*var(--fit));line-height:1.1}
.art .vs .top{border-top-left-radius:var(--r);border-top-right-radius:var(--r);padding-top:calc(var(--s4)*var(--fit))}
.art .vs .end{border-bottom-left-radius:var(--r);border-bottom-right-radius:var(--r);padding-bottom:calc(var(--s4)*var(--fit))}
.art .vs .va.row{box-shadow:inset 0 .25cqh 0 var(--line)}.art .vs .vb.row{box-shadow:inset 0 .25cqh 0 rgba(255,255,255,.28)}
.art .vs .vm{grid-column:2;grid-row:1/-1;align-self:center;justify-self:center;display:grid;place-items:center;width:calc(7.4cqh*var(--fit));height:calc(7.4cqh*var(--fit));
border-radius:50%;background:var(--panel);box-shadow:0 0 0 .5cqh var(--line)}
.art.sh-sharp .vs .vm{border-radius:0}
.art .vs .vm::before{content:"";width:2.2cqh;height:2.2cqh;border-top:.55cqh solid var(--accent);border-right:.55cqh solid var(--accent);transform:translateX(-.4cqh) rotate(45deg)}
/* discussion: list - numbered prompts on rules. */
.art .prom{list-style:none;margin:0;padding:0;counter-reset:p;display:flex;flex-direction:column;flex:1 1 0;min-width:0}
.art .prom li{counter-increment:p;display:grid;grid-template-columns:calc(var(--num)*.8*var(--fit)) minmax(0,1fr);align-items:baseline;column-gap:calc(var(--s2)*var(--fit));
padding:calc(var(--s2)*var(--fit)) 0;border-bottom:.25cqh solid var(--line);font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;overflow-wrap:anywhere}
.art .prom li:first-child{border-top:.25cqh solid var(--line)}
.art .prom li::before{content:counter(p,decimal-leading-zero);font-family:var(--fh);font-weight:var(--hw);color:var(--accent);font-size:1.25em;line-height:1}
.art .prom.dense li{font-size:calc(var(--bd)*.84*var(--fit)*var(--m))}
/* discussion: lead - one question as large as a headline. */
.art.V-lead .hd{font-size:calc(var(--hd)*.62*var(--fit));color:var(--accent);letter-spacing:.02em}
.art.V-lead.ac-bar .head::before{display:none}
.art .lead{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:calc(var(--s3)*var(--fit))}
.art .lead::before{content:"\201C";font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:calc(var(--num)*1.5*var(--fit));line-height:.62;height:.36em;color:var(--accent)}
.art .lead .q1{margin:0;font-family:var(--fh);font-weight:var(--hw);font-size:calc(var(--hd)*1.08*var(--fit)*var(--m));line-height:1.12;letter-spacing:var(--ls);overflow-wrap:anywhere;text-wrap:balance}
.art .lead .q2{margin:0;padding-top:calc(var(--s3)*var(--fit));border-top:.3cqh solid var(--line);font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.3;color:var(--muted);overflow-wrap:anywhere}
/* recap: checklist. */
.art .checks{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(var(--c,1),minmax(0,1fr));gap:calc(var(--s2)*var(--fit)) calc(var(--s3)*var(--fit));width:100%}
.art .checks li{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:calc(var(--s2)*var(--fit));background:var(--soft);border-radius:var(--r);
padding:calc(var(--s2)*var(--fit)) calc(var(--s3)*var(--fit));font-size:calc(var(--bd)*var(--fit)*var(--m));line-height:1.28;font-weight:600;overflow-wrap:anywhere}
.art .checks li::before{content:"\2713";display:grid;place-items:center;width:1.6em;height:1.6em;border-radius:var(--pill);background:var(--accent);color:var(--accent-ink);font-size:.78em;font-weight:900}
.art.sh-round .checks li::before{border-radius:50%}
/* check without the live script: the task, styled to match. */
.art .chk{flex:1 1 0;display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit));min-width:0}
.art .chk .lede{color:var(--ink)}
.art .chk .how{color:var(--accent);font-size:calc(var(--sm)*var(--fit));font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.art .rounds{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:calc(var(--s2)*var(--fit))}
.art .rounds li{background:var(--soft);border-radius:var(--r);padding:calc(var(--s2)*var(--fit)) calc(var(--s3)*var(--fit));font-size:calc(var(--bd)*.92*var(--fit)*var(--m));line-height:1.3}
.art .opts span{border-radius:var(--pill);border-width:.3cqh}
/* The printed sheets stay black on white; only the heading's rule and the type follow the lesson. */
.sheets.art .sheet h3{border-bottom:2pt solid var(--accent);padding-bottom:2mm}
.sheets.art.ty-serif-head .sheet h3{font-family:var(--serif)}
.sheets.art.ty-rounded .sheet{font-family:var(--round)}
`;
