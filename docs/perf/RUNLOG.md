# Run log

Where the run stands. The orchestrator keeps this current; proofs for each task are in [`proofs/`](proofs/), held items in `held/`.

"Verified" means a second agent re-ran the checks from a clean checkout and tried to break the work.

## 2026-12-11: plan reopened by the owner (decision O14)

All agents were stopped. Nothing half-done is on `perf/studio-v3`. Work now goes worst-first, starting with scroll lag; see O14.

State of each piece of work (Sonnet 5.5 agents, high effort). "Merged" means merged into `perf/studio-v3` and pushed; only the loading screen (with the wave fix it builds on) is on `main` so far (owner's instruction, 2026-12-11); `main` was shipped from `perf/loader-stage2`, so it does not contain the wheel smoothing or the gallery fix.

| Branch | Work | State |
| --- | --- | --- |
| `perf/scroll-diagnosis`, `-2` | Measured causes of scroll lag: [`scroll-diagnosis.md`](scroll-diagnosis.md), scripts in `tests/perf/scroll/`. Section 10: the real display after the fixes. | Merged (`b1c882c`). Real display, settled and warm: about 120 fps in every zone with bursts of 16.7 ms frames; in one sitting hero, featured and gallery ran lower (93 to 113) on both the old and the new build, cause unknown. Stalls that remain are first-time GPU work after the loader: the wind worker's 9 programs 1.4 s after the reveal, the Awards arena's 13 programs and about 21 textures while scrolling into the gallery, and link waits at y 3210 and 6250 to 6680 that belong to no program of ours (probably the browser's own shader variants, not proven). Native scrolling (`?scroll=native`) does not remove the stalls; first motion 14 ms against 24 to 26 ms with smoothing. |
| `perf/fix-scroll-damper` | Wheel smoothing: frame-rate independent steps, no layout reads per event, prompt settle; `?scroll=native` and `?scroll=wheel` switches for the owner to feel alternatives. | Merged (`e8f31a6`). Feel on a real display not checked; no browser test sends wheel events. |
| `perf/fix-gallery-warmup`, `-2` | Awards arena, watercolor pines, paper tile and editorial stills prepared in idle slices before the scroll reaches them (`core/warmup.ts`: `registerWarmup`, `whenAllWarm`). Scroll window 6400 to 8000 under the lock: main-thread tasks over 8 ms 13 to 0, worst frame 150 to 33 ms (fresh profile). | Merged (`d69ee19`, test fixes `17349c5`). Open: a visitor who scrolls at once outruns the scheduler (the arena task ran 25.6 s after load); the loader does not wait on `whenAllWarm()` yet: `perf/loader-stage3`. |
| `perf/fix-wave-zone2` | Koi pond and terrarium draw only rows the wave has uncovered and do not tick while hidden; one wave clip string per frame, written on change. The wave keeps drifting at rest. | Merged with loader stage 2. Open: the polygon clip itself remains (browser re-raster each frame). |
| `perf/loader`, `perf/loader-stage2` | Loading screen: counter, pictures, reveal into the Hero, acceleration-off line (stage 1); koi pond and terrarium start under the loader and report warm, 30 s guard for a pipeline that never reports, counter keeps wall-clock pace below 60 fps (stage 2). First visit on the reference laptop: loader up 5 to 8 s (koi shader compile), reveal ends 1.55 s after the counter reaches 60, no frame gap; repeat visit about 3 s in all. Timing script: `tests/perf/loader/loader-time.mjs`. | Merged, and on `main` as `f619925` (2026-12-11, production). Timed on the live site: first visit counter at 60 after 7.0 to 7.5 s, repeat visit after about 2 s, reveal ends 1.55 s later, no frame gap. Found by the suite and fixed before shipping: the counter banked the time it waited at its target and took the last rise in one frame; the tests' wait for the loader could pass before its markup arrived. Open: four to six frame gaps of 0.1 to 0.5 s in the first 3.5 s of a first visit (page start-up, loader picture on screen); koi shader compile time. |
| `perf/loader-pictures` | Sixteen loader pictures generated with the Codex CLI. The loop set is one list in `app/components/studio/loader/pictures.ts`. The CLI is on the PATH saved in Windows; a session started before the install has a stale PATH. | Merged. |
| `perf/fix-hero-rerender` | Hero pause no longer re-renders the page (82 components to 15); covered Hero layers leave compositing (drawing layers with the Hero covered 68 to 57). | Merged (`db392ce`). |
| `perf/loader-stage3` | The loader also waits for the wind worker (`wind`), the Awards arena with its mineral workers (`awards-arena`) and every warm-up (`warmups`). After the loader: 0 program links and 0 large allocations during a full scroll (before: 14 and 42 in the same sitting). Cost: the counter reaches 60 at about 5 s on a first visit and 3.5 s on a repeat visit, because the five stones are synthesized on every visit; accepted, the loader's length is not a goal (decision O15). Open: frame gaps of 130 to 580 ms while the loader is up, mostly in its first 2 s. | Merged (`2f0df07`); browser suite on `a369b97`: 70 passed, 0 failed, 3 skipped by design. **On `main` with the whole work branch (`4f22001`)**: production checked, 55 links and 78 large allocations all before the loader's end, none during the scroll after it; reveal 1.55 s after 60, no frame gap; the wind effect switches on with the pointer as before. |
| `perf/loader-stage3b` | Stone cache in IndexedDB, and one GPU start-up at a time under the loader (the wave's context, the gallery bake and the editorial stills wait for the pipelines). Measured by the orchestrator against stage 3: frame gaps over 100 ms while the loader is up 7 to 9 on a first visit (stage 3: 10) and 3 on a repeat visit (stage 3: 3), longest 442 to 475 ms (583); the counter reaches 60 at 9.4 to 9.9 s on a first visit (about 5 s) and 5.8 to 6.1 s on a repeat visit (3.3 to 3.8 s), of which about 2.7 s is the `wave-gl` warm-up waiting alone. Its report names what holds the frames that remain: a synchronous link read at hydration (270 ms), the Hero, koi and terrarium links (100 to 480 ms), the arena's environment link read and first full draw (275 and 233 ms): mostly the GPU process, with an idle main thread. | **Not merged.** The cache is dropped (decision O16: about 35 MB per visitor), and the ordering doubles the loader for no measurable gain in gaps. Kept as a local branch (`102fe39`) for `tests/perf/loader/gap-trace.mjs` and its gap table. |
| `perf/gpu-link-waits` | Section 10d of [`scroll-diagnosis.md`](scroll-diagnosis.md): after the loader a fresh profile links the browser's own Skia programs during the first scroll. A hidden scroll tour under the loader (readiness item `prewarm`, every quarter viewport down and back, cover at opacity 0.999 so the compositor draws beneath it) links them before the reveal. Checked by the orchestrator, two fresh and two warm passes down and up: 46.5 waits / 435 ms after the loader without the tour, 0 with it. The tour takes 6.5 to 9.7 s at 120 Hz in five setups (desktop, phone layout, phone layout at a quarter of the CPU, no GPU, both); the owner does not want loader time saved (O15). | Merged (`f1d4daa`) and on `main` (`f56862e`). Suite on the shipped build: 80 passed, 0 failed, 3 skipped by design. Long frames of 100 to 225 ms still appear in some passes at changing positions, also while the page is still; another agent was measuring at the same time, so a quiet-machine pass is owed. |
| `perf/loader-picture-beat` | Owner decision O17: loader pictures change every 500 ms on every visit; the Hero background comes in on the beat as the last picture, holds 500 ms and expands. | Merged (`19a5466`) and on `main` (`d5f1ce2`). Suite: 69 passed, 2 failed (a stale 6 s length bound, replaced; one connection reset, passes alone), 3 skipped by design. Live: slots scheduled 500 to 523 ms; shown mostly 500 to 517 ms with a few uneven pairs (625 then 383) where a frame is late during loading. |
| `perf/image-redecode` | [`image-decodes.md`](image-decodes.md): Chrome drops a decoded image 30 s after its last raster, so after a long visit below the Hero the four plates were decoded inside the commit that shows the Hero again (125 to 367 ms in the orchestrator's passes, every pass). Now an observer 150% of a viewport ahead calls `decode()` on the plates on the way up; the layers still return at 22%. Agent's passes with a 45 s rest: 0 of 12 decodes followed by a late frame, 57 drawing layers at y 1500. Four project images still decode again in the background on the way up. | Merged (`175b89c`, `08907c4`) and on `main` (`f56862e`) with the tour. |
| `perf/software-tier-scroll` | Acceleration off (headless Chrome with `--disable-gpu`): the CPU compositor redraws every canvas layer each frame. On this tier only, canvases that are painted once are shown as bitmaps in their parent's tiles (`softwareCanvasBitmap.ts`: Hero clouds, Projects sky, Gallery ridges and fog), the four Hero plates are one flat layer, and the Gallery strata move with a 2D transform. Agent's medians of three shared-machine runs, fps and frames over 33 ms: Hero 39/10-12 to 57/1, Projects 43/13-19 to 55/5, Gallery 30/11 to 47.5/3, Awards 34/10 to 45.7/6; Koi, Editorial and Footer at 60. Orchestrator's stills with the GPU disabled, live site against the build: five of eight positions identical, the Hero differs by 1 to 4 levels along edges (74 pixels by 9 to 16). | Merged (`perf/software-merge`) and on `main`. Suite on the shipped build: 80 passed, 0 failed. Left, and each would show less, so they wait for the owner: terrarium face shadows (about 5.5 ms per frame), the Gallery masks themselves (about 8 ms), the Hero particle canvas (about 5.7 ms, needs a worker change). |
| `perf/phone-scroll` | Phone layout at a quarter of the CPU: the worst script cost was `window.scrollY` read inside frame loops after style writes. Five loops now read one shared offset (`core/scrollOffset.ts`): its own capture-phase scroll listener, the damper's publish after each write, and `scrollOffsetAt(frameTime)`, which lets the damper do that frame's step before the first reader. Agent's lag probe, share of moving frames in step with the page: clouds about 1% to 100% (notches), featured sheet 53-57% to 99.5-100%, sky 72-74% to 100% (touchpad, default smoothing); the smoother's written positions are equal to 4.5e-13 px. Script-forced style recalculation on the phone path about 1,680 to 2,340 ms per pass down to 150 to 580 ms. The Experience deck's `touchmove` listener is passive (by reasoning; the real phone confirms). | Merged (`80d4e90`) and on `main` (`caa3258`). Suite: 80 passed, 0 failed. Live, quiet machine, fresh then warm pass down and up: 0 program waits, 1 of 6,291 and 0 of 6,637 frames over 17.7 ms. For the real phone: GPU time per layer (footer and Hero clip-path repaint), first-touch latency over Hero, footer and deck, peak GPU memory with about 90 layers, 120 Hz frame misses in Gallery and Projects, heat after two minutes. Not done, in other files: Hero plates are 1920x1080 on phones (33 MB decoded), the Awards arena keeps 31 MB of mineral canvases. |
| `perf/koi-shader-compile` | The koi scene shader's willow loop bound is a uniform, so the D3D compiler behind ANGLE no longer unrolls it: cold compile of that program about 2.3 s to 0.8 s. First visit, cold profile: koi ready 5.3 s to 2.4 s (median of 6). Stills at five positions, two seeds: 0 differing pixels. | Merged (`0e684e5`) and on `main` (`630dc14`, production checked: reveal 1.56 s after 60, no frame gap). |

Test server rule that works: counts and stills on an agent's own port without the machine lock; the official suite and millisecond timings in one lock holding of at most 15 minutes, first come first served. Two timing scripts at once need different `CDP_PORT` values, or both attach to the same browser and one page is throttled to one frame a second. `npm run typecheck` keeps an incremental cache (`tsconfig.typecheck.tsbuildinfo`, git-ignored) that can go stale across merges and report errors in untouched files: delete it and re-run.

The scroll code review is merged: `docs/perf/scroll-code-review.md`. Its core finding: desktop scrolling is driven by JavaScript on the main thread, so any main-thread or GPU stall freezes the scroll.

Parked, on local branches only (not pushed, not merged):

| Branch | State |
| --- | --- |
| `perf/lane-0-lock` | Lock redesign `90ea812`: verified pass with follow-ups (no wrong-process kills possible; a handoff race costs 3 s; exit code 0 after its helper is killed). On top, unfinished and unverified: fix round and a no-window mode for gates (WIP `88322af`). Every checkout still runs the first lock (`4c9c6cf`), which works. |
| `perf/lane-0-guards` | Stricter guards `6b0c628`: all checks pass, but hand-edited baseline files are not detected, so ruling O11 is not met as written. On top, unfinished: Tailwind scoped to application sources, old-browser file counted separately (WIP `adfb834`). Round 1 of the guards is merged and working. |
| `perf/lane-0-harness` | Benchmark tool: reviewed as not yet trustworthy for frame metrics and comparisons; rework under rulings M1 to M8 partly done (WIP `30156ec`). Not needed for worst-first fixes. |
| `perf/lane-0-registry-2` | Frame recorder follow-up 3, unfinished (WIP `34a5820`). Known open defect on the merged code: a long frame that began before `reset()` is counted after it. |
| `perf/lane-0-hooks` | Test switches follow-up 3 `4fe4c9b`: committed, never built or run in a browser. |

## Phase 0

| Task | State | Commits | Verified |
| --- | --- | --- | --- |
| P0-01 docs correction | Done, pushed | `f85d7bd` | Checks re-run by the orchestrator |
| P0-02 test server, lock, gates | Done, pushed | `4c9c6cf` | Pass with follow-ups |
| P0-02 lock hardening | Round 3 (redesign, ruling O12) committed on `perf/lane-0-lock` as `90ea812`, not merged: the lock is a listening socket on a loopback port, crash cleanup is a Windows job object, and no process is ever stopped by an ID read from a file or a listing. Under verification (round 3) | `c59b12c`, `31972eb` | Round 1 FAILED (two kill-safety defects under PID reuse). Round 2 FAILED (a kill during the tree walk can hit a reused PID; a suspended waiter blocks everyone; waiting started 62 PowerShell processes a minute) |
| P0-03 frame registry | Done, pushed | `2df8ec2`, `351322e`, `a628a86` (merge `57691c1`) | Pass with follow-ups (twice) |
| P0-05 test switches | Done, pushed | `b9af5c3`, `6b07853` | Pass with follow-ups |
| P0-05 follow-up 2 | Done, merged and pushed. Size ruling O13. Follow-up 3 (share the duplicated mineral worker file, seed parsing, task names under two `?only` values, replay robustness, worker start-up timing) in progress on `perf/lane-0-hooks` | `5be422f`, merge `e2bbcd3` | Pass with follow-ups |
| P0-04 diagnostics overlay | Done, pushed | `d996929` (merge `1df1db2`) | Pass with follow-ups |
| P0-03 follow-up 2 and P0-04 follow-ups | Done, merged and pushed. Follow-up 3 in progress on `perf/lane-0-registry-2`: long frames that began before `reset()` are counted after it (must be fixed before a benchmark uses long-frame counts), a replay request that never answers freezes a worker, the input-driven label can stick, a missed listener form | `6297495`, `ba6d913`, merge `7d1eeb3` | Pass with follow-ups |
| P0-06 benchmark harness | Partly done on `perf/lane-0-harness`, not merged. The harness exists and its power-restore check passes, but no timing run was accepted: the machine was never quiet (13 to 44% background CPU against a 10% limit). Calibration, the noise floor and four self-test checks are held in `held/P0-06.md`. A crash-proof power restore is being added | `565447c` | Code review: NOT YET TRUSTWORTHY for frame metrics and comparisons (power handling mostly sound). Required fixes sent back |
| P0-09 static guards | Done, pushed | `39d45d4` (merge `f35ce0d`) | Pass with follow-ups |
| P0-09 follow-up (ruling O11) | Committed on `perf/lane-0-guards`, not merged. A second commit scoping Tailwind to application sources is in progress | `6b0c628` | In progress |
| P0-07 visual baselines | Waits for P0-06 | | |
| P0-08 structural tests | Waits for P0-06 | | |
| P0-10 baseline report | Waits for all of the above | | |
| P0-11 CI wiring | Waits for P0-10 | | |

## Order of work from here

Measurement needs the machine to itself, so the rest of Phase 0 runs mostly one task at a time:

1. Finish and merge what is in flight (test switches, registry and overlay fixes, guards follow-up, lock redesign).
2. Quiet window: P0-06 calibration, noise floor and self-test, alone. Then its independent verification, alone.
3. P0-07 visual baselines and P0-08 structural tests.
4. P0-10 baseline report, alone (8 to 12 hours).
5. P0-11 CI wiring.

After every agent report the orchestrator reads the processor cap with `powercfg` and confirms it is 100% on AC and on battery.

## Findings so far

- **Cold start-up freeze (confirmed).** On a first visit (fresh browser profile, so no cached shaders) the whole screen presents no frame for about 2.4 s shortly after load. It happens without `?perf`. The GPU process is blocked by one WebGL flush while the koi pond links its shader program, and the terrarium worker and the main thread wait about as long to create their contexts. A second launch of the same profile shows 76 ms. Item 4 below.
- **The monolith shows about 90 presented frames per second on the 120 Hz display.** Most likely not jank: the koi pond and the terrarium each draw at about 60 Hz by a deliberate cap, and two such streams out of phase give that figure. To be settled by per-producer measurement (P0-06 ruling M1).
- **Tailwind scans `tests/`, `docs/` and `eslint-rules/`.** Class-like text there can change the shipped CSS or break the build. Being fixed in the P0-09 lane.
- **The bundler publishes the raw worker sources** as `static/media` files (9 files, about 287 KB). No speed cost; listed for the owner in P6-03.
- **Two hot-path layout reads had no owning task**; assigned to P1-16 and P1-18.

## Open follow-ups

These must close before Phase 0 ends.

1. **Registry, worker start-up.** Under `?perf` each worker loads its registry chunk with a blocking `importScripts` (`core/perfWorker.ts`, the `import("./perfWorkerApi")` call), so worker start-up time includes the chunk fetch, and a request that never answers stalls the worker. Fix: load it only after the worker's own start-up has finished and its ready message is out. In progress, stacked on the P0-04 commit because both touch `core/perf*.ts`.
2. **Registry, hung request.** If the main-thread registry chunk request hangs instead of failing, `__perf.ready` never settles and the event queue fills to its cap (`core/perfProbe.ts`). Add a timeout. Same task as item 1.
3. **Registry, minor.** A tick that straddles `reset()` keeps one tick and its cost. Same task.
4. **Cold start-up freeze (first performance finding, confirmed by the verifier of `ba6d913`).** Fresh profile: no frame presented for 2,402 ms; the particle worker's largest frame gap is 1,747 to 2,392 ms against 53 to 70 ms warm. Cause: one koi WebGL flush (program link) blocks the GPU main thread about 2.39 s while the terrarium worker and the main thread wait 2.38 s and 2.29 s creating contexts. Not caused by the registry. Owners: P0-10 measures it as its own cold-start measurement with a fresh profile per run; P3-02 (loader pipelines) must end it; noted in both briefs.
5. **Guards.** Ruling O11: budget headroom drops from 5% to the larger of 1,024 B or 0.5%; raises need a recorded reason; the hot-path rule must follow calls (it misses 14 real hot-path reads in 8 files and its 2 current findings are false); the CSS patterns must cover Tailwind and shorthand forms. In progress.
6. **After the hardened lock merges.** Remove landed scripts from `tests/perf/pending-scripts.json` (`test:unit`, `perf:budget`, the `perf:*` scripts), and regenerate the lint and CSS baselines after each lane merge with `node eslint-rules/collect-baseline.mjs`.
7. **Lock.** Every checkout still runs the first lock (`4c9c6cf`): it never stops any process, has a rare takeover race between two holders, does not serve waiters in arrival order, and leaves processes behind after a hard kill. Round 3 replaces it. Until then, benchmarks that need a quiet machine run alone.
9. **Overlay.** From its verification: a synchronous clipboard failure is uncaught; a 150 ms stall is nearly invisible in the panel; loops that run only during input read as jank; the "over" zone wording is sometimes inverted; the first updates after load cost 14 to 19 ms; phone landscape gets small buttons; the listener count varies between loads (a registry counting issue). In progress with item 1.
10. **Benchmark harness (P0-06).** Review rulings M1 to M7, to be written into `MEASUREMENT.md` by the harness lane: smoothness per producer, never one page-wide frame count; frame cost per thread and per frame plus GPU time; comparisons refused when conditions differ; commits compared interleaved in one session; a sentinel workload as the quiet-machine gate; browsers launched without Playwright's rendering-related defaults; browser version recorded and cross-version comparisons refused.
8. **`CONVENTIONS.md`.** Add the names from P0-09 and the hardened lock when they merge.

## Checkouts

All beside the repository, under `portfolio-worktrees/`. Local lane branches are not pushed.

| Folder | Branch | Use |
| --- | --- | --- |
| (repository) | `perf/studio-v3` | Integration only: merges and documentation |
| `wt-a` | `perf/software-merge` | Free (acceleration off, merged) |
| `wt-b` | `perf/image-redecode` | Free (image decodes, merged) |
| `wt-c` | `perf/phone-scroll` | Free (phone layout, merged) |
| `verify-2` | `main` | Free: used to check and push what goes to `main` |
| `verify-3` | `perf/software-tier-scroll` | Free (acceleration off, merged) |
| `verify-4` | `perf/phone-merge` | Free; the orchestrator's build and test checkout |
| `verify`, `lane-0-lock` | `perf/lane-0-hooks`, `perf/lane-0-lock` | Parked tooling |
