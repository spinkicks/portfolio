import { expect, test } from "@playwright/test";
import { detectGpuTierFromContext, type GpuTier } from "../../app/components/studio/gpuTier";

// Tier classification table (P0-09). Pins TODAY's behavior of
// `detectGpuTierFromContext` in app/components/studio/gpuTier.ts, so a change to
// the regexes is visible. P1-20 keeps every row's tier (DECISIONS O8: widening
// `low` would be a new quality reduction) and adds renderer classes; it updates
// this file. Importing gpuTier.ts here also proves its module scope stays
// Node-safe (no `window` / `document` at load).

const UNMASKED_RENDERER_WEBGL = 0x9246;
const RENDERER = 0x1f01;

type FakeGl = WebGLRenderingContext;

/** Context whose debug extension reports `renderer`. */
function contextFor(renderer: string): FakeGl {
  return {
    getExtension: (name: string) =>
      name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL } : null,
    getParameter: (p: number) => (p === UNMASKED_RENDERER_WEBGL ? renderer : ""),
    RENDERER,
  } as unknown as FakeGl;
}

/** [renderer string, tier today, source] — the brief's table, in its order. */
const TABLE: [string, GpuTier, string][] = [
  [
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver-5.0.0)",
    "software",
    "audit 07b",
  ],
  [
    "ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "software",
    "audit 07b",
  ],
  ["llvmpipe, or similar", "software", "audit 07b (Firefox bucket)"],
  ["", "software", "gpuTier.ts: empty renderer"],
  ["ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", "low", "audit 07"],
  ["Intel(R) Iris(R) Xe Graphics", "high", "audit 07; stays high (O8)"],
  ["AMD Radeon(TM) Graphics", "high", "audit 07; stays high (O8)"],
  ["AMD Radeon(TM) Vega 8 Graphics", "low", "audit 07"],
  ["NVIDIA GeForce MX150", "low", "audit 07"],
  ["NVIDIA GeForce GTX 1050", "high", "audit 07"],
  ["Adreno (TM) 610", "high", "audit 07; stays high (O8)"],
  ["Adreno (TM) 430", "high", "audit 07; the adreno\\s*[34] branch cannot match \"(TM)\"; stays high (O8)"],
  ["Mali-G52", "high", "audit 07; stays high (O8)"],
  ["Mali-450 MP", "low", "audit 07"],
  ["PowerVR Rogue GE8320", "low", "audit 07"],
  ["Apple GPU", "high", "audit 07, 07b (masked)"],
  ["Apple M2", "high", "audit 07"],
  ["Mozilla", "high", "audit 07b (masked)"],
  [
    // Captured with `?perf=headless` (`__perf.snapshot().renderer`) on the reference
    // laptop's production build, headless and headed Chrome alike (P0-09 proof).
    "ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "high",
    "reference machine, captured",
  ],
];

for (const [renderer, tier, source] of TABLE) {
  test(`${JSON.stringify(renderer)} -> ${tier} (${source})`, () => {
    expect(detectGpuTierFromContext(contextFor(renderer))).toBe(tier);
  });
}

test("without the debug extension the RENDERER parameter is used", () => {
  const gl = {
    getExtension: () => null,
    getParameter: (p: number) => (p === RENDERER ? "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)" : ""),
    RENDERER,
  } as unknown as FakeGl;
  expect(detectGpuTierFromContext(gl)).toBe("low");
});

test("an empty unmasked renderer falls back to RENDERER", () => {
  const gl = {
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL }),
    getParameter: (p: number) => (p === RENDERER ? "Google SwiftShader" : ""),
    RENDERER,
  } as unknown as FakeGl;
  expect(detectGpuTierFromContext(gl)).toBe("software");
});

test("a context whose getParameter throws is high", () => {
  const gl = {
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL }),
    getParameter: () => {
      throw new Error("lost");
    },
    RENDERER,
  } as unknown as FakeGl;
  expect(detectGpuTierFromContext(gl)).toBe("high");
});

test("a null context is software", () => {
  expect(detectGpuTierFromContext(null)).toBe("software");
});
