<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Shared Notion / GitHub protocol

Two founders: Viktor — product, business strategy, sales, partnerships,
product acceptance, and (as of D29, 3 Dec 2026) authorized technical
implementation alongside Alibi. Alibi — technical architecture, engineering
implementation, technical testing, and sole technical ownership:
architecture, conflict resolution and the authorization of sensitive
releases stay his regardless of who implements a task. Routine releases
are shared between both founders under "Releases" below. D29 lets Viktor's Claude Code take
and implement authorized engineering tasks under the same rules as Alibi's
(task claiming, isolated branches, evidence, no unilateral merge/deploy) —
it does not transfer any of Alibi's architecture authority, and
it does not grant either founder's Claude standing permission to touch a
task the other has already claimed. Each founder's Claude Code session
follows its own CLAUDE.local.md for role-specific scope; this file is
shared ground rules for any agent working in this repo.

## Task claiming (shared, both founders)

Before taking any task from the Tasks Tracker: read its current approved
specification and subtasks; verify implementation authorization; check
dependencies; check in-progress tasks, recent handoffs, active branches and
open PRs for overlap; if work overlaps the other founder's active area,
coordinate before claiming, not after.

When taking a task: set Status to In progress; set Owner and Assignee using
the Tracker's existing properties; add a signed, dated, timed status line at
the top of the task page (name, timezone, plan, branch/worktree, and an
agreed ETA only if one was actually agreed — never invent a due date);
record the claim in 08 — AI Handoff Log; re-read the task afterward to
confirm it wasn't claimed simultaneously by the other side.

Never take over a task already In progress under the other founder without
first coordinating with them. On a blocker or scope change, append a new
signed status line — don't overwrite someone else's.

Atomic claim mechanism: the one way to claim a task so that two concurrent
sessions can never both succeed. A plain `git push` (without
`--force-with-lease`) is never a safe claim — it reports success even
against an existing branch.

- Local sessions (this machine, PAT-authenticated): create
  `refs/heads/task/<TASK-ID>` directly from main's current SHA via
  `POST /repos/<owner>/<repo>/git/refs`. 201 means claimed; 422 (ref already
  exists) means someone else won — don't retry on the same name. Tested
  live with 4 concurrent claimants, 1 success/3×422.
- Cloud sessions (claude.ai, GitHub App proxy): the proxy blocks
  `POST /git/refs` (403, "Write access... not permitted through this
  proxy"); claim with a push instead, of a commit made *for this claim*, not
  main's bare current SHA unchanged — an empty commit whose message names
  the claimant and a timestamp is enough:
  `git push --force-with-lease=refs/heads/task/<TASK-ID>: origin
  <your-own-new-commit>:refs/heads/task/<TASK-ID>`. The proxy allows pushing
  to any branch name, not only `claude/...`. A server-side ref-lock
  rejection or a client-side "stale info" rejection both mean the claim was
  lost. **So does exit 0 with "Everything up-to-date"** — git reports that
  whenever the remote already holds the exact commit you pushed, which is
  not proof *you* created it; pushing main's unmodified SHA as the "claim"
  commit lets two claimants both see success this way. Check the push
  output for an actual ref move (`<old>..<new>`, not "up-to-date") before
  believing the claim succeeded, and only ever push a commit unique to this
  claim attempt. Tested live: two sibling pushes of distinct claim commits
  raced, exactly one won, the loser got the server-side rejection.
- One branch for both lock and work, named `task/<TASK-ID>` regardless of
  which mechanism created it — the two mechanisms are interchangeable
  within one task's lifetime. A task delivered as several PRs (parts) keeps
  its own `task/<TASK-ID>-partN` branch per part instead of reusing
  `task/<TASK-ID>` for every PR, so the first part's merge can't delete the
  claim out from under the parts still in progress; `task/<TASK-ID>` itself
  is deleted only once every part has merged and the task is Done in the
  Tracker.
- Cloud sessions cannot delete branches (the proxy blocks both the REST
  delete and `git push --delete`). A claim or lock branch created from the
  cloud needs deleting from a local machine after merge, until
  `delete_branch_on_merge` is turned on for this repo (currently off) — and
  even then, only the task's own `task/<TASK-ID>` branch, once every part
  of it is Done, not a `task/<TASK-ID>-partN` branch before its sibling
  parts finish.
- Never push to, force-push, or delete a `task/*` branch you did not claim.
  The one exception is merging main into it to resolve a conflict, on the
  branch owner's or Alibi's word, then telling the owner what changed (as
  done for PR #19, H098) — never a silent push to someone else's claim.
- A dropped claim (the claimant stops without finishing or releasing it)
  is released by deleting the `task/<TASK-ID>` branch — locally, since a
  cloud session cannot — once whoever is picking up the task confirms with
  the dropped claim's owner, or with a founder, that it really was
  abandoned and not just paused.

Authority: Notion is authoritative for approved product requirements,
business decisions, priorities and tasks. GitHub source code and test
evidence are authoritative for implementation. STATUS.md and README.md
describe documented technical behavior but may become outdated — they are
not proof of current deployment. Passing tests, commits, merged PRs and
production deployment are separate states; verify deployment independently
against the relevant environment rather than inferring it from docs or
code alone. Notion pages 01–05 (Master Context, Product Status, Roadmap,
Decision Log, Current Priorities) marked Reported/Working/Proposed are
directional context, not deployment proof either. Flag conflicts between
sources rather than silently resolving them.

Before significant work: fetch the Knowledge Base root and the relevant
child page(s) and task; check STATUS.md/README.md and, where deployment
status matters, the actual environment; flag any conflict instead of
silently resolving it.

Engineering authorization: major product features require an approved
product specification (06) and explicit implementation authorization. Bug
fixes, security patches, technical maintenance, infrastructure
improvements and refactoring may be authorized by Alibi alone, without a
full product specification, provided they do not materially alter approved
product behavior. As of D29 (3 Dec 2026), either founder's Claude Code may
implement an authorized engineering task it has claimed under "Task
claiming" above — Viktor's session is no longer categorically barred from
production engineering work, but claiming a task the other founder is
already working, or one without the authorization this paragraph requires,
is still not allowed. Alibi's authorization is still required for anything
materially altering approved product behavior; architecture, cross-feature
contracts, schema/migrations and sensitive releases (see "Releases") still
route through him regardless of who wrote the code.

Branch/worktree isolation: one branch (or worktree) per task, following
the `task/<TASK-ID>` convention (see "Atomic claim mechanism" above); no
direct edits to main.

GitHub permissions change over time and are never hardcoded here. Before
any push, merge, branch creation, or deploy: verify current permissions
(`gh api repos/<owner>/<repo> --jq .permissions`, or equivalent) for the
active account. Never push, merge, or deploy without verified write
authorization — ask rather than retry on failure.

Evidence: every engineering report states repo/commit/branch/PR,
environment, date, exact test command and result, and limitations. Never
commit secrets, API keys, student PII, or identifiable child footage —
this repository is public. Check audit output for this before it is ever
committed.

Notion writes: once a task is authorized, routine documentation updates,
engineering reports, handoffs, and task-status updates within that task's
scope may proceed without separate approval per update. Major decisions,
scope changes, unrelated tasks, destructive operations, and production
changes still require explicit authorization. Always fetch the latest page
before editing; never silently overwrite; record what changed, when, and
by whom.

Never report Done/merged/deployed without verified evidence (passing
test, commit SHA, or a live check against the actual environment).

Founder approval required for: scope, architecture, commercial terms,
merges, deployment, and any change touching production data. For merges
the approval is the formal GitHub review; for routine releases it is the
"Releases" checklist below, not a separate per-release permission.

## Releases (shared, both founders)

Adopted by both founders: in force from the merge of the PR that added this
section (#187), and recorded in the Decision Log as "Shared founder release
authority". The step-by-step runbook is deploy/README.md, "Releasing".

A release ships everything on main since the release that is live now, not
just one PR. Either founder (or their Claude Code, on that founder's
instruction) may run a routine release without asking the other each time,
when every point holds:

1. It is built from a clean checkout of origin/main, at a commit SHA that
   is named in the release record. No local changes, no other branch.
2. The `checks` run is green on that SHA.
3. Every PR merged since the live release has a formal GitHub approval on
   its final commit from someone other than its author who actually
   reviewed it. A PR that went in through the admin bypass without that
   approval makes the release non-routine (see below).
4. No blocking review or QA finding is open on any of those PRs.
5. None of them is sensitive (list below), and every product change in
   them is either accepted by Viktor or behind a feature flag that is off
   on the server.
6. The release lock is taken (runbook) and no pilot lesson is under way.

If any point fails, the release is not routine: it waits, or Alibi
authorizes it explicitly. If no independent reviewer is available, the
release waits. Urgent security or production fixes keep their existing
path: Alibi decides.

Sensitive (never routine, Alibi's authorization needed for merge and
release; product-facing ones also Viktor's acceptance): schema, data
format or migrations; authentication, authorization and security policy;
billing and payments; anything that reads or changes production data;
infrastructure, server configuration, scripts/release.sh, deploy/, CI and
repository settings; activating a feature flag; server secrets;
destructive operations; anything that sends more personal data to an
outside AI service.

Unchanged by this section: main stays protected (PR, green `checks`, one
approval); nobody approves their own PR or uses a second account, shared
credentials or tokens to supply an approval; the ruleset and CI are not
weakened. Either founder may roll back to the previous release at once if
the post-release check fails, then tells the other. The founder who
released owns any incident it causes until it is handed over in the AI
Handoff Log; production data and infrastructure incidents go to Alibi.

Before starting, check Tasks Tracker and the AI Handoff Log (08) for
in-flight work by the other founder or their AI, to avoid duplicate or
conflicting work.
