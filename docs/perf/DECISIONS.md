# Owner decisions

Recorded 2026-12-10 and 2026-12-11 from the planning interview. These are settled. An agent that finds a decision impossible to honor records why in its proof file and holds the change. It does not reinterpret the decision.

Quoted text is the owner's own wording.

## Goals

| # | Decision |
| --- | --- |
| D1 | "240 fps on weak laptops is the goal. laptops that support 240hz should get 240hz, no matter the specs." Every device targets its own display's refresh rate. |
| D2 | "EVERYTHING will be accomplished." No item is dropped as low value. Low-return items run late and merge only if they measure better. |
| D3 | Full refresh rate "preferably on EVERY effect. if there's a floor, i want you to PROVE that floor." |
| D4 | "identical everywhere (non-reduced resolution and non-weakened renders)." "we need to hyper optimize everything instead without opting for reduced resolution. let's not be lazy." |
| D5 | If a goal still fails after a floor is proved: "show me options only after you've proved the floor." Options come with before/after examples. |
| D6 | Existing reductions (42k particles on the `low` tier, 52k on phones, no anti-aliasing on `low`, DPR caps) are lifted as headroom appears. |
| D7 | Slow motion (fog drift, cloud drift, idle breeze) is computed at its natural rate and blended on every screen refresh. |
| D8 | Every section is treated as permanent and tuned fully, including the ones the owner may later replace. |

## Acceleration off and old browsers

| # | Decision |
| --- | --- |
| D9 | With hardware acceleration off, visitors get the lighter mode with smooth scrolling and intact content. The loader shows one dismissible line saying acceleration looks turned off, with steps for their browser. It stays silent for a GPU that is merely weak. |
| D10 | The visitor who reported the PC lag had acceleration off and saw the software pipeline from commit `90af88a`. That mode still chugged for him, so it needs its own deep pass (P4-16). |
| D11 | Old iPhones are not optimized for. Browsers that cannot run the Hero particles (iOS 16 and older) see a short notice suggesting an update or a newer device. The rest of the site still works for them. |

## Scrolling

| # | Decision |
| --- | --- |
| D12 | The wheel damper stays on for every desktop. Main-thread stalls are removed, not worked around by disabling smoothing. |

## Loader

| # | Decision |
| --- | --- |
| D13 | No time cap. The loader waits for everything to be loaded and warmed. |
| D14 | A counter counts "00 01 02 03 to 60 fps with no bar." "it's just a gimmick." It tracks real loading and reaches 60 exactly when the site is ready. |
| D15 | Pictures of "landscape nature (like hills, clouds, mountains, maybe a lake, etc.)" generated with Codex CLI flip while loading. Style: "similar light with new subjects," matching the mood of the rest of the site. |
| D16 | Each picture stays for about 1 to 2 seconds. "if it's fast it's fast and if it's slow it's slow." |
| D17 | "the last picture will ALWAYS be the hero background (without my face and without the David and without the buttons but everything else)" and it "will expand into the hero. so a rectangle." "something clean, exactly like the one here https://aday.daikifujita.com/" |
| D18 | The label at the picture's top-left reads "David Ordonez". The counter sits at the top-right. |
| D34 | The counter reads `37 / 60 fps`: the climbing number, then the fixed target. |
| D35 | Pictures change with a hard cut, no fade. |
| D36 | A cached repeat visit gets a short loader: one picture, the counter run, the Hero background, the expansion. About two seconds. It is not skipped and not padded. |

Full design: [`loader/DESIGN.md`](loader/DESIGN.md).

## Structure and guardrails

| # | Decision |
| --- | --- |
| D19 | Scope is Studio `v3` only. The older views are touched only to repair their stale tests and keep their assets out of the `v3` boot. |
| D20 | A shared runtime that every animated layer registers with, plus automated checks: budget tests, nothing-runs-offscreen tests, lint rules, bundle limits. |
| D21 | A diagnostics overlay behind a URL parameter, with a copyable report. |
| D22 | Files may be restructured freely. `AGENTS.md` and `docs/ARCHITECTURE.md` may be rewritten. |
| D23 | No visitor tracking. The overlay reports only when someone opens it and copies the report. |

## How the work runs

| # | Decision |
| --- | --- |
| D24 | Order: measurement, then invisible fixes, then shared runtime and restructure, then loader, then deep per-effect work, then advanced items. |
| D25 | "you should be able to run straight through. you will have to run benchmarks yourself, i do NOT want to be in the loop." No per-phase approvals. |
| D26 | Floor proofs use a baseline plus a challenger: measure the effect, measure a trivial fill of the same canvas, explain each remaining difference, then a separate agent tries to beat the floor. |
| D27 | The 240 Hz target is proven as frame cost under 4.16 ms with the frame cap off on the dev laptop, then again under slowed-down profiles. |
| D28 | Benchmarks use what is already installed (Chrome, Edge, Playwright) and whatever agents can control without the owner. Capping CPU speed through the power plan is allowed and must be restored. Opera GX is not installed. |
| D29 | Android measurements happen once, at the end, when the owner connects the phone by USB. |
| D30 | Changes that are not pixel-identical ship if a blind reviewer cannot tell before from after. Each one is logged for the owner. "Pausing" only ever applies to pixels nobody can see. |
| D31 | Work is committed to a branch and the branch is pushed. Nothing merges into `main`. |
| D32 | Plan format: one master plan plus one brief per task. Execution starts after one final go from the owner. |
| D33 | Opus subagents execute every task. |
| D37 | Phone memory release (free a far section's graphics memory, rebuild it before it is scrolled back to) is built as a switch that stays off (P4-17). It is turned on only if the real phone shows memory trouble in P6-02, and only if the rebuild cannot be seen. |

## Orchestrator rulings

Made while reconciling the task briefs. Each follows from a decision above. The owner can overturn any of them.

| # | Ruling | Follows from |
| --- | --- | --- |
| O1 | With acceleration off, the wheel damper is bypassed in today's code. P4-16 turns it on there only if that mode still meets its smoothness target with it on. Otherwise it stays off and the conflict is reported with numbers. | D9, D12 |
| O2 | A third notice line covers browsers that give no 3D graphics at all: "3D graphics look unavailable in this browser. The site will run in a lighter mode." | D9 |
| O3 | If a visitor has opened the notice's steps, the reveal waits until they close them. | D9 |
| O4 | The site's existing analytics stay as they are and are excluded from the "no fetch after the reveal" check. No new tracking is added. | D23 |
| O5 | Moving the older views' styles out of the `v3` boot is in scope, guarded by the parity test and a pixel comparison of each older view. | D19 |
| O6 | npm development packages named in a brief are allowed. Nothing is installed on the machine itself except Android platform-tools at the end. | D28 |
| O7 | Lifting an existing reduction (D6) is its own visual class: the change is expected to be visible, is logged before and after, and re-captures its baselines. | D6 |
| O8 | Audit 07 suggested widening the `low` tier to more GPUs. That would be a new quality reduction, so it is rejected. | D4 |
| O9 | The Editorial portrait `sizes` fix raises sharpness on some screens and adds a few bytes on phones. It is kept because it corrects an under-sized image. | D4 |
| O10 | The frame registry and the test switches ship in the production build, so that the build measured is the build visitors get. With no parameter in the URL they patch nothing and send nothing, and the parts that are only needed with a parameter load on demand. Their download cost with no parameter, gzipped: first download +4,377 B (registry 2,413 B, switches 1,964 B); worker files +6,091 B for the registry, down from 17,453 B before the on-demand split. The worker figure is over the 4,096 B ceiling the orchestrator first set; it is accepted because the rest is about 650 B of loader per worker plus the timing call sites, and cutting further would remove measurements. P0-09 fixes the totals as budgets. | D21 |
| O11 | The static guards (P0-09) may not be loosened quietly. Size budgets are the measured size plus the larger of 1,024 B or 0.5%: three builds were byte-identical, and the first setting of 5% let a 14 KB regression through. Raising any ceiling (a size budget, a lint count, a CSS cost count) needs a reason that names its task and is recorded in the baseline file; regenerating a baseline can only lower it; moving a file keeps its counts; the shared runtime under `core/` is counted like every other file. The hot-path rule follows function calls, and the layout reads it finds in today's code are listed as known debt with the task that removes each. | D21 |
| O12 | The machine lock never stops a process identified by a process ID read from a file, a snapshot or a query. Two rounds of ID-based cleanup failed independent verification on ID reuse. Each property now rests on the operating system: mutual exclusion is a loopback port held by the running process and released when it dies; crash cleanup on Windows is a job object that ends the holder's whole process tree; waiting order is advisory and can delay others by about 3 s at most. On Linux and macOS nothing is stopped beyond a holder's own direct children. A live holder is never taken over. | Rule R6 |
| O13 | Size of the test switches after their second follow-up (commit `5be422f`). First download: 273,643 B, 154 B more than before the follow-up; accepted, because the bytes are the wiring that lets one layer be measured alone and moving them on demand would restructure the projects sheet for about 150 B. Worker files: 123,618 B in ten files against a target of 119,300 B; not accepted as final. One of the ten is a second copy of the mineral code (3,738 B) that no tested visit downloads; a further follow-up tries to make the two copies one file again. What a visitor actually downloads over a full scroll fell slightly in the follow-up (hardware path 514,053 B to 513,948 B of JavaScript; software path 266,865 B to 266,659 B). Against the build before the switches existed the cost is 7,181 B on the hardware path and 3,005 B on the software path. Separately: the first-download figure includes a 39,520 B file for old browsers that current browsers never fetch, so the real first download is about 234 KB; the budget check is to count that file on its own line. |
| O14 | **Owner, 2026-12-11: the plan is reopened.** After about ten hours the run had built measuring tools and safety checks and landed no speed fix, at a high token cost. Decided through the dialog: (1) work worst-first and lean, with the tools already merged; tooling work is parked. (2) Subagents are Sonnet 5.5 at high effort, not Opus. (3) First priority is lag while scrolling ("i want it super smooth"); then acceleration-off PCs, phones, the first-visit freeze and smoothness on laptops. (4) Fixes are pushed to the perf branch and the owner is told when a checked batch is there to try; nothing is merged into `main` unless the owner asks. (5) No visible test window may open while the owner is using the laptop; the owner says when they step away, and window tests and benchmarks run only then. (6) As many agents as are useful, but none queued behind another. A check on a fix is: typecheck, lint and tests pass, the look is the same, the number is better; further rounds only where a defect could affect visitors, the laptop or a measurement. This replaces the run mechanics of the master plan (one Opus agent per task, a second agent verifying every task) and the "run straight through without check-ins" default. |
| O15 | **Owner, 2026-12-11, through the dialog.** (1) The loader's duration is not a goal: "i don't mind if the loading screen takes a long time ... what i care about is smoothness while scrolling and making sure all animations are hyper-smooth." Any one-time work may move under the loader; no effort goes into shortening it. This replaces the aim of a roughly 2 s loader on repeat visits. (2) The generated Awards stones may be kept in the visitor's browser storage (IndexedDB, roughly 14 MB), and the storing must be written down so that an award added later is stored too. (3) The 30 s guard on GPU pipelines that never report stays. (4) Wheel smoothing stays on ("we should always have smooth scroll"). (5) Each checked fix on `perf/studio-v3`, scroll or loader, goes to `main`, and the owner is told what changed. |
| O16 | **Owner, 2026-12-11, through the dialog: no stone cache.** The cache of O15 (2) was built and measured at about 35 MB per visitor (five stones of about 6.8 MB plus the grain), not the 14 MB the owner had been told, and its only benefit is a shorter loader on repeat visits, which O15 (1) says is not a goal. The stones are synthesized on every visit under the loader, and nothing is stored on a visitor's device. The branch `perf/loader-stage3b` is not merged. |
| O17 | **Owner, 2026-12-11 (updated 2026-12-13): loader picture rhythm.** Originally changed from 1.5 s (D16) to 0.5 s ("change the switching of the images to 0.5 seconds ... make sure the last image isn't awkwardly put in and instead it takes an extra 0.5 seconds and then expands"), then updated to **0.75 s (750 ms)** on 2026-12-13. Each loader picture stays 750 ms. When the counter reaches 60 the picture on screen finishes its slot, the Hero background comes in on the next beat as the last picture of the sequence, holds one slot (`HOLD_MS = 750 ms`) and then expands. Asked through the dialog on 2026-12-12, the owner also chose the same picture sequence on repeat visits ("Yes, on every visit"), which replaces D36's single picture for a cached repeat visit. |
| O18 | **Orchestrator ruling, 2026-12-12: the first-download budget rises by 2,048 B.** `initial` in [`baseline/budgets.json`](baseline/budgets.json) goes from 287,744 B to 289,792 B (two rounding steps of 1,024 B). Measured by `npm run perf:budget`: 287,703 B with the prewarm tour's start hook (`loader/prewarmStart.ts`, the tour itself is a separate chunk), 287,812 B with the Hero plates' early decode (`StudioSite.tsx`), 68 B over the old ceiling. Both are scroll-smoothness fixes, which the owner ranks first (O15); the ceiling was set at P0-09 as 5% over 273,489 B and that headroom is used up. The remaining 1,980 B is for the shared scroll offset of `perf/phone-scroll`; nothing else may use it without a new ruling. |
| O19 | **Orchestrator ruling, 2026-12-12: who uses the O18 headroom.** Measured by `npm run perf:budget`: `initial` is 287,988 B with the shared scroll offset (`core/scrollOffset.ts`, +176 B) and 288,466 B with the acceleration-off presenter's entry stub and its call sites (`softwareCanvasBitmapLazy.ts`, +478 B; the presenter itself loads only on the `software` tier). Both are within the 289,792 B ceiling of O18, which named only the first. 1,326 B are left; anything further needs its own ruling. |
| O20 | **Orchestrator ruling, 2026-12-12: the Hero's early return uses 6 B of the O18 headroom.** Measured by `npm run perf:budget`: `initial` is 288,472 B with the Hero layers returning at the 150% margin on the way up (`StudioSite.tsx`, +6 B). Within the 289,792 B ceiling, which is not raised; 1,320 B are left, and anything further needs its own ruling. |
| O21 | **Orchestrator ruling after the owner's objection, 2026-12-12: the ship check is short.** The owner called a 33-minute browser suite per fix unacceptable for a portfolio. A fix is now checked for `main` by: typecheck, lint, unit tests, a production build, the size budget, the smoke spec on desktop and phone (`npx playwright test -c playwright.studio.config.ts tests/studio/smoke.spec.ts --project=studio --project=studio-phone`), and a measurement of the thing fixed (the real display when it is free, otherwise a headless trace). `loader.spec.ts` runs only when the loader changes. The `test-hooks`, `perf-registry` and `perf-overlay` specs test the measurement switches, not the site, and run only when those switches change. The full suite never blocks a ship. This replaces the meaning of "checked" used since O14. |
| O22 | **Owner, 2026-12-13, through the dialog: the rule documents and CI follow the fixes.** Asked whether the documents were up to date and whether a changed section would stay fast, the owner chose "docs and CI guards". `AGENTS.md` now carries the rules learned in the run log under "Changing a Studio Section" and no longer cites line numbers; `docs/ARCHITECTURE.md` is corrected against the code; CI runs the unit guards (without the machine-lock tests, which time competing processes) and the size budget next to typecheck, lint and build. The guards count patterns; frame rate is still measured by hand as in O21. From here a fix that changes a rule or a contract corrects those documents in the same change. |
| O23 | **Owner, 2026-12-15, through the dialog: optimize loader and CI without compromising smoothness or O17 rhythm.** Refines O15: post-loader scroll smoothness remains non-negotiable and O17's reveal rhythm (`750 ms` picture beat, wait for slot, `750 ms` Hero hold, `1100 ms` expand) stays unchanged, while loading-screen overhead is optimized: (1) WebGL2 GPU fragment-shader synthesis for Awards mineral stones (`awards/gpuMineralSynthesizer.ts`, deleting `awardsMineralWorker.ts` and unreachable WebGL1 CPU fallback paths; `worker:arena` budget settled at `28,672 B` vs `23,552 B` while dropping 3× `worker:mineral` `-12,644 B` for net Awards worker savings), parallel `OffscreenCanvas` worker pool for the 20 Gallery canvases (`galleryBackdrop/galleryPaintWorker.ts`, new `worker:gallery` budget `6,144 B`), and static lossless `256×256` `public/studio/kozo-tile.png` (`38,707 B`, budget `40,960 B`, replacing `kozoTileWorker.ts`). (2) Hero `"Hi." → portrait` morph prewarms GPU under the loader, reports `ready` immediately at 0% GPU while covered, and releases on loader open (`releaseMorph`); main-thread fallback errors settle readiness so the loader cannot hang. (3) Adaptive prewarm tour: cached repeat visits (`form === "short"`) run a `0.75×vh` fast-repeat down-sweep (`FAST_REPEAT_DWELL`) that escalates to the full `0.25×vh` down-and-up tour on any stall; fresh visits skip the reverse pass when the down-pass had zero stalls. (4) Full CI and repo cleanup: parallel `lint`/`test:unit`/`build` in CI on Node-24 actions (`@v7`/`@v6`) with `.eslintcache` caching and `paths-ignore`; zero ESLint warnings; pruned dead Playwright projects, internal debug-flag browser specs (`perf-registry.spec.ts`, `test-hooks.spec.ts`), tautological `animation-lag-benchmark.spec.ts`, `app/components/studio/archive/`, unused AI loader plates, orphan assets, and compressed `public/v0/moonless-bg.png` → `.webp`. |

## Defaults adopted without objection

| # | Default |
| --- | --- |
| A1 | Phone memory release: now owner decision D37. The number A1 is kept because briefs cite it. |
| A2 | Each gallery section owns its own background band, so a section can be replaced without touching its neighbors. The continuous painting is preserved by matching the bands at their seams. |
| A3 | Superseded by O23 (2026-12-16): `app/components/studio/archive/` and archive-only assets were removed from the repo. |
| A4 | Editorial portrait quality stays at 90 unless a blind comparison at 75 passes. |
| A5 | Units stay `lvh` as the code has them today. |
