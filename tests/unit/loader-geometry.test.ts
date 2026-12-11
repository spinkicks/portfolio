import { expect, test } from "@playwright/test";
import {
  heroScaleAt,
  loaderGeometry,
  openingAt,
} from "../../app/components/studio/loader/geometry";

// Loader geometry (DESIGN "Layout" and "The final picture and the expansion").

const VIEWPORTS: [number, number][] = [
  [1920, 1080],
  [1440, 844],
  [1366, 768],
  [2560, 1080],
  [412, 915],
  [390, 844],
  [768, 1024],
  [320, 568],
];

test("the window is 16:9, centered and sized per DESIGN", () => {
  for (const [vw, vh] of VIEWPORTS) {
    const g = loaderGeometry(vw, vh);
    expect(g.w0 / g.h0).toBeCloseTo(16 / 9, 9);
    expect(g.x0 + g.w0 / 2).toBeCloseTo(vw / 2, 9);
    expect(g.y0 + g.h0 / 2).toBeCloseTo(vh / 2, 9);
    const expected = vw <= 767 ? Math.min(0.64 * vw, 320) : Math.min(420, Math.max(240, 0.22 * vw));
    expect(g.w0).toBeCloseTo(expected, 9);
  }
  expect(loaderGeometry(1440, 844).w0).toBeCloseTo(316.8, 6);
  expect(loaderGeometry(2560, 1080).w0).toBe(420);
  expect(loaderGeometry(1000, 700).w0).toBe(240);
});

test("the scaled Hero covers the opening at every point of the expansion", () => {
  for (const [vw, vh] of VIEWPORTS) {
    const g = loaderGeometry(vw, vh);
    expect(g.s0 * vw).toBeGreaterThanOrEqual(g.w0 - 1e-9);
    expect(g.s0 * vh).toBeGreaterThanOrEqual(g.h0 - 1e-9);
    for (let i = 0; i <= 100; i++) {
      const e = i / 100;
      const s = heroScaleAt(g, e);
      const o = openingAt(g, e);
      expect(s * vw).toBeGreaterThanOrEqual(o.w - 1e-9);
      expect(s * vh).toBeGreaterThanOrEqual(o.h - 1e-9);
      // the opening stays centered
      expect(o.x + o.w / 2).toBeCloseTo(vw / 2, 6);
      expect(o.y + o.h / 2).toBeCloseTo(vh / 2, 6);
    }
    expect(openingAt(g, 1)).toEqual({ x: 0, y: 0, w: vw, h: vh });
    expect(heroScaleAt(g, 1)).toBe(1);
  }
});

test("loader.css states the same window size", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const css = fs.readFileSync(
    path.resolve(__dirname, "../../app/components/studio/loader/loader.css"),
    "utf8"
  );
  expect(css).toContain("--ldr-w: clamp(240px, 22vw, 420px)");
  expect(css).toContain("--ldr-w: min(64vw, 320px)");
  expect(css).toContain("@media (max-width: 767px)");
});
