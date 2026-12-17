#!/usr/bin/env bash
# Every 15 minutes: is the app up, is last night's backup there, is the disk
# filling, is the AI balance running out, is the server's paid term ending?
# A check that goes wrong sends one email; it reminds once a day while it
# stays wrong, and says so once it is right again. Nothing is sent while all
# is well. Run as root (it reads the backups and the app's env file).
#
#   */15 * * * *  root /opt/tutorapp/deploy/health.sh >> /var/log/tutorapp-health.log 2>&1
#
# Settings, all optional, in /etc/tutorapp-health.env (KEY=value lines):
#   ALERT_EMAIL        who is told (default: SUPERADMIN_EMAIL from the app's env)
#   DEEPSEEK_MIN_USD   warn below this AI balance (default 5)
#   PAID_UNTIL         the server's prepaid end, YYYY-MM-DD; warn 10 days ahead
#   DRY_RUN=1          print the emails instead of sending them
# No secret is ever printed: keys are read from the env file, used, and dropped.

set -uo pipefail

APP_DIR="${APP_DIR:-/opt/tutorapp}"
ENV_FILE="${ENV_FILE:-${APP_DIR}/current/.env.local}"
SETTINGS="${SETTINGS:-/etc/tutorapp-health.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/tutorapp}"
STATE_DIR="${STATE_DIR:-/var/lib/tutorapp-health}"
LOCAL_URL="${LOCAL_URL:-http://127.0.0.1:3000/login}"
PUBLIC_URL="${PUBLIC_URL:-https://aloudli.com/login}"
SERVICE="${SERVICE:-tutorapp}"
BACKUP_MAX_HOURS="${BACKUP_MAX_HOURS:-26}"
DISK_MAX_PERCENT="${DISK_MAX_PERCENT:-85}"
REMIND_HOURS="${REMIND_HOURS:-24}"

# KEY=value from a file, without running it as shell.
setting() {
	local file="$1" key="$2"
	[ -r "$file" ] || return 0
	grep -E "^${key}=" "$file" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

ALERT_EMAIL="$(setting "$SETTINGS" ALERT_EMAIL)"
[ -n "$ALERT_EMAIL" ] || ALERT_EMAIL="$(setting "$ENV_FILE" SUPERADMIN_EMAIL)"
DEEPSEEK_MIN_USD="$(setting "$SETTINGS" DEEPSEEK_MIN_USD)"
DEEPSEEK_MIN_USD="${DEEPSEEK_MIN_USD:-5}"
PAID_UNTIL="$(setting "$SETTINGS" PAID_UNTIL)"
DRY_RUN="${DRY_RUN:-$(setting "$SETTINGS" DRY_RUN)}"

mkdir -p "$STATE_DIR"
now="$(date -u +%s)"
stamp() { date -u +%FT%TZ; }

send() {
	local subject="$1" body="$2"
	if [ "${DRY_RUN:-}" = "1" ]; then
		echo "$(stamp) DRY RUN would email: ${subject} | ${body}"
		return 0
	fi
	local key
	key="$(setting "$ENV_FILE" RESEND_API_KEY)"
	if [ -z "$key" ] || [ -z "$ALERT_EMAIL" ]; then
		echo "$(stamp) cannot email (no RESEND_API_KEY or ALERT_EMAIL): ${subject}" >&2
		return 1
	fi
	local json
	json="$(SUBJECT="$subject" BODY="$body" TO="$ALERT_EMAIL" python3 -c '
import json, os
print(json.dumps({"from": "aloudli server <notices@aloudli.com>", "to": [os.environ["TO"]],
  "subject": os.environ["SUBJECT"], "text": os.environ["BODY"]}))')"
	local code
	code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X POST https://api.resend.com/emails \
		-H @<(printf 'Authorization: Bearer %s' "$key") -H 'Content-Type: application/json' --data "$json")"
	echo "$(stamp) emailed '${subject}' -> HTTP ${code}"
}

# One check's outcome: emails only on a change, or as a daily reminder.
report() {
	local name="$1" ok="$2" detail="$3"
	local file="${STATE_DIR}/${name}"
	local before="ok" since="$now" last_sent=0
	if [ -r "$file" ]; then read -r before since last_sent < "$file" || true; fi
	if [ "$ok" = "ok" ]; then
		if [ "$before" = "fail" ]; then
			send "Aloudli server: ${name} is OK again" "${detail}
It had been failing since $(date -u -d "@${since}" +%FT%TZ 2>/dev/null || echo "$since")."
		fi
		echo "ok ${now} 0" > "$file"
		return
	fi
	echo "$(stamp) FAIL ${name}: ${detail}"
	if [ "$before" != "fail" ]; then
		send "Aloudli server problem: ${name}" "${detail}
Checked $(stamp) on $(hostname). You will be reminded every ${REMIND_HOURS} h while it lasts."
		echo "fail ${now} ${now}" > "$file"
	elif [ $((now - ${last_sent:-0})) -ge $((REMIND_HOURS * 3600)) ]; then
		send "Aloudli server problem (still): ${name}" "${detail}
Failing since $(date -u -d "@${since}" +%FT%TZ 2>/dev/null || echo "$since")."
		echo "fail ${since} ${now}" > "$file"
	fi
}

# 1. The app's service, and the app answering on its own port (twice before
#    calling it down: a release restarts it for a few seconds).
http_ok() {
	local url="$1" code
	for attempt in 1 2 3; do
		code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$url")"
		[ "$code" = "200" ] && return 0
		[ "$attempt" -lt 3 ] && sleep 20
	done
	echo "$code"
	return 1
}

if systemctl is-active --quiet "$SERVICE"; then
	report service ok "The ${SERVICE} service is running."
else
	report service fail "The ${SERVICE} service is not running ($(systemctl is-active "$SERVICE" 2>/dev/null)). Try: sudo systemctl restart ${SERVICE}; sudo journalctl -u ${SERVICE} -n 50"
fi

if code="$(http_ok "$LOCAL_URL")"; then
	report app ok "The app answers on ${LOCAL_URL}."
else
	report app fail "The app does not answer on ${LOCAL_URL} (last HTTP ${code:-none}, 3 tries over 40 s)."
fi

if code="$(http_ok "$PUBLIC_URL")"; then
	report site ok "${PUBLIC_URL} answers."
else
	report site fail "${PUBLIC_URL} does not answer through Caddy (last HTTP ${code:-none}). The app itself: see the 'app' check. Try: sudo systemctl status caddy"
fi

# 2. Last night's backup: there, recent, not empty.
newest="$(ls -1t "${BACKUP_DIR}"/tutorapp-*.tar.gz 2>/dev/null | head -n 1)"
if [ -z "$newest" ]; then
	report backup fail "No backup archive in ${BACKUP_DIR}. See /var/log/tutorapp-backup.log."
else
	age_h=$(( (now - $(stat -c %Y "$newest")) / 3600 ))
	size=$(stat -c %s "$newest")
	if [ "$age_h" -ge "$BACKUP_MAX_HOURS" ]; then
		report backup fail "The newest backup is ${age_h} h old (${newest##*/}); the nightly 03:00 run did not write one. See /var/log/tutorapp-backup.log."
	elif [ "$size" -lt 10240 ]; then
		report backup fail "The newest backup is only ${size} bytes (${newest##*/})."
	else
		report backup ok "Newest backup ${newest##*/}, ${age_h} h old."
	fi
fi

# 3. Disk.
used="$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')"
if [ "${used:-0}" -ge "$DISK_MAX_PERCENT" ]; then
	report disk fail "The disk is ${used}% full (warning from ${DISK_MAX_PERCENT}%)."
else
	report disk ok "The disk is ${used}% full."
fi

# 4. AI balance, once an hour: when it runs out, every summary and homework fails.
if [ "$(date -u +%M)" -lt 15 ] || [ ! -e "${STATE_DIR}/deepseek" ]; then
	ds_key="$(setting "$ENV_FILE" DEEPSEEK_API_KEY)"
	if [ -n "$ds_key" ]; then
		balance="$(curl -s --max-time 20 https://api.deepseek.com/user/balance -H @<(printf 'Authorization: Bearer %s' "$ds_key") | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
    print(sum(float(b["total_balance"]) for b in d.get("balance_infos", []) if b.get("currency") == "USD"))
except Exception:
    print("")')"
		unset ds_key
		if [ -z "$balance" ]; then
			echo "$(stamp) deepseek balance could not be read (left as it was)"
		elif python3 -c "import sys; sys.exit(0 if float('$balance') < float('$DEEPSEEK_MIN_USD') else 1)"; then
			report deepseek fail "The DeepSeek balance is US\$${balance}, under US\$${DEEPSEEK_MIN_USD}. When it reaches zero, summaries, homework and lesson plans stop. Top up at platform.deepseek.com."
		else
			report deepseek ok "The DeepSeek balance is US\$${balance}."
		fi
	fi
fi

# 5. The server's prepaid term (it went down on expiry once, 6 Dec 2026).
if [ -n "$PAID_UNTIL" ]; then
	end="$(date -u -d "$PAID_UNTIL" +%s 2>/dev/null || echo 0)"
	days=$(( (end - now) / 86400 ))
	if [ "$end" -gt 0 ] && [ "$days" -le 10 ]; then
		report renewal fail "The server is paid until ${PAID_UNTIL} (${days} days left). Renew it in the Alibaba Cloud console, or the site goes down that day."
	else
		report renewal ok "The server is paid until ${PAID_UNTIL}."
	fi
fi
exit 0
