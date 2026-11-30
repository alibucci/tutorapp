# Aloudli films

How we make the Aloudli videos: the tutor how-to films on the site's /help page and the
85-second demo film for outside tutors and agencies.

This folder is for the team. It is **not part of the app**: it has its own `package.json`,
the app's typecheck and lint skip it, and nothing here is built or served on aloudli.com.

## The idea

We never draw fake app screens. Every shot is the real site, driven by a script:

1. **Film**: Playwright scripts in `capture/` sign in to aloudli.com as the demo tutor and
   click through the real app while recording the screen. The recording is true 2x
   (a 3200x1800 window at page zoom 2). Click and highlight positions are saved next to
   each take in 1600x900 coordinates, so the edit can zoom and point at things.
2. **Fake microphone**: `capture/mic.mjs` plays WAV lines (`notes/howto/mic/`, Mac voices)
   into the browser, so lessons are "recorded" by the real speech recogniser without
   anyone speaking.
3. **Voice-over**: a person records the lines in `notes/howto/VOICE-LINES*.txt` and
   `notes/demo/VOICE-LINES.txt`. Trimmed files go to `public/vo/`.
4. **Edit**: Remotion (React that renders to video) puts footage, voice and music
   together in `remotion/`. Music is ducked under the voice.
5. **Render** to `out/`, then make small web copies for the /help page.

## Set up (once)

```sh
cd film
npm install
npx playwright install chromium-headless-shell
```

- **`film/.env`**: one line, `DEMO_PASSWORD=...`. Ask Ali for it; never commit or print it.
- **`notes/render-browser.json`**: Remotion's own Chrome doesn't work on every Mac, so we
  render with Playwright's. Create the file with the path on your machine:
  `{"browserExecutable":"<home>/Library/Caches/ms-playwright/chromium_headless_shell-<ver>/chrome-headless-shell-mac-arm64/chrome-headless-shell"}`
- ffmpeg: use `npx remotion ffmpeg`. A Homebrew ffmpeg may not work.

## Day to day

| Task | Command |
|---|---|
| Preview and edit in the browser | `npm run studio` |
| Film one add-on chapter (A1 to A15) | `node capture/a-takes.mjs A5` |
| Film a demo-film shot | `node capture/d-takes.mjs <take>` |
| Film the core chapters | `capture/h01-…` to `capture/h30-…` (`run-core-hd*.sh` chains them) |
| Rebuild click and highlight data after new takes | `node capture/export-events.mjs <ALL take names>`: it overwrites, so list every take |
| Rebuild demo voice timings | `node capture/demo-vo.mjs` (also trims leading silence) |
| Render add-ons | `capture/render-addons.sh` (`ONLY="3 8" capture/render-addons.sh` for some) |
| Render core or demo | `npx remotion render remotion/index.ts HowToCore out/aloudli-howto-core-vN.mp4 --browser-executable=…`, or `DemoFilm` |
| Web copies for /help | `capture/web-encode.sh` writes to `out/web/` |

Compositions (`remotion/Root.tsx`): `HowToCore`, `HowToA1`…`HowToA15`, `HowToAddons`, `DemoFilm`.

## Where things are

| Path | What |
|---|---|
| `capture/` | Filming scripts. `prod.mjs` = live site and demo login; `recorder.mjs`, `session.mjs`, `mic.mjs` = the filming kit |
| `remotion/howto/` | How-to film edit: `core.tsx` (C0 to C12), `addons.tsx` (A1 to A15) |
| `remotion/demo/film.tsx` | 85-second demo film (scenes D1 to D10) |
| `public/vo/` | Recorded narration |
| `public/music/` | "Void Edge" by Lesion X (Audio Library). **Credit it when published.** |
| `public/stills/` | Still frames used in the demo film |
| `notes/` | Voice-line texts, the refilm list, the logo drafts |

## Media not in git

Raw takes (`raw/`, about 7 GB), cut footage (`public/footage/`, about 180 MB), rendered films
(`out/`) and the original voice files are too big for git. They are kept locally in this same
folder and git ignores them (see `film/.gitignore`), so they never reach GitHub or the server.
Ali has the full set; ask for a shared-drive copy. To re-render the existing films without
refilming, put `public/footage/` in place. New takes are written to `raw/` and `public/footage/`.

## Rules

- **Real app only**: no mocked-up screens.
- **Demo account** on aloudli.com: tutor test1@gmail.com ("Test"). Students Alex, Mia, Leo and
  Sam are made up. Don't film real tutors or children.
- **Ask Ali before changing or deleting data on the server**, e.g. clearing out failed takes.
- **New file name for each new cut on /help**: browsers cache the films privately for a year,
  so a re-cut must get a new name (`help-core-v4.mp4`, not an overwrite). The /help page
  reads the names and chapter times from `src/lib/help.ts` in the app. The files are uploaded
  to `/opt/tutorapp/media/help` on the server.

## What's out of date (Nov 2026)

Since 18 Nov, homework builds and sends itself. Chapters C7, C8, C11, A3, A8, A13 and demo
scene 7 still show the old manual "Build" and "Send" buttons. What to refilm, draft voice lines
and the scripts to change are in `notes/REFILM-auto-homework.md` (in Russian). Film new takes
only on lessons created after 18 Nov, because older lessons keep the old buttons.
