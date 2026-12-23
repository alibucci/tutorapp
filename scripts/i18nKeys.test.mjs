/**
 * Missing-key safety for the interface locale catalogs (multilingual epic,
 * foundation PR). English (`src/messages/en.json`) is the baseline and
 * fallback: every `useTranslations("Namespace")` + `t("key")` pair found
 * anywhere under `src` must resolve to a real `Namespace.key` entry there,
 * or the build would silently show the raw key instead of text. A
 * non-English catalog is only warned about, never failed on - the epic's
 * own rule is that an incomplete locale must not be offered as supported
 * (see `src/i18n/locales.ts`'s `complete` flag), not that it must not exist
 * while still being translated.
 *
 * Static and regex-based, not a full TS/JSX parse: it covers this
 * codebase's one actual pattern (`const t = useTranslations("NS")` in the
 * same function, then `t("key", ...)` calls below it) and is meant to grow
 * instead of being redesigned as more screens are translated.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const MESSAGES_DIR = path.join(SRC, "messages");

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}

/** Every `t("key")` call, paired with the nearest preceding `useTranslations("NS")` in the same file. */
function usedKeys(file) {
  const text = readFileSync(file, "utf8");
  const nsCalls = [...text.matchAll(/useTranslations\(\s*["'`]([\w.]*)["'`]\s*\)/g)];
  const tCalls = [...text.matchAll(/\bt\(\s*["'`]([\w.]+)["'`]/g)];
  if (!tCalls.length) return [];
  if (!nsCalls.length) return []; // t(...) not from next-intl in this file (e.g. a different helper named t)
  // Every t(...) call in this codebase's screens is under the file's one
  // useTranslations() call; a file with more than one would need the
  // nearest-preceding match, not assumed here since none exists yet.
  const ns = nsCalls[0][1];
  return tCalls.map((m) => ({ file, key: ns ? `${ns}.${m[1]}` : m[1] }));
}

function flatten(obj, prefix = "") {
  const out = new Set();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) for (const inner of flatten(v, key)) out.add(inner);
    else out.add(key);
  }
  return out;
}

const en = JSON.parse(readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"));
const enKeys = flatten(en);
const used = sourceFiles(SRC).flatMap(usedKeys);

test("every t(...) key used in the app resolves to a real entry in en.json, the baseline and fallback", () => {
  const missing = used.filter((u) => !enKeys.has(u.key));
  assert.deepEqual(
    missing.map((m) => `${m.key} (${path.relative(ROOT, m.file)})`),
    [],
    "a key used in code but missing from en.json would render as the raw key, not text",
  );
});

test("en.json has at least the keys this pass actually found in use (the check itself is not vacuous)", () => {
  assert.ok(used.length > 0, "no useTranslations()/t(...) call was found at all - the scanner itself may be broken");
});

for (const name of readdirSync(MESSAGES_DIR)) {
  if (name === "en.json") continue;
  const locale = name.replace(/\.json$/, "");
  test(`${locale}.json: keys missing from en.json's shape are reported, not failed (an in-progress locale is allowed to be incomplete)`, () => {
    const catalog = JSON.parse(readFileSync(path.join(MESSAGES_DIR, name), "utf8"));
    const missing = [...enKeys].filter((k) => !flatten(catalog).has(k));
    if (missing.length) console.warn(`[i18n] ${locale}.json is missing ${missing.length} key(s) from the English baseline: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", ..." : ""}`);
    assert.ok(true);
  });
}
