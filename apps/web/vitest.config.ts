import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Only the "@/" import shortcut the app uses (tsconfig.json paths), so tests can load modules that use it
// (src/lib/data.ts, for src/lib/frameRedirects.test.ts). Everything else is vitest's default.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
