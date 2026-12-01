# F01-F03 verification: traceability matrix (F01-T13)

Every approved requirement of F01 (Student Intelligence), F02 (Learning
Evidence) and F03 (Lesson Design), traced to the test or check that verifies
it, with its status. Written for F01-T13, December 2026. It holds no real data,
names, addresses or links: every learner below is fictional.

## How this was run

- Code: branch `f01-t13-verification`, on top of `9582497` (head of PRs #2,
  #3, #4 and the F01-T10/T11 work). Not merged, not deployed.
- Machine: macOS, Node 24.11.1, Next.js 16.3.8. Local only. No model keys were
  set, and no model, speech or image provider was called.
- Automated: `npm test` (node:test, `scripts/*.test.mjs`): 332 tests, 332
  pass. `npx tsc --noEmit`, `npx eslint src`: clean. `npx next build --webpack`:
  passes.
- Dev server: `npx next dev --webpack` on a temporary data folder of fictional
  tutors, learners, lessons, a plan and a group, deleted afterwards. Flags were
  passed on the command line only (`LEARNING_TUTORS` and `LESSON_PLANS_TUTORS`
  name one fictional tutor; a second fictional tutor is on neither).
- Browser: a scripted headless Chromium run of the main flows (kept outside
  the repository with the fixtures it seeds), at 1280 px and at 375 px:
  72 of 72 checks pass at each width. The F01-T10 student-page run was repeated:
  91 of 91.
- Regression: the same pages rendered by the pre-wave code (`150c705`) and by
  this branch, same data, for the tutor on neither list (see Regression).
- Data checker (`scripts/check-data.mjs`, read-only) on
  `scripts/fixtures/data-legacy` and on the seeded data, before and after the
  browser run.

## Status words

| Status | Meaning |
| --- | --- |
| **Auto** | Verified by an automated test in `npm test`. |
| **Auto + dev** | As Auto, and also driven in a browser on the dev server. |
| **Dev** | Verified on the dev server only (browser script or route check). |
| **Unverified** | Implemented, but not verified here; the reason is given. Most need real model output. |
| **Not implemented** | Not built. Usually owned by a later feature. |
| **Blocked** | Cannot be verified yet; the blocker is given. A blocked check is not a pass. |

A requirement with parts in different states has one row per part. A mock or
stub is never counted as live verification: tests that stub the model check
what is *sent* and how the answer is *handled*, never the model's quality.

Test references are `file: test name` (file under `scripts/`).

## F01 Student Intelligence: functional requirements

| Req | What | Verified by | Status |
| --- | --- | --- | --- |
| SI-01 | Core profile: only the name required; age, level, goal, first language, interests, background, private notes optional; unknown stays unknown; one record for every editor | `profile.test.mjs`: a name-only student has an empty profile; a full profile keeps every field, trimmed; long text is cut at the limits, and a made-up level is refused. `learnerContext.test.mjs`: unknown stays unknown. Browser: name-only create, then details added | Auto + dev |
| SI-01b | Future Copilot edits use the same record | Copilot (F07) not built | Not implemented |
| SI-02 | Progressive onboarding: fast creation, optional fields later, incomplete profiles usable, no required AI call | `profile.test.mjs`: enriching a learner with no profile yet works from nothing; a form opened before the new fields existed does not wipe them. Browser: create with the name only (no model call, no theme), then age and interests added on the same id; the new learner's page works with every tab | Auto + dev |
| SI-02b | Gather more through lesson intelligence and Copilot | Lesson-summary suggestions: see SI-09. Copilot (F07, DEP-003) | Not implemented (Copilot part) |
| SI-03 | Preferences: mandatory lines (avoid, requirements, curriculum, parents) apart from aims and preferences; editing; provenance | `learning.test.mjs`: every field set reads as one short block, mandatory lines first and marked; mandatory and ordinary come from one list. `scenePrompt.test.mjs`: topics to avoid reach the picture. `lessonCheck.test.mjs`: mandatory lines must show in the plan; topics to avoid found as whole words. `profile.test.mjs`: every save is stamped with when and by whom. Browser: programme saved, must-follow and objectives stored apart, profile untouched, logged | Auto + dev |
| SI-03b | Interests used where they help, never displacing the objective | Prompt wording only; depends on the model | Unverified (needs real model output; `live-quality.mjs` cases a2-child, b1-teen) |
| SI-04 | Tutor defaults, per-learner and per-task overrides, the seven-level instruction order, conflicts surfaced | `teaching.test.mjs`: saved defaults reach the lesson prompt; a learner's override; a one-off wish never changes the stored defaults; mandatory constraints stay above the preferences, in the order and in the text; no defaults leave the prompts exactly as before. `lessonCheck.test.mjs`: mandatory lines must show in the plan. Browser: defaults saved on the account; a learner override saved; the tutor's defaults unchanged | Auto + dev |
| SI-04b | The model actually follows the order when lines conflict | Depends on the model | Unverified (needs real model output) |
| SI-05 | Learning memory: skills, strengths, difficulties, recurring mistakes, corrections, observations, results; evidence apart from interpretation and recommendation, with source and date | `memoryPolicy.test.mjs`: evidence, interpretation and recommendation are kept apart, each with source and date; no evidence, no claims; progress and regression come from the same rules. `planMemory.test.mjs`: recurring mistakes. `memory.test.mjs`: ids are stable; merging duplicates loses nothing. F01-T10 browser run: reason opens from the overview with its evidence | Auto + dev |
| SI-06 | English-first taxonomy, stable concepts, equivalent terms | `evidence.test.mjs`: equivalent terms are one concept, related ones stay apart; a skill is found by its concept, worded another way; domains: concept first, then area | Auto |
| SI-06b | Full F02 taxonomy, aliases and legacy mapping (DEP-002) | 20 starting concepts only | Not implemented (beyond the starting set) |
| SI-07 | Five descriptive states, no percentages, exposure apart from ability | `evidence.test.mjs`: nothing recorded is insufficient evidence; the same evidence gives the same state, in any order; recognition-only success is not demonstrated strength; assisted is not independent; old evidence is uncertainty, not regression. `memory.test.mjs`: never a made-up percentage. `planMemory.test.mjs`: nothing percentage-like, ever. `studentPage.test.mjs`: state counts list every state | Auto |
| SI-07b | Rule calibration against a tutor's judgement (DEP-001) | `tutorAgreement.test.mjs`: rules agree with the fixture judgement on 12 of 17; the fixture was judged by Claude, not a tutor | Blocked (needs a tutor to judge the 5 disagreements) |
| SI-08 | Hybrid updates: results recorded automatically; inferred, consequential changes only with the tutor; visible, attributable, correctable | `memoryPolicy.test.mjs`: results are automatic, interpretations and lasting decisions are the tutor's; a model is never an actor, and an inference is never authority; a protected write without tutor authority is refused and changes nothing; undo leaves alone what changed since. `suggestions.test.mjs`: only a tutor accepting may turn a suggestion into a change. Browser: suggestion accepted and dismissed, a skill corrected, a lesson's changes undone, each logged | Auto + dev |
| SI-09 | Suggestions: proposal, reason, evidence; accept, edit, dismiss, revisit; dedupe; dismissed not re-raised without new evidence; never blocking | `suggestions.test.mjs`: all 15 tests (one pending suggestion with its evidence; the same suggestion joins the pending one; dismissed not raised again without new evidence; edit then accept; a pending suggestion appears in nothing written for the learner). Browser: two pending shown; accept changes the profile and logs; dismiss leaves the profile; dismissed ones revisitable | Auto + dev |
| SI-09b | Suggestions extracted from real lesson summaries are sensible | Extraction runs on the model's summary | Unverified (needs real model output) |
| SI-10 | Groups: shared objectives and history, independent members; unattributed stays with the group; membership changes keep history | `groupIntelligence.test.mjs`: all 13 tests. `learningEvidence.test.mjs`: group-level evidence never reaches a child; historical participation comes from the lesson. `differentiation.test.mjs`: no weakest-only default | Auto |
| SI-10b | Attribution from real recordings (F10, DEP-005) and live activities (F05, DEP-012) | Speaker labels come from the tutor's check; live classroom evidence is not built | Blocked (F10) / Not implemented (F05) |
| SI-11 | Shared context: purpose-specific, provenance, hierarchy, read-only; reporting gets only family-visible data | `learnerContext.test.mjs`: one age fallback; homework hears every fact except the private notes; the planner gets background without names. `teaching.test.mjs`: each kind of writing takes only what it can use. `learningEvidence.test.mjs`: the weekly note gets only what a family should see. `promptPrivacy.test.mjs` (new): no request carries private notes, suggestion quotes, the change log or removal/slip/undo reasons | Auto |
| SI-11b | Learning Plan objectives and milestones (F08), scheduling workload (F13) in the context | Not built beyond today's learning schedule | Not implemented |

## F01 acceptance criteria

| AC | What | Verified by | Status |
| --- | --- | --- | --- |
| AC-01 | Fast onboarding, no long questionnaire | Browser: student created with the name field only; `profile.test.mjs`: a name-only student has an empty profile | Auto + dev |
| AC-02 | Generators use consistent goals, preferences, requirements | `learnerContext.test.mjs`: one age fallback for the planner and the homework; `learning.test.mjs`: mandatory and ordinary come from one list; `teaching.test.mjs`: each kind of writing takes only what it can use | Auto (what is sent) |
| AC-02b | The outputs actually reflect them | Depends on the model | Unverified (needs real model output) |
| AC-03 | Persistent tutor preferences avoid repeated input | `teaching.test.mjs`: saved defaults reach the lesson prompt. Browser: defaults saved once on the account | Auto + dev |
| AC-04 | One-time overrides do not change defaults | `teaching.test.mjs`: a one-off wish never changes the stored defaults; `lessonCheck.test.mjs`: the brief is this lesson's only. Browser: learner override saved, account defaults unchanged | Auto + dev |
| AC-05 | Attributed mistakes reach the right learner only | `memoryPolicy.test.mjs`: a result for another learner or a shared group lesson is not recorded; `learningEvidence.test.mjs`: attribution: own lesson is individual, a group lesson is the group | Auto |
| AC-06 | Group members keep separate evidence | `groupIntelligence.test.mjs`: a child's lines are their own; membership change never touches a child's record; `learningEvidence.test.mjs` | Auto |
| AC-07 | Routine eligible evidence recorded automatically | `memoryPolicy.test.mjs`: a homework result is recorded by itself, with a change record; the same result recorded twice counts once | Auto |
| AC-07b | Lesson-derived evidence recorded automatically (F10) | Lesson changes still wait for the tutor's acceptance, as designed; F10 extraction not built | Blocked (F10, DEP-005) |
| AC-08 | Consequential inferences stay unconfirmed until authorized | `suggestions.test.mjs`: dismissed: accepting it is refused; only a tutor accepting may turn a suggestion into a change. Browser: pending suggestions change nothing until accepted | Auto + dev |
| AC-09 | Corrections keep the original history | `memoryPolicy.test.mjs`: correcting a status keeps every result; a result taken out is kept with its reason; a mistake marked as a slip keeps the answer. Browser: correction adds a tutor entry and keeps every earlier result | Auto + dev |
| AC-10 | Conclusions traceable to evidence | `learningEvidence.test.mjs`: every conclusion is traceable to the evidence behind it. F01-T10 browser run: the reason opens with "what happened" | Auto + dev |
| AC-11 | Unauthorized or unrelated context excluded | `privacy.test.mjs` (access, family view, notes never sent); `promptPrivacy.test.mjs` (new); `familyFields.test.mjs` (new); `groupIntelligence.test.mjs`. Browser: another tutor gets "not found" on the page, 404 on the API and on a protected write | Auto + dev |
| AC-12 | Existing profiles, plans, homework keep working | `dataMigration.test.mjs` (old records read; checker; migration dry run, idempotence, restore); `blueprint.test.mjs`: a card without a blueprint gives exactly the points it always gave; `learning.test.mjs`: an older check without unclear; `pilotNumbers.test.mjs`. Checker on the legacy fixtures and seeded data (see Regression). Old-vs-new page comparison for a tutor on neither list | Auto + dev |
| AC-12b | The same on production data | The checker has not been run on the server | Blocked (needs Alibi's go-ahead to run the read-only check on the server) |
| AC-13 | No unnecessary retained child audio or unrelated sensitive inference | `privacy.test.mjs`: retention: off unless a whole number of days is set; only finished, old lessons; clearing keeps the summary. Suggestion kinds are limited to interest, level, focus, preference (`suggestions.test.mjs`) | Auto (code paths) |
| AC-13b | Audio is not kept on real devices and the server; provider handling | Not checked on a phone or on the server; DEP-017 | Blocked (needs real devices and a server check; legal review) |

## F01-T13 end-to-end scenarios A-P

| Scenario | Verified by | Status |
| --- | --- | --- |
| A minimal onboarding, unknowns intact | Browser: name-only create; stored profile has nothing invented | Dev + Auto (`profile.test.mjs`) |
| B enrich, same id | Browser: age and interests added to the same record, stamped with who and when, level still unknown | Dev |
| C persistent preference consumed | `teaching.test.mjs`: saved defaults reach the lesson prompt; browser: defaults saved | Auto + dev |
| D override, default unchanged | Browser and `teaching.test.mjs` | Auto + dev |
| E mandatory conflict preserved and surfaced | `teaching.test.mjs`: mandatory constraints stay above the preferences; `lessonCheck.test.mjs`: mandatory lines must show in the plan | Auto |
| F mistake follows F02 rules | `evidence.test.mjs`: mistakes: repeated is a knowledge gap, no answer is technical | Auto |
| G recognition vs production | `evidence.test.mjs`: recognition-only success is not demonstrated strength; `blueprint.test.mjs`: picked out but not produced, the planner is told | Auto |
| H mixed group kept separate | `groupIntelligence.test.mjs`, `differentiation.test.mjs` | Auto |
| I unattributed, no individual update | `groupIntelligence.test.mjs`: lines nobody was labelled as saying stay with the group | Auto |
| J inference stays pending | `suggestions.test.mjs`; browser | Auto + dev |
| K acceptance, authorized change | `suggestions.test.mjs`: accept: the profile changes, the log says so; browser | Auto + dev |
| L correction, history distinct | `memoryPolicy.test.mjs`; browser (skill corrected, undo with reason) | Auto + dev |
| M unauthorized, denied | `privacy.test.mjs` (homework access); browser (other tutor: page, API, write; archived learner: links, homework page and answers closed) | Auto + dev |
| N legacy works | `dataMigration.test.mjs`; checker; old-vs-new comparison | Auto + dev |
| O provider failure is safe | Browser: approving an outline with no model available keeps the approved outline and shows the error; nothing else changes. `blueprint.test.mjs`: nothing that fits together, the build fails rather than store an empty plan. A stub run of `live-quality.mjs` shows invalid model output refused with a reason | Auto + dev |
| P privacy: no unnecessary audio or inference | `privacy.test.mjs`, `promptPrivacy.test.mjs`, `familyFields.test.mjs`; audio on devices as AC-13b | Auto (code) / Blocked (devices) |

## F02 Learning Evidence

| Req | What | Verified by | Status |
| --- | --- | --- | --- |
| LE-01 | Unified evidence: source, date, activity, skill, result, assessment type, assistance, uncertainty, attribution; unknown stays unknown | `evidence.test.mjs`: a game records its kind, level, skipped rounds and unknown help; `learningEvidence.test.mjs`: deduplication across sources; uncertain, missing or conflicting evidence is kept and does not move a state | Auto |
| LE-01b | Live activity evidence (F05) | Not built | Not implemented |
| LE-02 | Planned, taught, demonstrated, retained kept apart; a slide is not teaching | `learningEvidence.test.mjs`: coverage is taught, never demonstrated; `blueprint.test.mjs`: planned not taught; `evidence.test.mjs`: retention needs the skill shown again after an interval | Auto |
| LE-02b | "Presented" (what was actually shown, F06/F10, DEP-013) | The category exists in the type but nothing records it | Not implemented |
| LE-03 | Taxonomy, stable ids, equivalent terms; AI extensions controlled; one activity on two skills is one attempt | `evidence.test.mjs`: equivalent terms are one concept; one game on two skills is one attempt on each; `blueprint.test.mjs`: a concept the list does not have is dropped, never kept as made up | Auto |
| LE-04 | Recognition, recall, application, retention; assistance; recency | `evidence.test.mjs`: recognition-only success is not demonstrated strength; unknown help is not independent; old evidence is uncertainty | Auto |
| LE-04b | Weighting of difficulty and consistency calibrated | Rules version 1 uncalibrated | Blocked (tutor calibration) |
| LE-05 | Five states by consistent, versioned rules; reproducible; mistakes classified; unreliable results not used | `evidence.test.mjs`: the same evidence gives the same state, in any order; newer evidence resolves an active weakness, the mistakes stay; a round whose answer never arrived counts neither way | Auto |
| LE-05b | Valid alternative answers accepted | `tutorAgreement.test.mjs` case valid-alternatives: the rules disagree with the judgement | Not implemented (open calibration case) |
| LE-06 | Individual attribution; attendance is not ability | `learningEvidence.test.mjs`, `groupIntelligence.test.mjs` | Auto |
| LE-07 | Analytics correctness: skipped not wrong, unattempted is completion, assisted apart, no double counting, denominators, engagement apart from ability | `scoring.test.mjs` (all), `week.test.mjs`: unplayed homework is never counted as wrong; `memoryPolicy.test.mjs`: the same result recorded twice counts once; `learningEvidence.test.mjs`: completion is kept apart from performance | Auto |
| LE-08 | Outputs to F01, lesson design, review, brief, weekly note | `learningEvidence.test.mjs`: the weekly note gets only what a family should see; `blueprint.test.mjs`: the planner is told what was picked out but not produced; `pilotNumbers.test.mjs`: pilot numbers unchanged | Auto |
| LE-08b | Outputs to Copilot (F07), Learning Plans (F08), dashboards (F14-F16) | Those features are not built | Not implemented |

### F02 acceptance list

| Criterion | Status |
| --- | --- |
| Evidence traceable | Auto (`learningEvidence.test.mjs`) |
| Taxonomy mapping consistent | Auto (`evidence.test.mjs`) |
| Individual attribution reliable | Auto for the code rules; Blocked for real recordings (F10) |
| Recognition, recall, application, retention distinguishable | Auto |
| States reproducible under the same evidence and rules | Auto |
| Completion distinct from performance | Auto |
| Duplicates and corrections handled | Auto (`memoryPolicy.test.mjs`) |
| Insufficient evidence honest | Auto + dev (F01-T10 browser run: "Nothing to go on yet", no needs claimed) |
| Authorization enforced | Auto + dev |
| Existing valid workflows preserved | Auto + dev (Regression below) |
| Calibrated against a small tutor-validated fixture set | Blocked: 5 of 17 disagree; the judgements were Claude's, a tutor has to judge them |

## F03 Lesson Design

| Req | What | Verified by | Status |
| --- | --- | --- | --- |
| LD-01 | One engine for quick, customized and plan lessons | Code: every card build goes through `buildBlueprint` with the card's brief. `lessonCheck.test.mjs`: the brief: nothing set is a quick lesson; a wrong length is refused | Auto (structure) |
| LD-01b | Learning Plan objectives drive the lesson (F08) | Not built; plan cards use the practice record only | Not implemented |
| LD-02 | Blueprint: objectives, skills, prerequisites, sequence, durations, materials, differentiation, checks; stable ids; planned, not evidence | `blueprint.test.mjs`: a clean blueprint: unique ids, every activity tied to an objective, planned not taught; a rebuild keeps the ids of what stays. `lessonCheck.test.mjs`: slides must belong to the outline. Browser: a hand-written blueprint shown before any slide, minutes and extension shown | Auto + dev |
| LD-03 | Pedagogy chosen by objective and learner; no fixed templates | `blueprint.test.mjs`: no fixed slide count; the stage of the learners | Auto (structure) |
| LD-03b | The approaches chosen are educationally right | Depends on the model | Unverified (needs real model output; `live-quality.mjs` cases) |
| LD-04 | Personalization from F01/F02 context, hierarchy respected, incomplete profiles usable | `blueprint.test.mjs`: review objectives only when the practice record was sent; recognised but not produced, flagged. `learnerContext.test.mjs`: an intermediate teenager is no longer written for at A1-A2; an adult is called an adult | Auto (what is sent) |
| LD-04b | Adaptation beyond cosmetics in real output | Depends on the model | Unverified (needs real model output) |
| LD-05 | Timing fitted to the lesson; extensions and what to cut | `blueprint.test.mjs`: too many activities for the time, said not hidden; much too short, the free minutes are said; extensions not counted. `liveQuality.test.mjs`: 90 minutes planned for 45 is cut and said | Auto |
| LD-06 | Group differentiation: shared core at the typical level, support and stretch, ids per learner | `differentiation.test.mjs` (all), `lessonCheck.test.mjs`: group differentiation | Auto |
| LD-06b | Differentiation practical in a live lesson | Needs a tutor and real output | Unverified |
| LD-07 | Outline review, edit, approve; regenerate a part; approved outline not replaced | `lessonCheck.test.mjs`: approve then write, an approved outline is kept; planning one activity again changes only that one. `blueprint.test.mjs`: history keeps every approved version. Browser: outline edited (new version, ids kept, old version in history), approved, then the build failed without a model and the approved outline survived unchanged | Auto + dev |
| LD-07b | Regenerating one activity with the model | Needs a model | Unverified |
| LD-08 | Validation: timing, ids, objective coverage, checks, mandatory lines, avoided topics, differentiation | `lessonCheck.test.mjs` (all 17) | Auto |
| LD-08b | Language and level review by the model; tutor-validated representative lessons | `live-quality.mjs` case invalid-grammar-timing | Blocked (needs model keys and a tutor) |

### F03 acceptance list

| Criterion | Status |
| --- | --- |
| Objectives, sequence, activities, support, timing and checks coherent and suitable | Unverified (needs real output and a tutor) |
| Relevant context changes educational decisions | Unverified (what is sent: Auto) |
| All preparation paths use consistent logic | Auto (structure); plan path Not implemented (F08) |
| Optional outline review works | Auto + dev |
| Approved blueprint preserved across material generation | Auto + dev |
| Group differentiation practical | Auto (structure); Unverified (practice) |
| Mandatory requirements respected | Auto (code check of the plan); Unverified (model output) |
| Invalid outputs corrected or flagged | Auto (timing, ids, structure); Blocked (language review needs the model) |
| Representative cases: young beginner, A2 child, B1 teen, adult, mixed group, incomplete profile, textbook constraint, outline modification, invalid grammar and timing | Written as fixtures (`scripts/fixtures/ai-quality.json`) with code checks and tutor questions; Blocked until keys are allowed (`scripts/live-quality.mjs --live`) |

## Summary of statuses

Counted over every row of the four requirement tables above (functional
requirements, acceptance criteria, F02 and F03 requirements; sub-rows counted
separately; the two acceptance lists and scenarios A-P are not counted again).

| Status | Rows |
| --- | --- |
| Auto + dev | 17 |
| Auto | 23 |
| Dev | 0 |
| Unverified | 8 |
| Not implemented | 9 |
| Blocked | 7 |
| **Total** | **64** |

SI-10b has two parts (recordings blocked on F10, live activities not built
in F05); it is counted once, as Blocked.

Unverified (implemented, not verified here): SI-03b, SI-04b, SI-09b, AC-02b,
LD-03b, LD-04b, LD-06b, LD-07b, and in the acceptance lists the F03
suitability criteria. All need real model output; the practical ones also a
tutor.

Not implemented: SI-01b and SI-02b (Copilot, F07), SI-06b (full taxonomy),
SI-11b (F08/F13), LE-01b (F05), LE-02b
("presented", F06/F10), LE-05b (valid alternative answers), LE-08b (F07, F08,
F14-F16), LD-01b (F08).

Blocked: SI-07b and LE-04b (tutor calibration), SI-10b (recordings, F10;
live activities, F05, not built) and AC-07b (F10), AC-12b (production data check needs Alibi's go-ahead), AC-13b (devices,
server, legal review; DEP-017), LD-08b (model keys and a tutor).

## Regression

### Old-shaped records

- `scripts/check-data.mjs scripts/fixtures/data-legacy`: exit 2, as designed:
  the only records that fail to read are the two broken on purpose
  (`broken-json`, not JSON; `stu-odd`, `skills` is a string). Every other old
  record reads; the family copies leak nothing.
- On the seeded data: exit 0, nothing fails, family copies clean; again after
  the browser run had changed it (profile edits, suggestions, corrections,
  undo, delete, outline edit): exit 0.

### Tutors on neither list

The pre-wave code (`150c705`) and this branch were served side by side on the
same fictional data, and 13 pages were compared as the tutor on neither list
sees them, at 1280 px and 375 px (26 renders): home, the student page (also
with `?tab=learning`), add student, lesson review, plans, a plan, a plan card,
groups, library, account, the child's page and the parent's page.

- 16 of 26 identical. Plans, groups, library and plan pages are "not found"
  for this tutor, before and after. The child's and parent's pages are
  identical.
- The 10 that differ differ only by what the rollout notes give every tutor
  with no switch: the fuller profile form, the programme split into "Must be
  followed" and "Aims and preferences", the per-learner teaching card, "How
  you teach" on the account page, and "Delete this lesson" on the review page.
  No learning memory, suggestions, tabs, Smart Review or schedule appears.

## Privacy

- **Model requests.** `promptPrivacy.test.mjs` runs eleven generators against
  a stub model (summary, brief, skill proposals as the route masks them, skill
  merges, theme, weekly note, parent message, homework, homework picture,
  lesson blueprint, lesson materials) with a learner carrying marked secrets.
  No request carries the private notes, a suggestion's quote or reason, the
  change log, or a removal, slip or undo reason. The child's name is absent
  where masking applies: summary, brief, skill proposals, weekly note,
  planner. The tutor's "why" on a status correction reaches no request.
- **Family view.** `familyFields.test.mjs` reads every field of `Student` and
  `Lesson` from `src/lib/types.ts` and fails until each is placed in
  `STUDENT_FIELDS` or `LESSON_FIELDS` (`src/lib/familyView.ts`); the type
  check fails too. With every field filled in, the family's copy holds no
  tutor-only field and nothing private inside a reduced one, and an unknown
  field never reaches the family. Browser: the parent's page, the child's page
  and the child's homework page carry none of the marked secrets in their HTML
  or page data.

## Bugs found in this pass

Fixed on this branch:

1. Weekly note sent the child's real name to the model (listed as a wave 3
   follow-up). Now masked like the summary and put back in the draft.
2. The family's copy of a learner kept three tutor-only things added in the
   waves: the tutor's "why" on a status correction (shown to the tutor as "only
   you see it"), who set a mistake's type and why, and the account behind a
   correction; and, from before, the "About them" text a custom theme was made
   from, and a Smart Review's reason and the tutor's comment on a lesson. The
   family pages did not print any of them, but the copy is meant to make that
   hold by construction. Now taken out; unknown fields are left out by default.
3. Two form sections on the student page (classic and Profile tab) shared the
   same React key for a learner with an empty profile; React warned on every
   new learner's page. Keys made distinct.
4. The rollout notes' "keep the release" shell line had a stray quote and
   would not run.

Listed, not fixed (see the report for the founders): the five calibration
disagreements; valid alternative answers; "presented" never recorded.

## What still needs real model keys, devices or people

- Real model output for every "Unverified" row and the F03 representative
  cases: `DEEPSEEK_API_KEY=... node --import ./scripts/ts-resolve.mjs
  scripts/live-quality.mjs --live --trials 3` (refuses to run without both).
  Its report holds tutor questions to be answered by a tutor.
- A tutor's judgement on the calibration fixture and on the live-quality
  outputs.
- Real devices (phones) and the server: audio not kept, recording flow.
- The read-only data check on the server's data, with Alibi's go-ahead.
