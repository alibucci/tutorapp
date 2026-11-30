// Narration files are made by hand (Epidemic Sound Voices) and dropped into
// public/vo as C1..C12 (mp3 or wav). This only measures them for the edit.
import { readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const root = new URL("../", import.meta.url).pathname;
const dir = root + "public/vo/";
const out = {};
for (const f of readdirSync(dir).filter((n) => /^[CTA]\d+\.(mp3|wav|m4a)$/i.test(n)).sort()) {
  const d = execFileSync("npx", ["remotion", "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dir + f], { cwd: root }).toString().trim();
  out[f.replace(/\.\w+$/, "")] = { file: `vo/${f}`, seconds: +(+d).toFixed(2) };
}
writeFileSync(dir + "durations.json", JSON.stringify(out, null, 2));
console.log(out);
