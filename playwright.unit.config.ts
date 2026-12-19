import { defineConfig } from "@playwright/test";

/**
 * Unit tests: pure Node, no browser, no server. Run by `npm run test:unit`.
 *
 * Picks up every `tests/unit/**\/*.test.ts` plus the three legacy files at
 * `tests/*.test.ts` (`scroll-clock`, `shadertoy-runtime`, `terminal-commands`).
 *
 * Never add a `webServer` or a `globalSetup` here: unit tests must stay pure Node.
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: ["unit/**/*.test.ts", "*.test.ts"],
  fullyParallel: false,
  retries: 0,
  reporter: "list",
});
