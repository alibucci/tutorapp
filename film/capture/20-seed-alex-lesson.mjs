// Seeds Alex's lesson through the same endpoints the recorder and debrief pages
// call (POST /api/lessons, PATCH /api/lessons/[id]). Synthetic content from the
// script, section 4. Does NOT open the review page: the first visit starts the
// summary, and that visit is the Scene 6 take.
import { writeFileSync, existsSync } from "node:fs";
import { tutorSession } from "./session.mjs";
const out = new URL("../notes/alex-lesson.json", import.meta.url);
if (existsSync(out)) { console.log("lesson already seeded"); process.exit(0); }
const ALEX = "9864e7c0-1bdd-4bf6-977a-45d92d2eec6e";
const tutor = await tutorSession();
const created = await tutor("/api/lessons", { method: "POST", json: { title: "Past tense: went, ate, saw", mode: "online", language: "en-US", studentId: ALEX } });
if (created.status !== 201) throw new Error(`create ${created.status} ${JSON.stringify(created.body)}`);
const id = created.body.id;
const lines = [
  "Hi Alex! Today we're talking about yesterday. What did you do yesterday?",
  "Yesterday I goed to the park with my brother.",
  "Nice! Remember, yesterday we say 'went', not 'goed'. I went to the park.",
  "I went to the park.",
  "Great. And what did you eat there?",
  "We eated ice cream.",
  "Almost. Eat changes too: we ate ice cream. Can you say it?",
  "We ate ice cream.",
  "Perfect. Did you see anything fun?",
  "I seed a big dog. No... I saw a big dog!",
  "Yes, you fixed it yourself. Saw. What did the dog do?",
  "It runned very fast.",
  "Run, ran. It ran very fast.",
  "It ran very fast. And I goed home.",
  "Went home. Went. Let's tell the whole story again, slowly.",
  "Yesterday I went to the park. We ate ice cream. I saw a big dog. It ran very fast.",
  "Brilliant story. Next time we'll do more of these.",
];
const transcript = lines.map((text, i) => ({ t: 5000 + i * 9000, text }));
const debrief = [
  { promptId: "covered", text: "Irregular past tense in a story about yesterday: go-went, eat-ate, see-saw, run-ran." },
  { promptId: "struggled", text: "Alex still says goed instead of went." },
  { promptId: "improved", text: "Fixed saw on the first try by the end, and told the whole story with ate and ran." },
  { promptId: "matters", text: "Alex knows the -ed rule and puts it on every verb. The irregular ones need to come up in stories, not in a list." },
  { promptId: "next", text: "Start with a quick story about the weekend, then went and ate in new sentences." },
];
const startedAt = new Date(Date.now() - 50 * 60000).toISOString();
const endedAt = new Date(Date.now() - 6 * 60000).toISOString();
const r = await tutor(`/api/lessons/${id}`, { method: "PATCH", json: { transcript, startedAt, endedAt, recordedMs: 44 * 60000, debrief } });
if (r.status !== 200) throw new Error(`patch ${r.status} ${JSON.stringify(r.body)}`);
const check = (await tutor(`/api/lessons/${id}`)).body;
writeFileSync(out, JSON.stringify({ lessonId: id, studentId: ALEX, capture: check.capture, transcriptLines: check.transcript.length, debrief: check.debrief.length, hasSummary: Boolean(check.summary) }, null, 2));
console.log(JSON.stringify({ id, capture: check.capture, transcript: check.transcript.length, debrief: check.debrief.length, summary: Boolean(check.summary) }));
