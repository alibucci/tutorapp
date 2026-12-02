/**
 * The live check script the deck embeds (F05-T02, T04): it parses, it draws
 * every live kind, the child's screen never shows an answer, a "why" or a
 * name before the tutor reveals it, taps never move the slide on, and
 * answers are posted, queued and retried - or, in a saved pack, kept local.
 * A tiny fake DOM stands in for the browser (no new dependencies). Fictional
 * data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVE_SCRIPT } from "../src/lib/deckLive.ts";

// ---------------------------------------------------------------------------
// A fake DOM: just what the script uses
// ---------------------------------------------------------------------------

class Node {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.className = "";
    this.id = "";
    this.disabled = false;
    this.type = "";
    this._text = "";
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    this.children = this.children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v);
  }
  get textContent() {
    return this._text + this.children.map((c) => c.textContent).join("");
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  /** A click that bubbles up, as a browser's does, until stopPropagation. */
  click() {
    let stopped = false;
    const ev = { type: "click", target: this, stopPropagation: () => (stopped = true) };
    for (let n = this; n && !stopped; n = n.parentNode) for (const fn of n.listeners.click ?? []) fn(ev);
  }
  all() {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

class TextNode {
  constructor(text) {
    this.textContent = String(text);
    this.children = [];
  }
  all() {
    return [this];
  }
}

function fakeDoc() {
  const doc = {
    createElement: (tag) => new Node(doc, tag),
    createTextNode: (t) => new TextNode(t),
    getElementById: (id) => [...doc.head.all(), ...doc.body.all()].find((n) => n.id === id) ?? null,
  };
  doc.head = new Node(doc, "head");
  doc.body = new Node(doc, "body");
  doc.documentElement = doc.body;
  return doc;
}

/** Everything a person could read in a box, with class names, for leak checks. */
function seen(box) {
  return box
    .all()
    .map((n) => `${n.className ?? ""} ${n instanceof TextNode ? n.textContent : n._text}`)
    .join("\n");
}

function buttons(box, text) {
  return box.all().filter((n) => n.tagName === "BUTTON" && n.textContent === text);
}

const tick = () => new Promise((r) => setImmediate(r));

/**
 * A page with the script loaded: a tutor window and a child window, as the
 * deck draws them. `live`: window.ALOUDLI_LIVE, absent in a saved pack.
 */
function page({ live, fetchImpl } = {}) {
  const posts = [];
  const timers = [];
  const win = {
    ...(live && { ALOUDLI_LIVE: live }),
    crypto: { randomUUID: () => `id-${Math.random().toString(36).slice(2, 12)}` },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    fetch:
      fetchImpl ??
      ((url, init) => {
        posts.push({ url, ...init, body: JSON.parse(init.body) });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ right: true, attempt: 1, saved: true }) });
      }),
  };
  new Function("window", LIVE_SCRIPT)(win);
  const tutorDoc = fakeDoc();
  const childDoc = fakeDoc();
  const tutorBox = tutorDoc.body.appendChild(tutorDoc.createElement("div"));
  const childBox = childDoc.body.appendChild(childDoc.createElement("div"));
  let slide;
  const draw = () => {
    win.AloudliLive.draw(tutorDoc, tutorBox, slide, "tutor");
    win.AloudliLive.draw(childDoc, childBox, slide, "child");
  };
  // The deck's redraw: both windows, as deck.ts does.
  win.AloudliDeck = { redraw: draw };
  return {
    win,
    posts,
    timers,
    tutorBox,
    childBox,
    show(s) {
      slide = s;
      draw();
    },
  };
}

// ---------------------------------------------------------------------------
// Fictional checks, one per live kind
// ---------------------------------------------------------------------------

const LEARNERS = [
  { id: "s-ana", name: "Fictional Ana" },
  { id: "s-ben", name: "Fictional Ben" },
];
const LIVE = { endpoint: "/api/plans/p1/cards/c1/live", learners: LEARNERS };

const slideOf = (exercise, mode = "practice") => ({ layout: "check", title: "Check", check: { id: `chk-${exercise.kind}`, version: 1, mode, exercise } });

const EXERCISES = {
  choose: {
    kind: "choose",
    title: "Pick the right word",
    topic: "Past simple",
    rounds: [{ sentence: "Yesterday I ___ to the park.", options: ["go", "went", "going"], answer: 1, why: "Yesterday means the past." }],
  },
  words: {
    kind: "words",
    title: "Topic words",
    topic: "Animals",
    rounds: [{ meaning: "A big grey animal with a trunk", options: ["mouse", "elephant"], answer: 1, why: "Elephants have trunks." }],
  },
  questions: {
    kind: "questions",
    title: "About the story",
    topic: "The lost kite",
    rounds: [{ question: "Where was the kite?", options: ["In a tree", "On the roof"], answer: 0, why: "It was stuck in the old oak." }],
  },
  catch: {
    kind: "catch",
    title: "Keep the right words",
    topic: "Past simple",
    rule: "Keep the past tense words.",
    rounds: [{ word: "jumped", keep: true }],
  },
  build: {
    kind: "build",
    title: "Build the sentence",
    topic: "Word order",
    rounds: [{ answer: ["She", "likes", "green", "apples"], why: "Who, then what they do." }],
  },
  order: {
    kind: "order",
    title: "What came first?",
    topic: "The lost kite",
    rounds: [{ events: ["The wind blew", "The kite flew away", "Dad found it"], why: "First the wind, then the kite went." }],
  },
};

const WHY = {
  choose: "Yesterday means the past.",
  words: "Elephants have trunks.",
  questions: "It was stuck in the old oak.",
  build: "Who, then what they do.",
  order: "First the wind, then the kite went.",
};
const ANSWER = { build: "She likes green apples", order: "The wind blew → The kite flew away → Dad found it" };

function noLeaks(box, kind, label) {
  const text = seen(box);
  for (const l of LEARNERS) assert.ok(!text.includes(l.name), `${label}: a name on the child's screen`);
  if (WHY[kind]) assert.ok(!text.includes(WHY[kind]), `${label}: the why on the child's screen`);
  if (ANSWER[kind]) assert.ok(!text.includes(ANSWER[kind]), `${label}: the answer on the child's screen`);
  assert.ok(!text.includes("al-yes"), `${label}: the right option marked on the child's screen`);
  assert.ok(!text.includes("Answer:"), `${label}: the answer key on the child's screen`);
  assert.ok(!text.includes("Keep it: "), `${label}: the catch answer on the child's screen`);
}

// ---------------------------------------------------------------------------

test("the script parses as plain JavaScript and can sit in a script element", () => {
  assert.doesNotThrow(() => new Function(LIVE_SCRIPT));
  assert.ok(!/<\/script/i.test(LIVE_SCRIPT));
  // No HTML strings and no eval: every word goes in as text.
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/.test(LIVE_SCRIPT));
});

test("every live kind draws in both windows; the child's screen has no answer, why or name", () => {
  for (const [kind, exercise] of Object.entries(EXERCISES)) {
    const p = page({ live: LIVE });
    p.show(slideOf(exercise));
    noLeaks(p.childBox, kind, kind);
    const tutor = seen(p.tutorBox);
    assert.ok(tutor.includes("Answer: "), `${kind}: the tutor sees the answer`);
    if (WHY[kind]) assert.ok(tutor.includes(WHY[kind]), `${kind}: the tutor sees why`);
    for (const l of LEARNERS) assert.ok(tutor.includes(l.name), `${kind}: the tutor can name ${l.name}`);
    assert.ok(tutor.includes("Not observed") && tutor.includes("Can't tell"));
  }
});

test("a wrong answer tapped on the child's screen: feedback there, still no answer, why or name", async () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.choose));
  buttons(p.tutorBox, "Fictional Ana")[0].click();
  buttons(p.childBox, "go")[0].click();
  noLeaks(p.childBox, "choose", "after a wrong answer");
  assert.ok(seen(p.childBox).includes("Not quite"));
  // The tutor sees who and how, privately.
  assert.ok(seen(p.tutorBox).includes("Fictional Ana: not quite"));
  await tick();
  assert.equal(p.posts.length, 1);
  const body = p.posts[0].body;
  assert.equal(p.posts[0].url, LIVE.endpoint);
  assert.equal(p.posts[0].method, "POST");
  assert.deepEqual(
    { checkId: body.checkId, checkVersion: body.checkVersion, round: body.round, reply: body.reply, studentId: body.studentId, assistance: body.assistance },
    { checkId: "chk-choose", checkVersion: 1, round: 0, reply: 0, studentId: "s-ana", assistance: "independent" },
  );
  assert.ok(body.id.length >= 8);
});

test("a tap on the check never reaches the slide: the deck does not move on", () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.choose));
  let advanced = 0;
  p.childBox.addEventListener("click", () => advanced++);
  buttons(p.childBox, "went")[0].click();
  assert.equal(advanced, 0);
  // Nor does the answer: the next round is the tutor's tap.
  assert.ok(seen(p.childBox).includes("Yes!"));
  assert.ok(seen(p.childBox).includes("Round 1 of 1"));
});

test("a hint or the answer shown first makes the answer assisted; the answer shown reaches the room", async () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.build));
  buttons(p.tutorBox, "Show answer")[0].click();
  assert.ok(seen(p.childBox).includes(ANSWER.build), "revealed on purpose: now on the shared screen");
  // Tap the words in order on the child's screen, then Check.
  for (const w of EXERCISES.build.rounds[0].answer) buttons(p.childBox, w).find((b) => !b.disabled).click();
  buttons(p.childBox, "Check")[0].click();
  await tick();
  assert.equal(p.posts[0].body.assistance, "assisted");
  assert.deepEqual(p.posts[0].body.reply, ["She", "likes", "green", "apples"]);
  assert.equal(p.posts[0].body.studentId, null, "nobody named: the class");
});

test("check mode: the child's screen says the answer is in, and right or not only when the tutor says", () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.questions, "check"));
  buttons(p.childBox, "In a tree")[0].click();
  let child = seen(p.childBox);
  assert.ok(child.includes("Thank you!"));
  assert.ok(!child.includes("Yes!") && !child.includes("Not quite"));
  noLeaks(p.childBox, "questions", "check mode before feedback");
  buttons(p.tutorBox, "Show feedback")[0].click();
  child = seen(p.childBox);
  assert.ok(child.includes("Yes!"));
});

test("not observed is kept as such, never as an answer", async () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.catch));
  buttons(p.tutorBox, "Fictional Ben")[0].click();
  buttons(p.tutorBox, "Not observed")[0].click();
  await tick();
  assert.equal(p.posts[0].body.outcome, "not_observed");
  assert.equal(p.posts[0].body.reply, undefined);
  assert.equal(p.posts[0].body.studentId, "s-ben");
  // The round is still open for an answer.
  assert.equal(buttons(p.childBox, "Keep it")[0].disabled, false);
});

test("a failed save shows as not saved, is retried, and never blocks the lesson", async () => {
  let fail = true;
  const sent = [];
  const p = page({
    live: LIVE,
    fetchImpl: (url, init) => {
      sent.push(JSON.parse(init.body));
      if (fail) return Promise.reject(new Error("offline"));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ right: true, attempt: 1, saved: true }) });
    },
  });
  p.show(slideOf(EXERCISES.words));
  buttons(p.childBox, "elephant")[0].click();
  await tick();
  await tick();
  assert.ok(seen(p.tutorBox).includes("not saved yet - trying again"));
  // The lesson goes on.
  buttons(p.tutorBox, "Finish")[0].click();
  assert.ok(seen(p.childBox).includes("Well done, everyone!"));
  fail = false;
  p.timers.shift().fn();
  await tick();
  await tick();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].id, sent[1].id, "the retry is the same answer: the server keeps it once");
  assert.ok(seen(p.tutorBox).includes("All answers saved."));
});

test("a refused answer says why in plain words", async () => {
  const p = page({
    live: LIVE,
    fetchImpl: () =>
      Promise.resolve({ ok: false, status: 409, json: () => Promise.resolve({ error: "This activity was changed after the slides were opened." }) }),
  });
  p.show(slideOf(EXERCISES.choose));
  buttons(p.childBox, "went")[0].click();
  await tick();
  await tick();
  assert.ok(seen(p.tutorBox).includes("not saved: This activity was changed"));
});

test("a saved pack plays with feedback, records nothing, and tells the tutor once", () => {
  let fetched = 0;
  const p = page({ fetchImpl: () => (fetched++, Promise.resolve({})) });
  p.show(slideOf(EXERCISES.order));
  assert.ok(seen(p.tutorBox).includes("Saved pack: answers give feedback here but are not recorded."));
  // No one to name without the app.
  for (const l of LEARNERS) assert.ok(!seen(p.tutorBox).includes(l.name));
  for (const e of EXERCISES.order.rounds[0].events) buttons(p.childBox, e).find((b) => !b.disabled).click();
  buttons(p.childBox, "Check")[0].click();
  assert.ok(seen(p.childBox).includes("Yes!"));
  assert.equal(fetched, 0);
  buttons(p.tutorBox, "OK")[0].click();
  assert.ok(!seen(p.tutorBox).includes("Saved pack"));
});

test("pause hides the task on the child's screen; reset plays again as a replay", async () => {
  const p = page({ live: LIVE });
  p.show(slideOf(EXERCISES.choose));
  buttons(p.tutorBox, "Pause")[0].click();
  assert.ok(seen(p.childBox).includes("Paused"));
  assert.equal(buttons(p.childBox, "went").length, 0);
  buttons(p.tutorBox, "Resume")[0].click();
  buttons(p.childBox, "go")[0].click();
  buttons(p.tutorBox, "Reset (play again)")[0].click();
  buttons(p.childBox, "went")[0].click();
  await tick();
  await tick();
  assert.equal(p.posts.length, 2);
  assert.equal(p.posts[0].body.play, 1);
  assert.equal(p.posts[1].body.play, 2);
});

test("a broken check draws a short note for the tutor and nothing on the child's screen", () => {
  const p = page({ live: LIVE });
  p.show({ layout: "check", check: { id: "x", version: 1, mode: "practice", exercise: { kind: "repeat", rounds: [] } } });
  assert.ok(seen(p.tutorBox).includes("could not be shown"));
  assert.ok(!seen(p.childBox).includes("could not be shown"));
});
