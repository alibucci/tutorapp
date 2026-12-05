/**
 * A very small stand-in for a browser, enough to run the deck's own page
 * script (deck.ts) in `node --test` and read back what it drew. The slides
 * are drawn by that script, not by the server, so checking the HTML string
 * alone would not show what the child sees.
 *
 * It knows only what the deck's script uses: making elements, setting text
 * and classes, putting them in a box, buttons, a second window. Layout does
 * not exist here, so anything that measures (fitting long text) sees nothing
 * to fit - unless a test passes `measure` (runDeck's option), which says how
 * big an element is, to play a slide that is too full.
 */

class ClassList {
  constructor(el) {
    this.el = el;
  }
  #all() {
    return this.el.className.split(/\s+/).filter(Boolean);
  }
  contains(c) {
    return this.#all().includes(c);
  }
  add(...cs) {
    const all = this.#all();
    for (const c of cs) if (!all.includes(c)) all.push(c);
    this.el.className = all.join(" ");
  }
  remove(...cs) {
    this.el.className = this.#all()
      .filter((c) => !cs.includes(c))
      .join(" ");
  }
  toggle(c, force) {
    const on = force === undefined ? !this.contains(c) : force;
    if (on) this.add(c);
    else this.remove(c);
    return on;
  }
}

class El {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.className = "";
    this.attrs = {};
    this.style = { setProperty() {}, removeProperty() {} };
    this.dataset = {};
    this.hidden = false;
    this.parentNode = null;
    this.classList = new ClassList(this);
    this._text = "";
    this._html = null;
  }
  get children() {
    return this.childNodes;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  // Sizes only when a test gives them (runDeck `measure`); otherwise none, as before.
  size(k) {
    return this.ownerDocument.measure?.(this)?.[k];
  }
  get clientHeight() {
    return this.size("clientHeight");
  }
  get clientWidth() {
    return this.size("clientWidth");
  }
  get scrollHeight() {
    return this.size("scrollHeight");
  }
  get scrollWidth() {
    return this.size("scrollWidth");
  }
  get textContent() {
    if (!this.childNodes.length) return this._html ?? this._text;
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.childNodes = [];
    this._html = null;
    this._text = v == null ? "" : String(v);
  }
  set innerHTML(v) {
    this.childNodes = [];
    this._text = "";
    this._html = String(v);
  }
  get innerHTML() {
    return this._html ?? "";
  }
  appendChild(c) {
    if (typeof c === "string") c = new Text(c);
    // Text set before, as a browser keeps it: the first child.
    if (!this.childNodes.length && this._text) {
      this.childNodes.push(new Text(this._text));
      this._text = "";
    }
    if (c.parentNode) c.parentNode.childNodes = c.parentNode.childNodes.filter((x) => x !== c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  append(...cs) {
    for (const c of cs) this.appendChild(c);
  }
  replaceChildren(...cs) {
    this.childNodes = [];
    this._text = "";
    this._html = null;
    for (const c of cs) this.appendChild(c);
  }
  replaceWith(n) {
    const p = this.parentNode;
    if (!p) return;
    const k = p.childNodes.indexOf(this);
    p.childNodes[k] = n;
    n.parentNode = p;
    this.parentNode = null;
  }
  remove() {
    if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((x) => x !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
}

class Text {
  constructor(s) {
    this.textContent = s;
    this.parentNode = null;
  }
}

function makeDoc() {
  const ids = new Map();
  const doc = {
    title: "",
    css: "",
    written: "",
    listeners: {},
    createElement: (tag) => new El(doc, tag),
    createTextNode: (s) => new Text(s),
    getElementById(id) {
      if (!ids.has(id)) {
        const el = new El(doc, "div");
        el.id = id;
        ids.set(id, el);
      }
      return ids.get(id);
    },
    querySelector: (sel) => (sel === "style" ? { textContent: doc.css } : null),
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      (doc.listeners[type] ??= []).push(fn);
    },
    open() {},
    write(s) {
      doc.written += s;
    },
    close() {},
  };
  doc.documentElement = new El(doc, "html");
  doc.body = new El(doc, "body");
  return doc;
}

/**
 * The text content of the page's plain <script> elements, in order. The live
 * check script (deckLive.ts, `<script data-live>`) runs only with `withLive`:
 * the renderer's own tests put a stand-in AloudliLive on the window instead.
 */
export function pageScripts(html, withLive = false) {
  const re = withLive ? /<script(?: data-live)?>([\s\S]*?)<\/script>/g : /<script>([\s\S]*?)<\/script>/g;
  return [...html.matchAll(re)].map((m) => m[1]);
}

/**
 * Run a rendered deck's scripts. `extra` goes onto window first (AloudliLive,
 * for one). `measure(el)` gives an element's sizes, when a test needs them.
 */
export function runDeck(html, { mode, extra = {}, withLive = false, measure, setTimeout = () => {}, clearTimeout = () => {}, search = "" } = {}) {
  const doc = makeDoc();
  doc.measure = measure;
  doc.css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  const json = html.match(/<script type="application\/json" id="deck">([\s\S]*?)<\/script>/)?.[1] ?? "{}";
  doc.getElementById("deck").textContent = json;
  // Elements the page starts hidden (the full-screen overlay, the Harder button).
  for (const m of html.matchAll(/<\w+[^>]*\bid="([\w-]+)"[^>]*\bhidden\b[^>]*>/g)) doc.getElementById(m[1]).hidden = true;
  const child = { closed: false, document: makeDoc(), focus() {}, close() {}, addEventListener() {} };
  child.document.measure = measure;
  const store = new Map(mode ? [["aloudli-deck-mode", mode]] : []);
  const window = {
    ...extra,
    open: () => child,
    addEventListener() {},
  };
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const location = { search };
  for (const src of pageScripts(html, withLive)) {
    new Function("window", "document", "localStorage", "location", "alert", "setTimeout", "clearTimeout", src)(
      window,
      doc,
      localStorage,
      location,
      () => {},
      setTimeout,
      clearTimeout,
    );
  }
  return {
    window,
    doc,
    child,
    byId: (id) => doc.getElementById(id),
    click: (id) => doc.getElementById(id).onclick?.({ stopPropagation() {} }),
    /** Open the child's screen, as the "Child's screen" button does. */
    openChild() {
      doc.getElementById("open").onclick();
      return child.document.getElementById("screen");
    },
  };
}

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** What an element would be as HTML: tag, class, a few attributes, text. */
export function serialize(el) {
  if (!el) return "";
  if (!(el instanceof El)) return escHtml(el.textContent);
  const tag = el.tagName.toLowerCase();
  const attrs = [];
  if (el.className) attrs.push(`class="${escHtml(el.className)}"`);
  for (const k of ["src", "alt", "type", "title"]) if (el[k] != null && el[k] !== "") attrs.push(`${k}="${escHtml(el[k])}"`);
  // data-* attributes are references for scripts (F04 PG-01), never drawn.
  for (const [k, v] of Object.entries(el.attrs)) if (!k.startsWith("data-")) attrs.push(`${k}="${escHtml(v)}"`);
  if (el.hidden) attrs.push("hidden");
  const inner = el.childNodes.length
    ? el.childNodes.map(serialize).join("")
    : el._html != null
      ? el._html
      : escHtml(el._text);
  return `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>${inner}</${tag}>`;
}

/** A fixture deck (scripts/fixtures/deck-*.json) as renderDeck's input, online, pictures by name. */
export function deckInput(fixture, more = {}) {
  return {
    sheets: [],
    videos: [],
    style: { name: "Clean", palette: { ground: "#eef1f5", panel: "#ffffff", ink: "#1f2933", accent: "#1f6f5c", accentInk: "#ffffff" } },
    imageSrc: (name) => `/api/plan-images/${encodeURIComponent(name)}`,
    artSrc: (p) => p,
    offline: false,
    ...fixture,
    ...more,
  };
}

/**
 * Every slide of a deck as both windows draw it: the tutor's slide, the next
 * slide, the notes, the child's screen, and the harder step where there is
 * one. One string, so two versions of the deck can be compared whole.
 */
export function walkDeck(html, mode) {
  const page = runDeck(html, { mode });
  const screen = page.openChild();
  const count = JSON.parse(page.byId("deck").textContent).slides.length;
  const out = [];
  for (let k = 0; k < count; k++) {
    const up = page.byId("up");
    out.push(`--- ${mode} ${k + 1}/${count}`);
    out.push(`tutor: ${serialize(page.byId("cur"))}`);
    out.push(`next: ${serialize(page.byId("nextf"))}`);
    out.push(`notes: ${page.byId("notes").textContent}`);
    out.push(`child: ${serialize(screen)}`);
    if (!up.hidden) {
      page.click("up");
      out.push(`harder tutor: ${serialize(page.byId("cur"))}`);
      out.push(`harder child: ${serialize(screen)}`);
      page.click("up");
    }
    page.click("next");
  }
  return out.join("\n");
}
