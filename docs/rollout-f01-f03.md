# Rolling out F01-F03 (PRs #2, #3, #4 and the F01-T11 follow-up)

How to put the shared learner context, the learning memory and the lesson
design live without disturbing current tutors, children or families. Written
for F01-T11, December 2026. It holds no real data, no addresses and no
secrets: the server is "the server", its app folder is `$APP_DIR` (by default
`/opt/tutorapp`, as in `scripts/release.sh`).

Nothing here changes data by itself. Every record written before these PRs is
read as it always was: the waves added only optional fields. The one data
change on offer, the plan-wish migration, is separate, optional and needs the
founders' go-ahead (see the end).

## What changes when it is live

### For every tutor (no switch)

- **Student profile (PR #2).** New optional boxes: first language, interests,
  background, and private notes for the tutor alone (never sent to a model,
  never shown to the family). Only the name is needed to add a student. Each
  save records when and by which account.
- **The learning programme (PR #2).** Split into "Must be followed" (topics to
  avoid, content requirements, curriculum, what the parents require) and
  "Aims and preferences". Nothing typed before moves, but the parents'
  requirement, the curriculum and the content requirements now count as
  **mandatory** in everything written for the child. Before, they were worked
  in where they fitted.
- **How you teach (PR #2).** A card in the tutor's account, and an override per
  learner on the student page. Left empty, every prompt stays as it was.
- **One picture of the learner (PR #2).** Homework, extra practice, Smart
  Review and the theme read the learner from one place. With no age entered,
  every part of the app assumes a child of about 8.
- **Homework results (PR #2).** Each game result now also records what kind of
  task it was and that nobody saw whether the child had help. The practice
  pilot's counts are kept exactly as before: recording every game separately
  stays off until the pilot ends.
- **Security fix (PR #3).** A parent's link could replay the child's finished
  homework and overwrite the latest score. Closed. First-try results and the
  learner's memory were never affected.
- **Deleting for good (PR #3).** A lesson or a student can be deleted
  permanently, after a confirmation, by the owning tutor or the admin. A log
  line with no personal content is kept.
- **Family pages (PR #3).** They are now given family-safe copies of the
  records. Nothing visible changes for families.
- **Weekly note (PR #4).** It keeps "did they do the homework" apart from "can
  they do it": unfinished homework is never written up as a weakness.
- **Homework picture (F01-T11).** The picture's description now hears the
  programme's topics to avoid, like everything else made for the child.

### Only for tutors listed in `LEARNING_TUTORS`

- The learner's memory on the student page: the five learning states, where
  each comes from, and what to do next.
- Corrections: mark a mistake as a slip, take out a result with a reason,
  correct a status, undo what a lesson changed. Every change is logged.
- Suggested profile changes (interests, focus, preferences, level) to accept,
  edit or dismiss. Nothing changes until the tutor accepts.
- The overview card and the before-lesson brief, Smart Review, the learning
  schedule, the pilot page, and the "This week" strip on the child's and the
  parent's page.

The memory itself is kept for every learner, whatever the list says, so a
tutor added later already has history.

### Only for tutors listed in `LESSON_PLANS_TUTORS`

- Plans, cards, the library and saved groups.
- Each card build first makes a lesson outline (objectives, activities with
  minutes, a check for each objective, support and stretch), then writes the
  slides from it. A build takes roughly 20 to 60 seconds longer: one more
  model call. Cards built before keep their materials until they are rebuilt.
  A rebuilt card no longer has the fixed five parts.
- The tutor can set one lesson's objectives and length, edit and approve the
  outline before slides are written, and redo one activity.
- Group lessons are pitched at the typical child, with support for the weaker
  and stretch for the stronger. A saved group has its own objectives and a
  history of who joined and left.
- A plan's own "parents want" box is gone. An older note on a plan is shown
  and still used, but only while no child on the plan has a parents'
  requirement on the profile.

Both lists stay as they are for the rollout. Widening them is a separate
decision, and changing either means editing the server's environment and a
restart, which needs Alibi's go-ahead.

## Order of deploy

The PRs stack (#3 on #2, #4 on #3), so they merge in that order. Release from
`main` after each merge with `npm run release`.

1. **Founders' decisions first.** Each PR's report lists open questions.
   Answer them, or note which ones ship as built.
2. **Keep the release that runs today.** `release.sh` keeps only the newest
   three releases under `$APP_DIR/releases/`. Three deploys in a row would
   delete the one running now, and a rollback past wave 1 would then need a
   rebuild. Before the first deploy, copy it aside:

   ```bash
   APP_DIR=/opt/tutorapp        # the app folder on the server; set it in every shell below
   current="$(readlink -f "$APP_DIR/current")""
   sudo mkdir -p "$APP_DIR/kept"
   sudo cp -a "$current" "$APP_DIR/kept/"
   ```

3. **Take a fresh backup** rather than relying on last night's:
   `sudo $APP_DIR/deploy/backup.sh`.
4. **Run the data check before** (next section). Keep its output for the
   engineering report in Notion, never in the repository.
5. **Merge and release PR #2.** Check the live site responds, run the data
   check again, and watch for a day (see the last section).
6. **Merge and release PR #3** (it carries the parent-link security fix), then
   the same checks.
7. **Merge and release PR #4**, together with the F01-T11 PR, then the same
   checks.

Release at a quiet hour. A restart stops whatever is running in the
background at that moment - a homework or a card being built - and a tutor
mid-lesson would notice. Anything that did not get through shows up on the
tutor's home screen to retry.

## The data check: before and after

`scripts/check-data.mjs` reads every record through the app's own readers and
reports counts and record ids, never names or text. It never writes. Its
sections:

1. Records that fail to read. Should be none.
2. Fields with an unexpected shape.
3. Legacy overlaps: older records read by a rule of their own (skills without
   a stored id, the older "comprehension" area, results without the game kind,
   plans whose older parents' note is still read...).
4. What reads differently now: skills whose new learning state says something
   other than the memory state shown before, programmes whose lines became
   mandatory, plan notes no longer read, two skills that are one concept.
5. Links between records: lessons, plans or groups pointing at nothing, or at
   another tutor's learner.
6. Privacy: the family's copy of each record must hold nothing of the tutor's.
   Should be none.
7. What a rollback past wave 1 would lose (see Rolling back).

It exits with 2 when section 1 or 6 is not empty, so it can stop a script.

### On the server

A release holds no source code, so the check goes up as a small kit: the
app's readers from `src/lib`, the two scripts and the one library they use.
No data and no secrets go in it.

```bash
# On your machine, at the commit being deployed:
bash scripts/data-check-kit.sh /tmp/aloudli-data-check.tar.gz
scp /tmp/aloudli-data-check.tar.gz <server>:/tmp/

# On the server:
node --version          # needs 22.18 or newer
mkdir -p /tmp/aloudli-data-check
tar -xzf /tmp/aloudli-data-check.tar.gz -C /tmp/aloudli-data-check
cd /tmp/aloudli-data-check
sudo -u tutorapp node --import ./scripts/ts-resolve.mjs scripts/check-data.mjs "$APP_DIR/data" > /tmp/check-before.txt
echo "exit $?"
```

After a deploy, run the same command again (with the kit for the new commit)
into `/tmp/check-after.txt` and compare. Right after a deploy the counts in
sections 3 and 4 should be the same as before: the data has not changed, only
the code reading it. Over the following days some go down by themselves,
because a skill is given its stored id the next time it is written. Sections
1, 2, 5 and 6 must not grow. Copy the counts into the engineering report and
delete the files in `/tmp` afterwards.

`--json` gives the same report as JSON, `--all` lists every id instead of the
first twenty, and `--now <time>` reads the states as at a given moment.

If the server's Node is older than 22.18, run the check on your machine
instead, against a backup pulled with `npm run backup:pull` and unpacked into
the git-ignored `backups/` folder. Delete the unpacked copy afterwards: it
holds children's records.

## Rolling back

`release.sh` switches back by itself if the new release does not answer on
`/login`. To roll back by hand:

```bash
ls -1dt "$APP_DIR"/releases/*/ "$APP_DIR"/kept/*/   # newest first
sudo ln -sfn <the release to go back to> "$APP_DIR/current"
sudo systemctl restart tutorapp
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login   # 200
```

The data folder is linked into every release and is never rolled back. Older
code reads records written by the new code: the new fields are optional and
are left alone. Three things are lost if the app goes back to before PR #2,
and section 7 of the data check counts them beforehand:

- **Profile fields.** The older profile form does not know first language,
  interests, background or private notes, and drops them the next time a tutor
  saves that form. Ask the tutors concerned not to save the "About" form until
  the new release is back, or put the fields back from the backup.
- **Results the tutor took out.** When the older version merges two skills,
  the record of what was taken out of the skill merged away, with its reason,
  is dropped. The results stay out of the evidence.
- **Group history.** Members added or removed on the older version are not
  written into the group's history.

Going back from PR #4 to PR #3, or from #3 to #2, loses nothing of this kind.

If the plan-wish migration was applied, restore it first (below) when the
founders want the older behaviour back: the older code also reads the parents'
requirement from the profile.

## What to watch in the first days

- The service: `systemctl status tutorapp`, and `journalctl -u tutorapp` for
  errors and for `[store] unreadable record`.
- Homework that sends itself: the tutors' home screens list any homework that
  did not get through. There should be no more than usual.
- Card builds (plans tutors): longer builds are expected; failed builds are
  not. If the outline step fails on a new card, the old way of building is
  used and the card says so.
- Model use and cost: admin, Usage. One extra call per card build is expected.
- Smart Review timing and the pilot's numbers: unchanged by design. A change
  here is a bug.
- The parent-link fix: on a fictional test learner, open the parent's link
  after the homework is finished; it must not offer a replay that changes the
  score.
- What tutors say about the "Must be followed" lines, and about homework that
  now follows the parents' requirement more strictly.
- Run the data check again after a day or two.

Transcript retention stays off (`TRANSCRIPT_RETENTION_DAYS` unset) until the
founders choose a number of days.

## The plan-wish migration (optional, not part of the deploy)

Plans made before PR #2 can hold a "parents want" note of their own. The app
keeps reading it, as an older note, while no child on the plan has a parents'
requirement on the profile. Nothing needs migrating. `scripts/migrate-data.mjs`
can copy such a note onto each child's profile, where the app keeps it now.

That is a product change, not only a data one: on the profile it becomes a
mandatory line for everything written for the child, homework, Smart Review
and the parent's message included, instead of an older note for the lesson
planner. **Run it only with Viktor's and Alibi's go-ahead, and never as part of
a deploy.**

What it does:

- Dry run by default: it lists the learners it would change and every plan it
  leaves alone, with why. `--apply` writes.
- A plan is copied whole or not at all. It is left alone when the plan is
  archived, nobody active is on it, a child is an adult, the note is longer
  than the profile allows (it is never cut), a child has different notes on
  two plans, or a child on it already has a requirement of their own.
- The plan's own note is kept. The tutor's "last changed" stamp is not touched.
- Before each file is written, its original is copied into
  `$APP_DIR/data/migration-backups/<time>/` with a manifest of ids and hashes.
  One line per run goes into `data/audit/migrations.jsonl`.
- It reads each file again just before writing it and skips it if it changed.
  Stop the app while applying to be sure, and run it again to pick up anything
  skipped or interrupted: what was done is not done twice.
- `--restore <backup folder>` puts the originals back, but only of files still
  exactly as the migration left them. Anything a tutor changed since is listed
  for a person to look at.
- Delete the backup folder once the change is confirmed. It holds copies of
  learners' records, so a learner deleted later would otherwise linger there.

```bash
cd /tmp/aloudli-data-check            # the same kit as the check
sudo -u tutorapp node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs "$APP_DIR/data"           # dry run
sudo systemctl stop tutorapp
sudo -u tutorapp node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs "$APP_DIR/data" --apply
sudo systemctl start tutorapp
```

Run the data check afterwards: the plans it copied leave section 3's "plan
wish still read" line, and nothing else should move.
