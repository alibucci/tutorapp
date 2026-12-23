/**
 * The Help page: how-to films and the same steps written out. The films are
 * served by Caddy from /opt/tutorapp/media/help (outside the app, so a release
 * never copies them) and only to a signed-in tutor - see /api/auth/media.
 *
 * A film's file name carries its version: a new cut gets a new name, so a
 * browser that cached the old one never shows it again.
 */
export const MEDIA = "/media/help";

/** Who sees a topic: everyone, or the tutors a feature is open to. */
export type HelpNeeds = "plans" | "stories" | "quote" | "copilot";

/** A step, or a step only some tutors see. */
export type HelpStep = string | { text: string; needs: HelpNeeds };

export type HelpFilm = {
  id: string;
  title: string;
  /** One line: what the tutor gets from it. */
  why: string;
  /** No film yet: the steps alone. */
  file?: string;
  poster?: string;
  /** A Mandarin cut of the same film, when one exists (H318 §5: per-video toggle, not a UI locale). */
  fileCn?: string;
  posterCn?: string;
  /** Seconds, for the label. */
  seconds?: number;
  steps: HelpStep[];
  tip?: string;
  /** Only for tutors this feature is open to. */
  needs?: HelpNeeds[];
};

export type HelpAccess = Record<HelpNeeds, boolean>;

/** The topics this tutor sees, each with only the steps that apply to them. */
export function helpFor(access: HelpAccess): (Omit<HelpFilm, "steps"> & { steps: string[] })[] {
  return ALL_FILMS.filter((f) => (f.needs ?? []).every((n) => access[n])).map((f) => ({
    ...f,
    steps: f.steps.flatMap((s) => (typeof s === "string" ? [s] : access[s.needs] ? [s.text] : [])),
  }));
}

export type CoreChapter = { id: string; title: string; at: number; steps: string[] };

export const CORE_FILM = {
  title: "The whole lesson cycle",
  why: "One lesson from start to finish: the student, the lesson, the debrief, the summary, the homework and the message home.",
  file: `${MEDIA}/help-core-v3.mp4`,
  poster: `${MEDIA}/help-core-v3.jpg`,
  seconds: 178,
};

export const CORE_CHAPTERS: CoreChapter[] = [
  {
    id: "C1", title: "Sign in and your account", at: 5,
    steps: [
      "Open the link your administrator sent you, choose your password, then confirm your email from the message we send.",
      "After that, sign in with your login or that email. Forgot the password? \"Forgot your password?\" on the sign-in page sends a new link to your email.",
      "Open your account (the round button with your initial) to change your password or your email.",
    ],
  },
  {
    id: "C2", title: "Add a student", at: 15,
    steps: [
      "On the home screen click \"Add student\".",
      "Fill in name, age, English level and goal.",
      "In \"About them\" write a line about what they love. The homework theme is made from it.",
    ],
  },
  {
    id: "C3", title: "New lesson and recording", at: 33,
    steps: [
      "Click \"New lesson\", pick the student, give the lesson a title and choose the setting.",
      "Click \"Set up the mic\", check the input level moves, then \"Start lesson\".",
      "Teach as usual. When you correct a mistake, say it out loud: \"Not goed. Went.\"",
      "Click \"Finish & review\" at the end.",
    ],
  },
  {
    id: "C4", title: "The debrief", at: 54,
    steps: [
      "Click \"Start debrief\" and answer five short questions out loud, or \"Type it instead\".",
      "Use \"Next prompt\" between questions and \"Finish\" at the end.",
      "Fix any word the recogniser got wrong, then \"Save debrief\".",
    ],
  },
  {
    id: "C5", title: "The summary", at: 70,
    steps: [
      "The summary is written in under a minute: what matters, what you covered, what was hard and where to start next time.",
      "Not quite right? Click \"Regenerate\".",
    ],
  },
  {
    id: "C6", title: "Topics", at: 85,
    steps: [
      "Under \"Topics\" click \"Suggest changes\".",
      "Untick anything you do not agree with, then apply. Nothing changes until you do.",
    ],
  },
  {
    id: "C7", title: "Build the homework", at: 98,
    steps: [
      "After the debrief the games are built by themselves from today's mistakes, in the student's own look, and sent to the student.",
      "Edit the \"Tip\" in the child's own words if you like.",
      "\"Overview of the homework\" plays it exactly as the child does. Not right? \"Build different ones\" before they start.",
    ],
  },
  {
    id: "C8", title: "Send and see results", at: 125,
    steps: [
      "Nothing to click: once the games are built the tag reads \"Sent · waiting\".",
      "When the student has finished it reads \"Handed in\", with a score per game. \"See the answers\" shows every answer.",
      "Mistakes worth another go? \"Practise these mistakes next time\": the next homework brings them back. Sums come back as the same sums.",
    ],
  },
  {
    id: "C9", title: "The student's side", at: 137,
    steps: ["The student plays on their own link or sign-in, at home, in their theme."],
  },
  {
    id: "C10", title: "Message to the parent", at: 147,
    steps: [
      "Under \"Message to the parent\" open \"English · edit\", change anything, and \"Save and translate\".",
      "Open \"中文 · WeChat\" and click \"Copy for WeChat\". You always send it yourself.",
      "Once a weekly note is approved, \"Add the link to the parent page\" puts the link at the end of what you copy.",
    ],
  },
  {
    id: "C11", title: "Your home screen", at: 161,
    steps: ["\"Needs you\" lists what is waiting for you; below it, what the children have been doing."],
  },
];

const film = (n: number) => ({ file: `${MEDIA}/help-a${n}-v1.mp4`, poster: `${MEDIA}/help-a${n}-v1.jpg` });

export const HELP_FILMS: HelpFilm[] = [
  {
    id: "A0", title: "aloudli as an app on your phone or computer",
    why: "One tap on its icon opens aloudli, in its own window - no typing the address, no browser bars.",
    steps: [
      "iPhone or iPad: open aloudli.com in Safari and sign in. Tap Share (the square with the arrow up), scroll down, tap \"Add to Home Screen\", then \"Add\".",
      "Android: open aloudli.com in Chrome and sign in. Tap ⋮ (top right), then \"Add to Home screen\" or \"Install app\", then \"Install\".",
      "Computer, Chrome or Edge: open aloudli.com and sign in. Click the install icon at the right end of the address bar (a screen with an arrow), or ⋮ → \"Cast, save and share\" → \"Install page as app\".",
      "Mac, Safari: open aloudli.com and sign in, then File → \"Add to Dock\".",
      "The green aloudli icon is now on your home screen, in your apps or in the Dock. Tap it: aloudli opens signed in, in its own window.",
    ],
    tip: "Parents and children can do the same from the link you send them: open it, then the same steps. Their icon opens their own page straight away, with no password.",
  },
  {
    id: "A1", title: "Group lessons", ...film(1), seconds: 35,
    why: "One recording, and each child gets their own lesson, summary and homework.",
    steps: [
      "\"New lesson\", tick \"Group lesson\", and under \"Who else is in the lesson?\" tick the other children.",
      "Teach as usual. Using a child's name when you speak to them helps later, but nothing depends on it.",
      "The debrief asks about the group first, then a few words on each child (\"Next: …\" moves to the next child). Say it or type it.",
      "On \"Review learning observations\" check what each child's lesson is built from. If the lesson was transcribed, check whose each part is - leave \"Not sure\" when you do not know.",
      "Click \"Confirm & finish\". Each child gets their own lesson and homework; parent messages wait for you.",
    ],
    tip: "What you say about the group stays with the group lesson; what you say about a child reaches only that child.",
  },
  {
    id: "A2", title: "Wrong student?", ...film(2), seconds: 19,
    why: "Fix a lesson or note that was started under the wrong child.",
    steps: [
      "At the bottom of the lesson or note click \"Wrong student? Move this lesson\".",
      "Under \"It was really with\" choose the right student and click \"Move\".",
      "The summary, games and parent message are written again for that student.",
    ],
  },
  {
    id: "A3", title: "Extra homework from your own words", ...film(3), seconds: 26,
    why: "Practice on exactly what you ask for, without a lesson.",
    steps: [
      "On the student's page, under \"Extra homework\", describe it in your own words - for example \"adding and taking away up to 20\".",
      "Click \"Make homework\". The games are built in the student's own look and sent straight away.",
      "\"Overview of the homework\" shows what they got.",
    ],
    tip: "Sums and counting are made by code, so every answer is right and stays within your limit.",
  },
  {
    id: "A4", title: "Short tasks, look and theme", ...film(4), seconds: 22,
    why: "Change how one student's homework looks and feels.",
    steps: [
      "On the student's page, in \"About …\", edit the description.",
      "Switch \"Short tasks\" on for fewer, shorter tasks.",
      "Choose a \"Look\": automatic, \"A game, with points\" or \"Plain, no game\". Click \"Save\".",
      "\"Make a new theme\" draws a new theme from the description.",
      "Changes apply to the next homework; homework already sent stays as it was.",
    ],
    tip: "Describe interests, never health. Use \"Short tasks\" instead.",
  },
  {
    id: "A5", title: "Adult learners", ...film(5), seconds: 20,
    why: "Plain homework for adults: no game and no parent message.",
    steps: [
      "Give the student an adult age. The page then reads \"An adult: no parent message after lessons.\"",
      "Their homework is plain: listen and repeat, role-play, answering out loud and topic words.",
    ],
  },
  {
    id: "A6", title: "Pronunciation checks (adults)", ...film(6), seconds: 29,
    why: "An adult records a line and sees how it came out.",
    steps: [
      "The first time, the learner sees \"Check my pronunciation?\" and chooses \"Yes, check my pronunciation\" or \"Not now\".",
      "They tap \"Record\", say the line, then \"Stop\". A score appears with sounds, flow and rhythm, and one tip.",
      "The recording is never kept. You see the scores and what to work on.",
      "\"Stop checking my voice\" switches it off again.",
    ],
    tip: "Only the learner can switch it on. A tutor or a parent cannot.",
  },
  {
    id: "A7", title: "Your own picture for the homework", ...film(7), seconds: 13,
    why: "Replace the picture on a homework that has one.",
    steps: [
      "On a homework that already has a picture, click \"Upload my own\" and choose yours.",
      "The picture questions under \"With the picture\" stay with it.",
      "New homework is games only and has no picture step.",
    ],
  },
  {
    id: "A8", title: "Manage homework", ...film(8), seconds: 28,
    why: "Rebuild, take back or reset homework.",
    steps: [
      "Not happy with the games? \"Build different ones\".",
      "Want to hold it? \"Take back\" - then it waits until you send it yourself.",
      "Want a second go after it was handed in? \"Let … do it again\", then \"Clear and hand back\".",
    ],
    tip: "\"Let … do it again\" clears the scores.",
  },
  {
    id: "A9", title: "Family sign-in and private links", ...film(9), seconds: 24,
    why: "Give the student and parent a way in.",
    steps: [
      "On the student's page, under \"Family sign-in\", click \"Create sign-in\".",
      "The password is shown once: click \"Copy sign-in message\" (Chinese and English) and send it, then \"Done\".",
      "\"Reset password\" and \"Remove\" are there later.",
      "Or open \"Private links, no password\" for a student link and a parent link.",
    ],
    tip: "The password is shown once. Copy the message before you leave the page.",
  },
  {
    id: "A10", title: "Weekly note", ...film(10), seconds: 23,
    why: "A short note for the parent about the week.",
    steps: [
      "On the student's page, under \"Weekly note\", click \"Draft this week\".",
      "Read it and edit any line.",
      "Click \"Approve\" so the family can read it when they sign in. \"Unpublish\" takes it back.",
    ],
    tip: "Approving makes the note visible to the family. It does not message them.",
  },
  {
    id: "A11", title: "Notifications: email and Telegram", ...film(11), seconds: 29,
    why: "Hear when a student has finished.",
    steps: [
      "Open your account. Under \"Email\" type your address and click \"Send a confirmation link\".",
      "Open the link in that email (it is valid for 48 hours). The tag turns to \"On\".",
      "\"Send a test email\" checks it works. \"Change address\" and \"Switch off\" are there too.",
      "For Telegram click \"Connect Telegram\" and press Start in Telegram.",
    ],
    tip: "Telegram needs a VPN in mainland China. Email works without one.",
  },
  {
    id: "A12", title: "Archive and restore a student", ...film(12), seconds: 20,
    why: "Stop working with a student without losing anything.",
    steps: [
      "On the student's page click \"Archive student\" and confirm \"Archive\". Their links and sign-in stop working.",
      "They move to \"Archived\" at the bottom of your home screen.",
      "Open them and click \"Restore\" to bring everything back.",
    ],
  },
  {
    id: "A13", title: "Your first note about a new student", ...film(13), seconds: 36,
    why: "Start before the first lesson.",
    steps: [
      "On a new student's page, under \"Tell the app about …\", choose the language and click \"Record a note\".",
      "Click \"Start\" and answer five short questions out loud, or \"Type it instead\".",
      "Fix any word the recogniser got wrong and click \"Save note\".",
      "The summary and the note home are written, and the first practice games are built and sent by themselves.",
    ],
  },
  {
    id: "A14", title: "Teaching in the room", ...film(14), seconds: 13,
    why: "Record an in-person lesson with one phone.",
    steps: [
      "In \"New lesson\", under \"Setting\", choose \"Physical classroom\".",
      "Put your phone near you. Only speech close to it is written down, and audio is never saved.",
    ],
  },
  {
    id: "A15", title: "If a recording is interrupted", ...film(15), seconds: 20,
    why: "Carry on when a call drops or the phone sleeps.",
    steps: [
      "The transcript is saved as you go.",
      "Open the lesson again: choose \"Continue recording\" or \"End it and record the debrief\".",
    ],
    tip: "Keep the screen on during a lesson.",
  },
  {
    id: "A16", title: "No internet during the lesson",
    why: "Record with no internet at all; the lesson is sent once it is back.",
    steps: [
      "Record as usual. Each part of the lesson is kept on this device until it is sent - only for students whose parents agreed to recording.",
      "Click \"Finish & review\". If some parts could not be sent, click \"Finish without them\": they are kept and sent later.",
      "With no internet the page says the lesson is kept on this device. Click \"Done for now\" - you can close it.",
      "Once you are online, open any page of the app: the lesson is sent by itself. A note at the top says how many lessons are waiting; \"Send now\" sends them at once.",
      "Then record the debrief.",
    ],
    tip: "The audio stays only on this device, at most 3 hours and 7 days, and is deleted as soon as its text is saved.",
  },
  {
    id: "A17", title: "What the parent asked for",
    why: "Let the message home show that the parent's wish was heard.",
    steps: [
      "On the student's page, in \"About …\", fill in \"What the parent asked for\" - for example \"Wants more speaking\" - and click \"Save\".",
      "The message to the parent mentions it only when a lesson shows a step towards it.",
      "The message also says what comes next, when you answered \"What should happen next lesson?\" in the debrief.",
      { text: "When the child said a good sentence in the lesson, the message ends with it: \"Today … said: …\". Check it was the child; delete the line if not.", needs: "quote" },
    ],
    tip: "Nobody in the family sees this field. Only the message home uses it.",
  },
  {
    id: "A18", title: "Bible story homework", needs: ["stories"],
    why: "Check each Bible story, then send it yourself.",
    steps: [
      "On the student's page, under \"Christianity\", tick \"The parent asked for this\" and click \"Switch on\". The first story is written - it is not sent.",
      "At the end of a lesson, under \"Bible story for …\", click \"Overview of the homework\" and go through it as the child will.",
      "Happy with it? Click \"Send to …\". Not happy? \"Open it\", then \"Write the story again\".",
      "The block says where the child is: ready to check, with the child now, or being written. When the child finishes a story, the next one is written and waits for you.",
      "If writing fails, the block says so: click \"Try again\".",
    ],
    tip: "Nothing goes to the child until you click Send. The same block is on the student's page.",
  },
  {
    id: "P1", title: "Saved groups", needs: ["plans"],
    why: "Pick the same children for a lesson or a plan in one tap.",
    steps: [
      "Open \"Plans\" at the top, then \"Groups\". Click \"New group\", give it a name and tick 2 to 6 children, then \"Make the group\".",
      "In \"New lesson\" the group is under \"Saved groups\": one tap fills in the children.",
      "\"Change\" renames it or changes who is in it; \"Archive group\" puts it away. An archived child leaves their groups.",
    ],
  },
  {
    id: "P2", title: "A lesson plan", needs: ["plans"],
    why: "Lessons ready before you teach them, for one child or a group.",
    steps: [
      "Open \"Plans\". Under \"New plan\" choose one child, a saved group or several children, then \"Open the plan\".",
      "Set the \"Lesson length\" and, if you like, \"What the parents want\".",
      "\"I'll name a topic\": type a topic, or leave it empty, and click \"Make the lesson\". It is written in a minute or two.",
      "\"Several lessons at once\": choose how far ahead - the next 2 weeks, a month, two months, a term, a number of lessons, or \"Ongoing\" to keep a few ahead - and click \"Suggest\". The count comes from the usual lesson times and the lessons already planned. Their slides are written when you open one and click \"Make the slides\".",
      "Drag a lesson by its handle (⋮⋮) to move it, or use ↑ ↓. The ⋯ menu marks it done or moved, duplicates or removes it. \"Next\" is the first one not yet taught.",
      "The plan's own ⋯ menu at the top pauses it (nothing new is suggested until you click \"Resume\"), marks it completed, or archives it.",
    ],
    tip: "Suggested lessons never repeat a topic the children have already had.",
  },
  {
    id: "P3", title: "Showing the slides", needs: ["plans"],
    why: "Teach from the slides; your notes stay on your screen.",
    steps: [
      "Open a lesson in the plan and click \"Start lesson\" (or \"Only show the slides\" to look without recording). Your page shows the slide, your notes and the next slide.",
      "Click \"Child's screen\" to open the slide alone in a second window: share that window on the video call, or put it on the projector.",
      "Choose \"Online\" for bigger text on a video call, or \"In the room\".",
      "Arrow keys or space move the slides, in either window. \"Listen\" reads the word aloud.",
      "With a group, a slide may have a harder step for the stronger children: \"Harder\" or the H key shows it under the easy one.",
    ],
    tip: "One screen only? \"Full screen here\" shows the slide without your notes; Esc or the ✕ in the corner brings them back. Need your notes on the slides too? Use \"Child's screen\" and a second screen.",
  },
  {
    id: "P4", title: "Changing a lesson", needs: ["plans"],
    why: "Make the lesson yours, by hand or by asking.",
    steps: [
      "Change the topic, the goal or the words at the top and click \"Save\".",
      "Under \"Slides\" edit any slide, move it with ↑ ↓, add one with \"+ After\" or \"Delete\" it, then \"Save changes\".",
      "Under \"Change the whole lesson\" write what you want - \"make it simpler\", \"add a game where they move\" - and click \"Rebuild\". Slides you changed by hand stay as they are.",
      "To change one slide only, type under it what you want and click \"Rewrite\".",
    ],
  },
  {
    id: "P5", title: "Sheets and videos", needs: ["plans"],
    why: "Something to print, and something to watch.",
    steps: [
      "Under \"Sheets to print\" tick the ones you want - word cards, fill the gaps, colouring, match the word and the picture, find the words, read and answer - click \"Save\", then \"Print\". Each is one A4 page.",
      "Under \"Videos to look up\" each line opens a search on YouTube or Bilibili. Watch a video before you show it - these are ideas, not checked videos.",
    ],
    tip: "YouTube needs a VPN in mainland China; Bilibili does not.",
  },
  {
    id: "P6", title: "Slides with no internet", needs: ["plans"],
    why: "Teach from a computer that cannot get online.",
    steps: [
      "At home, open the lesson and click \"Save for offline\". You get one file.",
      "On the lesson computer, double-click the file: it opens in the browser with no internet, child's screen and sheets included.",
      "The lesson shows \"Saved offline\". If you change it later, save it again.",
      "Several lessons at once: in \"Library\" tick them and click \"Save … for offline\".",
      "To record, share the internet from your phone - see \"No internet where you teach?\" on the lesson.",
    ],
  },
  {
    id: "P7", title: "Teaching a planned lesson", needs: ["plans"],
    why: "One button: the slides open and the recording starts.",
    steps: [
      "On the lesson in the plan choose \"In the room\" or \"Online\" and click \"Start lesson\". The slides open in their own window and the recording starts by itself.",
      "During the lesson \"Pause\" stops the recording and leaves the slides open. Closed the slides? \"Open the slides\" is at the top of the recording page.",
      "\"Finish & review\" ends the recording and opens the debrief.",
      "After the debrief, the review page shows \"Against the plan\": done, partly, not reached.",
      "\"Carry it over\" adds what was not reached to the next lesson in the plan; \"Leave it\" does not.",
    ],
    tip: "The homework is still built from what really happened in the lesson.",
  },
  {
    id: "P8", title: "The library", needs: ["plans"],
    why: "Use a lesson again instead of starting over.",
    steps: [
      "Open \"Plans\", then \"Library\": every lesson you have had written.",
      "Search by topic or word, and filter by age, level or your note.",
      "Mark a lesson \"Worked\" or \"Did not suit\" - a note for yourself.",
      "\"Use in a plan…\" copies a lesson into another child's or group's plan.",
    ],
  },
  {
    id: "P9", title: "Bible stories in a live lesson", needs: ["plans", "stories"],
    why: "Tell a Bible story over slides, from the same cards as the homework.",
    steps: [
      "Only for a child (or group) with Christianity switched on. In their plan, under \"Bible story for a live lesson\", click \"Add the next story\", or pick \"Another story…\" and \"Add it\".",
      "The story is told from its card and checked: every fact there and nothing added. The questions, the order of events, today's habit and the pictures come from the card.",
      "Teach it like any planned lesson. Once taught, the homework moves on to the next story too, and the message home says which story and habit it was.",
      "Not happy with the telling? \"Tell it again\".",
    ],
  },
];

/**
 * The 16-video core tutorial library (H318): EN+CN tutor topics and the 2 CN
 * parent videos, mapped onto the existing categories - no new category.
 *
 * 5 of the 7 tutor topics ship CN-only for now: their EN cut sits at Статус
 * Preview in Материалы, not Готово/Approved, per H318 §1 - publishing it as
 * final here would be exactly what that section says not to do. Their CN
 * mirror is Готово, so it plays on its own, with a "中文 only" label
 * (HelpVideo's `cnOnly`, H331) since there is no EN/CN toggle to say so
 * otherwise. Once Статус is advanced in Notion, flip `tutorial(id, cn, en)`'s
 * `en` to true here to add the EN cut - still a (small) code change to this
 * file, not data alone.
 */
const tutorial = (n: string, cn: boolean, en: boolean) => ({
  ...(en ? { file: `${MEDIA}/tutorials/help-${n}-v1-en.mp4`, poster: `${MEDIA}/tutorials/help-${n}-v1-en.jpg` } : {}),
  ...(cn ? { fileCn: `${MEDIA}/tutorials/help-${n}-v1-cn.mp4`, posterCn: `${MEDIA}/tutorials/help-${n}-v1-cn.jpg` } : {}),
});

export const TUTORIAL_FILMS: HelpFilm[] = [
  {
    id: "T1", title: "Add & Manage Students", ...tutorial("t1", true, false),
    why: "A tour of adding a student and keeping their record up to date.",
    steps: [
      "On the home screen click \"Add student\" and fill in name, age, English level and goal.",
      "Open the student to edit \"About them\" at any time - the homework theme is made from it.",
      "Not working with them for now? \"Archive student\" keeps everything and stops their links; \"Restore\" brings it all back.",
    ],
  },
  {
    id: "T2", title: "Preparing a Lesson", needs: ["plans"], ...tutorial("t2", true, false),
    why: "A tour of building a lesson plan before you teach it.",
    steps: [
      "Open \"Plans\". Under \"New plan\" choose one child, a saved group or several children, then \"Open the plan\".",
      "Set the \"Lesson length\" and, if you like, \"What the parents want\", then type a topic or leave it empty and click \"Make the lesson\".",
      "Open any lesson in the plan and click \"Make the slides\" to write it.",
    ],
  },
  {
    id: "T3", title: "Reflection and Debrief", ...tutorial("t3", true, false),
    why: "A tour of the debrief after a lesson.",
    steps: [
      "Click \"Start debrief\" and answer five short questions out loud, or \"Type it instead\".",
      "Use \"Next prompt\" between questions and \"Finish\" at the end.",
      "Fix any word the recogniser got wrong, then \"Save debrief\".",
    ],
  },
  {
    id: "T4", title: "Personalized Homework", ...tutorial("t4", true, false),
    why: "A tour of how homework is built from the lesson and sent.",
    steps: [
      "After the debrief the games are built by themselves from today's mistakes, in the student's own look, and sent to the student.",
      "\"Overview of the homework\" plays it exactly as the child does. Not right? \"Build different ones\" before they start.",
      "Once handed in, \"See the answers\" shows every answer and a score per game.",
    ],
  },
  {
    id: "T5", title: "Student Dashboard", ...tutorial("t5", true, false),
    why: "A tour of a student's own progress view.",
    steps: [
      "The student plays on their own link or sign-in, at home, in their own theme.",
      "\"Family sign-in and private links\" on the student's page is how they and their parent get in.",
    ],
  },
  {
    id: "T6", title: "AI Teaching Copilot", needs: ["copilot"], ...tutorial("t6", true, true),
    why: "A tour of the Copilot and what it can do during prep and teaching.",
    steps: [
      "Open Copilot, choose the student at the top, and, while preparing a lesson, which one to work on.",
      "Type a question about that student, or ask for a lesson to be made or changed - it answers only from their own records.",
      "A drafted lesson or change is shown as a proposal you keep or discard; nothing is sent or published by itself.",
    ],
  },
  {
    id: "T7", title: "Printable Teaching Materials", needs: ["plans"], ...tutorial("t7", true, true),
    why: "A tour of the printable sheets and when to use them.",
    steps: [
      "Under \"Sheets to print\" tick the ones you want - word cards, fill the gaps, colouring, match the word and the picture, find the words, read and answer - click \"Save\", then \"Print\".",
      "Each sheet is one A4 page.",
    ],
  },
];

const TUTORIAL_CATEGORY: Record<string, HelpCategory> = {
  T1: "start", T2: "prepare", T3: "teach", T4: "homework", T5: "homework", T6: "resources", T7: "resources",
};

/**
 * The 2 CN parent videos (H318 §6): Mandarin by design, for parents, no
 * EN/CN toggle. Surfaced here for the signed-in tutor's Help Centre, and
 * separately embedded straight into the parent weekly-note page
 * (ParentHome) - two different audiences, same two files.
 */
export const PARENT_FILMS: HelpFilm[] = [
  {
    id: "CNP1", title: "了解孩子的学习进度 (Understanding Your Child's Progress)",
    file: `${MEDIA}/tutorials/help-pv1-v1-cn.mp4`, poster: `${MEDIA}/tutorials/help-pv1-v1-cn.jpg`, seconds: 49,
    why: "Shows a parent how to read the weekly note.",
    steps: [
      "页面顶部是本周情况的一段话：孩子做得好的地方，以及还需要加强的地方 (The top of the page is this week in a few sentences: what your child is doing well, and what still needs work).",
      "往下是本周的课堂记录和已完成的作业，按时间顺序排列 (Below that: this week's lessons and finished homework, in order).",
      "点亮的部分是老师确认孩子已经掌握的内容 (The highlighted parts are what the tutor has confirmed your child has learned).",
    ],
  },
  {
    id: "CNP2", title: "个性化作业如何帮助孩子学习 (How Personalized Homework Helps Your Child)",
    file: `${MEDIA}/tutorials/help-pv2-v1-cn.mp4`, poster: `${MEDIA}/tutorials/help-pv2-v1-cn.jpg`, seconds: 46,
    why: "Shows a parent why the homework their child gets helps them learn.",
    steps: [
      "作业是根据这节课孩子说错或答错的地方自动生成的，不是统一的练习册 (Homework is built from the mistakes your child actually made in that lesson, not a generic workbook).",
      "作业会用孩子自己的主题和喜欢的风格呈现，让他们更愿意完成 (It's presented in your child's own theme and style, so they're more willing to do it).",
      "完成后可以在这个页面看到分数和每一题的答案 (Once it's done, this page shows the score and every answer).",
    ],
  },
];

const PARENT_CATEGORY: Record<string, HelpCategory> = { CNP1: "parents", CNP2: "parents" };

/** Every film the Help Centre can show: the original set plus the tutorial library. */
const ALL_FILMS: HelpFilm[] = [...HELP_FILMS, ...TUTORIAL_FILMS, ...PARENT_FILMS];

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

// ---------------------------------------------------------------------------
// The Help Center (UI/UX V2, prototypes 20 and 21): categories and search.
// ---------------------------------------------------------------------------

/** The approved categories, in order. One with no topic for this tutor is not shown. */
export const HELP_CATEGORIES = [
  { id: "start", label: "Getting started" },
  { id: "prepare", label: "Lesson preparation" },
  { id: "teach", label: "Teaching & Debrief" },
  { id: "homework", label: "Homework & Progress" },
  { id: "groups", label: "Groups & Agency" },
  { id: "resources", label: "Resources & Copilot" },
  { id: "parents", label: "Parent communication" },
  { id: "trouble", label: "Troubleshooting" },
] as const;
export type HelpCategory = (typeof HELP_CATEGORIES)[number]["id"];

const TOPIC_CATEGORY: Record<string, HelpCategory> = {
  A0: "start", A5: "start", A11: "start", A12: "start", A13: "start",
  P2: "prepare", P4: "prepare", P5: "prepare", P6: "prepare", P8: "prepare",
  A14: "teach", P3: "teach", P7: "teach", P9: "teach",
  A3: "homework", A4: "homework", A6: "homework", A7: "homework", A8: "homework", A18: "homework",
  A1: "groups", P1: "groups",
  A9: "parents", A10: "parents", A17: "parents",
  A2: "trouble", A15: "trouble", A16: "trouble",
  ...TUTORIAL_CATEGORY,
  ...PARENT_CATEGORY,
};

/** A topic's category; one not placed yet is getting-started rather than lost. */
export function categoryOf(id: string): HelpCategory {
  return TOPIC_CATEGORY[id] ?? "start";
}

export function categoryLabel(id: HelpCategory): string {
  return HELP_CATEGORIES.find((c) => c.id === id)?.label ?? "Help";
}

/** One searchable entry: a topic, or a chapter of the whole-cycle film. */
export type HelpEntry = { id: string; title: string; href: string; where: string; text: string };

export function helpEntries(topics: ReturnType<typeof helpFor>): HelpEntry[] {
  return [
    ...CORE_CHAPTERS.map((c) => ({
      id: c.id,
      title: c.title,
      href: `/help#${c.id.toLowerCase()}`,
      where: CORE_FILM.title,
      text: c.steps.join(" "),
    })),
    ...topics.map((f) => ({
      id: f.id,
      title: f.title,
      href: `/help/${f.id.toLowerCase()}`,
      where: categoryLabel(categoryOf(f.id)),
      text: [f.why, ...f.steps, f.tip ?? ""].join(" "),
    })),
  ];
}

/**
 * Entries holding every word of the query, titles first. Plain words, no
 * ranking model: a tutor typing "parent" finds every place parents come up.
 */
export function searchHelp(entries: HelpEntry[], query: string): HelpEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const hits = entries.filter((e) => {
    const all = `${e.title} ${e.text}`.toLowerCase();
    return words.every((w) => all.includes(w));
  });
  const inTitle = (e: HelpEntry) => words.some((w) => e.title.toLowerCase().includes(w));
  return [...hits.filter(inTitle), ...hits.filter((e) => !inTitle(e))];
}
