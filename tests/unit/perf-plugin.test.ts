import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { RuleTester } from "eslint";
import perfPlugin from "../../eslint-rules/perf-plugin.mjs";

// ESLint resolves baseline keys against its working directory; run from the repo root.
const REPO_ROOT = path.resolve(__dirname, "../..");

// Unit tests for the local ESLint plugin (P0-09): both rules through RuleTester,
// then the project config through the ESLint Node API. No browser.

type RuleTesterStatics = {
  describe: unknown;
  it: unknown;
  itOnly: unknown;
};
const statics = RuleTester as unknown as RuleTesterStatics;
statics.describe = test.describe;
statics.it = test;
statics.itOnly = test.only;

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const ratchet = perfPlugin.rules.ratchet;
const hot = perfPlugin.rules["no-layout-read-in-hot-path"];

// A fixture baseline in the OS temp directory, keyed by a repo-relative path
// that exists in no checkout.
const FIXTURE_KEY = "app/components/studio/__perf_fixture__.js";
// RuleTester lints with `cwd` = process.cwd(), so the fixture path is built from it.
const FIXTURE_FILE = path.join(process.cwd(), FIXTURE_KEY);
const BASELINE_FILE = path.join(
  os.tmpdir(),
  `perf-ratchet-fixture-${process.pid}-${Date.now()}.json`
);
fs.writeFileSync(
  BASELINE_FILE,
  JSON.stringify({ [FIXTURE_KEY]: { raf: 2, scrollListener: 1, layoutRead: 1, hotLayoutRead: 1 } })
);
test.afterAll(() => fs.rmSync(BASELINE_FILE, { force: true }));
const withBaseline = [{ baseline: BASELINE_FILE }];

const exceeds = (category: string, count: number, ceiling: number) => ({
  messageId: "exceeds",
  data: { category, count: String(count), ceiling: String(ceiling) },
});

ruleTester.run("perf/ratchet", ratchet as Parameters<typeof ruleTester.run>[1], {
  valid: [
    { name: "cancelAnimationFrame is not a loop", code: "cancelAnimationFrame(id);" },
    { name: "non-scroll listener", code: 'window.addEventListener("resize", onResize);' },
    { name: "cached geometry", code: "const w = cached.width + metrics.top;" },
    { name: "unrelated member", code: "el.style.transform = `translateY(${y}px)`;" },
    {
      name: "counts up to the ceiling pass",
      filename: FIXTURE_FILE,
      options: withBaseline,
      code: [
        "requestAnimationFrame(a);",
        "window.requestAnimationFrame(b);",
        'window.addEventListener("scroll", onScroll, { passive: true });',
        "const r = el.getBoundingClientRect();",
      ].join("\n"),
    },
  ],
  invalid: [
    {
      name: "bare requestAnimationFrame",
      code: "requestAnimationFrame(() => {});",
      errors: [exceeds("raf", 1, 0)],
    },
    {
      name: "member requestAnimationFrame",
      code: "window.requestAnimationFrame(tick);",
      errors: [exceeds("raf", 1, 0)],
    },
    {
      name: "optional-call requestAnimationFrame",
      code: "self.requestAnimationFrame?.(tick);",
      errors: [exceeds("raf", 1, 0)],
    },
    {
      name: "scroll listener",
      code: 'window.addEventListener("scroll", onScroll, { passive: true });',
      errors: [exceeds("scrollListener", 1, 0)],
    },
    {
      name: "scroll listener, template literal type",
      code: "el.addEventListener(`scroll`, onScroll);",
      errors: [exceeds("scrollListener", 1, 0)],
    },
    {
      name: "every layout-read property",
      code: [
        "a.getBoundingClientRect(); a.getClientRects(); a.offsetWidth; a.offsetHeight;",
        "a.offsetTop; a.offsetLeft; a.clientWidth; a.clientHeight; a.scrollWidth; a.scrollHeight;",
        "window.getComputedStyle(a); document.elementFromPoint(1, 2); document.elementsFromPoint(1, 2); a.innerText;",
      ].join("\n"),
      errors: Array.from({ length: 14 }, () => exceeds("layoutRead", 14, 0)),
    },
    {
      name: "bare getComputedStyle and computed member access",
      code: 'getComputedStyle(el); el["offsetHeight"];',
      errors: [exceeds("layoutRead", 2, 0), exceeds("layoutRead", 2, 0)],
    },
    {
      name: "one over the ceiling: only the occurrence past the ceiling is flagged",
      filename: FIXTURE_FILE,
      options: withBaseline,
      code: "requestAnimationFrame(a);\nrequestAnimationFrame(b);\nrequestAnimationFrame(c);",
      errors: [{ ...exceeds("raf", 3, 2), line: 3 }],
    },
    {
      name: "layoutRead past its ceiling of 1",
      filename: FIXTURE_FILE,
      options: withBaseline,
      code: "a.offsetWidth;\nb.offsetHeight;",
      errors: [{ ...exceeds("layoutRead", 2, 1), line: 2 }],
    },
    {
      name: "collect mode reports every occurrence and ignores the baseline",
      filename: FIXTURE_FILE,
      options: [{ collect: true }],
      code: 'requestAnimationFrame(a);\nwindow.addEventListener("scroll", f);\na.clientHeight;',
      errors: [
        { messageId: "collect", data: { category: "raf" } },
        { messageId: "collect", data: { category: "scrollListener" } },
        { messageId: "collect", data: { category: "layoutRead" } },
      ],
    },
  ],
});

const hotError = (name: string, kind: string, count = 1, ceiling = 0) => ({
  messageId: "hot",
  data: { name, kind, count: String(count), ceiling: String(ceiling) },
});

ruleTester.run("perf/no-layout-read-in-hot-path", hot as Parameters<typeof ruleTester.run>[1], {
  valid: [
    {
      name: "read outside any callback, rAF uses the cached value",
      code: "const r = el.getBoundingClientRect();\nrequestAnimationFrame(() => draw(r.width));",
    },
    {
      name: "read in a resize listener",
      code: 'window.addEventListener("resize", () => { cached = el.getBoundingClientRect(); });',
    },
    {
      name: "read in a click listener",
      code: 'el.addEventListener("click", () => el.offsetWidth);',
    },
    {
      name: "read in a ResizeObserver callback",
      code: "new ResizeObserver(() => { h = el.clientHeight; }).observe(el);",
    },
    {
      name: "two levels deep is out of scope (one-level resolution only)",
      code: [
        "function measure() { return el.offsetWidth; }",
        "function tick() { measure(); }",
        "requestAnimationFrame(tick);",
      ].join("\n"),
    },
    {
      name: "a name declared elsewhere (not a function in this file) is not followed",
      code: "import { tick } from './x';\nrequestAnimationFrame(tick);\nfunction other() { el.offsetWidth; }",
    },
    {
      name: "a shadowing parameter is resolved to the parameter, not the outer function",
      code: [
        "function tick() { el.offsetWidth; }",
        "function run(tick) { requestAnimationFrame(tick); }",
      ].join("\n"),
    },
    {
      name: "at the ceiling",
      filename: FIXTURE_FILE,
      options: withBaseline,
      code: 'window.addEventListener("scroll", () => el.getBoundingClientRect());',
    },
  ],
  invalid: [
    {
      name: "inline scroll listener",
      code: 'window.addEventListener("scroll", () => { el.getBoundingClientRect(); });',
      errors: [hotError("getBoundingClientRect", '"scroll" listener')],
    },
    {
      name: "inline rAF callback",
      code: "requestAnimationFrame(function () { return el.offsetHeight; });",
      errors: [hotError("offsetHeight", "requestAnimationFrame")],
    },
    {
      name: "wheel, pointermove, mousemove and touchmove listeners",
      code: [
        'el.addEventListener("wheel", (e) => el.scrollHeight);',
        'el.addEventListener("pointermove", (e) => el.clientWidth);',
        'el.addEventListener("mousemove", (e) => getComputedStyle(el));',
        'el.addEventListener("touchmove", (e) => document.elementFromPoint(0, 0));',
      ].join("\n"),
      errors: [
        hotError("scrollHeight", '"wheel" listener', 4),
        hotError("clientWidth", '"pointermove" listener', 4),
        hotError("getComputedStyle", '"mousemove" listener', 4),
        hotError("elementFromPoint", '"touchmove" listener', 4),
      ],
    },
    {
      name: "one level deep: function declaration named in requestAnimationFrame",
      code: "function tick() { const h = el.offsetHeight; }\nrequestAnimationFrame(tick);",
      errors: [hotError("offsetHeight", "requestAnimationFrame")],
    },
    {
      name: "one level deep: const arrow named as a pointermove listener",
      code: 'const onMove = (e) => { el.getBoundingClientRect(); };\nel.addEventListener("pointermove", onMove);',
      errors: [hotError("getBoundingClientRect", '"pointermove" listener')],
    },
    {
      name: "one level deep: function declared after use, inside an effect",
      code: [
        "function effect() {",
        "  window.addEventListener('scroll', onScroll, { passive: true });",
        "  function onScroll() { y = el.offsetTop; }",
        "}",
      ].join("\n"),
      errors: [hotError("offsetTop", '"scroll" listener')],
    },
    {
      name: "lexically nested function inside a hot callback",
      code: "requestAnimationFrame(() => { items.forEach((it) => it.clientWidth); });",
      errors: [hotError("clientWidth", "requestAnimationFrame")],
    },
    {
      name: "past the ceiling",
      filename: FIXTURE_FILE,
      options: withBaseline,
      code: 'window.addEventListener("scroll", () => {\n  a.offsetWidth;\n  b.offsetHeight;\n});',
      errors: [{ ...hotError("offsetHeight", '"scroll" listener', 2, 1), line: 3 }],
    },
    {
      name: "collect mode",
      options: [{ collect: true }],
      code: "requestAnimationFrame(() => el.offsetWidth);",
      errors: [{ messageId: "collect", data: { category: "hotLayoutRead" } }],
    },
  ],
});

test.describe("project ESLint config (eslint.config.mjs)", () => {
  test.setTimeout(120_000);

  // The project config is loaded by ESLint in a plain Node child process: inside
  // the Playwright worker its module loader would hand ESLint a CommonJS copy
  // of perf-plugin.mjs.
  const LINT_BATCH_SCRIPT = [
    'import { ESLint } from "eslint";',
    'import fs from "node:fs";',
    'import path from "node:path";',
    "const [root, inputFile] = process.argv.slice(1);",
    'const cases = JSON.parse(fs.readFileSync(inputFile, "utf8"));',
    "const eslint = new ESLint({ cwd: root });",
    "const out = {};",
    "for (const c of cases) {",
    "  const [result] = await eslint.lintText(c.text, { filePath: path.join(root, c.relPath) });",
    "  out[c.id] = result.messages;",
    "}",
    "process.stdout.write(JSON.stringify(out));",
  ].join("\n");

  type LintMsg = { ruleId: string | null; message: string; fatal?: boolean };
  let batchResults: Record<string, LintMsg[]> | null = null;

  function getBatchResults(): Record<string, LintMsg[]> {
    if (batchResults) return batchResults;
    const studioRel = "app/components/studio/StudioSite.tsx";
    const studioSource = fs.readFileSync(path.join(REPO_ROOT, studioRel), "utf8");
    const cases = [
      { id: "studio-clean", relPath: studioRel, text: studioSource },
      { id: "studio-extra-raf", relPath: studioRel, text: `${studioSource}\nrequestAnimationFrame(() => {});\n` },
      {
        id: "core-loop-only",
        relPath: "app/components/studio/core/__fixture__.ts",
        text: 'requestAnimationFrame(() => {});\nwindow.addEventListener("scroll", () => {});\n',
      },
      {
        id: "core-hot-read",
        relPath: "app/components/studio/core/__fixture__.ts",
        text: 'declare const el: HTMLElement;\nwindow.addEventListener("scroll", () => { el.getBoundingClientRect(); });\n',
      },
      {
        id: "archive-ignored",
        relPath: "app/components/studio/archive/__fixture__.tsx",
        text: "requestAnimationFrame(() => document.body.offsetWidth);\n",
      },
    ];
    const inputFile = path.join(os.tmpdir(), `perf-plugin-lint-batch-${process.pid}-${Date.now()}.json`);
    fs.writeFileSync(inputFile, JSON.stringify(cases));
    try {
      const run = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", LINT_BATCH_SCRIPT, REPO_ROOT, inputFile],
        { cwd: REPO_ROOT, encoding: "utf8" }
      );
      if (run.status !== 0) throw new Error(`eslint child failed (${run.status}): ${run.stderr}`);
      batchResults = JSON.parse(run.stdout) as Record<string, LintMsg[]>;
      return batchResults;
    } finally {
      fs.rmSync(inputFile, { force: true });
    }
  }

  function perfMessagesFor(id: string) {
    const messages = getBatchResults()[id] ?? [];
    expect(messages.filter((m) => m.fatal)).toEqual([]);
    return messages.filter((m) => m.ruleId?.startsWith("perf/"));
  }

  test("StudioSite.tsx is at its ceilings and one more requestAnimationFrame fails", () => {
    expect(perfMessagesFor("studio-clean")).toEqual([]);
    const extra = perfMessagesFor("studio-extra-raf");
    expect(extra.map((m) => m.ruleId)).toEqual(["perf/ratchet"]);
    expect(extra[0].message).toContain("raf count");
    expect(extra[0].message).toContain("PERFORMANCE_MASTER_PLAN.md R4/G7");
  });

  test("core/ gets only the hot-path rule, at ceiling 0", () => {
    expect(perfMessagesFor("core-loop-only")).toEqual([]);
    const hotRead = perfMessagesFor("core-hot-read");
    expect(hotRead.map((m) => m.ruleId)).toEqual(["perf/no-layout-read-in-hot-path"]);
  });

  test("archive/ is not checked", () => {
    expect(perfMessagesFor("archive-ignored")).toEqual([]);
  });
});
