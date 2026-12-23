# Simplified Chinese localization — test coverage &amp; responsive acceptance plan

Prep for the H330/H335 multilingual epic, written while PR #198 (foundation)
is under review. Covers the automated checks and manual acceptance criteria
the Chinese-screens implementation PRs should meet. Not implemented yet —
no screens are translated until #198 merges (H330's own sequencing).

## 1. Automated coverage tests

Builds on `scripts/i18nKeys.test.mjs` from PR #198, which already has a
per-non-English-catalog loop that currently only warns (no catalogs exist
yet). Once `src/messages/zh-CN.json` exists, extend that file with:

1. **Key parity (fails the build).** Every dotted key present in
   `en.json` must exist in `zh-CN.json`, and vice versa (a zh-CN-only key
   is dead weight or a naming drift from `en.json`'s structure — flag it
   the same way). This is the existing warn-loop promoted to
   `assert.deepEqual` of the two catalogs' sorted key sets, scoped to
   namespaces that have actually started translation (a namespace with no
   zh-CN entries at all is "not started," not a failure — see #2).
2. **No raw English left in a `complete: true` catalog.** `src/i18n/locales.ts`'s
   `complete` flag is what the dropdown uses to decide a locale is
   offered — so the test asserts: if `zh-CN`'s `complete` is `true`, every
   key in its catalog differs from the matching `en.json` value (a string
   that is identical in both is either a real coincidence — a brand name,
   a number — or a forgotten translation; keep a short allowlist in the
   test for genuine coincidences like `"aloudli"`).
3. **Placeholder parity.** For each key present in both catalogs, the set
   of `{placeholder}` tokens (regex `\{(\w+)\}`) must match exactly
   between the English and Chinese value — catches a translation that
   drops or misspells an interpolated variable (`{firstName}`, `{address}`,
   `{min}`), which next-intl would otherwise fail on only at render time.
4. **Existing missing-key test keeps gating on English.** No change to
   `i18nKeys.test.mjs`'s existing behavior: `en.json` stays the baseline
   every `t("key")` call is checked against, regardless of which other
   locales exist.
5. **Unit test per translated component (where the component has
   conditional/interpolated text).** Follow the existing pattern in this
   repo's component tests: render with the `next-intl` test harness or a
   stub provider for both `en` and `zh-CN`, assert the key strings used,
   not snapshot the whole rendered tree. Priority: `WelcomeSetup`'s
   branching copy (password step vs. email step vs. check-your-email) and
   `PasswordPage`'s invite-vs-reset branching, since these are the two
   highest-branch-count screens in this wave.

## 2. Partial-translation rule (mid-epic state)

While Chinese is implemented screen by screen, `zh-CN.json` exists with
only *some* namespaces filled in. `src/i18n/locales.ts` keeps
`zh-CN.complete = false` for that whole period, so:

- The dropdown keeps advertising it as "coming soon" (already built into
  `LanguageSwitcher.tsx` in PR #198) — nobody can select a half-translated
  interface.
- Key-parity checks (plan item 1) run per-namespace, not catalog-wide,
  so an unfinished namespace doesn't block merging a finished one.
- Flip `complete` to `true` only in the PR that finishes the last screen
  in this wave's scope (tutor/student/parent/agency/auth/onboarding/
  settings/Help Centre — Admin stays excluded per H330).

## 3. Responsive UI acceptance criteria

Simplified Chinese text runs shorter than English for most UI strings but
longer for a few (dates, some compound nouns), and CJK glyphs are wider
per character at the same font size. Check each translated screen at the
existing V2 breakpoints (375px, 768px, 1280px — matching the Admin V2
acceptance precedent) with the locale cookie set to `zh-CN`:

1. **No clipped or wrapped-mid-character text.** Headings, button labels
   and nav items must not truncate a CJK string or wrap inside a word in
   a way that breaks legibility (CJK wraps anywhere by default, which is
   usually fine — flag it only where it collides with an icon or another
   element).
2. **No new horizontal scroll** introduced by a longer Chinese string in
   a fixed-width container (cards, pills, the account-settings label
   column).
3. **Buttons and form fields stay usable on mobile (375px)** — a CJK
   label must not force a button to wrap to two lines where the English
   version was one, unless the button's `btn-block` already allows that
   layout for English too.
4. **Font stack renders CJK correctly** — verify the existing `className`
   font stack (`src/app/layout.tsx`) includes (or falls back to) a system
   CJK-capable face; add one only if testing shows tofu/missing glyphs,
   not preemptively.
5. **No layout regression in the English path** — every one of these
   screens must still pass its existing acceptance/visual check with
   `en` selected; translating a screen must not touch its markup beyond
   replacing string literals with `t("key")` calls (same discipline as
   `LoginForm.tsx` in #198).
6. **Interpolated values stay correctly placed** — `{firstName}`,
   `{address}`, `{min}` etc. must render at the position the Chinese
   sentence structure calls for (often different word order than
   English), not wherever the English template happened to put it.

## 4. Scope boundaries (unchanged from H330)

- Admin workspace stays English-only for this epic; not touched here.
- Interface language (`uiLocale` / `NEXT_LOCALE` cookie) stays fully
  independent of lesson/content language (`Student.explanationLanguage`
  and friends in `src/lib/types.ts`) — translating a button label never
  changes what language a lesson or homework is generated in, and this
  plan adds no code path that reads one to decide the other.
- Translation work proceeds screen-by-screen in separate PRs once #198
  merges, Simplified Chinese first, per H330. This document and the
  catalog draft (`docs/i18n/zh-CN-catalog-draft.json`) are prep only —
  no `src/messages/zh-CN.json`, no component changes, in this PR.
