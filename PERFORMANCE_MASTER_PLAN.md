# Performance Master Plan — Studio `v3`

Written 2026-12-11. Execution starts on the owner's go and then runs straight through without check-ins.

> **Status, 2026-12-11 (owner's decision O14 in [`docs/perf/DECISIONS.md`](docs/perf/DECISIONS.md)).** The order of work in Sections 5 and 6 is suspended. About ten hours into the run everything produced was Phase 0 tooling and no fix had landed, and the owner reopened the plan. Work now goes worst-first and lean: one visitor-facing problem at a time, starting with lag while scrolling; each fix is checked for the same look and a better number, then pushed to `perf/studio-v3` for the owner to try. Subagents are Sonnet 5.5 at high effort. The goals in Section 2, the no-quality-reduction rule and the platform invariants still hold. The task briefs stay as reference material for fixes, not as an order of work. Current state: [`docs/perf/RUNLOG.md`](docs/perf/RUNLOG.md).

This file is the master plan: goals, rules, phase order and the task list. Each task has its own brief under [`docs/perf/tasks/`](docs/perf/tasks/INDEX.md). A subagent executing a task reads this file, [`docs/perf/DECISIONS.md`](docs/perf/DECISIONS.md), [`docs/perf/MEASUREMENT.md`](docs/perf/MEASUREMENT.md), [`docs/perf/tasks/CONVENTIONS.md`](docs/perf/tasks/CONVENTIONS.md) and its own brief. Nothing else is required reading.

---

## 1. Why this exists

Visitors report that the site lags: one on a PC with hardware acceleration turned off (after the software pipeline shipped), others on phones. Nine code audits of Studio `v3` (reports in [`docs/perf/audit/`](docs/perf/audit/)) traced the lag to these causes, in likely order of impact:

1. **Too much draws at once.** Six or seven canvases render during the first screen of scrolling, some before they are visible. Nine graphics contexts are alive by the Awards section and none is ever released.
2. **Things never idle.** The particle loop runs at the full display rate under a resting cursor. The wave loop keeps rebuilding its outline when scrolling stops mid-sweep. The terrarium and koi pond never sleep. The gallery fog redraws masked strips every frame.
3. **Desktop scrolling is driven from the main thread.** Any stall freezes the page itself.
4. **Heavy work lands mid-scroll.** Koi and terrarium setup, stone texture synthesis (about 2 s on the dev laptop), the watercolor bake (about 28,000 fills) and image decodes all run as the visitor arrives at each section.
5. **Full-screen layers are stacked.** The Hero blends roughly seven screens of pixels per frame. Projects keeps 16 layers promoted at rest.
6. **Phones carry near-desktop load**, with blocking touch listeners and a scroll-latching bug on the tilted Projects rail.
7. **Nothing measures Studio `v3`.** The existing benchmark times the `v2` view through button names that no longer exist.

Everything above comes from reading the code plus a few timings on the dev laptop. Phase 0 exists to replace reading with measurement before anything is optimized.

## 2. Goals

Each goal has a pass condition. A goal is met when its pass condition holds in the automated run, or when a floor proof (Rule R2) shows it cannot hold and the owner has been given options.

| # | Goal | Pass condition |
| --- | --- | --- |
| G1 | **Refresh-rate target.** Every device with hardware acceleration presents the whole page at its display's refresh rate, up to 240 Hz, whatever its specs. | With the frame cap off, total frame cost at p99 is at most **4.16 ms** at every scroll anchor on the reference laptop, and again under every slowed-down profile. Intermediate gates: 8.33 ms (120 Hz), 6.94 ms (144 Hz). |
| G2 | **Every effect presents a new frame on every refresh.** Slow-changing fields (fog drift, cloud drift, idle particle breeze) are computed at their natural rate and blended on every refresh. | No effect is throttled to a fixed millisecond interval. Each visible layer reports one presented frame per display refresh in the frame registry. |
| G3 | **Identical visuals.** No resolution, particle count, simulation detail or effect is reduced as an optimization. Reductions that exist today (the `low` tier, 52k particles on phones, DPR caps) are lifted as headroom is proven. | Frozen-frame comparison against the Phase 0 baselines passes for every task, or the change passes blind review (Rule R1). |
| G4 | **Acceleration off is smooth.** With hardware acceleration disabled, the lighter non-WebGL mode scrolls smoothly with content intact, and the loader says acceleration looks turned off. | Under the software profile: zero WebGL contexts, p99 frame time at most 16.7 ms while scrolling, and the notice appears. |
| G5 | **Loader, no cap.** The designed loading screen preloads and warms everything before the reveal. | After the reveal, a full scroll down and back up triggers no fetch, decode, bake or shader compile, and no long animation frame (over 50 ms). The site's existing analytics beacons are excluded from the fetch check. |
| G6 | **Scrolling stays smoothed.** The wheel damper stays on for every desktop. | The damper is active on all fine-pointer devices and scroll input never waits on a stalled main thread during the benchmark scroll. In acceleration-off mode the damper is bypassed today; P4-16 turns it on there if G4 still passes with it on, and otherwise reports the conflict with numbers. |
| G7 | **It stays fast when sections change.** | Every animated layer runs through the shared runtime, and the automated checks in Phase 0 and Phase 2 fail when a change breaks a rule. |
| G8 | **No owner in the loop.** | Every measurement in this plan runs autonomously on the reference laptop. The Android phone is measured once at the end. |

## 3. Rules for every agent

**R1 — Visual identity.** Every task declares one visual class in its brief:

- **Class A, pixel-identical.** Frozen-frame screenshots at every scroll anchor match the Phase 0 baselines within the tolerance set in `MEASUREMENT.md`.
- **Class B, indistinguishable.** For changes that cannot be pixel-identical by nature (smoother blending of slow motion, timing changes). One agent captures before and after side by side. A second agent, not told which is which, must fail to tell them apart. Every Class B change is logged in `docs/perf/review/` for the owner. If the reviewer can tell them apart, the change is held on a side branch and the run continues without it.
- **Class C, approved change.** Only the loader and the notices defined in `docs/perf/loader/DESIGN.md`.
- **Class D, approved lift.** Only task P4-18: restoring full quality where a reduction exists today (decision D6). Each lift is captured before and after, logged in `docs/perf/review/`, and kept even when visible, because the difference is the restoration. The affected baselines are re-captured.

"Pausing" applies only to pixels that are not on screen: content fully covered by the wave, the terrarium's chambers behind its opaque core, a section outside the viewport, a hidden tab. Nothing visible is paused.

**R2 — Prove the floor.** No agent may declare an effect "as fast as it can go" without a floor proof:

1. Measure the effect's frame cost in isolation on every profile.
2. Measure the same canvas at the same size and cadence drawing a trivial fill. That is the hardware's unavoidable cost for those pixels.
3. Explain the gap item by item, each with the experiment that failed to remove it.
4. A separate challenger agent receives the proof and the code and tries to beat it. If it finds a real improvement, that improvement lands and the proof restarts.

Accepted floors are recorded in `docs/perf/floors/`. Reduced-quality options are drafted for the owner only after a floor is accepted and a goal still fails.

**R3 — No shortcuts.** Lowering resolution, device pixel ratio, particle or mesh counts, simulation iterations, texture sizes that are actually sampled, or anti-aliasing is not an optimization under this plan. A texture or buffer may shrink only when a pixel comparison shows the rendered output is unchanged.

**R4 — Platform invariants (from `AGENTS.md`, still binding).**

- Relative imports only. `tsconfig.json` has no `@/*` alias.
- Worker listeners are gated by the `WorkerGlobalScope` check, never `typeof window`.
- `new Worker(new URL("./file.ts", import.meta.url))` stays a static literal next to its bridge. Verify worker loading in a production build.
- `canvas.transferControlToOffscreen()` runs once per canvas: module-level `WeakMap` bridge plus deferred terminate.
- `<Image>` quality is 75 or 90 only.
- No layout reads inside `scroll`, `pointermove` or animation-frame callbacks.
- PowerShell 5.1 syntax (`;` not `&&`). Delete `.next` after a production build before any `npm run dev`.
- Upright serif display type, vertical-only Hero parallax, no cursor spotlight, borderless zero-gold stones, links-only footer, version switchers in every view.

**R5 — Git.** Work on branch `perf/studio-v3`. One commit per task, message prefixed with the task ID. Push the branch to `origin` as work lands. Never commit to `main`, never merge into `main`, never force-push, never deploy.

**R6 — Machine safety.** Benchmarks may cap the Windows power plan's processor maximum and pin browser processes to chosen cores. Every script that does so restores the previous values in a `finally` block and verifies the restore. No software is installed on the machine, except Android platform-tools at task P6-02. An npm `devDependency` that a brief names is a project dependency, not a machine install, and is allowed. An agent stops only the processes it started, by process ID. Benchmarks require mains power: the harness records the power source and marks battery runs invalid.

**R7 — Scope.** Studio `v3` only. `app/components/studio/archive/` stays out of the runtime. The older views change only where their test selectors are repaired (P0-02) and where their fonts and styles are scoped out of the `v3` boot (P1-23, P3-08). Their look must not change: `npm run test:parity` and a pixel comparison of each older view guard every such change.

**R8 — Precedence.** Where this plan and `AGENTS.md` or `docs/ARCHITECTURE.md` disagree, this plan wins until task P0-01 corrects those files. Superseded today: fixed 60 Hz / 30 fps cadence caps, "defer Three.js past the Hero intro" (the loader replaces it), DPR caps as a permanent rule, and every number in `ARCHITECTURE.md` that the audits found stale.

**R9 — Report honestly.** A failed check is reported as failed, with the output. A negative result (an optimization that did not help) is recorded in the task's proof file and the code is reverted. No task is marked done on reasoning alone.

## 4. Measurement in brief

Full protocol: [`docs/perf/MEASUREMENT.md`](docs/perf/MEASUREMENT.md). Task P0-06 builds the harness that implements it.

**Reference machine.** The dev laptop: ASUS Zenbook S 14, Intel Core Ultra 7 258V, Intel Arc 140V integrated graphics, 2880×1800 panel at 120 Hz, Chrome and Edge installed. Benchmarks run against a production build (`next build` then `next start` on a dedicated port), never the dev server.

**Profiles.**

| Profile | What it is | What it proves |
| --- | --- | --- |
| `native` | Headed Chrome, real GPU, native resolution, vsync on | Presented cadence at 120 Hz |
| `uncapped` | Same, frame cap and vsync off | Frame cost against the 4.16 ms budget |
| `weak-cpu` | Browser pinned to two efficiency cores, power plan processor cap lowered, both restored afterwards | Behavior on a slow CPU, including workers and the GPU process |
| `weak-gpu` | `native` plus a calibrated background GPU load taking a fixed share of GPU time | An estimate of weaker integrated graphics |
| `software` | `--disable-gpu` and the explicit software-GL variants | Acceleration-off mode (the reported PC case) |
| `phone-emu` | 412×915, touch, high DPR, CPU slowed | Phone layout, touch paths, the scroll bug. Not phone GPU speed |
| `android` | Real phone over USB, at the end (P6-02) | Phone GPU speed and memory |

**What cannot be proven here, and is reported as such:** a graphics chip weaker than the Arc 140V (estimated through `weak-gpu`), a 240 Hz display's actual output (proven as frame cost under 4.16 ms), and iPhones (not drivable from Windows; covered by the diagnostics overlay).

**Sources of truth.** The frame registry (P0-03) counts ticks and frame times for every loop on the main thread and in every worker. Main-thread frame deltas alone are not accepted as evidence, because most rendering happens in workers. Each number is the median of five runs. Regressions are judged against a committed baseline, relative to it, never against a fixed number in CI.

## 5. Phases and tasks

Order: measure, fix what is invisible, rebuild on a shared runtime, build the loader, then deep per-effect work with floor proofs, then the advanced items. Briefs are in [`docs/perf/tasks/`](docs/perf/tasks/INDEX.md).

### Phase 0 — Measurement and safety net

No rendering behavior changes in this phase. Exit gate: baseline report written, visual baselines committed, all Phase 0 checks green.

| ID | Task |
| --- | --- |
| P0-01 | Correct `AGENTS.md` and `ARCHITECTURE.md` to match the code; add the plan-precedence section |
| P0-02 | Production benchmark server, Playwright projects, repair the stale `v0`–`v2` test selectors |
| P0-03 | Frame registry on the main thread and in every worker, zero cost when off |
| P0-04 | Diagnostics overlay (`?perf`) with a copyable report |
| P0-05 | Determinism and isolation hooks: `?freeze`, `?seed`, `?only`, `?without`, `?null` |
| P0-06 | Benchmark harness, device profiles, `MEASUREMENT.md` |
| P0-07 | Visual baselines: frozen stills and motion references per anchor |
| P0-08 | Structural tests: idle means zero, context and loop counts, software smoke, phone layout, scroll-bug reproduction |
| P0-09 | Static guards: lint ratchet, bundle and asset budgets, tier classification test |
| P0-10 | Baseline report: measured cost per zone, per layer, per profile |
| P0-11 | CI wiring for everything that needs no GPU |

### Phase 1 — Fixes nobody can see

Each is small, Class A unless its brief says otherwise, and independently shippable. Exit gate: every task passes visual identity and shows a measured improvement or a recorded negative result.

| ID | Task |
| --- | --- |
| P1-01 | Hero: stop the whole-page React re-render when the Hero pauses or settles |
| P1-02 | Hero: bake the cloud horizon fade into the shader, remove the runtime CSS mask |
| P1-03 | Hero: passive touch handling on the particle canvas |
| P1-04 | Hero: take invisible full-screen layers out of compositing until they show |
| P1-05 | Zone 2: start the koi pond and terrarium only once the wave reveals them; scissor to the revealed rows |
| P1-06 | Zone 2: skip terrarium chambers and shells hidden behind the core |
| P1-07 | Zone 2: free CPU-side copies after texture upload |
| P1-08 | Zone 2: decode software-mode koi images before first draw |
| P1-09 | Projects: fix the upward-scroll latch on the tilted rail (Android) |
| P1-10 | Projects and Experience: identity transforms and layer promotion only while animating |
| P1-11 | Projects and Archive: decode images before first reveal and first hover |
| P1-12 | Gallery: pause each fog band on its own, dedupe parallax writes, size the sky canvas from its sticky box |
| P1-13 | Experience: passive touch handling, transform-only index dash, promote card internals only while the spring runs |
| P1-14 | Awards: cached pointer geometry, free CPU texture copies, correct placeholder height |
| P1-15 | Footer: move WebGL setup off the boot path |
| P1-16 | Awards: move setup from the 700 px approach to idle time after the Hero settles |
| P1-17 | Editorial: match portrait `sizes` to the displayed width (sharpness, not speed) |
| P1-18 | Wind cursor: set up off the Hero intro, scissor splats, remove the idle full-screen layer, do not load on touch devices |
| P1-19 | Runtime: coalesce pointer messages to workers, move scroll-event state into refs |
| P1-20 | Tier: decide once before anything initializes, pass it to every surface and worker, harden software detection. No new reductions |
| P1-21 | Tier: browsers without worker WebGL (iOS 16) get an update notice hook |
| P1-22 | Boot: cache headers for `public/` assets; preload and compress the particle data file |
| P1-23 | Boot: scope fonts `v3` never uses out of the `v3` boot |
| P1-24 | Boot: load fallback-only modules on demand |

### Phase 2 — Shared runtime and restructure

File moves and behavior changes stay in separate commits. Exit gate: every animated layer runs through the shared runtime; lint forbids raw frame loops and scroll listeners outside it; visual identity holds.

| ID | Task |
| --- | --- |
| P2-01 | `stage.ts`: one source for shared geometry and seam colors, values unchanged |
| P2-02 | Folder restructure: pure moves, one section per commit |
| P2-03 | `core/viewport`: one resize source and the stable viewport height |
| P2-04 | `core/scrollHub`: one scroll listener, one frame loop, damper first |
| P2-05 | `core/zones`: geometry and occlusion registry replacing cross-section magic numbers |
| P2-06 | `core/layer` and the worker bridge and runtime: the section contract |
| P2-07 | Port: Hero particles |
| P2-08 | Port: Hero clouds, fog and parallax |
| P2-09 | Port: wave |
| P2-10 | Port: koi pond |
| P2-11 | Port: terrarium |
| P2-12 | Port: wind cursor and scroll damper as hub plugins |
| P2-13 | Port: Projects scroll and sky |
| P2-14 | Port: Gallery backdrop; each section owns its background band; paper tile moves to `core` |
| P2-15 | Port: Archive and Experience |
| P2-16 | Port: Awards arena |
| P2-17 | Port: Editorial and Footer |
| P2-18 | Shared GL and math helpers; split the monolith files |
| P2-19 | Turn the lint ratchet into enforcement; decouple `archive/` from live files |
| P2-20 | "Add a section" guide, template section and contract tests |

### Phase 3 — Loader and preloading

Exit gate: G5 passes on `native`, `weak-cpu` and with a slow network.

| ID | Task |
| --- | --- |
| P3-01 | Preload orchestrator: pipeline registry, real progress, ready signal, no cap |
| P3-02 | Warm-up hooks for every pipeline: ready signal, warm one frame, park at zero cost |
| P3-03 | Loader pictures generated with Codex CLI |
| P3-04 | Loader screen and reveal ([design](docs/perf/loader/DESIGN.md)) |
| P3-05 | Notices: acceleration looks off, 3D graphics unavailable, browser too old |
| P3-06 | Retire the timers and approach triggers the loader replaces; remove `StudioEntryCurtain` |
| P3-07 | Loader tests: slow network, repeat visit, zero stalls after the reveal |
| P3-08 | Payload reductions with no visible change |

### Phase 4 — Deep work with floor proofs

Every task here ends with a floor proof under Rule R2. Exit gate: G1 and G2 pass, or every remaining gap has an accepted floor.

| ID | Task |
| --- | --- |
| P4-01 | Frame pacing: every effect presents each refresh; compute-then-blend for slow fields; vsync-integer scheduling |
| P4-02 | Hero: single-pass compositor replacing the stacked full-screen layers |
| P4-03 | Hero particles: floor |
| P4-04 | Hero clouds and fog: blend per refresh, floor |
| P4-05 | Wave: clip and meniscus without a per-frame DOM polygon, same stacking order |
| P4-06 | Koi pond: per-cell pass, scene pass, floor |
| P4-07 | Terrarium: draws, materials, anti-aliasing cost, display-rate rotation, floor |
| P4-08 | First scroll: render only visible pixels across Hero, wave, koi and terrarium |
| P4-09 | Wind fluid: floor |
| P4-10 | Scroll damper: zero-stall guarantee |
| P4-11 | Projects: layers, tilting sheet, sky pacing |
| P4-12 | Gallery backdrop: maskless fog, worker-baked painting, sky pacing |
| P4-13 | Experience deck and Archive preview: floors |
| P4-14 | Awards arena: materials, textures, synthesis speed, pacing, memory |
| P4-15 | Editorial and Footer: wipe compositing, ridgeline pacing |
| P4-16 | Acceleration-off mode: deep pass on the reported PC case |
| P4-17 | Phone pass: touch latency, layer memory, the release-and-rebuild mechanism |
| P4-18 | Lift existing reductions where headroom is proven |
| P4-19 | Challenger round for every claimed floor |

### Phase 5 — Advanced items

Each is built on a side branch and merged only if the protocol shows it improves the numbers. A negative result is recorded and the branch is left unmerged.

| ID | Task |
| --- | --- |
| P5-01 | WebGPU compute for particles and wind fluid, WebGL2 path kept |
| P5-02 | WASM SIMD kernels for the software-mode effects |
| P5-03 | GPU-compressed textures |
| P5-04 | Buffer layout, uniform blocks, allocation-free loops, shader precision |
| P5-05 | One Three.js runtime for both 3D scenes, or a leaner renderer |
| P5-06 | Compositor-thread scroll-linked animation where the browser supports it |

### Phase 6 — Close-out

| ID | Task |
| --- | --- |
| P6-01 | Full verification on every profile; final report against the Phase 0 baseline |
| P6-02 | Android measurements on the owner's phone; decide the phone memory mechanism |
| P6-03 | Owner review pack: Class B gallery, held changes, options for any proven shortfall |
| P6-04 | Final `AGENTS.md` and `ARCHITECTURE.md`, written around the shared runtime |

## 6. How the run works

- **Orchestrator.** The main session dispatches one Opus subagent per task, in the order above, and never implements tasks itself.
- **Parallelism.** [`docs/perf/tasks/INDEX.md`](docs/perf/tasks/INDEX.md) sets the order. Tasks in the same lane share files and run one after another. Different lanes run at the same time. Benchmarks never overlap: only one task measures at a time, because two measuring at once would spoil both.
- **The machine.** Timing runs need the laptop plugged in, awake, and left alone with the browser window in front. The harness detects battery power, lost focus and background load, discards that run and repeats it. Short checks fit between other work. The two long ones, the Phase 0 baseline (P0-10) and the final verification (P6-01), take an estimated 8 to 12 hours each and are best left overnight.
- **Worktrees.** Each lane that runs in parallel works in its own git worktree on a local lane branch (`perf/lane-<lane>`), with its own `npm ci`. Before its gates, a lane merges the latest `perf/studio-v3` into itself. When the gates pass, `perf/studio-v3` is fast-forwarded to the lane branch and pushed. Lane branches are not pushed. If worktree builds misbehave, the orchestrator runs the lanes one after another in the main checkout instead.
- **One machine.** Builds, the benchmark server, visual tests and every timing run go through `npm run gates` or the `perf:*` scripts, which hold a machine-wide lock (P0-02). Only one lane at a time builds, serves or measures.
- **Generated guard files.** Lint ratchet baselines, CSS cost baselines and structural snapshots are regenerated by their tools, never edited or merged by hand. A lane regenerates them after merging the latest `perf/studio-v3` and lists the changed keys in its proof.
- **Per-task loop.** Implement, then run `npm run typecheck`, `npm run lint` and `npm run test:unit`, then `npm run gates` with the brief's acceptance checks (build, structural tests, visual identity check, the task's own specs and its benchmark delta; `.next` is deleted at the end), then commit and push.
- **Independent verification.** A second agent re-runs the acceptance checks from a clean checkout of the commit before the task counts as done.
- **Shared documents.** Tasks running in parallel do not edit `CONVENTIONS.md` or `INDEX.md`. They list the names they add in their proof file, and the orchestrator applies them when the group lands. Tasks that run alone edit them directly.
- **Moving targets.** Briefs cite file and line as of commit `90af88a`. Earlier tasks move code, so an executing agent finds each cited passage by symbol name, and after the Phase 2 restructure by the new path in `CONVENTIONS.md`.
- **Baseline contradictions.** When the Phase 0 baseline (P0-10) contradicts a brief's premise, the executing agent corrects the brief's "Why" section first, records the correction in its proof file, and then proceeds or records a negative result.
- **Phase 5 merge order.** The six Phase 5 branches build in parallel and merge in this order: P5-04, P5-02, P5-03, P5-05, P5-06, P5-01. A later branch merges `perf/studio-v3` into itself and re-measures before it merges. No rebase, no force-push.
- **Failure.** A task that fails its checks twice is reverted, recorded with its output in `docs/perf/held/`, and the run continues with tasks that do not depend on it.
- **Stopping.** The run stops only if the reference machine is unusable (on battery, asleep, browser missing) or a rule in Section 3 would have to be broken to continue.

## 7. Done means

1. Every goal in Section 2 passes, or has an accepted floor proof and options drafted for the owner.
2. `docs/perf/REPORT.md` shows, per effect and per profile, the Phase 0 cost, the final cost and the factor gained.
3. The review pack (P6-03) lists every Class B change, every held change and every negative result.
4. `AGENTS.md` and `ARCHITECTURE.md` describe the code as it then is.

## 8. Honest limits

- **240 Hz on weak hardware is a target, not a promise.** A 240 Hz frame is 4.16 ms. At full quality on integrated graphics, the heaviest stretch (the first screen of scrolling) may not fit even after every structural change. The plan pursues it and proves the floor where it falls short.
- **No fixed speed-up is promised.** Some items can improve by orders of magnitude (the koi pond's final pass repeats per-cell work for every pixel; idle loops can drop to zero). Others are bounded by how many pixels must be filled. The final report states the factor actually achieved for each.
- **Weaker graphics chips are estimated, not measured**, until the diagnostics overlay brings back reports from real machines.
- **Where the 240 Hz target is least likely to hold**, from the brief writers' reading of the code: the first screen of scrolling, where six or seven surfaces each carry a fixed presentation cost however few pixels they shade; the Hero under a moving cursor at the laptop's native resolution; the terrarium, whose motion cannot be blended and must render every refresh; the Awards stones during a throw; and acceleration-off mode on a slow CPU. Each has a brief that must either reach the target or prove the floor. On paper, before any measurement, the proposed per-layer budgets already add up to more than 4.16 ms at two anchors: the Hero under a moving cursor (4.5 ms) and the first screen of scrolling with the wind cursor active (4.65 ms). Those layers must beat their budgets or the anchor ends with a floor proof.
- **Some audit findings were wrong.** The brief writers re-checked every finding against the code and corrected about forty. Phase 0 will correct more. A brief whose premise fails measurement records a negative result and changes nothing.
- **This is a long run.** 92 tasks, each implemented, checked, measured and independently verified. Expect days of machine time, not hours.
