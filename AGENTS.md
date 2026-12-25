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
architecture and conflict resolution stay his regardless of who implements
a task. Merges and releases are shared equally between both founders under
"Merging" and "Releases" below. D29 lets Viktor's Claude Code take
and implement authorized engineering tasks under the same rules as Alibi's
(task claiming, isolated branches, evidence, traceable authorship) —
it does not transfer any of Alibi's architecture authority, and
it does not grant either founder's Claude standing permission to touch a
task the other has already claimed. Each founder's Claude Code session
follows its own CLAUDE.local.md for role-specific scope; this file is
shared ground rules for any agent working in this repo.

How code is built is set by the Engineering Constitution,
[docs/ENGINEERING.md](docs/ENGINEERING.md): read it before any engineering
task. Its section 2 lists the technical decisions Alibi has approved in
advance and those that still need him. This file wins on claiming,
authorization, merging and release; that one wins on how code is built.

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
materially altering approved product behavior; architecture and
cross-feature contracts still route through him regardless of who wrote the
code. Who may merge and release it is a separate question: see "Merging".

Branch/worktree isolation: one branch (or worktree) per task, following
the existing worktree-agent-* convention; no direct edits to main.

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

Founder approval required for: scope, architecture, commercial terms, and
any change touching production data. For merges and releases one founder's
go-ahead is enough, under "Merging" and "Releases" below.

## Merging (shared, both founders)

Either founder (or their Claude Code, on that founder's instruction) may
merge their own PR into main without the other's review and without telling
them, in every area of the code: this includes authentication, billing,
schema and data format, deploy/ and scripts/release.sh. A review by the
other founder is welcome whenever the author wants one.

What always holds:

- Changes reach main only through a PR with a green `checks` run. Neither
  founder can bypass this; an admin can bypass only the approval
  (`gh pr merge <n> --admin`).
- Merge your own PRs. Another founder's PR is merged by its author, or by
  you when they ask.
- A blocking review that is open on a PR is resolved before it is merged.

### Who changed what

If something breaks, it must be clear whose change it was. So:

- The author of a PR is responsible for it, whether they or their Claude
  wrote the code. Open it from that founder's own GitHub account; never
  from the other's account or a shared one.
- Commits carry the founder's name: set `git config user.name` and
  `user.email` to that founder's before committing or releasing, in cloud
  sessions too, never just "Claude". Claude is named in the
  `Co-Authored-By` line.
- One PR per task, with a title that says what changes for the user or the
  system. Do not rewrite main's history or edit `releases.log`.
- The author of the change that caused a problem fixes it. Anyone who sees
  the site broken may roll back at once. How to find the change:
  deploy/README.md, "Finding what broke and whose change it was".

## Releases (shared, both founders)

First adopted as D47 (#187); merge and release authority made equal for both
founders on 24 Dec 2026. The step-by-step runbook is deploy/README.md,
"Releasing".

A release ships everything on main since the release that is live now, not
just one PR. Either founder (or their Claude Code, on that founder's
instruction) may release without asking the other, when every point holds:

1. It is built from a clean checkout of origin/main, at a commit SHA that
   is named in the release record. No local changes, no other branch.
2. The `checks` run is green on that SHA.
3. Every product change in it is either accepted by Viktor or behind a
   feature flag that is off on the server.
4. The release lock is taken (runbook) and no pilot lesson is under way.

If any point fails, the release waits. An urgent security or production fix
may skip point 3.

Merge and release rights do not cover these. They still need Alibi's
authorization, and the product-facing ones also Viktor's acceptance:
reading or changing production data by hand; server secrets; changing the
live server's configuration outside a release; CI and repository settings;
activating a feature flag; destructive operations; anything that sends more
personal data to an outside AI service.

Nobody uses a second account, shared credentials or tokens to supply an
approval, and the rulesets and CI are not weakened. The founder who released
rolls back if the post-release check fails, and records it in the AI Handoff
Log. Production data and infrastructure incidents go to Alibi.

Before starting, check Tasks Tracker and the AI Handoff Log (08) for
in-flight work by the other founder or their AI, to avoid duplicate or
conflicting work.
