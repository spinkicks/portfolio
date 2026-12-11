> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## 1. Verdict
No. The current benchmark cannot detect the reported lag, and as written it probably cannot run at all. It measures the **v2 Synthwave** view, not Studio v3. It drives that view through button names ("Terminal view" / "Synthwave layout") that no longer exist anywhere in `app/`. Its only assertion is `p95 > 0`, and it reads main-thread rAF on a fast desktop, against a dev server, in headless mode. Studio has no frame instrumentation of its own: workers post no frame counters, and there is no overlay and no field telemetry. **The single most important missing piece is a shared, zero-cost-when-off frame/loop registry.** Every main-thread loop and every worker would report ticks, frame times and active state into it. A diagnostics overlay (`?perf`), the Playwright budget and idle tests, and optional field data would all read from it. Without it, nothing can see the worker canvases, which is where most of the rendering happens.

## 2. Part 1 findings (verified unless marked)

**What the benchmark does (`tests/animation-lag-benchmark.spec.ts`)**
- Header comment, `:2-3`: "Not a CI gate".
- Viewport is 1440×900 (`:7`). It scrolls to 3vh (`:88-90`), warms up for 1.2s, then samples for 2.5s (`:8-10`).
- It switches to Synthwave and the "Sunset Drive" backdrop (`:12-24`, `:84-86`).
- `measureRafP95` (`:26-56`) records rAF-to-rAF deltas on the main thread and computes p95 and mean. It ignores p99, max and dropped frames.
- `measureShaderFps` (`:58-77`) reads `data-shader-frames` from the *first* `<canvas>`. That attribute exists only in `ShaderScene.tsx` (v1/v2 code) and only when `NODE_ENV !== "production"` (`ShaderScene.tsx:37`).
- It then repeats both measurements with the grain CSS animation disabled (`:96-101`).
- Baseline numbers are hard-coded and printed but never compared (`:107-111`). Output is a single `console.log("ANIMATION_LAG_BENCHMARK", …)` line (`:126`). The only assertion is `rafP95Ms > 0` (`:127`).
- No tracing, no CDP, no LoAF, no throttling, no launch args.

**Test conditions (`playwright.config.ts`)**
- `channel: "chrome"` (`:7`). No `headless: false`, so it runs headless (Playwright's default).
- No GPU or ANGLE flags.
- The web server is `npm run dev` (`:10`). That means unminified React dev mode with StrictMode double-mounts, so absolute numbers are inflated.

**Stale selectors (verified; failure at runtime inferred, not run)**
- Grep finds no "Terminal view", "Synthwave layout" or "Sunset Drive"-as-button labels in `app/components`. The current switcher uses labels like "Switch to v2 (Synthwave)" behind an expand trigger (`VersionSwitcher.tsx:84-90`, `:153-157`).
- The same stale `openSynthwave` / "Terminal view" pattern appears in `default-layout.spec.ts:15`, `mobile-hero-geometry.spec.ts:18-30`, `scroll-behavior.spec.ts:8-20`, `crt-material.spec.ts:40-41` and `content-parity.spec.ts:80-103`.
- `default-layout.spec.ts:8` still asserts "fresh visits default to synthwave", but `page.tsx:26` defaults to `"studio"`.
- So I infer most browser specs, including `test:parity`, are currently red.

**What a fast headless desktop can and cannot tell you (inference, backed by sources in §3)**
- Headless Chrome disables the GPU by default, so WebGL lands on SwiftShader, on WARP, or fails. It is neither "fast desktop GPU" nor "weak iGPU".
- rAF deltas on the main thread only show main-thread jank. OffscreenCanvas workers run their own rAF and commit frames on their own. A worker that falls to 20 fps leaves main rAF at a perfect 16.7 ms.
- It tells you nothing about:
  - fill-rate limits on integrated GPUs (a 1440p/4K laptop panel at DPR 1.5 across up to 5 contexts)
  - phone tile-based (TBDR) GPU bandwidth
  - thermal throttling, which needs minutes of sustained load
  - GPU memory / VRAM pressure or Safari tab kills under memory pressure
  - GPU-process contention across contexts
- CDP CPU throttling slows the renderer main thread and not the GPU process ([Chrome blog](https://developer.chrome.com/blog/devtools-grounded-real-world)). I could not confirm whether it throttles dedicated workers; a 2016 Chromium review ([CL](https://codereview.chromium.org/2399883005)) suggests not. Treat worker cost as **unthrottled** until a probe test shows otherwise.

**A likely root cause the measurement would have hidden (verified code, inferred impact)**
- `gpuTier.ts:14-15` classifies tiers by renderer-name regex only. Intel Iris Xe, AMD "Radeon Graphics" APUs, Adreno 6xx/7xx, Mali-G and "Apple GPU" all fall through to `"high"`.
- There is no runtime demotion based on measured frame time (grep for adaptive / deviceMemory / hardwareConcurrency finds nothing).
- So the phone and weak-laptop users who complained very likely get full high-tier effects. Any diagnostics must show tier, renderer string and the reason for the tier.

**What CI runs and what is not covered**
- `.github/workflows/ci.yml:36-43` runs typecheck, lint and build only. No Playwright is installed or run.
- `eslint.config.mjs` contains only Next's stock configs. `tsconfig.typecheck.json` excludes `tests`, so tests are never typechecked.
- Unit tests (`scroll-clock`, `shadertoy-runtime`, `terminal-commands`) cover v1/v2 logic only.
- **Studio v3 has zero tests:** no visual regression, no software tier, no mobile viewport, no idle-cost checks, no worker or context counts, no bundle budget.
- Baseline counts in `app/components/studio` (excluding `archive/`), which matter for ratchets:

| Pattern | Hits | Files |
|---|---|---|
| raw `requestAnimationFrame(` | 86 | 26 |
| `addEventListener("scroll"` | 15 | 12 |
| `getBoundingClientRect` | 24 | 13 |
| `will-change` | 30 | 9 |
| mask-image | 9 | 4 |
| `new Worker(` | 8 | 6 |

## 3. Part 2 protocol (ordered)
1. **Measure a production build:** `next build` then `next start` on a separate port; never `next dev`. Add a `?perf` flag that is read once at boot.
2. **Build the instrumentation core**, `studio/core/perfProbe.ts`.
   - Each loop registers `{id, zone, kind: raf|worker|gl}`.
   - When off, the hot path is a single `if (PROBE)` branch on a const.
   - When on, workers tally ticks, draw calls and frame-time histograms (fixed 1 ms buckets, no allocation). They send a batch at most every 500 ms over the existing `postMessage` channel, or over a separate `MessageChannel` port.
   - The main thread adds `PerformanceObserver` for `long-animation-frame` (Chrome 123+; reports only frames over 50 ms) and `event` (INP-style input delay), plus `document.hidden` and scroll zone.
   - Expose `window.__perf.snapshot()` for Playwright.
3. **Run a profile matrix through Playwright with CDP** (`page.context().newCDPSession(page)`):
   - **A — "fast":** headed, real GPU, DPR 1.
   - **B — "weak laptop proxy":** headed, real GPU, viewport 1920×1080 at `deviceScaleFactor: 2` (fill-rate stress; this is the only honest GPU lever), plus `Emulation.setCPUThrottlingRate {rate: 4}` for main-thread cost.
   - **C — "no hardware acceleration":** `--disable-gpu`. On current Chrome, WebGL then either gets WARP or no context, and both should map to `software`; assert that. Also run `--use-angle=swiftshader --enable-unsafe-swiftshader` explicitly, because the automatic SwiftShader fallback is deprecated and opt-in from about Chrome 139 ([blink-dev intent](https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM), [Chromium SwiftShader doc](https://chromium.googlesource.com/chromium/src/+/798e59c5275d4131797e8ea2e96e6c6000256b58/docs/gpu/swiftshader.md)).
   - **D — "phone layout":** `devices['Pixel 7']` with touch, `hasTouch`, DPR 2.6 and CPU ×6. This only exercises layout, touch paths and tier branches; it is **not** phone performance.
   - **Network:** `Network.emulateNetworkConditions` (Fast 4G) only for loader and curtain timing.
   - Confirm the active backend per run by reading `UNMASKED_RENDERER_WEBGL` into the report ([GPU in headless](https://chromium.googlesource.com/chromium/src.git/+/lkgr/docs/gpu/using-gpu-hardware-in-headless-chrome.md)).
4. **Drive scrolling deterministically.**
   - Use `page.mouse.wheel` in fixed steps through six named scroll anchors, with a hold of 3 s at each.
   - The input must go through `SmoothScrollDamper`; `scrollTo` bypasses the real path.
5. **Collect a trace per run** (`Tracing.start` with `devtools.timeline`, `disabled-by-default-devtools.timeline`, `viz`, `cc`, `gpu`, `disabled-by-default-memory-infra`).
   - Count `PipelineReporter` dropped and partial frames ([Perfetto/Chromium jank docs](https://chromium.googlesource.com/chromium/src.git/+/main/docs/speed/debug-janks.md)).
   - Caveat (inference): `PipelineReporter` describes the page's main compositor frame, so worker canvas updates may not appear there as "dropped". Per-worker counters stay the ground truth.
6. **Profile GPU time on the dev machine only**, using `EXT_disjoint_timer_query_webgl2` behind `?perf=gpu`.
   - Absent on Chrome Android, Safari/iOS and Firefox; on desktop Chrome, MDN/caniuse data is inconsistent ([caniuse](https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2)).
   - Whether it is exposed inside OffscreenCanvas worker contexts: unverified; feature-detect.
7. **Measure on a real Android device.**
   - USB debugging, then `adb forward tcp:9222 localabstract:chrome_devtools_remote`, then `chromium.connectOverCDP`. Alternatively Playwright's experimental `_android` API.
   - Hold each anchor for 60 s+ to expose thermal throttling. Run the same matrix and traces.
8. **Measure on iOS:** Safari Web Inspector over cable, with a manual Timelines recording. It cannot be automated from Playwright; WebKit-on-desktop is not iOS. Rely on the `?perf` overlay.
9. **What a non-technical friend can send back.**
   - `site/?perf` shows tier, renderer string, tier reason, DPR, viewport, active loops, and p50/p95/p99 frame time per zone for main and each worker, plus LoAF count.
   - A **"Copy report"** button copies JSON.
   - Also ask for a screenshot of `chrome://gpu` or `opera://gpu`, checking "Hardware acceleration" and the WebGL renderer.
10. **Field data (optional, opt-in by sampling).**
    - On `pagehide`, send one compact event via `@vercel/analytics` `track()` with tier, a renderer family bucket (not the raw string), p95 per zone and LoAF count.
    - Sample about 5%. No identifiers.

## 4. Part 3 guardrails

| Guard | What it catches | How it is implemented | CI or local | Flake risk | Effort |
|---|---|---|---|---|---|
| Tier classification table test | New weak GPU strings classified as high | Unit test feeding real renderer strings to `detectGpuTierFromContext` | CI | None | S |
| Idle means zero | A loop that keeps ticking offscreen, occluded or in a hidden tab | At each anchor, assert `__perf` tick deltas of 0 for every off-zone id. Hidden tab via CDP `Emulation.setFocusEmulationEnabled` and `Page.setWebLifecycleState {state:"frozen"}`, or `visibilitychange` | CI (software GL is fine; it counts ticks, not time) | Low | M |
| Structural counts per anchor | Context, canvas or VRAM creep | `__perf` registry plus a wrapped `getContext` hook in `?perf`. Assert live GL contexts ≤ N, active loops ≤ N, Σ(canvas w×h) ≤ budget. Add `LayerTree.enable` → `layerTreeDidChange` count and `Performance.getMetrics` (JSHeapUsedSize) | CI | Low to medium | M |
| Software-tier smoke | WebGL creeping into the zero-WebGL path | `--disable-gpu`: assert tier is `software`, 0 WebGL contexts, full scroll completes, no console errors | CI | Low | S |
| Per-zone frame budget | Real frame regressions | Profiles A and B. Run 5 times and take the median of p95 per zone per thread. Fail if more than 15% and more than 1 ms worse than a committed `perf-baseline.json`. Never use absolute thresholds in CI | Local or self-hosted runner with a GPU | High in CI, medium locally | L |
| ESLint `no-restricted-syntax` / `no-restricted-properties` | Layout reads, raw rAF, raw scroll listeners | Add a flat-config block for `app/components/studio/**` (ignoring `archive/**`) with selectors such as `CallExpression[callee.name='requestAnimationFrame']`, `MemberExpression[property.name=/^(getBoundingClientRect\|offsetHeight\|scrollHeight\|getComputedStyle\|elementFromPoint)$/]`, and `CallExpression[callee.property.name='addEventListener'][arguments.0.value='scroll']`. Allowlist via `files`/`ignores` for core infra; existing hits use `eslint-disable-next-line` with a reason (a ratchet). True "inside a hot loop" detection needs a small custom rule; the pragmatic version is a ban plus allowlist | CI | None | S–M |
| CSS cost lint | mask-image, backdrop-filter, filter, permanent will-change | Same ESLint block for inline `style` keys (`Property[key.name=/^(maskImage\|WebkitMaskImage\|backdropFilter\|willChange\|filter)$/]`), plus a grep test over Tailwind class strings and `.css` (`mask-`, `backdrop-blur`, `will-change`) with a committed count baseline | CI | None | S |
| Bundle and asset budget | Fat initial JS or workers | After `next build`, a node script reads `.next/` chunk sizes; budgets on gzip size for `/` first-load JS, each worker chunk, and the largest `public/` image (bytes and pixels) | CI | None | S |
| Visual regression | Optimizations that change the look | `?freeze=<t>&seed=1`: every loop uses `probe.time()` (fixed t), seeded PRNGs, renders one frame, then posts `frozen` to the main thread. `toHaveScreenshot` per anchor, high tier (local, GPU) and software tier (CI baselines on Linux), with `maxDiffPixelRatio` of about 0.01. Playwright's `animations:"disabled"` does not freeze canvas or worker frames | Software in CI, high tier local | Medium (GPU and driver pixel variance) | L |
| Fix existing specs | Tests that cannot pass today | Update selectors to the `VersionSwitcher` labels and the Studio default; add Playwright to CI | CI | — | S |

Proposed npm scripts:
- `test:unit`
- `test:studio` (idle, structural, software, mobile layout; CI)
- `test:visual` and `test:visual:update`
- `perf:budget` (bundle; CI)
- `perf:bench` (profiles A–D, local, writes JSON)
- `perf:bench:android` (`connectOverCDP`)
- `perf:baseline:update`

Playwright config: use a `webServer` running `next start` on a separate port, and split into projects (`ci`, `local-gpu`).

## 5. Critique of the plan's Phase 0 (lines 58-80) and Section 12 (lines 253-272)

**Keep**
- The "Measured Bottleneck Attribution Table" gate (`:70`).
- p50/p95/p99 instead of averages (`:60`).
- The three-profile idea (desktop / mobile / software, `:66-69`).
- The unexplored areas list (`:72-80`), especially bundle size and assets.

**What will not work as written**
- `"LoAF > 2 ms"` (`:20`, `:65`, `:268`): LoAF only reports frames over 50 ms, and the threshold is not configurable.
- The per-pass `EXT_disjoint_timer_query` HUD (`:64`) is unavailable on the users' devices (Android, iOS, likely Opera on Windows), so it cannot be the attribution source.
- `p99 ≤ 4.16 ms` at 240 Hz and `--disable-frame-rate-limit` (`:67`, `:269`) measure throughput on the owner's GPU and say nothing about the complaints. Headless vsync is synthetic.
- "Bounded VRAM" on mobile emulation (`:68`, `:270`): Playwright has no GPU memory API, and desktop emulation is not a phone.
- `--disable-gpu` alone (`:69`): on Chrome 139+ it yields WARP or no WebGL. Name both paths and assert the tier.
- Section 12 runs `npm run benchmark:animation-lag`, which measures v2 with stale selectors, and `test:parity`, which is likely broken. Neither guards Studio.
- "Design & Parity Gate" (`:272`) has no tooling.
- The `v0` switcher mention conflicts with AGENTS.md (v1/v2/v3).

**What is missing**
- Main-thread vs worker attribution and per-worker counters.
- Idle-zero tests.
- A throttle profile plus a large-viewport, high-DPR fill-rate proxy.
- Measuring a production build.
- Repeated runs with medians and relative tolerances.
- Real-device protocol, the friend-facing `?perf` report, and field data.
- CI wiring (Playwright is absent from `ci.yml`).
- Auditing tier-classifier accuracy and adding runtime frame-time demotion. I think this is likely the biggest real-user lever.

## 6. Uncertainties
- **Verified:** all `file:line` facts above, that the selectors are stale (by grep), and the CI contents.
- **Not run:** the specs. That they fail is inferred, not observed.
- **Unconfirmed:**
  - whether CDP CPU throttling affects dedicated workers (needs a probe)
  - whether `EXT_disjoint_timer_query_webgl2` is exposed in OffscreenCanvas worker contexts and on Windows Chrome or Opera today
  - whether `PipelineReporter` reflects worker OffscreenCanvas commits
  - the exact Chrome version where the SwiftShader fallback becomes opt-in on Windows (sources point to around 139, with WARP replacing it)
- Whether the reporting Opera user had hardware acceleration off is unknown. The `opera://gpu` screenshot would settle it.

Sources:
- [Chrome blog: CPU throttling does not touch the GPU process](https://developer.chrome.com/blog/devtools-grounded-real-world)
- [Chromium CL on throttling worker targets](https://codereview.chromium.org/2399883005)
- [blink-dev: Intent to Remove SwiftShader Fallback](https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM)
- [Chromium SwiftShader doc](https://chromium.googlesource.com/chromium/src/+/798e59c5275d4131797e8ea2e96e6c6000256b58/docs/gpu/swiftshader.md)
- [GPU hardware in headless Chrome](https://chromium.googlesource.com/chromium/src.git/+/lkgr/docs/gpu/using-gpu-hardware-in-headless-chrome.md)
- [Chrome: WebGPU/WebGL in headless testing](https://developer.chrome.com/blog/supercharge-web-ai-testing)
- [Chromium debug-janks (PipelineReporter)](https://chromium.googlesource.com/chromium/src.git/+/main/docs/speed/debug-janks.md)
- [caniuse EXT_disjoint_timer_query_webgl2](https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2)
- [web3dsurvey timer query availability](https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2)