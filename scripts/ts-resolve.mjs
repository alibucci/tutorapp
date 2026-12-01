/**
 * Lets `node --test` load the app's TypeScript modules as Next does: an
 * import like "./profile" finds "./profile.ts". Node strips the types
 * itself; this only fills in the extension it will not guess.
 *
 * It also follows the app's "@/..." alias (tsconfig paths: src/...), and
 * "next/server" and friends, which Next resolves without an extension, so a
 * test can load a module that pulls them in (exercises.ts, planCheck.ts).
 */
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

function withExtension(specifier, context, next) {
  for (const ext of [".ts", ".tsx", "/index.ts", ".js"]) {
    try {
      return next(`${specifier}${ext}`, context);
    } catch {
      // Try the next one.
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const target = pathToFileURL(path.join(SRC, specifier.slice(2))).href;
      return withExtension(target, context, next) ?? next(target, context);
    }
    if (/^next\/[a-z-]+$/.test(specifier)) {
      try {
        return next(specifier, context);
      } catch {
        return next(`${specifier}.js`, context);
      }
    }
    if (/^\.{1,2}\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.endsWith(".ts")) {
      try {
        return next(`${specifier}.ts`, context);
      } catch {
        // Not a TypeScript file: let Node say what it is.
      }
    }
    return next(specifier, context);
  },
});
