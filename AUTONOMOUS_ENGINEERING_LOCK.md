# Autonomous engineering run lock

Infrastructure for the scheduled autonomous-engineering task (D29). This
branch is never merged into main and never deleted by the normal
task-branch cleanup — it is a persistent lock, not a task claim.

Exclusivity mechanism: whoever wants to run holds the lock by updating
this file in a commit pushed with
`git push --force-with-lease=refs/heads/lock/autonomous-engineering-run:<sha-you-read>`,
where `<sha-you-read>` is the branch tip SHA you last read. Success means
no one else moved the branch between your read and your write — that is
the whole exclusivity guarantee, the same primitive already tested for
atomic task claiming (see AGENTS.md). Release is another lease-protected
push back to STATE: UNLOCKED
delete branches anyway, per the task-claim protocol's known limitation).

Do not auto-clear a LOCKED state because it looks old. Age is not evidence
a run is dead — only a human (Viktor, from a local session) may confirm a
run has actually died (checked logs / Handoff Log / the run itself) and
then manually push a release.

STATE: LOCKED
HOLDER: cloud run 2026-12-22 (session 01BsT6Y1Dtc8oo1xKyCKviZP)
SINCE: 2026-12-22T02:50Z
LAST_RELEASE_ELAPSED_SECONDS: 0
LAST_RELEASE_BY: Viktor cloud 18 Dec idle run (no eligible task)
