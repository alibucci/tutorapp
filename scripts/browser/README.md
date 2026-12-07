# Browser pass

A real Chromium walks the deployed app as one tutor, so a UI change is checked
by a browser and not only by `next build`. It is a tool for a human run, not a
CI job: it needs a real account and a real server.

## Run

```bash
npm run browser:install                      # once: download chromium

# sign in with a throwaway/session password
BROWSER_TUTOR_EMAIL=you@example.com \
BROWSER_TUTOR_PASSWORD='…' \
npm run browser:pass

# or reuse a signed-in session cookie (tutor_session)
BROWSER_SESSION_COOKIE='…' npm run browser:pass
```

Optional: `BROWSER_BASE` (default `https://aloudli.com`), `BROWSER_PATHS`
(extra paths, comma-separated), `BROWSER_OUT` (screenshots + `report.json`),
`BROWSER_HEADED=1` to watch it.

## What it checks

Per page: HTTP status, whether a gated surface is off for this account
(404/403 on an optional page is "gated off", not a failure), a required
heading, page errors, console errors, and a full-page screenshot. A redirect
to `/login` is always a failure. The script exits non-zero when a required
page fails, so a manual release decision can lean on it.

## Handling credentials

Nothing is stored by the script and nothing is committed. Prefer a session
cookie over a password; it expires on its own and can be revoked by bumping
the tutor's `tokenVersion` ("sign out everywhere"). Never paste a cookie or a
password into the repository, an issue, a PR or a report.
