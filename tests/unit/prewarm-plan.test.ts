import { expect, test } from "@playwright/test";
import {
  DEFAULT_DWELL,
  Dwell,
  FAST_REPEAT_DWELL,
  FixedDwell,
  FramePacer,
  planStops,
} from "../../app/components/studio/loader/prewarmPlan";
import { parseLoaderParams } from "../../app/components/studio/loader/params";

// The pure parts of the loader's prewarm tour: the stops, the frame pacer, the dwell, and the switch.

test.describe("prewarm plan: stops", () => {
  test("every step from the top, the last stop is the maximum scroll", () => {
    const stops = planStops(5000, 800, 0.5);
    expect(stops[0]).toBe(400);
    expect(stops[stops.length - 1]).toBe(5000);
    for (let i = 1; i < stops.length; i++) expect(stops[i]).toBeGreaterThan(stops[i - 1]);
    // 400, 800, ... 4800, then 5000 (200 below the last step is more than a tenth of 800: kept)
    expect(stops.slice(0, 12)).toEqual([400, 800, 1200, 1600, 2000, 2400, 2800, 3200, 3600, 4000, 4400, 4800]);
    expect(stops[12]).toBe(5000);
  });

  test("a last step closer than a tenth of a viewport to the end is merged into it", () => {
    expect(planStops(4040, 800, 0.5)).toEqual([400, 800, 1200, 1600, 2000, 2400, 2800, 3200, 3600, 4040]);
  });

  test("a page that does not scroll has no stops", () => {
    expect(planStops(0, 800, 0.5)).toEqual([]);
    expect(planStops(-5, 800, 0.5)).toEqual([]);
    expect(planStops(300, 0, 0.5)).toEqual([]);
  });

  test("a page shorter than one step has one stop, at the end", () => {
    expect(planStops(250, 800, 0.5)).toEqual([250]);
  });

  test("a tiny step is raised to at least 200 px, so a mistaken switch cannot make thousands of stops", () => {
    const stops = planStops(10_000, 800, 0.0001);
    expect(stops.length).toBeLessThanOrEqual(50);
    expect(stops[0]).toBeGreaterThanOrEqual(200);
  });
});

test.describe("prewarm plan: frame pacer", () => {
  function feed(pacer: FramePacer, intervals: number[], start = 0): number {
    let t = start;
    pacer.push(t);
    for (const d of intervals) pacer.push((t += d));
    return t;
  }

  test("judges against the fastest steady cadence it has seen, whatever the display", () => {
    for (const hz of [60, 120, 240]) {
      const interval = 1000 / hz;
      const pacer = new FramePacer();
      feed(pacer, Array(8).fill(interval));
      expect(pacer.referenceMs).toBeCloseTo(interval, 5);
      expect(pacer.isOnTime(interval)).toBe(true);
      expect(pacer.isOnTime(interval * 1.4)).toBe(true);
      expect(pacer.isOnTime(interval * 2 + 2)).toBe(false);
    }
  });

  test("uses 16.7 ms until five intervals are known, and never judges the first frame", () => {
    const pacer = new FramePacer();
    expect(pacer.push(100)).toBe(-1);
    expect(pacer.isOnTime(-1)).toBe(false);
    expect(pacer.referenceMs).toBeCloseTo(16.7, 5);
    expect(pacer.isOnTime(16.7)).toBe(true);
    expect(pacer.isOnTime(30)).toBe(false);
  });

  test("a stall does not raise the reference: slow frames stay late", () => {
    const pacer = new FramePacer();
    feed(pacer, Array(6).fill(8.3));
    feed(pacer, [120, 90, 100, 110, 95, 105], 1000);
    expect(pacer.referenceMs).toBeCloseTo(8.3, 5);
    expect(pacer.isOnTime(100)).toBe(false);
  });
});

test.describe("prewarm plan: dwell", () => {
  test("stays the floor (frames and ms) and until enough frames in a row are on time", () => {
    const d = new Dwell(DEFAULT_DWELL);
    d.begin(0);
    let t = 0;
    const left: number[] = [];
    for (let i = 1; i <= 12; i++) {
      t += 16.7;
      if (d.frame(t, true)) left.push(i);
    }
    // frame 1 only shows the new position; frames 2..3 are the two quiet ones
    expect(left[0]).toBe(3);
    expect(d.hadStall).toBe(false);
  });

  test("a late frame marks hadStall and requires quietAfterStallFrames in a row", () => {
    const d = new Dwell(DEFAULT_DWELL);
    d.begin(0);
    let t = 0;
    const verdicts = [true, true, false, true, true, true, true];
    let leftAt = -1;
    verdicts.forEach((onTime, i) => {
      t += 16.7;
      if (leftAt < 0 && d.frame(t, onTime)) leftAt = i + 1;
    });
    // frame 2 quiet (1), frame 3 late (stall -> needs 3 quiet), frames 4..6 quiet (3): leaves at frame 6
    expect(leftAt).toBe(6);
    expect(d.hadStall).toBe(true);
  });

  test("FAST_REPEAT_DWELL leaves in 2 frames when quiet and escalates on a stall", () => {
    const quiet = new Dwell(FAST_REPEAT_DWELL);
    quiet.begin(0);
    expect(quiet.frame(8.3, true)).toBe(false);
    expect(quiet.frame(16.6, true)).toBe(true);
    expect(quiet.hadStall).toBe(false);

    const stalled = new Dwell(FAST_REPEAT_DWELL);
    stalled.begin(0);
    expect(stalled.frame(8.3, true)).toBe(false);
    expect(stalled.frame(60, false)).toBe(false);
    expect(stalled.hadStall).toBe(true);
    expect(stalled.frame(68.3, true)).toBe(false);
    expect(stalled.frame(76.6, true)).toBe(false);
    expect(stalled.frame(85.0, true)).toBe(true);
  });

  test("the ceiling ends a stay even when every frame is late", () => {
    const d = new Dwell({ ...DEFAULT_DWELL, ceilingMs: 500 });
    d.begin(1000);
    let t = 1000;
    let left = false;
    let n = 0;
    while (!left && n < 100) {
      t += 100;
      left = d.frame(t, false);
      n++;
    }
    expect(left).toBe(true);
    expect(t - 1000).toBe(500);
  });

  test("the floor in milliseconds holds at a high refresh rate", () => {
    const d = new Dwell({ floorFrames: 4, floorMs: 40, quietFrames: 4, ceilingMs: 700 });
    d.begin(0);
    let t = 0;
    let leftAt = 0;
    for (let i = 1; i <= 40 && !leftAt; i++) {
      t += 1000 / 240;
      if (d.frame(t, true)) leftAt = i;
    }
    expect(t).toBeGreaterThanOrEqual(40);
    expect(leftAt).toBeGreaterThan(4);
  });

  test("begin resets the count for the next stop", () => {
    const d = new Dwell(DEFAULT_DWELL);
    d.begin(0);
    for (let i = 1; i <= 6; i++) d.frame(i * 16.7, true);
    d.begin(200);
    expect(d.frame(216.7, true)).toBe(false);
  });

  test("a fixed dwell leaves after exactly its count", () => {
    const d = new FixedDwell(4);
    d.begin();
    expect([d.frame(), d.frame(), d.frame(), d.frame()]).toEqual([false, false, false, true]);
    d.begin();
    expect(d.frame()).toBe(false);
  });
});

test.describe("prewarm switch", () => {
  test("auto without a parameter, and with an unknown value", () => {
    expect(parseLoaderParams("").prewarm).toBe("auto");
    expect(parseLoaderParams("?loader=full").prewarm).toBe("auto");
    expect(parseLoaderParams("?prewarm=banana").prewarm).toBe("auto");
  });

  test("off and on", () => {
    expect(parseLoaderParams("?prewarm=off").prewarm).toBe("off");
    expect(parseLoaderParams("?x=1&prewarm=on").prewarm).toBe("on");
  });

  test("holding the item is a loaderHold entry", () => {
    expect(parseLoaderParams("?loaderHold=prewarm").extraItems).toEqual(["prewarm"]);
  });
});
