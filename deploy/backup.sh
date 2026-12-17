#!/usr/bin/env bash
# Nightly snapshot of everything the app owns.
#
# `data/` holds transcripts, summaries, homework and notes about children - no
# recordings, those are never stored. It is small (kilobytes) and sits on one
# disk with no replication, so without this a failed volume loses the lot with
# no way back. Restoring is `tar xzf` over an empty data directory.
#
#   0 3 * * *  /opt/tutorapp/deploy/backup.sh >> /var/log/tutorapp-backup.log 2>&1

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/tutorapp}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tutorapp}"
KEEP_DAYS="${KEEP_DAYS:-30}"
# The copy elsewhere (a backup on the same disk survives a bad deploy, not a
# dead disk), set in /etc/tutorapp-backup.env as KEY=value lines:
#   BACKUP_REMOTE         an rclone destination, e.g. "oss:aloudli-backups/tutorapp"
#   BACKUP_AGE_RECIPIENT  the age public key the copy is encrypted to. The archive
#                         holds children's records and the app's secrets, so it
#                         never leaves this machine unencrypted; the private key
#                         is kept off the server.
SETTINGS="${BACKUP_SETTINGS:-/etc/tutorapp-backup.env}"
setting() { [ -r "$SETTINGS" ] && grep -E "^$1=" "$SETTINGS" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
REMOTE="${BACKUP_REMOTE:-$(setting BACKUP_REMOTE || true)}"
RECIPIENT="${BACKUP_AGE_RECIPIENT:-$(setting BACKUP_AGE_RECIPIENT || true)}"
# health.sh reads this to know the offsite copy is fresh.
OFFSITE_MARK="${OFFSITE_MARK:-/var/lib/tutorapp-health/offsite-at}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="${BACKUP_DIR}/tutorapp-${stamp}.tar.gz"

mkdir -p "$BACKUP_DIR"

if [ ! -d "${APP_DIR}/data" ]; then
	echo "$(date -u +%FT%TZ) no data directory at ${APP_DIR}/data" >&2
	exit 1
fi

# The env file carries the session secret and the API key. Losing it locks
# every tutor out, so it goes in the archive - which is why the archive must
# not be world readable.
tar -czf "$archive" -C "$APP_DIR" data $([ -f "${APP_DIR}/.env.local" ] && echo ".env.local")
chmod 600 "$archive"

size="$(du -h "$archive" | cut -f1)"
echo "$(date -u +%FT%TZ) wrote ${archive} (${size})"

# Verify rather than assume: a silently truncated archive is worse than none.
if ! tar -tzf "$archive" > /dev/null; then
	echo "$(date -u +%FT%TZ) ARCHIVE IS UNREADABLE - ${archive}" >&2
	exit 1
fi

if [ -n "$REMOTE" ]; then
	if [ -z "$RECIPIENT" ]; then
		echo "$(date -u +%FT%TZ) NOT COPIED OFFSITE: BACKUP_AGE_RECIPIENT is not set, and the archive never leaves unencrypted" >&2
		exit 1
	fi
	sealed="${archive}.age"
	age -r "$RECIPIENT" -o "$sealed" "$archive"
	chmod 600 "$sealed"
	# Write only: the key on this server may add files but not list, read or
	# delete them, so a broken-into server cannot wipe the copies too.
	if rclone copyto "$sealed" "${REMOTE}/$(basename "$sealed")" \
		--s3-no-check-bucket --s3-no-head --no-check-dest --retries 3; then
		echo "$(date -u +%FT%TZ) copied offsite to ${REMOTE} (encrypted)"
		mkdir -p "$(dirname "$OFFSITE_MARK")"
		date -u +%s > "$OFFSITE_MARK"
		rm -f "$sealed"
	else
		rm -f "$sealed"
		echo "$(date -u +%FT%TZ) OFFSITE COPY FAILED to ${REMOTE}" >&2
		exit 1
	fi
fi

find "$BACKUP_DIR" -name 'tutorapp-*.tar.gz' -mtime "+${KEEP_DAYS}" -delete
echo "$(date -u +%FT%TZ) kept $(find "$BACKUP_DIR" -name 'tutorapp-*.tar.gz' | wc -l | tr -d ' ') archives"
