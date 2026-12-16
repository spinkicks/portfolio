import { expect, test } from "@playwright/test";
import {
  evaluateNovapharmWaveY,
  NOVAPHARM_WAVE_SAMPLES,
} from "../../app/components/studio/NovapharmWaveOverlay";
import { createWaveClipBuilder } from "../../app/components/studio/waveClipPath";

// The wave clip string is built into one reused buffer (one allocation per frame).
// It must read the same as the template-string version it replaced.

function legacyClipPath(y: ArrayLike<number>): string {
  const parts: string[] = new Array(NOVAPHARM_WAVE_SAMPLES + 3);
  for (let i = 0; i <= NOVAPHARM_WAVE_SAMPLES; i++) {
    const u = i / NOVAPHARM_WAVE_SAMPLES;
    const pct = Math.max(-2, Math.min(102, y[i] * 100));
    parts[i] = `${(u * 100).toFixed(2)}% ${pct.toFixed(2)}%`;
  }
  parts[NOVAPHARM_WAVE_SAMPLES + 1] = "100% 102%";
  parts[NOVAPHARM_WAVE_SAMPLES + 2] = "0% 102%";
  return `polygon(${parts.join(",")})`;
}

/** Same polygon, compared number by number ("-0.00" equals "0.00"). */
function sameWithinTie(a: string, b: string): boolean {
  const na = a.match(/-?\d+(\.\d+)?/g) ?? [];
  const nb = b.match(/-?\d+(\.\d+)?/g) ?? [];
  if (na.length !== nb.length) return false;
  return na.every((v, i) => Number(v) === Number(nb[i]));
}

test("clip string matches the template-string version over the whole sweep", () => {
  const builder = createWaveClipBuilder(NOVAPHARM_WAVE_SAMPLES);
  const y = new Float64Array(NOVAPHARM_WAVE_SAMPLES + 1);
  let total = 0;
  let textDiffs = 0;
  let valueDiffs = 0;
  // Dense sweep over progress and time (~3,000 full polygons) plus boundary ties.
  for (let i = 0; i <= 100; i++) {
    const p = i / 100;
    for (let t = 0; t < 50; t += 1.73) {
      for (let k = 0; k <= NOVAPHARM_WAVE_SAMPLES; k++) {
        y[k] = evaluateNovapharmWaveY(k / NOVAPHARM_WAVE_SAMPLES, t, p);
      }
      const next = builder.build(y);
      // toFixed writes "-0.00" for a value that rounds to zero from below; same position.
      const prev = legacyClipPath(y).replace(/-0\.00%/g, "0.00%");
      total++;
      if (next !== prev) {
        textDiffs++;
        if (!sameWithinTie(next, prev)) valueDiffs++;
      }
    }
  }
  // Explicit rounding/boundary vectors: negative zero, clamps, half-cent ties, exact integers.
  const edgeValues = [-0.05, -0.02, -0.00001, -0.00004, 0, 0.00004, 0.00006, 0.12345, 0.5, 0.99999, 1.0, 1.02, 1.5];
  for (const base of edgeValues) {
    for (let k = 0; k <= NOVAPHARM_WAVE_SAMPLES; k++) {
      y[k] = base + (k % 5) * 0.000025;
    }
    const next = builder.build(y);
    const prev = legacyClipPath(y).replace(/-0\.00%/g, "0.00%");
    total++;
    if (next !== prev) {
      textDiffs++;
      if (!sameWithinTie(next, prev)) valueDiffs++;
    }
  }
  console.log(`clip strings compared: ${total}, text differs: ${textDiffs}, value differs: ${valueDiffs}`);
  expect(valueDiffs).toBe(0);
  expect(textDiffs).toBe(0);
});

test("clip string clamps to -2% .. 102% and keeps the fixed corners", () => {
  const builder = createWaveClipBuilder(NOVAPHARM_WAVE_SAMPLES);
  const y = new Float64Array(NOVAPHARM_WAVE_SAMPLES + 1).fill(5);
  y[1] = -3;
  const s = builder.build(y);
  expect(s.startsWith("polygon(0.00% 102.00%,2.08% -2.00%,")).toBe(true);
  expect(s.endsWith(",100% 102%,0% 102%)")).toBe(true);
});
