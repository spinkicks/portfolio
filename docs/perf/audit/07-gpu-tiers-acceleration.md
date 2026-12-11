> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## 1. Verdict
The site picks a tier once, from a GPU-name match that only recognises a handful of old Intel and AMD chips plus software renderers. Almost every phone and most current integrated GPUs come out as `"high"`: every iPhone, Iris Xe, recent Ryzen laptop chips ("AMD Radeon(TM) Graphics") and every Adreno. Phones only get a lower particle count (52k instead of 90k) and DPR caps of 1.25–1.5. Nothing measures frame time at runtime. Up to 9 WebGL contexts stay alive for the life of the page, because `loseContext()` is only called on the detection probe (`gpuTier.ts:76`). The software pipeline is thorough, but it only switches on when WebGL is actually software or missing. It cannot help an Opera GX CPU limiter, a weak integrated GPU or a mid-range phone. Those cases need a frame-time governor, not better name matching.

## 2. What the code does today (verified by reading the code)

### Effect × tier
"Mobile" only changes the particle count, the Projects sky (desktop-only animation) and the wind cursor (off without a fine pointer). Everything else is the same on phones.

| Effect | high | low | software |
|---|---|---|---|
| Hero particles (`particleEngine.ts:683-689,943`; `worker.ts:101-108`) | 90k, or 52k if width <768 (`FaceParticleStage.tsx:277`); DPR ≤1.5; **no frame-rate cap while active** (runs at 144/240Hz on fast monitors), 32ms when idle | 42k, DPR 1.0, 16ms active / 40ms idle | Separate Canvas2D worker (`FaceParticleStage.tsx:68`), 20k (`softwareFaceWorker.ts:6`), 32ms, no wisps |
| Valley fog (`HeroBgD02AlpineHills.tsx:28-30,502-512`) | ≤480×160, 32ms | ≤360×120, 42ms | Canvas2D ≤320×100, 66ms; parallax off (`:316`) |
| Clouds (`CloudShader.tsx:43,810-818,866`) | Scale 0.48, max width 960, 32ms | 0.36 / 640, 48ms | Static Canvas2D sprite paint, CSS masks removed (`:735`) |
| Wave meniscus (`NovapharmWaveOverlay.tsx:484-492`) | 0.75 of CSS size, main thread | 0.6 | Canvas2D strip |
| Koi pond (`asciiKoiPondWorker.ts:56,1433,1779`) | DPR 1.25, 15.5ms | 1.0, 32ms | Main-thread Canvas2D at 0.45 scale, max width 640, 40ms (`softwareKoiPond.ts:30,322`) |
| Terrarium (`monolithWorker.ts:191,221,412`) | DPR 1.25, MSAA on, 15.5ms | 1.0, no MSAA, 32ms | CSS 3D `SoftwareVitrine3D` |
| Awards stones (`awardsArenaWorker.ts:322,342-349`) | DPR 1.5, MSAA on; 20 `MeshPhysicalMaterial`s at every tier | 1.0, no MSAA | `softwareMineralArena` Canvas2D on the main thread |
| Wind cursor (`windFluidWorker.ts:725-735`) | Simulation 96, dye 512, 10 iterations, 13.5ms | 64, 6 iterations, 32ms | **Removed entirely** (`CustomWindCursor.tsx:430`) |
| Ridgeline footer (`RidgelineDitherFooter.tsx:406,959`) | WebGL2, 32ms idle | **Same as high** | Canvas2D, 55ms |
| Projects / Gallery skies (`StudioFeaturedH2.tsx:90,198,597`; `kozoAndSkySprites.ts:936,970`) | Scale 0.75, 15.5ms | **Same as high** | Scale 0.5, 66ms, skew off |
| Smooth-scroll damper (`SmoothScrollDamper.tsx:127`) | On with a fine pointer | On | Off |

Effects that ignore the tier: watercolor mountains and fog in `StudioGalleryBackdrop`, `ConwestEditorialSection`, `StudioExperienceP3`, `StudioArchiveM3`, and the clip-path wipe in `MonumentRidgelineFooter`. `low` and `high` are also identical for the Ridgeline footer and both sky canvases.

A doc mismatch: `docs/ARCHITECTURE.md` says fog and clouds run at 60Hz, but the code uses 30Hz.

### How the regexes classify GPUs (`gpuTier.ts:11-15`)
The two regexes are applied to the unmasked renderer string.

| GPU | Result | Right? |
|---|---|---|
| Intel UHD 620 / 630 / 770, including the ANGLE D3D11 string | low | Yes |
| **Intel Iris Xe** ("Intel(R) Iris(R) Xe Graphics") | **high** | Wrong |
| Vega 8 ("Radeon(TM) Vega 8") | low | Yes |
| **Ryzen 5000/7000 APUs reporting "AMD Radeon(TM) Graphics"** | **high** | Wrong |
| Radeon 680M | high | Borderline |
| MX150 | low | Yes |
| GTX 1050 (`gt` must be followed by a digit) | high | Acceptable |
| Apple M-series | high | Yes |
| **Safari "Apple GPU"** (every iPhone and iPad, old or new) | **high** | Wrong for older devices |
| **Adreno**: Chrome reports "Adreno (TM) 6xx", and `adreno\s*[34]` cannot match across "(TM)", so this branch is dead code | **high** | Wrong |
| **Mali-G52 / G57** (only `mali-4` is matched) | **high** | Wrong |
| G78 | high | OK |
| PowerVR | always low | Yes |
| Firefox sanitized strings | Intel buckets hit `intel.*hd graphics`; "Mozilla" (resistFingerprinting) | Intel OK; "Mozilla" → high, wrong |
| Brave's generic string | high | Wrong |

So yes, budget Androids with Adreno 610 or Mali-G52, and every iPhone, get the near-desktop workload.

False positives from `warp|software`: I know of no real GPU whose name contains them, so the risk is low but avoidable. Match `microsoft basic render` instead. The larger issue is that an empty renderer string becomes `"software"` (`:32`), while an exception becomes `"high"` (`:40`).

### Runtime adaptation
- **Frame time:** None. No governor, no dynamic resolution, no shedding (grep found nothing). The only runtime piece is refresh-rate calibration for the particles (`worker.ts:168-187`).
- **`webglcontextlost`:** Every surface handles it (`preventDefault`, stop, rebuild on restore). None lowers its tier or tells the main thread.
- **iOS Low Power Mode, battery, `deviceMemory`, `hardwareConcurrency`:** Not handled anywhere.
- **`prefers-reduced-motion`:** Handled well. Effects render a single static frame and the wind cursor is disabled.

### The software pipeline
- **Trigger:** The probe asks for WebGL2 with `failIfMajorPerformanceCaveat:true`. A null result, or a renderer matching the software regex, gives `software` (`gpuTier.ts:56-75`).
- **Cost:**
  - Off the main thread: only the particle worker.
  - On the main thread: the koi pond (25Hz), awards, Ridgeline per-pixel dither, fog, and the sky sprites. With acceleration off, the browser also rasterises and composites these on the CPU.
  - Still in place: full-viewport sticky layers, the 49-vertex `clip-path` updated every frame, the footer `backdrop-filter`/`blur(4px)`, and mask images in `StudioSite`, `StudioGalleryBackdrop` and the Ridgeline footer.
- **Inference:** Scrolling is probably acceptable but not smooth. The canvases are small and slow, but CPU compositing of large layers, clip-path and blur is likely the remaining cost.

### Is the tier decided once?
On the main thread, yes: the result is cached, but the probe runs on first use inside whichever `useEffect` fires first. Workers re-detect on their own contexts and can only downgrade (for example `asciiKoiPondWorker.ts:1485-1491`), and the main thread never hears about it. The wave, Ridgeline and sky canvases never re-detect, so components can disagree. There is one throwaway probe context, which is released.

## 3. Research findings
These come from a research sub-agent. Items marked "unconfirmed" could not be pinned to a primary source.

**A. WebGL with acceleration off**
- Chrome deprecated automatic SwiftShader fallback in M130 ([chromium swiftshader.md](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md)).
- From M137–139, staged experiments remove it on macOS and Linux (WebGL simply fails) and replace it with WARP on Windows. WARP's renderer is "Microsoft Basic Render Driver" ([blink-dev, 2–3 Sep 2025](https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM)). Whether the rollout is at 100% by December 2026 is unconfirmed.
- The `--enable-unsafe-swiftshader` flag and policy remain. Edge has the same policy and warns that context creation "can fail" ([MS Learn](https://learn.microsoft.com/en-ca/DeployEdge/microsoft-edge-policies/enableunsafeswiftshader)). Opera follows Chromium (inferred).
- The same WARP string appears when a broken driver drops Windows to the Basic Render Driver ([Brave community](https://community.brave.app/t/rtx-3080-incorrectly-falling-back-to-microsoft-basic-render-driver-after-nvidia-driver-update-webgl-completely-broken/647498)).
- Firefox 83+ fails `failIfMajorPerformanceCaveat` when the compositor is not hardware-accelerated ([bug 1678652](https://bugzilla.mozilla.org/show_bug.cgi?id=1678652)).
- Since Firefox 92 the renderer string is sanitized into buckets ending ", or similar" ([bug 1722782](https://bugzilla.mozilla.org/show_bug.cgi?id=1722782)). With resistFingerprinting it reads "Mozilla" ([MDN, 2026-10-30](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info)).
- Brave returns a single generic string and empties WebGPU adapter info ([Brave, 13 Aug 2026](https://brave.com/privacy-updates/38-webgl-webgpu-fingerprinting-protections)).
- Safari has returned "Apple GPU" since 2018 ([WebKit 191393](https://bugs.webkit.org/show_bug.cgi?id=191393)).
- WebGPU's `isFallbackAdapter` is always false in Chrome ([Chrome 136 blog, Apr 2025](https://developer.chrome.com/blog/new-in-webgpu-136)), so it is useless here.
- Unconfirmed: whether Chrome honours the caveat flag for WARP, and Safari's behaviour with it.

**B. Opera and Opera GX**
- GX Control has a RAM limiter (its "hard limit" drops tabs), a CPU limiter with 25–100% presets, and a network limiter ([opera.com/gx](https://www.opera.com/gx/features/gx-control); [PC Gamer](https://www.pcgamer.com/operas-new-gaming-browser-lets-you-set-limits-on-cpu-and-ram-usage)).
- Forum users report stutter with the limiter on ([forums.opera.com](https://forums.opera.com/post/251352); the mechanism is not confirmed by Opera).
- Opera's Battery Saver capped pages at 30fps when it launched ([Opera blog, 2016](https://blogs.opera.com/desktop/?p=2094); current behaviour unconfirmed).
- No OffscreenCanvas-specific Opera bug was found.
- My inference: a GX CPU cap combined with 5–6 rAF loops in workers is the most plausible "chugging" cause. A page cannot detect the cap; only measured frame time reveals it.

**C. Mobile**
- WebGL in OffscreenCanvas arrived in Safari 17 ([WebKit 183720](https://bugs.webkit.org/show_bug.cgi?id=183720)).
- Chrome and Safari allow about 16 live contexts and then drop the oldest ([Mozilla bug 1421481](https://bugzilla.mozilla.org/show_bug.cgi?id=1421481)).
- iOS caps total canvas memory at roughly 224–576MB depending on device ([pqina](https://pqina.nl/blog/total-canvas-memory-use-exceeds-the-maximum-limit/)).
- WebGL-heavy pages hit the "A problem repeatedly occurred" reload loop with no error reaching JavaScript ([WebKit 279637](https://bugs.webkit.org/show_bug.cgi?id=279637), [300782](https://bugs.webkit.org/show_bug.cgi?id=300782), Oct 2025).
- Low Power Mode caps rAF at 30fps ([WebKit 215745](https://bugs.webkit.org/show_bug.cgi?id=215745)).
- 120Hz rAF on iPhone sits behind the "Prefer Page Rendering Updates near 60fps" flag, which is on by default ([WebKit 173434](https://bugs.webkit.org/show_bug.cgi?id=173434)).
- Chrome's Energy Saver lowers the frame rate ([Chrome blog](https://developer.chrome.com/blog/memory-and-energy-saver-mode)).
- In-app browsers use WKWebView on iOS and Android System WebView on Android ([Frontend Masters](https://frontendmasters.com/blog/the-pitfalls-of-in-app-browsers/)). Per-app limits are unconfirmed.

**D. Adaptive quality**
- drei `PerformanceMonitor` averages over 250ms windows, 10 iterations, with bounds `[50,60]` or `[50,90]` above 90Hz as a dead band. Its `flipflops` limit triggers `onFallback`, and `factor`/`step` drive the quality value ([drei docs](https://drei.docs.pmnd.rs/performances/performance-monitor)).
- react-three-fiber's `performance.regress()` does nothing unless the app reacts to `current` ([r3f docs](https://r3f.docs.pmnd.rs/advanced/scaling-performance)).
- `detect-gpu` uses fps tiers 0–3 from gfxbench data that "stopped updating Dec 2025", and needs the renderer string ([GitHub](https://github.com/pmndrs/detect-gpu)). That makes it weak for Apple, Brave and Firefox.
- Worker rAF is Baseline since 2023 ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/DedicatedWorkerGlobalScope/requestAnimationFrame)), so measure rAF deltas plus CPU render time in each worker.
- `EXT_disjoint_timer_query_webgl2` is missing in Firefox and iOS ([caniuse](https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2)).
- The Long Animation Frames API is Chromium-only and covers the main thread only ([Chrome docs](https://developer.chrome.com/docs/web-platform/long-animation-frames)).
- Pitfalls: shader compiles and uploads on section entry, hidden tabs, vsync quantisation (a 61fps vs 59fps reading is really 60 vs 30), and oscillation between levels.

**E. Turning acceleration back on**
- **Chrome:** Settings → System → "Use graphics acceleration when available" → Relaunch (`chrome://settings/system`).
- **Edge:** Settings → System and performance → same toggle (`edge://settings/system`). It may be locked by `HardwareAccelerationModeEnabled` ([MS Learn](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/hardwareaccelerationmodeenabled)).
- **Opera and Opera GX:** `opera://settings/system` → "Use graphics acceleration when available" → Relaunch. In GX, also set the GX Control CPU limiter to off or 100%.
- **Firefox:** Settings → General → Performance → untick "Use recommended performance settings" → tick "Use hardware acceleration when available" → restart ([Mozilla support](https://support.mozilla.org/en-US/kb/performance-settings)).
- **Safari:** There is no toggle. Suggest turning off Low Power Mode.

## 4. Recommendation

### Starting tier
Decide it once, before the curtain, and pass it to every surface and worker.
1. **Probe:** Try WebGL2 with the caveat flag, then without it if that fails.
2. **Classify the renderer:**
   - Software: `swiftshader|basic render|llvmpipe|lavapipe|softpipe`.
   - Fix the low-end regex: handle `adreno \(tm\) [3-6]\d\d`, Mali-G5x/G6x, Iris Xe, generic "AMD Radeon(TM) Graphics" and UHD.
   - Treat masked strings ("Apple GPU", "Mozilla", Brave's) as unknown rather than high.
3. **Class:** Combine coarse pointer and width with DPR, `deviceMemory` ≤4 and `hardwareConcurrency` ≤4 (Chromium only) and the measured refresh rate.
4. **Starting quality:**
   - Known-strong desktop GPUs start at q=1.0, exactly today's visuals.
   - Unknown or mobile start at about 0.85.
   - Known-weak start at about 0.7.
   - Software keeps today's Canvas2D pipeline.

### Runtime governor
- **Measurement:** Each surface reports an EMA of its rAF interval and its CPU render time once per second. The main thread also samples its own rAF.
- **Step down** one level when the p90 interval exceeds 1.3× the vsync interval for 2 consecutive 1s windows.
- **Step up** after 5s below 1.05×.
- **Stability:** Allow at most 3 flip-flops, then lock. Ignore the 1.5s after a section activates, after `visibilitychange`, and during compile or upload.
- **Scope:** Degrade the surface that is currently visible first, never surfaces that are paused.
- **Effect on capable hardware:** It never drops frames, so it never steps down and its visuals are unchanged.
- **Memory:** Release contexts (`loseContext`) for zones more than one screen away on mobile. This targets the iOS jetsam risk; the risk itself is inferred.

### Loading-screen message
Show it only in these two cases:
- The renderer matches the software regex. Wording: "Graphics acceleration looks turned off in your browser; this site will run in a lighter mode. To enable it: …" followed by the browser-specific steps, choosing Opera via `OPR/` in the user agent or `userAgentData` brands.
- The caveat probe failed but the plain probe produced a hardware renderer (Firefox's non-accelerated compositor).

When both probes return null, show a softer line ("3D graphics are unavailable (acceleration off, a blocked driver, or privacy settings)") with the same steps.

Stay silent when:
- the renderer is masked,
- the renderer is real hardware (leave it to the governor),
- `prefers-reduced-motion` is on, or
- the visitor has dismissed the message before (remember this in `localStorage`).

Known false positives: VMs and remote desktop (WARP is legitimate there) and driver crashes, so word it as "may" and make it dismissible. False negative: Chrome or Opera with WebGL fully removed looks the same as a blocklisted driver.

### Quality levers, ordered from invisible to noticeable
1. Cap particles at 120Hz on 144/240Hz monitors (the high tier currently has no cap). Keep the ambient effects at 30Hz.
2. Release the fog, cloud and wave contexts once the Hero is covered.
3. Internal resolution of low-frequency fields: fog, clouds, wind dye, wave.
4. DPR of crisp layers: 1.5 → 1.25 → 1.0 for particles, koi, terrarium and awards.
5. Turn MSAA off on the terrarium and awards.
6. Simulation detail: fluid at 64 with 6 iterations, awards clearcoat layers reduced to `MeshStandard`.
7. Koi and terrarium cadence 60 → 30.
8. Particle count 90k → 52k → 32k, with larger point sprites to compensate.
9. Canvas2D implementations, as a last resort.

## 5. Uncertainties
- **What I verified versus inferred:** Section 2 is verified from code. The cost and smoothness of the software pipeline, the GX limiter as the cause, and iOS memory pressure from 9 live contexts are inferences. No profiling was run, per your instructions.
- **Browser behaviour:**
  - Whether WARP passes the caveat probe: check in Chrome and Opera on Windows with acceleration off by logging the probe result, the renderer and `chrome://gpu`.
  - Firefox's exact bucket strings for Iris Xe and Radeon.
  - The Brave string.
  - The current Opera Battery Saver cap.
- **On real devices:**
  - On an Opera GX laptop, toggle the CPU limiter and log frame-interval EMAs from the workers.
  - On an iPhone, watch Web Inspector's memory timeline while scrolling to the footer, and test Low Power Mode.
  - On a budget Android (Adreno 610 or Mali-G52), use `chrome://inspect` with `performance.now()` deltas.
  - Open the link from Instagram and Discord in-app browsers on both platforms.