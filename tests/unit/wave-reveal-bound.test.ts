import { expect, test } from "@playwright/test";
import {
  evaluateNovapharmWaveY,
  novapharmWaveRevealTopNorm,
  NOVAPHARM_WAVE_SAMPLES,
} from "../../app/components/studio/NovapharmWaveOverlay";

// The koi pond and the terrarium draw only the rows the wave clip can show. That is
// safe only if no clip row is ever above `novapharmWaveRevealTopNorm(progress)`.

test("the reveal bound is never below any crest row of the wave", () => {
  let violations = 0;
  let tightest = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000;
    const bound = novapharmWaveRevealTopNorm(p);
    for (let t = 0; t < 40; t += 0.37) {
      for (let j = 0; j <= 480; j++) {
        const gap = evaluateNovapharmWaveY(j / 480, t, p) - bound;
        if (gap < -1e-12) violations++;
        if (gap < tightest) tightest = gap;
      }
    }
  }
  expect(violations).toBe(0);
  // The bound is tight (not a loose constant): some sample lies within 0.5% of it.
  expect(tightest).toBeLessThan(0.005);
});

test("the clip polygon joins sampled crest points, so it never rises above the bound", () => {
  let violations = 0;
  for (let i = 0; i <= 200; i++) {
    const p = i / 200;
    const bound = novapharmWaveRevealTopNorm(p);
    for (let t = 0; t < 20; t += 1.3) {
      for (let k = 0; k <= NOVAPHARM_WAVE_SAMPLES; k++) {
        const y = evaluateNovapharmWaveY(k / NOVAPHARM_WAVE_SAMPLES, t, p);
        if (y < bound - 1e-12) violations++;
      }
    }
  }
  expect(violations).toBe(0);
});

test("the bound clamps its input and matches the sweep ends", () => {
  expect(novapharmWaveRevealTopNorm(-1)).toBeCloseTo(1.08, 12);
  expect(novapharmWaveRevealTopNorm(0)).toBeCloseTo(1.08, 12);
  expect(novapharmWaveRevealTopNorm(1)).toBeCloseTo(1.08 - 1.17, 9);
  expect(novapharmWaveRevealTopNorm(2)).toBeCloseTo(1.08 - 1.17, 9);
});
