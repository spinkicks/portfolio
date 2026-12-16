import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import perfPlugin from "./eslint-rules/perf-plugin.mjs";

// Studio performance guards (P0-09). The ceilings are generated, never typed:
// `node eslint-rules/collect-baseline.mjs` rewrites the baseline from the tree.
const PERF_BASELINE = "eslint-rules/perf-ratchet-baseline.json";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Preserved non-runtime experiments and standalone manual CDP profiling scripts:
    "app/components/studio/archive/**",
    "tests/perf/**",
  ]),
  {
    files: ["app/components/studio/**/*.{ts,tsx}"],
    ignores: ["app/components/studio/archive/**", "app/components/studio/core/**"],
    plugins: { perf: perfPlugin },
    rules: {
      "perf/ratchet": ["error", { baseline: PERF_BASELINE }],
      "perf/no-layout-read-in-hot-path": ["error", { baseline: PERF_BASELINE }],
    },
  },
  {
    // The shared runtime will own frame loops and scroll listeners, so only the
    // hot-path rule applies here, with ceiling 0.
    files: ["app/components/studio/core/**/*.{ts,tsx}"],
    plugins: { perf: perfPlugin },
    rules: {
      "perf/no-layout-read-in-hot-path": "error",
    },
  },
]);

export default eslintConfig;
