import { expect, test } from "@playwright/test";

// The shared scroll offset: `scrollOffsetAt(frameTime)` lets the registered damper step run first,
// once per call with the frame's timestamp, and never for the plain read.

interface FakeWindow {
  scrollY: number;
  addEventListener: (type: string, fn: unknown, opts?: unknown) => void;
}

test("a frame loop's read runs the registered step with its timestamp before returning the offset", async () => {
  const fake: FakeWindow = { scrollY: 100, addEventListener: () => {} };
  (globalThis as unknown as { window: FakeWindow }).window = fake;
  const mod = await import("../../app/components/studio/core/scrollOffset");
  const calls: number[] = [];
  mod.setFrameStepper((t) => {
    calls.push(t);
    mod.publishScrollOffset(250); // what the damper does after its write
  });

  expect(mod.scrollOffset()).toBe(100); // plain read: no step
  expect(calls).toEqual([]);
  expect(mod.scrollOffsetAt()).toBe(100); // no timestamp: plain read
  expect(calls).toEqual([]);
  expect(mod.scrollOffsetAt(16.7)).toBe(250); // frame read: the step ran first
  expect(calls).toEqual([16.7]);

  mod.setFrameStepper(null);
  mod.publishScrollOffset(300);
  expect(mod.scrollOffsetAt(33.3)).toBe(300);
  expect(calls).toEqual([16.7]);
  delete (globalThis as unknown as { window?: FakeWindow }).window;
});
