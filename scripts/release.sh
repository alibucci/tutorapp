#!/usr/bin/env bash
# Build here, ship the result, switch over. Run from the project root:
#
#   bash scripts/release.sh
#
# The server stopped building its own releases after five separate failures
# that only ever appeared there - a cold Turbopack cache, 2 GB of memory, HOME
# under systemd, a dropped SSH session, missing dev dependencies. None of them
# reproduce on a development machine, and each one took the site down while it
# was diagnosed. A standalone bundle needs no npm install and no build on the
# far side, so a release is a copy and a symlink.
#
# Secrets and lesson data live only on the server and are symlinked into each
# release. Nothing from this machine's data directory is ever shipped.

set -euo pipefail

# Alibaba's images disable root over SSH, so log in as the ordinary user and
# raise privilege on the far side. sudo is NOPASSWD there by default.
HOST="${DEPLOY_HOST:-admin@47.238.158.217}"
APP_DIR="${DEPLOY_DIR:-/opt/tutorapp}"
APP_USER="${DEPLOY_USER:-tutorapp}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tarball="/tmp/aloudli-${stamp}.tar.gz"

# Only main ships, and only what is committed there: the build reads this
# folder, so a local edit or another branch would go live unreviewed. Untracked
# files count too - a new file under src/ is built just the same. Claude Code's
# own untracked .claude/ settings are the one exception: they never reach the
# build.
echo "==> preflight"
git fetch -q origin main
dirty="$(git status --porcelain | grep -v '^?? \.claude/' || true)"
if [ -n "$dirty" ]; then
	echo "!!! local changes - release only from a clean checkout of origin/main" >&2
	echo "$dirty" >&2
	exit 1
fi
rev="$(git rev-parse HEAD)"
if [ "$rev" != "$(git rev-parse origin/main)" ]; then
	echo "!!! HEAD is not origin/main - run: git switch --detach origin/main" >&2
	exit 1
fi
# Who released, for the server's log. Kept to safe characters because it is
# passed through ssh below.
who="$(git config user.name 2>/dev/null || true)"
who="$(printf '%s' "${who:-$USER}" | tr -cd 'A-Za-z0-9 ._-')"
echo "    $rev"

echo "==> checking"
npx tsc --noEmit
npx eslint src

echo "==> building"
rm -rf .next
npm run build

# server.js serves these only if they sit beside it; the build does not copy
# them because a CDN would normally handle them.
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/

# The scheduler's start hook (src/instrumentation.ts) reaches the store, and
# its trace sweeps this machine's data/ into the bundle - outputFileTracing-
# Excludes only applies to routes. The server links its own data in; this
# copy must never ship, so it is removed here and the check below stays.
rm -rf .next/standalone/data
if [ -e .next/standalone/data ]; then
	echo "!!! the bundle contains a data directory - refusing to ship it" >&2
	exit 1
fi

# What is live, readable on the server: cat /opt/tutorapp/current/REVISION.
# server.js serves only public/, so this file is not reachable from outside.
printf 'sha %s\nstamp %s\nby %s\n' "$rev" "$stamp" "$who" > .next/standalone/REVISION

# macOS writes its own extended attributes into the archive and GNU tar on the
# far side warns about every single file, burying the output that matters.
echo "==> packaging"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$tarball" -C .next/standalone .
echo "    $(du -h "$tarball" | cut -f1)"

echo "==> uploading"
scp -q "$tarball" "$HOST:/tmp/release.tar.gz"
rm -f "$tarball"

echo "==> switching over"
ssh "$HOST" "sudo APP_DIR='$APP_DIR' APP_USER='$APP_USER' STAMP='$stamp' REV='$rev' WHO='$who' bash -s" <<'REMOTE'
set -euo pipefail

release="$APP_DIR/releases/$STAMP"
mkdir -p "$release"
tar -xzf /tmp/release.tar.gz -C "$release" --warning=no-unknown-keyword
rm -f /tmp/release.tar.gz

# Secrets and the lesson store stay outside the release and are linked in, so
# a rollback never touches them and a release never carries them.
ln -sfn "$APP_DIR/.env.local" "$release/.env.local"
ln -sfn "$APP_DIR/data" "$release/data"
mkdir -p "$APP_DIR/data"

chown -R "$APP_USER:$APP_USER" "$release" "$APP_DIR/data"

previous="$(readlink -f "$APP_DIR/current" 2>/dev/null || true)"
ln -sfn "$release" "$APP_DIR/current"

systemctl reset-failed tutorapp 2>/dev/null || true
systemctl restart tutorapp
sleep 3

code="$(curl -s -o /dev/null -m 10 -w '%{http_code}' http://127.0.0.1:3000/login || true)"
if [ "$code" != "200" ]; then
	echo "!!! new release answers $code - rolling back" >&2
	[ -n "$previous" ] && ln -sfn "$previous" "$APP_DIR/current"
	systemctl restart tutorapp
	echo "$STAMP $REV $WHO rolled-back ($code)" >> "$APP_DIR/releases.log"
	exit 1
fi
echo "    serving $STAMP, HTTP $code"
# One line per release, kept when old releases are pruned below.
echo "$STAMP $REV $WHO live" >> "$APP_DIR/releases.log"

# Keep the last three so a rollback is a symlink away.
ls -1dt "$APP_DIR"/releases/*/ 2>/dev/null | tail -n +4 | xargs -r rm -rf
REMOTE

echo "==> done"
