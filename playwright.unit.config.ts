import { defineConfig } from "@playwright/test";

/**
 * Unit tests (P0-09): pure Node, no browser, no server. Run by `npm run test:unit`.
 *
 * Picks up every `tests/unit/**\/*.test.ts` (tier table, CSS cost, the perf
 * plugin, the registry and machine-lock tests, and any later unit file) plus the
 * three legacy files at `tests/*.test.ts` (`scroll-clock`, `shadertoy-runtime`,
 * `terminal-commands`). Helpers such as `tests/unit/lock-contender.mjs` do not
 * match and are never run as tests.
 *
 * Playwright's runner is used because it is already installed and already runs
 * this repo's unit files, and it transpiles TypeScript with the codebase's
 * extensionless relative imports (and `.tsx`) with no extra dependency.
 *
 * Never add a `webServer` or a `globalSetup` here: unit tests must not build,
 * serve or take the machine lock.
 *
 * Fast subset (skips the multi-process lock hardening suite, about 3 minutes):
 *   npm run test:unit -- --grep-invert "machine lock hardening"
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: ["unit/**/*.test.ts", "*.test.ts"],
  // Only machine-lock.test.ts spawns competing lock processes; Playwright runs
  // tests within a single file serially when fullyParallel is false, so other
  // pure-Node unit files can safely run across parallel workers.
  fullyParallel: false,
  retries: 0,
  reporter: "list",
});
