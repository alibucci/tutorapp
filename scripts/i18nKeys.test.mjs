/**
 * Missing-key safety for the interface locale catalogs (multilingual epic,
 * foundation PR + zh-CN auth/onboarding slice). English (`src/messages/en.json`)
 * is the baseline and fallback: every `useTranslations("Namespace")` /
 * `getTranslations("Namespace")` + `t("key")` / `t.rich("key")` pair found
 * anywhere under `src` must resolve to a real `Namespace.key` entry there,
 * or the build would silently show the raw key instead of text. A
 * non-English catalog is only warned about catalog-wide, never failed on -
 * the epic's own rule is that an incomplete locale must not be offered as
 * supported (see `src/i18n/locales.ts`'s `complete` flag), not that it must
 * not exist while still being translated. Namespaces a catalog has actually
 * started, though, are held to exact key parity (see below) so a half-typed
 * namespace doesn't ship silently.
 *
 * Static and regex-based, not a full TS/JSX parse: it covers this
 * codebase's one actual pattern (`const t = useTranslations("NS")` or
 * `const t = await getTranslations("NS")` in the same function, then
 * `t("key", ...)` / `t.rich("key", ...)` calls below it) and is meant to
 * grow instead of being redesigned as more screens are translated.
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

/** Every `t("key")` / `t.rich("key")` call, paired with the nearest preceding
 * `useTranslations("NS")` / `getTranslations("NS")` in the same file. */
function usedKeys(file) {
  const text = readFileSync(file, "utf8");
  const nsCalls = [...text.matchAll(/(?:useTranslations|getTranslations)\(\s*["'`]([\w.]*)["'`]\s*\)/g)];
  const tCalls = [...text.matchAll(/\bt(?:\.rich)?\(\s*["'`]([\w.]+)["'`]/g)];
  if (!tCalls.length) return [];
  if (!nsCalls.length) return []; // t(...) not from next-intl in this file (e.g. a different helper named t)
  // Every t(...) call in this codebase's screens is under the file's one
  // useTranslations()/getTranslations() call; a file with more than one
  // would need the nearest-preceding match, not assumed here since none
  // exists yet.
  const ns = nsCalls[0][1];
  return tCalls.map((m) => ({ file, key: ns ? `${ns}.${m[1]}` : m[1] }));
}

/** `{word}` placeholder tokens in a message string, as a sorted array. */
function placeholders(str) {
  if (typeof str !== "string") return [];
  return [...new Set([...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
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
  const catalog = JSON.parse(readFileSync(path.join(MESSAGES_DIR, name), "utf8"));
  const catalogKeys = flatten(catalog);

  test(`${locale}.json: keys missing from en.json's shape are reported, not failed (an in-progress locale is allowed to be incomplete)`, () => {
    const missing = [...enKeys].filter((k) => !catalogKeys.has(k));
    if (missing.length) console.warn(`[i18n] ${locale}.json is missing ${missing.length} key(s) from the English baseline: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", ..." : ""}`);
    assert.ok(true);
  });

  // Key parity, scoped to namespaces this catalog has actually started (at
  // least one key present) - an untouched namespace is "not started," not a
  // failure, per the epic's own partial-translation rule.
  for (const ns of Object.keys(en)) {
    if (!catalog[ns]) continue;
    test(`${locale}.json's "${ns}" namespace: started, so it must have exactly en.json's keys (no half-typed or drifted namespace)`, () => {
      const enNsKeys = flatten(en[ns], ns);
      const catalogNsKeys = flatten(catalog[ns], ns);
      assert.deepEqual([...catalogNsKeys].sort(), [...enNsKeys].sort());
    });
  }

  // Placeholder parity for every key both catalogs actually share.
  test(`${locale}.json: every {placeholder} token matches en.json's for the same key`, () => {
    const mismatches = [];
    for (const key of enKeys) {
      if (!catalogKeys.has(key)) continue;
      const enVal = key.split(".").reduce((o, k) => o?.[k], en);
      const catVal = key.split(".").reduce((o, k) => o?.[k], catalog);
      const enPh = placeholders(enVal);
      const catPh = placeholders(catVal);
      if (enPh.join(",") !== catPh.join(",")) mismatches.push(`${key}: en=[${enPh}] ${locale}=[${catPh}]`);
    }
    assert.deepEqual(mismatches, []);
  });
}
