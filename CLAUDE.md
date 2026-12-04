@AGENTS.md
@docs/ENGINEERING.md

## Claude Code specifics (shared)

Notion MCP: fetch the Knowledge Base root first, then only the child
page(s) the task needs. Writes (notion-update-page, notion-create-pages,
task edits) follow AGENTS.md's authorized-task-scope rule — not automatic
outside an authorized task.

GitHub: do not assume current permission level. Verify before any remote
write (push, branch, PR, merge) — see AGENTS.md. Report the result rather
than retrying on failure.

Shared resources: Notion Shared Knowledge Base, Tasks Tracker, and AI
Operating Protocol. This repository is public — exact Notion page URLs are
not published here; see your local, gitignored CLAUDE.local.md.

Founder-specific role, scope and restrictions live in each founder's own
(gitignored) CLAUDE.local.md, not here.
