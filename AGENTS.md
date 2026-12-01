<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Shared Notion / GitHub protocol

Two founders, distinct responsibility: Viktor — product, business
strategy, sales, partnerships, product acceptance. Alibi — technical
architecture, engineering implementation, technical testing, release
execution. Each founder's Claude Code session follows its own
CLAUDE.local.md for role-specific scope; this file is shared ground rules
for any agent working in this repo.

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
product behavior. Viktor's Claude Code session must not independently
implement production engineering work assigned to Alibi, including these
maintenance categories, without Alibi's authorization.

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

Founder approval required for: scope, architecture, commercial terms,
merges, deployment, and any change touching production data.

Before starting, check Tasks Tracker and the AI Handoff Log (08) for
in-flight work by the other founder or their AI, to avoid duplicate or
conflicting work.
