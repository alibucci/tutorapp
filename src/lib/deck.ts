import { videoSearchUrl } from "./planShared";
import { type GameStyle } from "./gameStyles";
import { LIVE_SCRIPT, type DeckLive } from "./deckLive";
import { deckPalette, isDeckTheme } from "./deckTheme";
import { SLIDE_LAYOUTS, type DeckTheme, type PlanCard, type Sheet, type Slide, type VideoIdea } from "./types";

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
 */

export type DeckInput = {
  title: string;
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  slides: Slide[];
  sheets: Sheet[];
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
function slideData(s: Slide, input: DeckInput) {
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
  return {
    id: s.id,
    part: s.part,
    title: s.title,
    text: s.text ?? "",
    say: s.say ?? "",
    emoji: s.emoji ?? "",
    image: s.image ? input.imageSrc(s.image) ?? "" : s.art ? input.artSrc?.(s.art) ?? "" : "",
    notes: s.notes ?? "",
    harder: s.harder ?? null,
    ...(layout && { layout }),
    ...(points && { points }),
    ...(terms.length && { terms }),
    ...(passage && { passage }),
    ...(lines.length && { lines }),
    ...(rows.length && { table: { head, rows } }),
    ...(s.check && typeof s.check === "object" && { check: s.check }),
    ...(answers && { answers }),
  };
}

/** The live script as a script element's content: nothing in it can end the element early. */
const scriptText = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");

export function renderDeck(input: DeckInput): string {
  // Text sits on the panel colour, checked to read at 4.5:1; so does the
  // tint cards and table rows sit on.
  const p = deckPalette(input.style.palette);
  const theme: DeckTheme | undefined = isDeckTheme(input.theme) ? input.theme : undefined;
  const slides = input.slides.map((s) => slideData(s, input));
  const data = { title: input.title, slides, ...(theme && { theme }) };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(input.title)}</title>
<style>
:root{--ground:${p.ground};--panel:${p.panel};--ink:${p.ink};--accent:${p.accent};--accent-ink:${p.accentInk};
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
/* Looks (F04 PG-03). Without one, the slide is the one every deck had. */
.slide.th-young{--hd:8.6cqh;--bd:5.2cqh;--sm:3.9cqh;--rad:3cqh;--emo:1.25}
.slide.th-young .pic{max-height:52cqh;max-width:76cqw}.slide.th-young .emo{font-size:26cqh}
.slide.th-young.online .emo{font-size:30cqh}.slide.th-young.online .pic{max-height:44cqh}.slide.th-young.up .emo{font-size:11cqh}.slide.th-young.up .pic{max-height:22cqh}
.slide.th-young .say{font-size:5.2cqh;padding:1.8cqh 4.6cqh}.slide.th-young .harder .say{font-size:3.8cqh}.slide.th-young .say.mini{font-size:calc(3.4cqh*var(--fit));padding:.8cqh 1.8cqh}
.lay.th-young img.vis{max-height:calc(54cqh*var(--fit));max-width:40cqw}
.slide.th-primary{--hd:7.6cqh;--bd:4.6cqh;--sm:3.5cqh;--rad:2.4cqh;--emo:1.05}
.lay.th-primary .hd::after{content:"";display:block;width:10cqw;height:.8cqh;border-radius:99px;background:var(--accent);margin:1.2cqh auto 0}
.slide.th-teen,.slide.th-adult{--font:var(--font-ed);--hal:left}
.slide.th-teen{--hd:7.2cqh;--bd:4.2cqh;--sm:3.2cqh;--rad:1.2cqh;--emo:.7;box-shadow:inset 1.4cqw 0 0 var(--accent)}
.slide.th-adult{--hd:6.4cqh;--bd:3.9cqh;--sm:3cqh;--rad:.8cqh;--emo:.5;box-shadow:inset 0 0 0 .5cqh var(--ground)}
.slide.th-teen .part,.slide.th-adult .part{opacity:1;font-weight:700;letter-spacing:.12em;font-size:2.3cqh}
.slide.th-teen .part::after,.slide.th-adult .part::after{content:"";display:block;width:5cqw;height:.5cqh;background:var(--accent);margin-top:1cqh}
.slide.th-teen:not(.lay),.slide.th-adult:not(.lay){display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:center;justify-items:start;text-align:left;column-gap:5cqw;row-gap:2.5cqh;padding:9cqh 7cqw 6cqh}
.slide.th-teen:not(.lay)>.pic,.slide.th-teen:not(.lay)>.emo,.slide.th-adult:not(.lay)>.pic,.slide.th-adult:not(.lay)>.emo{grid-column:2;grid-row:1/span 4;align-self:center}
.slide.th-teen:not(.lay)>:not(.pic):not(.emo):not(.part),.slide.th-adult:not(.lay)>:not(.pic):not(.emo):not(.part){grid-column:1}
.slide.th-teen .t{font-size:10cqh;letter-spacing:-.015em}.slide.th-teen .x{font-size:5.2cqh;max-width:none}
.slide.th-teen.online .t{font-size:12cqh}.slide.th-teen.online .x{font-size:6.2cqh}
.slide.th-teen.up .t{font-size:7.4cqh}.slide.th-teen.up .x{font-size:4.4cqh}
.slide.th-adult .t{font-size:8.4cqh;font-weight:700;letter-spacing:-.01em}.slide.th-adult .x{font-size:4.6cqh;max-width:none}
.slide.th-adult.online .t{font-size:10cqh}.slide.th-adult.online .x{font-size:5.4cqh}
.slide.th-adult.up .t{font-size:6.4cqh}.slide.th-adult.up .x{font-size:3.8cqh}
.slide.th-teen .emo{font-size:16cqh}.slide.th-adult .emo{font-size:12cqh}
.slide.th-teen .pic,.slide.th-adult .pic{max-height:60cqh;max-width:40cqw;border-radius:var(--rad)}
.slide.th-teen.up .emo,.slide.th-adult.up .emo{font-size:9cqh}.slide.th-teen.up .pic,.slide.th-adult.up .pic{max-height:30cqh}
.slide.th-teen .say,.slide.th-adult .say{border-radius:1cqh;align-self:start;justify-self:start}
.slide.th-teen .harder,.slide.th-adult .harder{align-items:flex-start;max-width:100%;border-radius:var(--rad)}
.lay.th-adult .hd{font-weight:700}.lay.th-adult .term .te{display:none}.lay.th-adult .pass{font-family:var(--font-serif)}
.lay.th-teen .say:not(.mini),.lay.th-adult .say:not(.mini){align-self:flex-start}
.lay.th-teen .body,.lay.th-adult .body{justify-content:flex-start}
.lay.th-teen .main,.lay.th-adult .main{flex:1 1 0}
.slide.lay.th-teen,.slide.lay.th-adult{padding:11cqh 7cqw 6cqh}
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
<div class="sheets${theme ? ` th-${theme}` : ""}">${input.sheets.map((s) => renderSheet(s, input)).join("")}</div>
<script type="application/json" id="deck">${safeJson(data)}</script>
${input.live ? `<script>window.ALOUDLI_LIVE=${safeJson(input.live)};</script>\n` : ""}${LIVE_SCRIPT ? `<script data-live>${scriptText(LIVE_SCRIPT)}</script>\n` : ""}<script>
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
  function fit(el){
    if(!el||!el.classList||!el.classList.contains("lay")||!el.clientHeight)return;
    var f=1;el.style.setProperty("--fit","1");el.classList.remove("scroll");
    while((el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)&&f>.56){f=Math.round((f-.06)*100)/100;el.style.setProperty("--fit",String(f))}
    if(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)el.classList.add("scroll");
  }
  function layEl(doc,s,L,el,withUp){
    if(s.title||(L==="check"&&s.check.exercise.title))el.appendChild(e(doc,"p","hd",s.title||s.check.exercise.title));
    if(s.text&&L!=="check")el.appendChild(e(doc,"p","lede",s.text));
    el.appendChild(DRAW[L](doc,s));
    var say=s.say||(L==="reading"?s.passage:"");if(say&&L!=="check")el.appendChild(sayBtn(doc,say));
    if(withUp&&s.harder){var hd=e(doc,"div","harder");hd.appendChild(e(doc,"div","tag","Harder"));
      if(s.harder.title)hd.appendChild(e(doc,"p","t2",s.harder.title));if(s.harder.text)hd.appendChild(e(doc,"p","x",s.harder.text));
      if(s.harder.say)hd.appendChild(sayBtn(doc,s.harder.say));el.appendChild(hd)}
    return el;
  }
  function slideEl(doc,k,withUp){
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
    return el;
  }
  // role: "tutor" for the tutor's own slide, "child" for whatever the class
  // sees (the child's window, full screen here); none for the small "next"
  // preview, which never runs a live check.
  function put(box,doc,k,withUp,role){
    var s=S[k],L=live();
    if(role&&L&&s&&kind(s)==="check"){
      // The live script owns this box: the deck draws nothing else in it.
      var el=doc.createElement("div");el.className="slide "+mode+TH+" L-check live";if(s.id)el.setAttribute("data-slide",s.id);
      box.replaceChildren(el);
      try{L.draw(doc,el,s,role);return}catch(x){}
    }
    box.replaceChildren(slideEl(doc,k,withUp));fit(box.firstChild);
  }
  function refit(){[document.getElementById("cur"),document.getElementById("nextf"),document.getElementById("here"),
    child&&!child.closed?child.document.getElementById("screen"):null].forEach(function(b){if(b)fit(b.firstChild)})}
  function draw(){
    document.getElementById("cur").classList.toggle("tall",!!(live()&&S[i]&&kind(S[i])==="check"));
    put(document.getElementById("cur"),document,i,up,"tutor");
    var has=!!(S[i]&&S[i].harder),ub=document.getElementById("up");
    ub.hidden=!has;ub.classList.toggle("on",up);ub.innerHTML=up?"Easier &#9660;":"Harder &#9650;";
    document.getElementById("uphint").hidden=!has;
    var n=document.getElementById("nextf");if(i+1<S.length)put(n,document,i+1);else n.replaceChildren(h("div","slide "+mode+TH,"End of the lesson"));
    // The tutor's notes and expected answers: on this page only, never on a slide.
    var nt=document.getElementById("notes"),cs=S[i];
    nt.textContent=(cs&&cs.notes)||"No notes for this slide.";
    if(cs&&cs.answers&&cs.answers.length){var ab=h("div","ans");ab.appendChild(h("b",null,"Answers"));var ol=h("ol");
      cs.answers.forEach(function(a){ol.appendChild(h("li",null,a))});ab.appendChild(ol);nt.appendChild(ab)}
    document.getElementById("count").textContent=(i+1)+" / "+S.length;
    var here=document.getElementById("here");if(!here.hidden)put(here,document,i,up,"child");
    if(child&&!child.closed){var box=child.document.getElementById("screen");if(box)put(box,child.document,i,up,"child")}
    document.querySelectorAll("[data-mode]").forEach(function(b){b.classList.toggle("on",b.dataset.mode===mode)});
  }
  window.AloudliDeck={redraw:draw};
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

/** One A4 page. A picture that is missing becomes a word to colour in, never a hole. */
function renderSheet(sheet: Sheet, input: DeckInput): string {
  const img = sheet.image ? input.imageSrc(sheet.image) : undefined;
  const head = `<h3>${esc(sheet.title)}</h3><div class="who">Name: ______________________</div>`;
  if (sheet.kind === "wordcards") {
    return `<section class="sheet">${head}<div class="cards">${sheet.items
      .map((w) => `<div class="wcard"><b>${esc(w)}</b></div>`)
      .join("")}</div></section>`;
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
    const under = (n: number) =>
      sheet.choices?.[n]?.length
        ? `<p class="pick">${sheet.choices[n].map((c) => `<span>${esc(c)}</span>`).join("")}</p>`
        : `<div class="write"></div>`;
    return `<section class="sheet">${head}<div class="read">${esc(sheet.text ?? "")}</div>${
      sheet.choices?.length ? `<p class="hint-line">Circle the answer.</p>` : ""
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
