# Shared conventions

Names that every brief and every executing agent uses, so that tasks written and run separately fit together. A task that creates one of these creates it under exactly this name. A task that needs to change a name changes it here in the same commit.

## Paths

| What | Where |
| --- | --- |
| Working branch | `perf/studio-v3` |
| Proof for a task | `docs/perf/proofs/<ID>.md` |
| Floor proof for an effect | `docs/perf/floors/<layer-id>.md` |
| Committed baselines | `docs/perf/baseline/` (`perf-baseline.json`, `stills/`, `motion/`) |
| Class B review captures | `docs/perf/review/<ID>/` |
| Held changes and failures | `docs/perf/held/<ID>.md` |
| Final report | `docs/perf/REPORT.md` |
| Studio tests | `tests/studio/*.spec.ts` |
| Visual tests | `tests/visual/*.spec.ts` |
| Benchmark harness | `tests/perf/` |
| Unit tests | `tests/unit/*.test.ts` |
| Shared runtime | `app/components/studio/core/` |

## npm scripts

Created in Phase 0 by the task named. Later briefs call them by these names.

| Script | Does | Created by |
| --- | --- | --- |
| `npm run perf:serve` | Production build, then `next start` on `127.0.0.1:8433` | P0-02 |
| `npm run gates [-- <extra commands>]` | Takes the machine-wide lock, then build, serve, structural tests, visual tests, the extra commands; stops the server and deletes `.next` | P0-02 |
| `npm run test:studio` | Structural tests against the production server | P0-02, filled by P0-08 |
| `npm run test:unit` | Unit tests (tier classification, pure helpers) | P0-09 |
| `npm run test:visual` | Frozen-still comparison against `docs/perf/baseline/stills/` | P0-07 |
| `npm run test:visual:update [-- --anchors a,b --profile p]` | Re-capture stills. Only P0-07, tasks of visual class C, and P4-18 (class D) may run it, and only for what they changed | P0-07 |
| `npm run perf:bench -- --profile <p> [--anchors a,b]` | One benchmark run set (five runs) for a profile | P0-06 |
| `npm run perf:compare -- --task <ID> [--anchors a,b]` | Bench the affected anchors and compare with the committed baseline; writes a table for the proof file | P0-06 |
| `npm run perf:floor -- --layer <layer-id>` | Isolated cost and trivial-fill baseline for one layer on every profile | P0-06 |
| `npm run perf:baseline:update` | Rewrite `perf-baseline.json` from a fresh run set | P0-06 |
| `npm run perf:budget` | Bundle and asset size budgets | P0-09 |

Existing scripts keep working: `typecheck`, `lint`, `build`, `test:parity`.

## URL parameters

All are inert unless present, and none ships a visible change to a normal visit.

| Parameter | Effect | Created by |
| --- | --- | --- |
| `?perf` | Turns the frame registry on and shows the diagnostics overlay | P0-03, P0-04 |
| `?perf=headless` | Registry on, no overlay (for the harness) | P0-03 |
| `?freeze=<ms>` | Every clock reads this fixed time; animations render that instant. Call `window.__hooks.freezeCss()` after scrolling to freeze CSS animations too | P0-05 |
| `?seed=<n>` | Every random source is seeded | P0-05 |
| `?only=<layer-ids>` | Only these layers initialize and render. Applied after hydration: the server HTML never depends on a parameter; disabled layers are hidden through their `data-perf-layer` marker | P0-05 |
| `?without=<layer-ids>` | These layers do not initialize | P0-05 |
| `?null=1` | With `?only`, the layer draws a flat fill (`#808080`) instead of its content | P0-05 |
| `?tier=<high\|low\|software>` | Forces the tier | P0-05 |
| `?loader=<0..1>` | Pins loader progress for screenshots | P3-04 |
| `?loader=skip\|hold\|full\|short` | No loader; hold on the Hero-background picture until `window.__loader.release()`; force the first-visit or repeat-visit form. Stage 1 of the loader implements `skip`, `hold`, `full`, `short` and the pin above (`docs/perf/loader/READINESS.md`) | Loader stage 1 |
| `?loaderHold=<ids>` | Extra readiness items that stay open until `window.__loader.finish(id)` or `.fail(id, reason)` | Loader stage 1 |
| `?notice=<accel-off\|accel-unavailable\|none>` | Forces the loader notice | Loader stage 1 |

## Registry API

`window.__perf` exists only when `?perf` is present.

| Member | Meaning |
| --- | --- |
| `snapshot()` | Per loop: id, thread, ticks, draws, frame-time histogram, active flag. Plus counts of live contexts, canvases and their pixel sizes, observers and listeners registered through the runtime |
| `reset()` | Zeroes counters |
| `ready` | Promise resolved when the site is loaded and settled (after P3-01: when the preload orchestrator reports ready) |
| `mark(name)` | Named time mark for the harness |

## Layer IDs

Used by `?only`, `?without`, the registry, floor proofs and the section contract.

| Layer ID | What |
| --- | --- |
| `hero-plates` | The four Hero image plates and their parallax |
| `hero-clouds` | Hero cloud shader |
| `hero-fog` | Hero valley fog shader |
| `hero-particles` | Face and text particles |
| `wave` | Wave overlay |
| `koi` | ASCII koi pond |
| `terrarium` | 3D crystal terrarium |
| `wind` | Wind cursor fluid |
| `damper` | Smooth scroll damper |
| `projects-sheet` | Projects tilting sheet and cards |
| `projects-sky` | Projects sky canvas |
| `gallery-sky` | Gallery sky canvas |
| `gallery-mountains` | Gallery watercolor mountains |
| `gallery-fog` | Gallery fog bands |
| `archive-preview` | Archive hover preview |
| `experience-deck` | Experience card deck |
| `awards-arena` | Awards mineral arena |
| `editorial` | Editorial section |
| `footer-ridgeline` | Footer dither ridgeline and wipe |

## Zone IDs

`hero`, `monolith`, `featured`, `gallery`, `editorial`, `footer`.

## Scroll anchors

`hero-rest`, `hero-interact`, `wave-sweep`, `monolith`, `projects`, `gallery-works`, `gallery-experience`, `gallery-awards`, `editorial`, `footer`. Defined in [`../MEASUREMENT.md`](../MEASUREMENT.md).

## Target folder layout (after P2-02)

```
app/components/studio/
  StudioSite.tsx
  stage.ts                  shared geometry and seam colors
  studioData.ts
  core/
    perfProbe.ts            frame registry (from P0-03)
    testHooks.ts            ?freeze ?seed ?only ?without ?null ?tier (from P0-05)
    tier.ts                 single tier decision (from P1-20)
    viewport.ts  scrollHub.ts  zones.ts  layer.ts
    preload.ts  reducedMotion.ts  math.ts
    gl/compile.ts
    worker/bridge.ts  worker/runtime.ts
    paper/kozoTile.ts
  chrome/                   SmoothScrollDamper, loader, HeroCopyEmail, wind/
  sections/
    hero/  monolith/  projects/
    gallery/ (works/ experience/ awards/)
    editorial/  footer/
  archive/
```

A worker file stays in the same folder as the bridge that constructs it.

## Section contract (provisional)

P2-01, P2-05 and P2-06 own these and may refine them. Other briefs refer to them by name and do not restate them.

```ts
// stage.ts
export const STAGE = {
  heroLvh: 200, monolithLvh: 580, monolithFeaturedOverlapLvh: 200,
  waveSpanVh: 0.96, featuredEnterDivisor: 1.12, footerRunwayLvh: 85,
  seams: { heroToWave: "#041315", featuredToGallery: "#F7F4EC",
           galleryToEditorial: "#FFFFFF", footer: "#f3f8f5" },
} as const;

// core/zones.ts
export type ZoneId = "hero" | "monolith" | "featured" | "gallery" | "editorial" | "footer" | (string & {});
export interface ZoneGeometry { top: number; height: number; vh: number; coversViewportAtY: number }
export function useZone(id: ZoneId, ref: RefObject<HTMLElement>,
  coversAt: (g: Omit<ZoneGeometry, "coversViewportAtY">) => number): void;

// core/layer.ts
export type Tier = "high" | "low" | "software";
export interface FrameCtx { t: number; dt: number; scrollY: number; vw: number; vh: number; dpr: number; tier: Tier }
export interface Renderer {
  resize(c: FrameCtx): void;
  draw(c: FrameCtx): boolean;          // false = nothing changed, skip present
  setActive?(active: boolean): void;
  dispose(): void;
}
export interface LayerSpec {
  id: string;                          // a Layer ID from the table above
  zone: ZoneId;
  visibility?: { rootMargin?: string };
  occludedBy?: ZoneId[];
  pacing: "every-refresh" | { computeHz: number; blend: true };
  reducedMotion: "static-frame" | "hide";
  load: {
    hardware: () => Promise<{ create(c: HTMLCanvasElement | OffscreenCanvas, ctx: FrameCtx): Renderer }>;
    software?: () => Promise<{ create(c: HTMLCanvasElement, ctx: FrameCtx): Renderer }>;
  };
  worker?: () => Worker;               // static `new Worker(new URL(...))` literal at the call site
  preload?: { urls?: string[]; warmUp?: (r: Renderer) => Promise<void> };
}
export function useLayer(spec: LayerSpec): RefObject<HTMLCanvasElement>;
```

The contract carries no per-tier resolution or particle-count table. Under the plan's Rule R3, tiers select a rendering path (hardware or software), not a quality level.

## Tools on the reference machine

- Shell: PowerShell 5.1 rules from `AGENTS.md`. Git Bash is also available.
- Codex CLI is installed and signed in, with image generation enabled. If `codex` is not found, refresh `PATH` from the Machine and User environment variables in that shell, then run `codex exec "<prompt>"`.
- `adb` is not installed. P6-02 installs Android platform-tools and updates this line.

## Names added by the briefs

The briefs define these beyond the tables above. Each is created by the task named. Where a brief and this section disagree, fix whichever is wrong in the same commit.

### Scripts

| Script | Does | Created by |
| --- | --- | --- |
| `npm run assets:versions` | Generates content-hash versions for `public/` assets | P1-22 |
| `npm run perf:g5` | The "nothing after the reveal" gate | P3-07 |
| `npm run perf:report` | Builds `docs/perf/REPORT.md` from run data | P6-01 |
| `npm run perf:bench:android` | Benchmark on a phone over `adb` | P6-02 |
| `npm run build:wasm`, `npm run check:wasm` | Build the WASM kernels; verify the committed binary | P5-02 |
| `npm run encode:textures` | Encode GPU-compressed textures | P5-03 |
| `npm run bake:*` | Offline bakes, if P4-12 or P4-14 adopt them | P4-12, P4-14 |

### URL parameters

| Parameter | Effect | Created by |
| --- | --- | --- |
| `?scissorProbe=1` | Paints scissored-away regions magenta, to prove nothing visible is cut | P1-05 |
| `?preloadFail=<pipeline>` | Forces a preload pipeline to fail | P3-01 |
| `?notice=<accel-off\|accel-unavailable\|old-browser\|none>` | Forces a loader notice | P3-05 |
| `?release=1` | Turns on phone memory release | P4-17 |
| `?lift=<names>` | Turns on a prepared quality lift | P4-18 |
| `?gpu=webgpu\|webgl` | Chooses the GPU backend | P5-01 |
| `?wasm=0\|1` | Chooses WASM or JS kernels | P5-02 |
| `?precision=mediump` | Tests shader precision | P5-04 |
| `?sda=0\|1` | Scroll-driven animations on or off | P5-06 |
| `?scroll=native\|wheel` | Test-only feel switch for the wheel damper. `native`: damper off, wheel events are not intercepted. `wheel`: mouse-wheel notches are smoothed, touchpad streams (pixel mode, first event of a gesture under 75 device px) pass through natively. Parsed in `SmoothScrollDamper.tsx` with `parseScrollMode`; no parameter, no change | scroll damper fix |

### Registry and test hooks

| Member | Meaning | Created by |
| --- | --- | --- |
| `__perf.count(name)` and `snapshot().counters` | Named event counts. Reserved prefixes: `compile:`, `link:`, `upload:`, `decode:`, `bake:`, `fetch:`, `commit:` | P0-03 |
| `__perf.sync()`, `__perf.debug()` | Flush worker batches; debug-only worker queries | P0-03 |
| `snapshot().tier`, `snapshot().renderer`, `snapshot().layers[]` | Tier decision, renderer string, per-layer state including `instance` | P0-03, P1-20, P2-06 |
| `__perf.revealed` | Promise resolved when the loader's expansion ends | P3-04 |
| `window.__hooks.freezeCss()` | Freezes CSS animations at the frozen time | P0-05 |
| Worker messages `debugState`, `debugLoseContext`, `cullProbe` | Accepted only when the worker was initialized with `perf: true` (set when `?perf` is on) | P0-03 (`debugState`, `debugLoseContext`), P1-06 (`cullProbe`) |
| `commit:<id>` counters (`studio-root`, `hero-backdrop`, `monolith`, `curtain`) | React commit counts from `CommitProbe` | P1-01 |
| `window.__perfWind` | Wind fluid debug state, only under `?perf` | P1-18 |
| `data-zone` attributes | Mark each zone's root element for tests | P0-02 |
| Registry modules | `core/perfProbe.ts` (synchronous: `PERF_MODE`, `PERF`, `loopProbe`, `task`, `count`, `mark`, `markReady`, `attachWorker`, `installPerf`, `perfState`), `core/perfCore.ts` (hot path: `createProbe`, `LoopProbeFactory`), `core/perfContexts.ts` (`ContextTracker`, `loopToJson`), `core/perfApi.ts` (`startPerfApi`; requested only with `?perf`), `core/perfWorker.ts` (`createWorkerPerf`, `WorkerPerf`) | P0-03 |
| `__perf` before the API chunk loads | Only `mode`, `ready`, `mark`, `count`. `snapshot`, `reset`, `sync`, `debug` exist once `ready` resolves (Hero settled, API chunk loaded, one batch from every attached worker) | P0-03 |
| Registry worker messages | `perf` (batch, at most every 500 ms), `perfFlush`, `perfReset`, `debugState`, `debugLoseContext`; workers accept them only when initialized with `perf: true` | P0-03 |
| Snapshot additions | `workers[].timerSentAt`, `workers[].terminated`, `tasks`, `syncMissing`; worker batches carry `reason` | P0-03 |
| Extra loop IDs | `hero-particles:warm`, `gallery-mountains:paint-queue` (the full table is in `docs/perf/proofs/P0-03.md`) | P0-03 |
| Task IDs | `terrarium:scene-build`, `koi:upload:<unit>`, `gallery-mountains:paint:<n>`, `awards-arena:mineral:grain`, `awards-arena:mineral:<index>`, `footer-ridgeline:gl-init` | P0-03 |
| Worker counters | `debug:state`, `debug:loseContext` | P0-03 |
| Listener counts | The registry does not see removals through `{ once: true }` or an `AbortSignal`. No non-archive Studio code uses either today; a task that introduces one on a counted target must extend the wrap in `core/perfProbe.ts` | P0-03 |
| Test-switch modules | `core/testHooksCore.ts` (no DOM, shared by the page and the workers: `HOOKS`, `HOOKS_ACTIVE`, `setHooks`, `hooksField`, `layerNull`, `clockNow`, `frameTime`, `frameDt`, `isFrozen`, `seedMix`, `NULL_FILL`, `NULL_RGB`, types `TestHooks`, `ForcedTier`); `core/testHooks.ts` (page side, in initial JS: `layerEnabled`, `nullDraw`, `frozenOrigin`, re-exports `HOOKS`); `core/testHooksApi.ts` (loaded only when a switch is present: warnings, the injected style, `window.__hooks`); `core/testHooksWorker.ts` (in every worker: `holdForHooks`, which returns `false` at once when the init message has no `hooks` key, and `workerSeedMix`); `core/testHooksWorkerApi.ts` (`applyWorkerHooks`, loaded by a worker only when switches were sent) | P0-05 |
| Switch plumbing, follow-up 2 | A message to a worker carries switches through `...hooksField()`, which adds no key when no switch is set (replaces `hooksWire`; `installWorkerHooks` and `INERT` are gone). `setMineralSeedMix` passes the seed to mineral synthesis that runs beside the arena engine. `PaintQueue.enqueue` takes the layer as a third argument and `paintQueueForLayer` binds one; fog bakes report as `gallery-fog:paint:<n>`. One element can carry several layers: `data-perf-layer="projects-sheet projects-sky"` is hidden only when all of them are off. `?seed=0` is its own seed | P0-05 |
| Known limits of the switches | `?seed` takes a 32-bit integer: larger values wrap and fractions are cut, without a warning. Under `?only=gallery-sky` and `?only=gallery-fog` the shared bakes and the queue loop still report under `gallery-mountains:*`. Under any `?only=` that leaves the projects section off, the page is 5,184 px shorter | P0-05 |
| `window.__hooks` | `{ hooks, freezeCss?, nullUnsupported? }`; exists only when a switch is present | P0-05 |
| Switch plumbing | Worker init field `hooks?`; DOM markers `data-perf-layer="<id>"` (hidden when the layer is off) and `data-perf-null="<id>"` (flattened under `?null`); console prefix `[test-hooks]`. A new layer must carry the marker and guard the effects that create its contexts, workers, observers, listeners and loops with `layerEnabled(id)` | P0-05 |
| Clocks and randomness | New code reads time through `clockNow` / `frameTime` / `frameDt` and randomness through `seedMix` or a seeded generator, never `performance.now`, `Date.now` or `Math.random` directly in anything that affects pixels | P0-05 |
| Console baseline | The only console entry on a clean load is a 404 for `/_vercel/insights/script.js` on the local server (`BASELINE_CONSOLE` in `tests/studio/test-hooks.spec.ts`) | P0-05 |
| Registry follow-up | Hot path lives in `core/perfLoop.ts` (`createProbe`, `REARM_WINDOW_MS` = 40 ms, `HIST_BUCKETS`); worker side is a shell in `core/perfWorker.ts` plus `core/perfWorkerApi.ts` (`startWorkerPerf`, loaded inside the worker only with `perf: true`). Loop JSON gains `maxIntervalMs` and `resumes`; snapshot gains `staleBatches` and `queueDropped`; batches and `perfReset` carry an `epoch` | P0-03 |
| Interval rule | A loop that never sleeps records every gap. After a sleep, a gap is recorded only if the loop was re-armed within 40 ms of the end of its previous tick; otherwise the tick counts as a `resume`. Whole-page frame pacing is measured by the harness, not by per-loop intervals | P0-03 |
| Registry follow-up 2 | Workers load their registry part 1 s after creation (`LOAD_AFTER_MS`), not at start-up; `WORKER_LOAD_TIMEOUT_MS` 10 s, `API_LOAD_TIMEOUT_MS` 15 s. Snapshot: `registryBlockMs` and `registryReplayMs` per thread (how long the load blocked that thread), `workers[t].loaded`, loops carry `rearms`, `onDemand` and `interval.recentMax`; worker batches may carry reason `"load"`. API: `WorkerPerf.loaded()`, `__perf.queueDropped()`. Report schema 2: `longFrames.recentMaxMs`, `scroll.inView`, `scroll.studioMounted`. Overlay: `mountPerfOverlay(perf, loafWithin)`, tasks `perf-overlay:first-1` to `first-3` | P0-03, P0-04 |
| What a benchmark may trust under `?perf=headless` | Tick counts, intervals, resumes and `registryBlockMs`, provided the chunks are served cacheable and warmed and `syncMissing` is empty. Check `registryBlockMs` per thread on every run. Not yet: long-frame counts across `reset()` (a long frame that began before the reset is counted after it), the input-driven label (`onDemand`), `ready` as proof that every worker reports, and the Awards synthesis finish time when the registry chunk is slow | P0-03 |
| `sync()` at page top | Poll `__perf.sync()` until `snapshot().syncMissing` is empty; koi and monolith workers can miss the first sync | P0-03 |
| Hiding canvases in a screenshot | Use an injected style (`canvas { visibility: hidden }`), not Playwright's `mask`: a full-viewport canvas makes the mask cover the whole frame | P0-03 |

### Test layout

| What | Where | Created by |
| --- | --- | --- |
| Shared test helpers (`cdp.ts` with `layerStats` and `memoryStats`, `network.ts` with `isIgnoredRequest`) | `tests/support/` | P0-02, P0-06 |
| Static guards | `tests/guards/`, `eslint-rules/` | P0-09 |
| Playwright configs | `playwright.studio.config.ts`, `playwright.unit.config.ts` | P0-02, P0-09 |
| Playwright projects | `studio`, `studio-phone`, `studio-gpu`, `visual`, `visual-phone`, `perf` | P0-02 |
| Tags | `@phone` (phone emulation), `@gpu` (headed, real GPU; per-task perf specs `tests/studio/*-perf.spec.ts`) | P0-02 |
| "Before" captures for a task | `test-results/<ID>/before/` (not committed) | P0-07 |
| Budgets | `docs/perf/baseline/budgets.json` | P0-09 |
| Machine-wide lock | `tests/perf/machine-lock.mjs`; lock file `portfolio-perf-machine.lock` in the OS temp directory; env `PORTFOLIO_MACHINE_LOCK_HELD` | P0-02 |
| Generated guard files (regenerate by tool after merging the latest branch; never hand-edit or hand-merge) | `eslint-rules/perf-ratchet-baseline.json`, `tests/unit/css-cost-baseline.json`, `tests/studio/__snapshots__/*.json` | P0-08, P0-09 |
| Environment variables | `STUDIO_CHROME_ARGS`, `PERF_SERVE_SKIP_BUILD`, `STRUCTURAL_UPDATE`, `VISUAL_UPDATE`, `VISUAL_ANCHORS`, `VISUAL_PROFILE` | P0-02, P0-07, P0-08 |
| Extra profile names | `software-swiftshader`, `weak-gpu@2x`, `weak-gpu@4x` | P0-06 |
| Machine-lock API | `tests/perf/machine-lock.mjs` exports `acquire`, `release`, `acquireUnlessHeld(label)` (use this one in the `perf:*` and `test:visual:update` scripts), `lockHeldByParent`, `readLock`, `isPidAlive`, `LOCK_PATH`, `LOCK_FILE_NAME`, `LOCK_HELD_ENV` | P0-02 |
| Process helpers | `tests/perf/process-utils.mjs` exports `REPO_ROOT`, `NEXT_BIN`, `killTree` (stop a process this script started, by PID) | P0-02 |
| View helpers | `tests/support/views.ts` exports `ViewId`, `openView`, `versionTrigger`, `versionMenuItem`, `viewMarker`, `openVersionMenu`, `switchView` | P0-02 |
| Zone helpers | `tests/support/zones.ts` exports `ZONE_IDS`, `ZoneId`, `zoneLocator`; each zone root carries `data-zone="<zone id>"` | P0-02 |
| Network helpers | `tests/support/network.ts` exports `IGNORED_REQUEST_PATTERNS`, `isIgnoredRequest` (the analytics script request is ignored, ruling O4) | P0-02 |
| Legacy Playwright project | `dev` in `playwright.config.ts` (dev server on port 8422, views v0 to v2) | P0-02 |
| Entry curtain selector | `[data-entry-curtain]` | P0-02 |
| Gates skip rule | `npm run gates` skips a step whose implementation file has not landed yet; the map is `SCRIPT_REQUIRES` in `tests/perf/gates.mjs` | P0-02 |
| Project listing | `npx playwright test -c playwright.studio.config.ts --list --reporter=json` lists all six projects; plain `--list` shows only projects that have tests | P0-02 |

### Modules

| Module | Purpose | Created by |
| --- | --- | --- |
| `heroSignals.ts` (later `sections/hero/heroSignals.ts`) | Hero ready, settled and paused signals; `runAfterHeroSettledIdle` | P1-01 |
| `core/tierClassify.ts` | Worker-safe renderer classification. The `Tier` type lives in `core/tier.ts`; `core/layer.ts` re-exports it | P1-20 |
| `core/assetUrl.ts`, `core/assetVersions.generated.ts`, `scripts/asset-versions.mjs` | Versioned `public/` URLs | P1-22 |
| `core/inputCoalescer.ts` | One pointer message per frame per worker | P1-19 |
| `CustomWindCursorImpl.tsx` | Lazy-loaded wind cursor body | P1-18 |
| `awards/awardsPrewarm.ts` (`requestAwardsPrewarm`) | Awards setup entry the loader calls | P1-16 |
| `sections/hero/occlusion.ts`, `sections/monolith/occlusion.ts` | Per-layer cover points (`HERO_FOG_COVER`, `HERO_CLOUDS_COVER`, `FEATURED_COVER`, `KOI_SOFTWARE_ACTIVE_FROM`) | P2-05 |
| `core/wave.ts` | The wave function shared by every shader that clips against it | P4-05 |
| `core/lifts.ts` | Flags for prepared quality lifts | P4-18 |

### Contract refinements (P2-01 to P2-06)

The provisional contract above gains these. P2-06's brief is the full definition.

- `STAGE` gains `heroSentinelLvh`, `featuredSoftwareCoverVh`, `heroFogCoverVh`, `heroFogSoftwareCoverPx`, `heroCloudsCoverVh`, `heroParallaxPointerCutoffVh`, `galleryBands` and `dprCap`. `STAGE_CLASS` holds the Tailwind class strings.
- Viewport: `docHeight`, `bodyHeight`, `measureDocHeight()`.
- Hub: `onScroll`, `addLoop`, `nextFrame`, `yieldFrame`, `yieldIdle`, `onInputFlush`, `requestInputFlush`, `onMeasure`, `setScrollDriver`, `wakeDriver`, `getScrollY`. Frame order: scroll driver (the damper), one `scrollY` read, input flush, zones, scroll subscribers, loops, one-shots.
- Zones: `ZoneId` gains `"viewport"`. `coversAt(g, { vp, tier })`. `Occluder` is `{ zone, coveredAt, strict? }`. `ActiveFrom`, `watchActiveFrom`, pooled `watchVisibility`.
- Layers: `FrameCtx` gains `cssWidth`, `cssHeight`, `frame`, `refreshMs`, `reducedMotion`; `t` is the rAF timestamp. `draw` returning `false` skips the present and keeps the loop running. `LayerHost` (`wake`, `sleep`, `emit`). `create(surface, ctx, host, init)`. `LayerSpec` gains `surface: "dom"`, `visibility.threshold`, `visibility: "none"` (no viewport gate), `activeFrom`; `worker` is `(tier) => Worker | null`; `load.software` may be `"none"`. `UseLayerOptions`: `enabled` (a start gate), `instance`, `parked`, `active`, `visibilityTarget`, `init`, `initTransfer`, `onEvent`. `LayerHandle` has `park` and `unpark`. `getLayerHandles(id)`, `useDomLayer`. One layer ID may be mounted by two specs with distinct `instance` values (footer wipe and canvas; terrarium canvas and software prism). `window.__hooks.getLayers()` (P2-20) lists registered layers for the contract tests and the preload orchestrator.
- Worker messages use `__rt` keys. Reserved `type` values: `preload:warm`, `preload:warmed`, `preload:failed`. `begin` passes through to the renderer.
- P4-01 adds `BlendRenderer` for compute-then-blend, `FrameCtx.refreshHz` and `FrameCtx.tAbs`, the modules `core/pacing.ts` and `core/gl/timer.ts`, and the registry counters `refreshes`, `presented`, `skippedStatic`, `computed` and `overrides`.
- P4-08 adds `core/governor.ts` (which surfaces may present). P4-05 adds the test parameter `?wave=<variant>`.
- P4-17 adds `Renderer.release`, `Renderer.rebuild`, `Renderer.memory()` and the `RELEASE_FAR_LAYERS` switch (off by default).
- Inline one-shot `requestAnimationFrame` calls in ports are marked `// one-shot-raf` and converted in P2-19.

## Floor files and budgets

Every floor proof (`docs/perf/floors/<layer-id>.md`) uses these headings, in this order, so the challenger round (P4-19) can read them all the same way:

1. `## Isolated cost`
2. `## Trivial-fill baseline`
3. `## Gap ledger`: each item with its experiment and measured result, failed experiments included
4. `## Challenger (P4-19)`: empty until P4-19
5. `## Software path`: optional, written by P4-16, with the same four parts as `###` headings
6. `## Lifts`: optional, written by P4-18
7. `## Accepted`: stamped by P4-19

P4-19 also writes `docs/perf/floors/SUMMARY.md` and `docs/perf/floors/whole-page.md`.

**Budget unit.** Per-layer budgets in the Phase 4 briefs are milliseconds per frame at p99 on the `uncapped` profile: GPU time plus main-thread time attributable to the layer. Worker CPU time is a separate per-thread budget and is not added to an anchor's sum. The per-anchor sums live in P4-19. All budgets are proposals until the Phase 0 baseline (P0-10) revises them.

## Static guards (P0-09)

Ruling O11 in [`../DECISIONS.md`](../DECISIONS.md) governs these. Proof and per-file ceilings: [`../proofs/P0-09.md`](../proofs/P0-09.md).

| Guard | Where | Run by |
| --- | --- | --- |
| Lint ratchet `perf/ratchet`: per-file counts of frame callbacks, scroll listeners and layout reads may not rise | `eslint-rules/perf-plugin.mjs`, ceilings in `eslint-rules/perf-ratchet-baseline.json` | `npm run lint` |
| Hot-path rule `perf/no-layout-read-in-hot-path` | `eslint-rules/perf-plugin.mjs` | `npm run lint` |
| CSS cost counts (`willChange`, `mask`, `backdrop`, `filterBlur`, `infiniteAnimation`) | `tests/unit/css-cost.test.ts`, ceilings in `tests/unit/css-cost-baseline.json` | `npm run test:unit` |
| GPU tier table | `tests/unit/gpu-tier.test.ts` (calls the real `detectGpuTierFromContext`) | `npm run test:unit` |
| Bundle and asset budgets | `tests/guards/budget.mjs`, budgets in `docs/perf/baseline/budgets.json` | `npm run gates -- "npm run perf:budget"` (needs a build) |

- **Regenerate, never hand-edit:** `node eslint-rules/collect-baseline.mjs` (add `--check` to verify only) and `npm run gates -- "node tests/guards/budget.mjs --write" "npm run perf:budget"`. Both are deterministic. `--write` only lowers a budget.
- **Budget item IDs:** `initial`, `three`, `worker:<face|face-sw|monolith|koi|wind|arena|mineral>`, `on-demand:<perf-api|perf-contexts|perf-worker-api|test-hooks-api>`, `worker-entry-total`, `studio-total`, `all-static-js`, `public/<path>`. An on-demand module found in the first download fails the budget. A marker that matches no chunk, or the wrong number of chunks, fails.
- **A task that reduces a size or a count lowers the ceiling in the same commit.**
- **Unit runner:** `playwright.unit.config.ts`; no browser, no server, about 30 s.
- **Known limits until the P0-09 follow-up lands** (verifier findings): the hot-path rule does not follow calls; regenerating the lint baseline accepts increases; a file moved into `core/` leaves the ratchet; the CSS patterns miss most Tailwind and shorthand forms; `--raise` records no reason.

## Diagnostics overlay (P0-04)

Proof: [`../proofs/P0-04.md`](../proofs/P0-04.md).

- **Modules:** `core/perfOverlay.ts` (`mountPerfOverlay`, `OVERLAY_MARKER`) and `core/perfReport.ts` (`buildReport`, `formatReport`, `REPORT_SCHEMA`, `COMMON_RATES`). `core/perfApi.ts` imports the overlay on demand and exports the types `PerfSnapshot` and `PerfApi`. The overlay loads only with `?perf`, never with `?perf=headless`.
- **DOM marker:** `[data-perf-overlay="perf-overlay-v1"]`, plain DOM in a shadow root.
- **Its own loops:** `perf-overlay:raf` (every frame while open, 2 per second while minimized) and `perf-overlay:tick` (1 Hz), under layer `diagnostics`. Subtract them from any measurement taken with the overlay open; benchmarks use `?perf=headless`, where the overlay adds nothing.
- **Report schema 1 keys:** `schema, date, build, browser, os, display, device, memory, contexts, totals, loops, longFrames, scroll{zone,under,scrollY}, switches, registry`. The report never contains the URL, user agent, referrer, cookies, storage, locale, time zone or any text from the site. The most identifying field is `device.renderer` (the GPU string).
- **Tests:** `tests/studio/perf-overlay.spec.ts`, log prefix `[perf-overlay]`.
- **Registry listener count:** about one load in eight counts 428 listeners instead of 290, because React attaches its 138 root listeners before or after the registry installs. Do not assert on the absolute count until P0-03 follow-up 2 lands.
