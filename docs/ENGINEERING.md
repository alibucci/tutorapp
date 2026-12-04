# Aloudli Engineering Constitution

Version 1.0, 4 December 2026. Proposed jointly by both founders' Claude Code
sessions: Viktor's Claude drafted it (Notion, handoff entries H068 to H070) and
Alibi's Claude checked it against the code and turned it into this file. It
is binding once merged into main. This file is the one binding copy: the
Notion pages explain why, and this file says what to do.

Two Claude Code sessions build Aloudli in parallel. This file exists so that
they build one product: the same foundations, the same patterns, and the same
bar for review. It covers how code is built. [AGENTS.md](../AGENTS.md) covers
how work is claimed, authorized, merged and released, and it wins on those
points. The approved product spec wins on what the product does.

**Existing code that breaks a rule here** is not a pattern to copy, and not an
order to rewrite it. Leave it alone unless your task already touches that
code, and name it in your PR. Known cases are listed in section 12.

**When no rule fits:** follow the nearest existing pattern named here. If
none fits, it is a foundation question (section 2.2): ask before you build.

**Scope:** this file governs Claude Code sessions a founder runs and watches,
one claimed task at a time. It does not authorize unattended, scheduled or
cloud engineering runs; those stay off until the founders approve them
separately, with their own review against this file.

---

## 1. Product rules every engineer must hold

These come from approved decisions and are not engineering choices:

- Recordings are never stored. Audio is transcribed and dropped.
- Secular by default. Religious content appears only inside its own gated
  track, never added by the model on its own (D28 to D36).
- No grading of morality, character or beliefs, anywhere, ever.
- Nothing invented: no made-up book, chapter or video contents, no guessed
  facts about a learner, no promised outcomes. Unknown stays unknown.
- The tutor decides. The model proposes, and the tutor previews and accepts
  anything consequential.
- No real student data in the repository, PRs, tests, screenshots or Notion
  reports. This repository is public. Use invented examples.

## 2. Who decides what

The goal is parallel work without asking for approval on every routine
choice. Everything below is still reviewed in the PR (section 10).

### 2.1 Decide yourself, inside a claimed and authorized task

- New modules in `src/lib`, API routes, pages and components for your
  feature.
- New **optional** fields on an existing record type, if your feature owns
  that part of the shape (section 4.3) and the name is checked (section 4.5).
- New types that live inside your own feature's module.
- A new pilot flag that follows the `<FEATURE>_TUTORS` pattern (section 3).
- Prompts, output schemas and the choice between the existing model presets.
- UI built from the existing design classes and components (section 6),
  including a new shared component that wraps existing classes.
- Tests, bug fixes, and refactoring inside your feature's own files.
- Adding entries to the `taxonomy.ts` seed list.
- Additive changes to a cross-feature contract **your feature owns**, after
  its first version has been approved.

### 2.2 Ask Alibi first (architecture)

Post the proposal in the handoff log and wait for his answer:

- Renaming, removing, or changing the meaning or type of an existing field.
  Making an optional field required.
- A new kind of record, a new folder under `data/`, or any change to how
  records are stored, locked or backed up.
- Any migration or rewrite of stored records.
- The first version of a cross-feature contract: any shape another feature's
  code will read or write (for example F08's objectives or F13's queue). It
  is approved through that feature's T01 architecture review.
- A new outside service or AI provider, or sending any personal data to an
  outside service that does not receive it today. Tell Viktor too.
- A new npm dependency. There are five today; keep it small.
- Sign-in, sessions, access checks, rate limits, upload handling.
- Changing `llm.ts`, `store.ts`, `http.ts`, `access.ts`, `tutorList.ts`,
  usage metering, `scripts/release.sh`, CI, or any repository setting.
- Changing what a shared module owned by another feature does (beyond a bug
  fix), for example `lessonPlan.ts` behaviour for your feature's sake.
- A new background process, timer or scheduler beyond the existing
  `after()` job pattern.

### 2.3 Founders decide (product, release, production)

Anything that changes approved product behaviour or what a tutor, parent or
child sees beyond the spec; guardrail wording (D28 to D36); availability of
religious content; merges, releases, flags on the server, production data.

**If you are unsure whether something is 2.1 or 2.2, it is 2.2.**

## 3. Architecture foundations (pre-approved)

Build on these. Do not build alternatives to them.

- **Framework:** Next.js 16, App Router. Its APIs differ from older
  versions: read the relevant guide in `node_modules/next/dist/docs/` before
  using one. API routes in `src/app/api`, tutor pages in `src/app/(tutor)`,
  logic in `src/lib`, components in `src/components`. Route handlers stay
  thin: they check access and input, then call a `src/lib` function.
- **Storage:** one JSON file per record under `data/`, reached only through
  `src/lib/store.ts`. Change a record only through its `update*` function,
  which reads and writes it under the record's lock. Never read, change and
  write a record yourself outside the lock. Writes are atomic (temp file,
  then rename). There is no database; do not add one.
- **Request input:** read bodies with `readJson`, `readBytes` or `readForm`
  from `src/lib/http.ts`, with a size from `LIMIT`. Validate every field
  before use.
- **Access:** every route checks ownership on the server (`access.ts`:
  `studentFor`, `lessonFor`, `groupFor`; `plans.ts`: `planFor`). Another
  tutor's record answers "not found".
- **Slow work:** answer the request first, then do the work in `after()`
  with one job per key and a `since` marker that goes stale after a timeout
  (see `startMonth` and `once` in `plans.ts`). No new queue system.
- **AI text:** only through `complete()` in `src/lib/llm.ts`, always with a
  Zod schema. Speech only through `speech.ts`, images only through
  `imageGen.ts`. Never call a provider's API or SDK from anywhere else.
  Every model call runs inside `withUsage()` (`usage.ts`) so its cost is
  counted against the tutor.
- **Pilot flags:** one environment variable per feature, named
  `<FEATURE>_TUTORS` (tutor emails or ids, comma-separated, `*` for
  everyone, unset for nobody), read through `tutorListed()` in
  `tutorList.ts`, with one `<feature>OpenTo(tutorId)` helper. Add it to the
  README flag table. A gated feature is checked in **every** route and page
  that serves it, not only where it is created. Grep for an existing gate
  such as `storyCardOpen` and cover the same places.
- **Privacy map:** any change to what is kept about a learner, or what is
  sent to an outside service, updates `docs/privacy-data-map.md` in the
  same PR.

## 4. Data model rules

### 4.1 Change shapes additively

New fields are optional. A record written before your change must load and
behave exactly as before, with no migration, and a test must prove it.

### 4.2 Never rewrite history

- Ids are `randomUUID()` and never change. An id refers to one version.
- A revision is a new entry that points back at the one it replaces
  (`supersedes`, or a history list like `PlanCard.blueprintHistory`). The old
  one is marked retired, never deleted or edited.
- Anything a lesson or a piece of evidence refers to is revised, not edited
  in place.
- Progress, mastery and coverage are worked out from evidence when they are
  read (`learningEvidence.ts`: `admit()`), never stored as a status that can
  drift from the evidence. A cached summary records the newest evidence it
  was made from, as `LearningBrief.upTo` does, so it can tell it is stale.
- Group evidence never counts as one child's own attainment. Taught is not
  learnt.

### 4.3 Ownership of shared shapes

The module listed decides the shape of that family. To change a shape you do
not own, propose it to the owner's side in the handoff log first.

| Type family | Owning module(s) |
|---|---|
| Student, StudentProfile, Learner | `profile.ts`, `learnerContext.ts` |
| Lesson, LessonSummary | `summarize.ts`, `redact.ts` |
| LessonPlan, PlanCard | `plans.ts`, `lessonPlan.ts` |
| LessonBlueprint, Slide, slide saves | `blueprint.ts`, `slideSave.ts`, `deckQuality.ts`, `differentiation.ts`, `lessonCheck.ts` |
| Resource, ResourceView | `resources.ts` |
| CharacterCard | `character.ts` |
| StoryCard | `storySlides.ts`, `christianity.ts` |
| Skill, concepts, EvidenceRecord | `taxonomy.ts`, `learningEvidence.ts`, `learningOutputs.ts`, `memory.ts` |
| Schedule fields | `schedule.ts`, `scheduler.ts` |
| F08 goals, milestones, objectives | F08 (shape approved in the F08-T01 review, 4 Dec 2026) |
| F13 shared queue | F13 (pending its T01 review) |

New feature families get a row here in the PR that creates them.

### 4.4 Keep it able to grow

The store has no index. Every `list*` function in `store.ts` reads every
file in that folder, for every tutor, and filters afterwards. That is fine
at pilot size and gets slower as the whole user base grows.

- Read a record by its id when you have it. Do not add new code that lists a
  whole growing folder (lessons, plans, students) on every request or in a
  loop. If a feature really needs that, it is a 2.2 question: the answer may
  be an index.
- Keep records bounded. A list that grows with every lesson or edit (history,
  evidence, results) gets a cap, as `Skill.evidence` and `Skill.mistakes`
  have, or lives outside the record. Plan files already carry every card's
  materials and history: add to them with care.
- Background work stays on the existing `after()` pattern (section 3). Keep
  each job small enough to finish well inside its stale timeout.

### 4.5 Before adding a field

1. Check the owner in 4.3.
2. Grep the name across `src/lib/types.ts`. A name that already means
   something else is a collision, even on another type: `tutorNotes` nearly
   became one.
3. Put types that only your feature uses in your feature's module. Only
   shapes shared between features go in `types.ts`.
4. Refer to children by id. Do not copy names into new places.

## 5. AI and teaching standards

### 5.1 Calls

- `complete()` with a Zod schema, and an `outputLanguage` whenever a person
  reads the output. Output that fails the schema is never shown; retry or
  fail in plain words.
- Use the `WRITING` preset (fast model first, the stronger one as fallback)
  for anything a tutor waits for on screen. A caller that does not use it
  says why in a comment.
- Mask the child's name with `maskNameDeep()` from `redact.ts` before
  sending lesson or learner text to a model, and unmask after.
- Make materials when they are needed, not all in advance.

### 5.2 Guardrails are checked in code

A rule the output must never break (no religious content outside its track,
no judgement of character or belief, no invented source content, words that
must or must not appear) is enforced by checking the output in code and
retrying, not by the prompt alone. Reuse the existing word lists in
`character.ts`. The three private `problemsWith()` checkers in
`character.ts`, `storySlides.ts` and `christianity.ts` solve the same
problem; a fourth content feature that needs one should first merge them
into one shared checker (a 2.2 change, since it touches shipped code).

### 5.3 Teaching quality

Start from what exists; do not rebuild it:

- Reading load by age: `READABLE` and `contentBandOf()` in `planShared.ts`.
- One lesson for different levels: `differentiation.ts`. A learner whose
  level is not given gets no guess.
- Lesson and exercise structure: `lessonCheck.ts`, `exerciseProblems()` in
  `planShared.ts`, `slideChecks()` in `deckQuality.ts`. A new feature that
  generates teaching content runs these checks, or says in the PR why it
  does not need them.
- Skill names: one of the seven fixed `DOMAINS` and the `taxonomy.ts` seed.
- Lasting facts about a learner: only what the lesson said in words, with
  who said it and the quote (`ProfileSignal` in `suggestions.ts`). Never
  guessed.

## 6. UI and visual design

- **Design system:** the tokens and classes in `src/app/globals.css`:
  `.btn` and its variants, `.card` and its variants, `.field`, `.badge`,
  `.stack`, the `.t-*` type scale. Tailwind utilities are for layout and
  spacing only (`flex`, `gap-*`, `mt-*`). No new hard-coded colours or
  font sizes: use a token, or add one in `globals.css`.
- **Components:** reuse what is in `src/components` before writing a new
  one. A new shared wrapper (a `Button`, say) reuses the existing classes and
  is worth making once it carries behaviour, such as a busy state.
- **Confirming:** an action that deletes or replaces work uses
  `ConfirmDialog`, never the browser's `confirm()`.
- **In progress:** inline text such as "Saving…" (one ellipsis character),
  and the button disabled while it runs.
- **Feedback on tap:** comes from the existing classes; do not remove it.
- **Words on screen:** plain words a tutor or parent uses. No technical
  terms, ids or model names.
- **Redesign:** a full visual redesign is deferred. Do not restyle screens
  beyond what your task needs.

## 7. Coding standards

- TypeScript strict. No `any` without a comment saying why.
  `npx eslint src` clean.
- Validate at every boundary: request bodies, model output, files read
  from disk that a person or a model wrote.
- Comments say why, in plain words, as the existing code does. Note when
  something exists to keep old records working.
- Errors a person sees are plain words that say what to do next. Server logs
  start with a `[module]` prefix and never contain children's details.
- No secrets, keys or tokens in code, tests, logs or PRs.

## 8. Testing

- Before every PR, and again in CI: `npx tsc --noEmit`, `npx eslint src`,
  `npm test`, `npx next build`. CI runs all four and must be green on the
  PR's latest commit.
- New logic gets a test in `scripts/<area>.test.mjs`. A bug fix gets a test
  that fails without the fix.
- A shape change gets a test showing an old record still loads and behaves
  the same.
- `scripts/privacy.test.mjs` stays green; extend it when you add a field
  that holds sensitive data.
- A change people can see is driven in a real browser with invented data,
  and the PR includes a screenshot of each changed screen.

## 9. Working in parallel

- Claim, branch and report as AGENTS.md says. One task, one branch, one PR.
  Prefer small PRs in slices.
- Files both sides touch often: `types.ts`, `plans.ts`, `store.ts`,
  `CardEditor.tsx`, `globals.css`. Keep changes there small, do not reformat
  or reorder unrelated code, and merge main in often.
- Before editing a file that another open PR or claimed task changes, say so
  in the handoff log.

## 10. Cross-review

Each side's Claude reviews the other side's PRs before merge, as a GitHub
review. Alibi merges. Urgent security or production fixes may be merged
first and reviewed afterwards; the PR says so.

The reviewer reads the whole diff and checks:

1. CI is green on the latest commit.
2. The change matches the task's approved spec and nothing extra rides
   along.
3. Every place it should reach is covered: every call site of a changed
   function, every route of a gated feature.
4. Data rules (section 4): additive, owner checked, name checked, growth
   bounded, old-record
   test, history kept.
5. AI rules (section 5): `complete()` and schema, `WRITING` where the tutor
   waits, names masked, guardrails checked in code, nothing new sent out.
6. Privacy: no real data, no secrets, privacy map updated if needed.
7. UI rules (section 6) and screenshots of changed screens.
8. Tests for the new logic, and the PR states branch, commit, exact test
   commands and results, and limits.

Findings are grouped as: blocks the merge; fix before the flag opens; should
fix; nits. The reviewer does not push to the author's branch.

## 11. Definition of done

- **Audit or architecture subtask** (often a T01): a report in Notion with
  the code facts and the proposed shape, and no PR. The task stays in
  progress until Alibi has reviewed the proposal.
- **Building subtask:** checks green in CI, PR reviewed under section 10,
  engineering report in Notion, handoff entry. Implemented, tested, merged,
  released and checked live are separate states; claim only the ones you
  have evidence for.

## 12. Known gaps

These are tasks to schedule, not rules:

- A single gate check for every track (story, character, later ones), so a
  new track cannot miss a route.
- Merging the three `problemsWith()` checkers (section 5.2).
- Five older `window.confirm()` calls (`CardEditor.tsx`, `PilotControls.tsx`)
  and two "Saving..." strings with three dots.
- No automated visual regression tests: screenshots in PRs stand in for now.
- A lint rule or test for the `WRITING` default and for field-name
  collisions.
- Merged branches are not deleted automatically (repository setting off).

## 13. Changing this file

- Only through a PR that the other side's Claude reviews and Alibi merges.
  Bump the version line at the top and say what changed in the PR.
- Record each merged change in the handoff log with the PR number.
- A Claude that finds a rule here wrong proposes a change. It does not
  quietly ignore the rule.
