# Measurement protocol

How every number in the performance plan is produced. Task P0-06 builds the harness that implements this document and corrects anything here that turns out not to work, recording the correction at the bottom.

The owner is not in the loop. Everything here runs unattended on the reference laptop.

## Reference machine

ASUS Zenbook S 14, Intel Core Ultra 7 258V (8 cores: 4 performance, 4 efficiency), Intel Arc 140V integrated graphics, 2880×1800 panel at 120 Hz, Windows 11, Chrome and Edge installed. No discrete GPU, no 240 Hz display, no Opera GX, no Firefox.

Every run records: commit, browser version, GPU renderer string, power source, power plan values, display refresh rate, window size and device pixel ratio.

## Build under test

A production build, never the dev server.

```powershell
npm run build; if ($LASTEXITCODE -eq 0) { npm run start -- --hostname 127.0.0.1 --port 8433 }
```

Delete `.next` after the benchmark server stops and before any `npm run dev`. The harness stops only the server process it started, by process ID.

## Profiles

| Profile | Launch | Proves |
| --- | --- | --- |
| `native` | Headed Chrome, real GPU, 1920×1080 CSS at the machine's DPR, vsync on | Presented cadence at 120 Hz |
| `uncapped` | `native` plus `--disable-frame-rate-limit --disable-gpu-vsync` | Frame cost against 4.16 ms, 6.94 ms and 8.33 ms |
| `weak-cpu` | `uncapped` with the browser's processes pinned to two efficiency cores and the power plan's processor maximum lowered | A slow CPU, including workers and the GPU process |
| `weak-gpu` | `uncapped` with a calibrated background GPU load | An estimate of weaker integrated graphics |
| `software` | `--disable-gpu`; also `--use-angle=swiftshader --enable-unsafe-swiftshader` | Acceleration-off mode |
| `phone-emu` | 412×915, touch, DPR 2.625, CPU slowed 4× through DevTools | Phone layout and touch paths only |
| `android` | Real phone over USB through `adb` and CDP (P6-02) | Phone GPU speed and memory |

Headless Chrome is not used for timing. It is allowed for structural and visual tests.

### `weak-cpu` rules

- Read the current values first: `powercfg /query SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX`.
- Lower them with `powercfg /setacvalueindex` and `/setdcvalueindex`, then `powercfg /setactive SCHEME_CURRENT`. This works without administrator rights on this machine (verified 2026-12-11).
- Restore in a `finally` block, re-read, and fail the run if the restored values differ from the originals. Originals on 2026-12-11: 100% on mains and on battery, plan "Balanced".
- Pin by setting processor affinity on every process of the launched browser, found by its user-data directory. Never touch another browser instance.

### `weak-gpu` rules

- A second headed window runs a fixed fill-rate workload, calibrated so the test page's trivial-fill baseline takes a chosen multiple of its unloaded time (2× and 4×).
- This is an estimate. Reports label it as such and never present it as a measurement of a specific chip.

### What is not available

| Wanted | Substitute | Reported as |
| --- | --- | --- |
| A 240 Hz display | Frame cost under 4.16 ms in `uncapped` | "Fits a 240 Hz frame", not "displayed at 240 Hz" |
| A weaker GPU | `weak-gpu` | Estimate |
| Opera GX with its CPU limiter | `software` combined with `weak-cpu` (Opera is Chromium, same software path) | Proxy |
| Firefox, Safari, iPhones | None | Not measured. The diagnostics overlay is the route to real numbers. |

## Scroll anchors and script

Anchors are defined once, in the harness, from zone geometry (from `stage.ts` after P2-01):

| Anchor | Where |
| --- | --- |
| `hero-rest` | Top of page, cursor resting |
| `hero-interact` | Top of page, cursor moving across the particles |
| `wave-sweep` | The first 0.4 viewport heights of scroll, the heaviest stretch |
| `monolith` | Koi pond and terrarium fully revealed |
| `projects` | Projects sheet flat |
| `gallery-works` | Archive list |
| `gallery-experience` | Experience deck, with one card cycle |
| `gallery-awards` | Awards arena, with one stone throw |
| `editorial` | Editorial section |
| `footer` | Footer fully revealed |

Each run: load, wait for the ready signal, settle 2 s, then for each anchor scroll there with real wheel input (`page.mouse.wheel`), dwell 4 s, and record. Then one continuous scroll top to bottom and back.

## What is recorded

| Source | Used for |
| --- | --- |
| Frame registry (P0-03): per loop, on the main thread and in every worker: ticks, draws, and a frame-time histogram | Per-layer cost and cadence. The primary source. |
| `chrome://tracing` categories `gpu`, `viz`, `cc`, `benchmark` through Playwright tracing | Presented frames, dropped frames, GPU process time |
| Long Animation Frames API | Main-thread stalls over 50 ms |
| `performance.memory` and the GPU memory trace | Memory growth |
| Context, canvas and loop counts from the registry | Structural tests |

Main-thread animation-frame deltas alone are never accepted as proof. Most rendering here happens in workers and on the GPU.

## Frame cost

"Total frame cost" in the `uncapped` profiles is the interval between presented frames from the trace, cross-checked against the sum of main-thread work, worker work and GPU time for that frame. Report p50, p95 and p99 per anchor.

## Statistics

- Five runs per profile. Report the median of the five for each statistic.
- A change counts as an improvement or a regression only when it moves the median by more than 15% and by more than 1 ms (0.3 ms for values under 5 ms).
- Comparisons are always relative, against `docs/perf/baseline/` captured on the same machine. CI never compares against absolute frame times.
- A run is invalid, and repeated, if the machine was on battery, the window lost focus, or another heavy process was running. The harness checks the first two and records total CPU load for the third.

## Floor proofs

For an effect E on canvas C:

1. **Isolated cost.** Load with `?only=E` (P0-05). Record E's frame cost on each profile.
2. **Trivial-fill baseline.** Load with `?only=E&null=1`: the same canvas, size, context type and cadence, drawing one flat fill. This is the cost the hardware charges for presenting those pixels.
3. **Gap ledger.** List what makes up the difference between 1 and 2. For each item, state the experiment that tried to remove it and its measured result.
4. **Challenger.** A separate agent gets the ledger and the code, with the instruction to beat it. Any real gain lands and the proof restarts from step 1.

The proof is written to `docs/perf/floors/<effect>.md`.

## Visual identity

- **Frozen stills.** `?freeze=<ms>&seed=1` fixes every clock and random source (P0-05). Screenshots at each anchor on `native` and `phone-emu`, compared with `pixelmatch`. Tolerance: at most 0.1% of pixels differing by more than 2 of 255 per channel, and zero differing by more than 8. P0-07 tightens this if the baseline proves more stable.
- **Motion references.** For each animated layer, a 3 s capture at fixed scroll positions, as numbered frames, stored under `docs/perf/baseline/motion/`.
- **Class B review.** Before and after captures are placed side by side in random left/right order under neutral names. The reviewing agent sees only the pair and must say which is the original and name a visible difference. A correct, specific answer means the change is distinguishable and is held.

## Corrections

None yet.
