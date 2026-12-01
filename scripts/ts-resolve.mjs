/**
 * Lets `node --test` load the app's TypeScript modules as Next does: an
 * import like "./profile" finds "./profile.ts". Node strips the types
 * itself; this only fills in the extension it will not guess.
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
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
