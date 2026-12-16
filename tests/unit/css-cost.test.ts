import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  CSS_COST_BASELINE,
  CSS_COST_CATEGORIES,
  collectCssCost,
  countCssCost,
} from "../../eslint-rules/collect-baseline.mjs";

// CSS cost guard (P0-09). Counts per file, as text, the compositing-heavy
// patterns in CSS_COST_PATTERNS (eslint-rules/collect-baseline.mjs) over
// app/components/studio/**/*.{ts,tsx} (excluding archive/) and app/globals.css,
// and compares with tests/unit/css-cost-baseline.json. Any increase fails.
// A decrease passes with a reminder to lower the baseline.
//
// Regenerate (never hand-edit or hand-merge): node eslint-rules/collect-baseline.mjs

const REPO_ROOT = path.resolve(__dirname, "../..");

type Counts = Record<string, number>;

function readBaseline(): Record<string, Counts> {
  const parsed = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, CSS_COST_BASELINE), "utf8")) as {
    files: Record<string, Counts>;
  };
  return parsed.files;
}

/** Increases and decreases of `current` against `baseline`. */
function compare(current: Record<string, Counts>, baseline: Record<string, Counts>) {
  const increases: string[] = [];
  const decreases: string[] = [];
  const files = new Set([...Object.keys(current), ...Object.keys(baseline)]);
  for (const file of [...files].sort()) {
    for (const category of CSS_COST_CATEGORIES) {
      const now = current[file]?.[category] ?? 0;
      const ceiling = baseline[file]?.[category] ?? 0;
      if (now > ceiling) increases.push(`${file}: ${category} ${now} > baseline ${ceiling}`);
      if (now < ceiling) decreases.push(`${file}: ${category} ${now} < baseline ${ceiling}`);
    }
  }
  return { increases, decreases };
}

test("each pattern counts what it names", () => {
  expect(countCssCost('style={{ willChange: "transform" }} .a { will-change: opacity }')).toMatchObject({
    willChange: 2,
  });
  expect(countCssCost("maskImage WebkitMaskImage mask-image [mask-image:linear-gradient()]")).toMatchObject({
    mask: 4,
  });
  expect(countCssCost("backdropFilter backdrop-filter backdrop-blur-md")).toMatchObject({ backdrop: 3 });
  expect(countCssCost("filter: blur(4px); ctx.filter = `blur(${r}px)`")).toMatchObject({ filterBlur: 2 });
  expect(countCssCost("animation: drift 9s linear infinite; infinitely")).toMatchObject({
    infiniteAnimation: 1,
  });
});

test("no file exceeds its CSS cost baseline", () => {
  const { increases, decreases } = compare(collectCssCost(REPO_ROOT) as Record<string, Counts>, readBaseline());
  if (decreases.length > 0) {
    const note = `CSS cost went down; lower the baseline in the same commit (node eslint-rules/collect-baseline.mjs):\n  ${decreases.join("\n  ")}`;
    console.log(note);
    test.info().annotations.push({ type: "lower-baseline", description: note });
  }
  expect(
    increases,
    "CSS cost rose above tests/unit/css-cost-baseline.json. Remove the new will-change / mask / backdrop / blur / infinite animation, " +
      "or, only where a brief explicitly allows it, regenerate with node eslint-rules/collect-baseline.mjs and list the raised entry in the proof"
  ).toEqual([]);
});

test("the comparison flags a rise and tolerates a fall", () => {
  const baseline = { "a.tsx": { willChange: 1, mask: 0, backdrop: 0, filterBlur: 0, infiniteAnimation: 0 } };
  const up = compare({ "a.tsx": { ...baseline["a.tsx"], willChange: 2 }, "b.tsx": { ...baseline["a.tsx"], willChange: 0, mask: 1 } }, baseline);
  expect(up.increases).toEqual(["a.tsx: willChange 2 > baseline 1", "b.tsx: mask 1 > baseline 0"]);
  const down = compare({}, baseline);
  expect(down).toEqual({ increases: [], decreases: ["a.tsx: willChange 0 < baseline 1"] });
});
