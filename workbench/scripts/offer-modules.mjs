// Node 24. These hooks run only inside a command-line process, never in Next.
import { registerHooks } from "node:module";
const source = new URL("../src/", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith(".json") && specifier.startsWith(".")) {
      return {
        ...next(specifier, context),
        importAttributes: { type: "json" },
      };
    }
    if (specifier.startsWith("@/"))
      return next(source + specifier.slice(2) + ".ts", context);
    if (specifier.startsWith("./") && !specifier.includes(".", 2))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
