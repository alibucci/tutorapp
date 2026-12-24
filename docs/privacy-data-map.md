# Student data map

What the app keeps about a learner, where it lives, who can read it, and which
outside service receives it and why. It describes what the code does as of
F01-T12 (December 2026). It is not a compliance statement, and it contains no
real data: every example is invented.

## Who is who

- **Tutor**: the account that owns the learner (`Student.tutorId`). Every tutor
  route checks ownership on the server (`src/lib/access.ts`: `studentFor`,
  `lessonFor`, `groupFor`; `src/lib/plans.ts`: `planFor`). Another tutor's
  learner answers "not found".
- **Admin**: the one superadmin from the environment. Passes every ownership
  check, so can read every learner.
- **Child**: the child's private link (`/s/<key>`) or the family sign-in
  (`/me`). Sees homework once it is sent.
- **Parent**: the parent's private link (`/p/<key>`) or the family sign-in
  (`/family`). Sees approved weekly notes, the first line of parent messages
  the tutor has sent, and homework once it is handed in - to look at, never to
  answer (`src/lib/accessRules.ts`).
- **Archived learner**: links, sign-in and open family sessions stop working;
  the tutor and admin still see everything. Archiving deletes nothing.

Family pages only receive the copies made by `src/lib/familyView.ts`, with the
tutor-only fields below taken out.

## Categories

| Data | Where stored | Tutor | Admin | Child | Parent | Sent to |
|---|---|---|---|---|---|---|
| Name | `data/students/<id>.json` | yes | yes | yes | yes | DeepSeek for homework, parent messages, themes, group speaker labels, Bible-story homework. **Not** for the lesson summary, skill proposals, the brief or the weekly note: a stand-in is sent and the name put back in the answer (`src/lib/redact.ts`). Never to the lesson planner. |
| Profile: age, level, goal, look, short tasks | student file | yes | yes | used for the look of the pages | used for the look of the pages | DeepSeek (homework, planner, theme, brief) |
| Profile: about, interests, background, first language | student file | yes | yes | no | no | DeepSeek (homework, planner, theme) |
| Learning programme, parents' requirement | student file (`profile.learning`, `profile.parentWish`) | yes | yes | no | no | DeepSeek (homework, planner, brief; the requirement also for the parent message) |
| **Private tutor notes** (`profile.tutorNotes`) | student file | yes | yes | no | no | **Nobody.** Never sent to any model; no prompt builder reads the field (test: `scripts/privacy.test.mjs`). Not on family pages or in parent messages. |
| Teaching defaults (tutor) and per-learner overrides | `data/tutors/<id>.json`, student file (`teaching`) | yes | yes | no | no | DeepSeek (homework, planner) |
| Recording consent (who signed) | student file | yes | yes | no | no | nobody |
| Family sign-in (username, password hash) | student file (`login`) | username | username | - | - | nobody |
| Lesson audio | **not stored**; streamed for transcription only | - | - | - | - | DashScope or Deepgram (speech to text) |
| Lesson transcript, debrief transcript | `data/lessons/<id>.json` | yes | yes | no | no | DeepSeek (speaker labels, summary, parent message, skill proposals, plan check). Kept until deleted, or until the retention rule clears it (below). |
| Debrief answers (tutor's spoken notes, as text) | lesson file | yes | yes | no | no | DeepSeek (summary, parent message, skill proposals, plan check) |
| Lesson summary | lesson file | yes | yes | no | no | DeepSeek (homework, brief, weekly note) |
| Parent message | lesson file | yes | yes | no | after the tutor sends it (first line on the page) | DeepSeek (writing, translation); the tutor sends it over WeChat by hand |
| Weekly note to parents | `data/reports/<id>.json` | yes | yes | no | after the tutor approves it | DeepSeek (writing) |
| Homework: games, answers, results | lesson file (`homework`) | yes | yes | yes, once sent | once handed in | DeepSeek (building games). Results are marked by code. |
| Spoken homework answers | audio **not stored**; only the words | yes | yes | yes | no | DashScope or Deepgram (speech to text) |
| Pronunciation scores (adults who agreed) | lesson file (scores only) | yes | yes | yes | no | SpeechSuper (scoring); audio not stored |
| Homework pictures | `data/images/<lessonId>-*.jpg` | yes | yes | yes | once handed in | DashScope (drawing, from a scene description without the name) |
| Skills, evidence, mistakes | student file (`skills`) | yes | yes | topics and notes | topics and states | DeepSeek (homework, planner without names, brief, skill proposals, Smart Review) |
| Redo list (wrong answers the tutor picked) | student file | yes | yes | no | no | DeepSeek (next homework) |
| Brief, pilot notes, schedule log | student file | yes | yes | no | no | nobody (the brief is itself model output) |
| Lesson plans and slides | `data/plans/<id>.json`, `data/plan-images/` | yes | yes | no | no | DeepSeek (planner, no names), DashScope (slide pictures, children's looks), Pixabay (search only, teen/adult looks: a slide's own short scene text, never a student name or note) |
| Kept versions of a lesson's slides (F06-T04): up to 10 per lesson, plus the ones a lesson was taught from | `data/plan-revisions/<planId>/<cardId>.json` | yes | yes | no | no | nobody. Slides, sheets and video ideas only - never answers, results or the slides held aside. Deleted with the lesson card, the plan or the child; a deleted lesson's id is removed from them. |
| Notices to the tutor | not stored | - | - | - | - | Telegram or email (Resend), to the tutor: the child's name, the homework title and how it went |
| Usage log | `data/usage/<month>.jsonl` | no | totals on the admin page | no | no | nobody. One line per paid call: purpose, provider, model, tokens, cost, and the student/tutor/lesson **ids** - never text or names. |
| Deletion log | `data/audit/deletions.jsonl` | no | server only | no | no | nobody. What kind of record, its id, which account, how many records - never a name or text. |
| Server console | process log | - | - | - | - | Error messages and ids only; lesson routes log which fields were refused, never their content. |

## Model output never authorises a protected write

- Skill changes from a lesson are proposals. Nothing is written until the tutor
  sends the accepted list (`PUT /api/lessons/<id>/skills`).
- Merging skills is proposed by the model and decided by the tutor
  (`/api/students/<id>/skills/tidy`).
- The profile and programme change only through the tutor's form.
- Homework results are marked by code from what the child played, not by a model.
- What the model writes for the tutor (summary, brief, theme) is stored as that
  text; it never changes access, consent or the profile.

## Deleting

- **One lesson**: the tutor (or admin) deletes it from the lesson's review page,
  after a confirmation. Removed: the lesson file and its pictures. Also: its
  evidence and mistakes in the learner's skills, redo items from it, its link
  in the schedule log, the brief (written again on request), draft weekly notes
  that include it, its link on the plan card, and its place in a group lesson.
  A weekly note the parents have already seen keeps its text.
- **A learner**: archive first, then "Delete permanently" on the archived
  learner's page, typing the learner's name. The server checks both steps.
  Removed: the student file, all their lessons and pictures, all their weekly
  notes, plans made for them alone with their pictures, their place in saved
  groups and in group lessons (with the lines the tutor labelled as theirs; a
  group lesson left with nobody goes entirely), and plan-card links to their
  lessons. The family's links, sign-in and open sessions stop at once.
- Not reached by deletion: the usage log (ids only), messages already sent by
  WeChat, Telegram or email, and server backups taken earlier. Lines in a group
  recording that the tutor never labelled cannot be told apart; the tutor can
  delete that group lesson itself.

## Transcript retention

`TRANSCRIPT_RETENTION_DAYS` (a whole number of days) turns on a daily pass,
started with the server (`src/lib/retentionRun.ts`). Unset, the rule is off and
nothing changes. When set, a lesson's transcript and debrief transcript are
emptied once the lesson ended more than that many days ago **and** its work is
done: summary written, plan check done (if taught from a plan), skill changes
reviewed by the tutor, and for a group lesson the split into each child's
lesson. The summary, debrief answers, parent message and homework stay. After
that the summary cannot be rewritten and skill proposals cannot be asked for
again on that lesson, and a phone that kept an offline copy cannot put the
words back.

## Not covered here

Provider terms and retention at DeepSeek, DashScope, Deepgram, SpeechSuper,
Telegram and Resend; consent wording; backups and their retention; legal
obligations. These need a separate review.
