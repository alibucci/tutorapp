# Deploying

A VPS with a persistent disk. Not Vercel or any other serverless host: the app
writes to the filesystem, and there the filesystem does not survive between
requests, so it fails as a matter of correctness rather than performance.

For a pilot in mainland China, put the box in Hong Kong with CN2 GIA routing —
Hong Kong is outside the mainland, so no ICP filing, and the route is what
decides whether the app loads at eight in the evening.

## Setup

Ubuntu's own `nodejs` package is 18.19, and Next needs 20.9 or newer — the
build fails with a version error rather than anything informative, so take Node
from NodeSource.

```bash
# swap first: 2 GB of RAM is tight for a Next build and it will be killed
# mid-compile with nothing in the log to explain it
fallocate -l 2G /swapfile && chmod 600 /swapfile
mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Node 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs git

# Caddy, from its own repo
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | tee /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

git clone https://github.com/aloudli/tutorapp /opt/tutorapp
cd /opt/tutorapp
npm ci
cp .env.example .env.local   # fill in all four required values
npm run build
```

Run it under a supervisor so it comes back after a reboot:

```ini
# /etc/systemd/system/tutorapp.service
[Unit]
After=network.target

[Service]
# `current` is a symlink to the live release, so a rollback is one symlink and
# a restart. The standalone bundle carries its own server; there is no npm.
WorkingDirectory=/opt/tutorapp/current
ExecStart=/usr/bin/node server.js
Restart=always
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
User=tutorapp

[Install]
WantedBy=multi-user.target
```

## TLS is required, not optional

`getUserMedia` refuses to run outside a secure context. On plain HTTP the app has **no microphone at all**, and the browser
gives the tutor nothing to act on — it simply never starts.

`Caddyfile` here handles certificates by itself. Point the domain at the box,
edit the hostname, and:

```bash
cp deploy/Caddyfile /etc/caddy/Caddyfile
systemctl reload caddy
```

DNS first, or Caddy cannot prove it owns the name. At the registrar, **delete any
URL redirect** — that is a parking feature and it conflicts with pointing the
domain at a real server — then add two A records:

```
A   @     47.238.158.217
A   www   47.238.158.217
```

Then open `/check` on a real device and confirm **Secure context: OK**.

**Check the address from mainland China before pointing the domain at it.**
The first server, 47.242.7.151, was unreachable from most of mainland China -
every port, while other Hong Kong sites answered the same probes - and nothing
on the server showed it: the requests simply never arrived. A Simple
Application Server cannot change its IP, so the fix was a new server from an
image of the old one. Globalping's probes in China tell you in a minute:

```bash
curl -s -X POST https://api.globalping.io/v1/measurements \
  -H "Content-Type: application/json" \
  -d '{"type":"ping","target":"<IP>","locations":[{"country":"CN","limit":10}],
       "measurementOptions":{"protocol":"TCP","port":443}}'
# then GET https://api.globalping.io/v1/measurements/<id>
```

## Releasing

Who may release, and when, is set in AGENTS.md, "Releases": either founder
may release without asking the other.
Everything on main since the live release goes out together.

### Checklist for a release

1. **Lock.** Look in the AI Handoff Log for an open `RELEASE LOCK`. If
   there is none, add one (`RELEASE LOCK — <name> — <SHA> — <time, TZ>`).
   One release at a time.
2. **Clean main.** In a checkout with no local changes:
   `git fetch origin && git switch --detach origin/main && git status --short`
   (must print nothing but untracked `.claude/` files). Note
   `git rev-parse HEAD`: this is the release SHA.
3. **What goes out.** List the PRs merged since the live release. Its SHA
   is in `/opt/tutorapp/current/REVISION` on the server once release.sh
   records it, and in the last release report in Notion → Engineering
   Reports. `git log --oneline --merges <live SHA>..origin/main` gives the
   same list by commit; by PR:
   ```bash
   gh pr list --repo aloudli/tutorapp --state merged \
     --search "merged:>=<time of the last release, UTC>" \
     --json number,title,author,reviewDecision,mergedBy
   ```
   An approval is not required. Check that product changes are accepted by
   Viktor or behind a flag that is off.
4. **Checks.** `gh api repos/aloudli/tutorapp/commits/<SHA>/check-runs
   --jq '.check_runs[]|{name,conclusion}'` shows `checks` = `success`.
5. **Release.** `npm run release` (below). It runs the typecheck and lint
   again, builds, uploads, switches over and rolls back by itself if the
   new release does not answer.
6. **Check it live.** `https://<domain>/login` answers 200, `/check` shows
   Secure context OK, and a test account (never a real student) signs in
   and opens a lesson.
7. **Record.** A release report in Notion → Engineering Reports: stamp,
   SHA, the PR list from step 3 with authors, who released, the checks
   from steps 4 and 6. Then close the lock in the AI Handoff Log.

**Roll back** if step 6 fails (either founder, at once; record it in the AI
Handoff Log): point `current` at the previous release and restart, as shown
below. A rollback never touches `.env.local` or `data/`.

### Finding what broke and whose change it was

If the site is down, roll back first and look for the cause after.

1. **Which release, and who released it.** The last lines of the log give
   the time, commit and person of each release:
   ```bash
   ssh admin@47.238.158.217 'tail -5 /opt/tutorapp/releases.log'
   ```
2. **What went out in it.** Take the commit of the broken release and of
   the one before it:
   ```bash
   git fetch origin && git log --first-parent --format='%h %ad %an: %s' \
     --date=iso <previous SHA>..<broken SHA>
   ```
   Each merge line names a PR number.
3. **Whose PR it is.** The author is responsible for the change:
   ```bash
   gh pr view <number> --repo aloudli/tutorapp \
     --json title,author,mergedBy,mergedAt,files
   ```
   To start from a broken line instead: `git blame <file>`, then
   `gh pr list --repo aloudli/tutorapp --state merged --search <commit SHA>`.

`git config user.name` on the releasing machine is what the log shows, so set
it to your own name before releasing.

### Running it

From your own machine, in the project root:

```bash
npm run release
```

It logs in as `admin` and raises privilege there, because the image disables
root over SSH. Set up a key first or it will ask for the password on every
step:

```bash
ssh-copy-id admin@47.238.158.217
```

It ships only a clean checkout of `origin/main`: with local changes, untracked
files, or any other commit checked out it stops before building. Each release
carries a `REVISION` file (commit, stamp, who released) and adds a line to
`/opt/tutorapp/releases.log`, so what is live is one command away:

```bash
ssh admin@47.238.158.217 'cat /opt/tutorapp/current/REVISION; tail -5 /opt/tutorapp/releases.log'
```

Typecheck, lint, build, package, upload, switch the `current` symlink, restart,
and verify the app answers — rolling back to the previous release if it does
not. Downtime is a restart, not a build.

**The server does not build.** It did, and five separate failures appeared only
there: a cold Turbopack cache, 2 GB of memory, `HOME` under `systemd-run`, a
dropped SSH session, missing dev dependencies. None reproduce on a development
machine and each took the site down while it was diagnosed. `output:
"standalone"` emits a bundle that runs with no `npm install` at all.

Layout on the server:

```
/opt/tutorapp/
  .env.local          secrets, never shipped
  data/               lessons, never shipped
  media/help/         Help films, served by Caddy to signed-in tutors only
  releases/<stamp>/   one extracted bundle each
  current -> releases/<stamp>
```

`.env.local` and `data` are symlinked into each release, so a rollback cannot
lose them and a release cannot carry them. The last three releases are kept:

```bash
ln -sfn /opt/tutorapp/releases/<stamp> /opt/tutorapp/current
systemctl restart tutorapp
```

`deploy/update.sh` still builds on the server. It is the fallback for when you
cannot reach the box from a machine that can build, and it is slower and more
fragile.

## Backups

`data/` is transcripts, homework and notes about children (no audio), on one
disk with no replication. The nightly job is installed on the live server in
`/etc/cron.d/tutorapp-backup`; to set it up on a new one:

```bash
cp deploy/backup.sh /opt/tutorapp/deploy/
crontab -e
# 0 3 * * *  /opt/tutorapp/deploy/backup.sh >> /var/log/tutorapp-backup.log 2>&1
```

It archives `data/` plus `.env.local` (the session secret and the API key are in
there; losing them locks every tutor out), verifies the archive is readable
rather than assuming, and keeps 30 days.

**Offsite copy.** A backup on the same disk survives a bad deploy, not a dead
disk, so each night's archive is also encrypted with
[age](https://age-encryption.org) and sent to Alibaba OSS with rclone. Settings
in `/etc/tutorapp-backup.env`:

```bash
BACKUP_REMOTE=oss:<bucket>/tutorapp          # rclone remote "oss" in /root/.config/rclone/rclone.conf
BACKUP_AGE_RECIPIENT=age1...                  # public key; the private key never goes on the server
```

- Without a recipient the archive is **not** sent: it holds children's records
  and the app's secrets, and never leaves the server unencrypted.
- The OSS key on the server is write-only: a RAM user whose only policy is
  `oss:PutObject` and `oss:PutObjectAcl` on the bucket's `tutorapp/*`, so a
  broken-into server cannot list, read or delete the copies. `PutObjectAcl` is
  there because rclone always sends `x-amz-acl: private`; with the bucket's
  Block Public Access on, it cannot make anything public. Old copies are
  removed by the bucket's lifecycle rule (prefix `tutorapp/`), not by the server.
- The remote in `/root/.config/rclone/rclone.conf` (chmod 600, root only):
  `[oss]` with `type = s3`, `provider = Alibaba`, `endpoint =
  oss-cn-hongkong.aliyuncs.com` and the key pair. OSS refuses the old V1
  signature, so test with rclone or `curl --aws-sigv4`, not hand-signed requests.
- `health.sh` warns when the last offsite copy is older than 26 h.
- `apt install age rclone` on the server.

Restoring is `tar xzf` over an empty `data/`. From the offsite copy, download the
`.tar.gz.age` file from the OSS console, then
`age -d -i aloudli-backup-key.txt tutorapp-<stamp>.tar.gz.age > tutorapp.tar.gz`
with the private key (kept by Alibi, not on the server or in this repository).

## Alerts

Two watchers, so one of them still speaks when the other cannot:

- **On the server**, `deploy/health.sh` every 15 minutes checks the service, the
  app on its own port, the public site through Caddy, last night's backup
  (there, under 26 h old, not empty), the disk (warns from 85%), the DeepSeek
  balance once an hour (warns under US$5) and, if `PAID_UNTIL` is set, the
  server's prepaid term (warns 10 days ahead). It tells Telegram (the app's own
  bot, chats in `ALERT_TELEGRAM`) and/or an email address (`ALERT_EMAIL`, via
  Resend) once when something goes wrong, reminds daily while it lasts, and
  says when it is fixed. An alert that could not be delivered is tried again
  on the next run. Silent while all is well. Log: `/var/log/tutorapp-health.log`.

  ```bash
  install -m 755 deploy/health.sh /opt/tutorapp/deploy/health.sh
  echo '*/15 * * * * root /opt/tutorapp/deploy/health.sh >> /var/log/tutorapp-health.log 2>&1' > /etc/cron.d/tutorapp-health
  # where alerts go: ALERT_TELEGRAM=<chat id>[,<chat id>] and/or ALERT_EMAIL=<address>
  # (a person presses Start in the app's bot once; the chat id then shows in
  # the bot's getUpdates). Optional: DEEPSEEK_MIN_USD, PAID_UNTIL=YYYY-MM-DD
  printf 'PAID_UNTIL=2027-01-06\nALERT_TELEGRAM=123456789\n' > /etc/tutorapp-health.env
  DRY_RUN=1 /opt/tutorapp/deploy/health.sh   # prints what it would send
  ```

- **From outside**, `.github/workflows/uptime.yml` fetches the login page four
  times an hour. When the whole server is gone (expired, powered off) only this
  one can notice; a failed run is emailed by GitHub to whoever last changed the
  workflow.

## After deploying

- Open `/check` on the device that will record and run it.
- Run `npm run smoke` against the deployed host with `SMOKE_BASE=https://…`.
  It creates records and deletes them again, but it does write to the live
  store, so do it before real lessons exist.
- Confirm the timezone: week boundaries follow `REPORT_TIMEZONE`, default
  `Asia/Shanghai`, not the server clock. Set it in `.env.local` explicitly even
  when the default is right, so moving the box later cannot change it silently.
- Have each tutor open `/account` and replace the password you issued them.
