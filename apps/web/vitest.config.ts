import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Only the "@/" import shortcut the app uses (tsconfig.json paths), so tests can load modules that use it
// (src/lib/data.ts, for src/lib/frameRedirects.test.ts). Everything else is vitest's default.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Only with --coverage (.github/workflows/coverage.yml): every source file counts, also those no test loads.
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.{test,spec}.{ts,tsx}", "src/**/*.d.ts", "src/content/guide-bundle.ts", "src/content/assist-bundle.ts"],
      reporter: ["text-summary", "json-summary", "html"],
      reportOnFailure: true,
    },
  },
});
