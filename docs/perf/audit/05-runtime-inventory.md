> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## 1. Verdict
The worst cost sits in the first screen of scrolling, which every visitor goes through. From `scrollY ≥ 4px` to about `0.4·vh`, six WebGL contexts render at the same time: 3 on the main thread (wave at uncapped vsync, cloud, fog) and 3 in workers (90k particles, full-viewport koi at DPR 1.5, MSAA terrarium). The wind fluid adds a 7th whenever the mouse moves. "Off-thread" saves main-thread CPU but not GPU: every context draws on the same GPU, so integrated-GPU laptops choke. On top of that, desktop scrolling is driven from JS (`SmoothScrollDamper`): the page only moves when the main thread produces a frame, so GPU or main-thread stalls show up as frozen or sluggish scrolling, not just low animation FPS. `gpuTier.ts` puts almost every modern iGPU (Iris Xe, Radeon "Graphics", Apple) and every modern phone GPU (Adreno 5xx+, Mali-G) in `"high"`. So the low tier rarely triggers for the visitors who are complaining. Phones avoid the damper and cursor, but they still carry 8 live WebGL contexts and blocking `touchmove` listeners on the hero canvas.

## 2. Inventories

**A. Window/document listeners** (all `passive:true` unless marked)
| Event | Files:line (count) | Notes |
|---|---|---|
| wheel | SmoothScrollDamper:414 **passive:false + preventDefault :334**; StudioGalleryBackdrop:233; ScrollMonolithSection:357 (until init) | Only the damper blocks |
| scroll | Damper:415, CustomWindCursor:990, HeroBg parallax:416 + fog:824, CloudShader:1112, ScrollMonolith:356(temp),594, Novapharm:870, FeaturedH2:992, GalleryBackdrop:234,478, kozoAndSkySprites:1123, ArchiveM3:323, Conwest:338, Monument:318 (**14 persistent**) | All read `scrollY` and cached metrics only; none read layout. Most schedule their own RAF |
| resize | 16 handlers (Damper, Cursor, Hero×2, Cloud, Monolith, Wave, H2, Gallery×2, Archive, ExpP3, Awards, Conwest, Monument, Ridgeline) + orientationchange (Conwest:340, Monument:320) | Layout reads in: Monolith `measure`, H2 `measure`, Gallery `measureLayout`, Sky `measure`, Monument (`scrollHeight`), Awards, Ridgeline |
| pointermove (window) | Cursor:982 (DOM transform write per event; `getBoundingClientRect` on hover-target change :736); FaceParticle:410 (postMessage per event); HeroBg:414; ScrollMonolith:657 (postMessage per event, unthrottled); Koi:212 (8 ms throttle) | Awards stage:1010 calls `getBoundingClientRect` on **every** move (:383) |
| pointerdown/up/cancel | Damper:418, Cursor:983-985, FaceParticle:411-413, ScrollMonolith:658-659, Awards:1015-1016, VersionSwitcher:44 (only while open) | — |
| touch* | Damper:419; **non-passive touchmove**: FaceParticleStage:239 (full-viewport hero canvas), RidgelineDitherFooter:1189, StudioExperienceP3:949; ScrollMonolith:358 passive | They call preventDefault only after an "interact" intent, but the first `touchmove` of every gesture still blocks on the main thread |
| keydown | Damper:417, VersionSwitcher:45 | — |
| visibilitychange | 14 separate handlers | — |
| ResizeObserver | 17 (Damper html+body; Conwest and Monument also observe `document.body`) | — |
| IntersectionObserver | ~18 with 10 different rootMargins (0, 40, 120, 200, 220, 280, 350, 420, 700, 1200 px) | The hero sentinel is observed twice (StudioSite:91, FaceParticleStage:398) |

**B. Loops**
| Loop | Thread | Start → stop | Cadence |
|---|---|---|---|
| Damper tick (Damper:271) | main | wheel → settle or external scroll | vsync, one `scrollTo` per frame |
| Hero parallax (HeroBg:327) | main | scroll/pointer → settle; stops on heroPaused | vsync |
| Fog (HeroBg:587) | main GL2 | mount+1 RAF → `scrollY > 0.4vh` | 32 ms (42 low) |
| Cloud (CloudShader:894) | main GL1 | mount+1 RAF → `≥0.95vh`, IO, heroPaused | 32 ms (48 low) |
| Particles (worker.ts:82) | worker | mount → sentinel off (98lvh) | **uncapped while active**, 32 ms idle; never stops while the hero is visible |
| Wave (Novapharm:673) | main GL2 | `0 < y < 0.96vh` | **uncapped vsync, even when scrolling has stopped** |
| Koi (asciiKoiPondWorker:1428) | worker | `y ≥ 4` → `featuredTop + vh/1.12` (≈4.7 screens) | 15.5 ms; never sleeps |
| Terrarium (monolithWorker:205) | worker | same range | 15.5 ms; never sleeps (bob animation) on high/low tiers |
| Wind (windFluidWorker:1384) | worker | splat → 1.8 s still | 13.5 ms (32 low) |
| Splat flush + double-RAF snap (Cursor:598, :762) | main | per pointer frame | vsync |
| H2 scroll (FeaturedH2:726) | main | scroll near section → settle | vsync |
| H2 atmos (FeaturedH2:391) | main 2D | in view and not scrolling | 32 ms |
| Gallery parallax (GalleryBackdrop:397) | main | scroll → settle | vsync |
| Gallery sky (kozoAndSkySprites:1012) | main 2D | sky zone in view | 15.5 ms |
| 12 fog-band CSS animations (watercolorMountains:566) | compositor | gallery root in view | infinite |
| Archive spring, ExpP3 physics, Awards worker | main/main/worker | interaction → settle | vsync |
| Conwest / Monument | main | scroll RAF, one-shot | vsync |
| Ridgeline (RidgelineDither:955) | main GL2 | revealActive → never while visible (drift) | 32 ms idle (55 software) |

**C. Contexts** (all persist for the page's lifetime; none are released when far away)
| # | Context | Thread | Backing size | Created |
|---|---|---|---|---|
| 0 | gpuTier probe GL2 | main | 1×1, lost immediately | first `getClientGpuTier()` |
| 1 | Particles GL2 | worker | viewport × min(dpr, 1.5/1.0/0.65) | mount |
| 2 | Cloud GL1 | main | ≤0.48× CSS, ≤960 w | mount + 1 RAF |
| 3 | Fog GL2 | main | ≤480×160 | mount + 1 RAF |
| 4 | **Ridgeline GL2** | main | 0.5× grid | **at mount, synchronous compile+link** (RidgelineDither:406, ridgelineEngine:542-575) |
| 5 | Wave GL2 | main | 0.75× CSS viewport | 2.2 s or first scroll |
| 6 | Koi GL2 | worker | viewport × 1.5 + 2× cell FBO | heroSettled, first scroll, or 2.6 s |
| 7 | Terrarium Three.js | worker | ≤780² CSS × 1.25, MSAA on "high" | same |
| 8 | Wind GL2 (fine pointer only) | worker | 0.75× CSS (not DPR-scaled) + 512-short-side RGBA16F dye | **first pointermove** or 5.5 s |
| 9 | Awards Three.js | worker | stage × 1.5, MSAA | 700 px before section |
| 2D | H2 atmos (0.75× viewport), gallery sky (viewport at DPR 1), 20 gallery canvases (≤960 w) | main | — | on approach |

Timeline:
- Hero (y=0): contexts 1-4 live; 1-3 rendering.
- Wave sweep (0 < y < 0.4vh): 1-7 live, **1,2,3,5,6,7 rendering (+8 when the mouse moves) = 7 GPU contexts presenting per frame. This is the peak.**
- 0.4–0.96vh: fog stops (6 rendering).
- Terrarium (≈1–4.7 screens): 6, 7 (+8) rendering.
- Projects: H2 2D only (+8).
- Gallery/Archive/Experience/Awards: sky 2D + 12 CSS animations; 9 renders only during interaction.
- Editorial: nothing rendering.
- Footer: 4 at 30 Hz.

Peak live GL contexts: **9** (8 on touch) from Awards onward. Chromium force-loses the oldest context when its active-context cap is exceeded. 9 is under the desktop cap, but per-device caps and memory limits (iOS) need a device test. 4 of the 9 hold full-viewport DPR-1.5 swapchains, two with MSAA.

## 3. Findings (ranked)
| # | Finding | Evidence | Hurts | Conf. | Fix sketch | Effort | Risk |
|---|---|---|---|---|---|---|---|
| 1 | Peak of 6–7 concurrently presenting GL contexts at the first scroll; koi and terrarium render full-res while only a clipped sliver is visible; particles, cloud and fog render under the rising wave | ScrollMonolith:524-531 (starts at y≥4), Novapharm:763, worker.ts:101-110, CloudShader:1100 | iGPU, phone | proven (count); GPU ms needs measurement | Global cap on simultaneously rendering surfaces; start koi/terrarium proportional to wave progress (or render reduced-res until >50%); hand off hero contexts as soon as covered | M | low |
| 2 | JS-driven wheel scrolling: non-passive wheel + `preventDefault` + one `scrollTo` per RAF. No compositor scrolling, so any main-thread or GPU stall freezes scroll. The `dt` clamp at 50 ms (:287) doubles settle time below 20 fps. 14 scroll listeners fire on every damper frame; `scrollTo` likely forces style/layout when other RAFs dirtied it earlier in the frame | Damper:287,305,334,414 | weak desktop, 144/240 Hz, trackpads (double smoothing on top of OS momentum) | proven mechanism; feel needs A/B | Only enable after a runtime frame-time probe passes, or use native scroll plus CSS `scroll-behavior`. At minimum, run damper → sections in one shared RAF (§4) | S | feel change on capable HW (keep it there) |
| 3 | Tier misclassification: the low regex matches only HD/UHD, MX/GT, Vega 3/6/8, Mali-4, Adreno 3xx/4xx, PowerVR. No runtime fallback | gpuTier.ts:14-15 | iGPU, phone | proven | Add a frame-time governor (rolling p90 of rAF delta) that steps DPR and cadence down; treat coarse pointer plus low `deviceMemory`/core count as low | M | none on capable HW |
| 4 | Wave: uncapped vsync loop that keeps running when parked mid-sweep; rebuilds a 49-point `clip-path: polygon()` string every frame, forcing a mask repaint over the koi/terrarium layer | Novapharm:737-765 | all, worst at 144/240 Hz | proven | 60 Hz cap and park when `scrollY` is unchanged and drift is invisible; longer term merge into the koi pass (plan §7.2 confirmed) | S/L | low |
| 5 | Boot contention: the Ridgeline context with sync link at mount; wind fluid initializes on the first pointermove (usually during the hero morph: 9 programs plus FBOs) | RidgelineDither:406, Cursor:820 | iGPU | proven | Gate both behind `heroSettled` plus idle; create Ridgeline when within 1–2 screens | S | none |
| 6 | Wind splats are full-target passes (no scissor) over a ~466k-texel dye texture, with up to 6 substeps × queued splats per step. The full display shader runs every step | windFluidWorker:988-1004, :1040, :1413-1440 | iGPU | proven (math); ms needs measurement | Scissor splats to radius; skip display when dye energy is low; lower SIM/DYE on the governor's low tier | S | none |
| 7 | Two worker loops never sleep in a ~4.7-screen range | monolithWorker:270-282; koi :1428 | iGPU, battery | proven | Idle detection (no scroll/pointer for 2 s → 30 Hz, then 15 Hz) | S | slight |
| 8 | Phones: non-passive `touchmove` on the full-viewport hero canvas blocks the start of every scroll gesture on main-thread availability | FaceParticleStage:239 | phone | proven listener; latency needs measurement | Rely on `touch-action: pan-y` plus pointer events, or attach only after a long-press | S | none |
| 9 | Mobile URL-bar resize: the sky canvas reallocates a viewport-size 2D store and repaints (no vh lock) | kozoAndSkySprites:982-987,1124 | phone | proven | Share the stable-vh lock | S | none |
| 10 | Whole-page React re-render when `heroPaused` flips (no `memo` anywhere) right at the 98lvh crossing; it also tears down and re-adds the hero parallax listeners | StudioSite:86,164; HeroBg:437 | weak CPU | proven | Expose paused through a ref or store instead of state | S | none |
| 11 | Gallery: 12 infinitely animating 200%-wide canvas layers and 8 parallax layers inside 7 `mask-image` containers (one spans the whole gallery). All animate whenever any part of the gallery is visible | GalleryBackdrop:100-111,511-589; watercolorMountains:566-583 | iGPU | likely | Run animations per band IO; bake masks into canvas alpha | M | low |
| 12 | Millisecond throttles quantize badly off 60 Hz: 15.5 ms → 37.5 Hz at 75 Hz, 48 Hz at 144 Hz; 13.5 ms → 72 Hz at 144 Hz | koi:1433, monolith:221, sky:499 | 75/90/144 Hz | proven arithmetic | Frame-divisor or accumulator scheduler | S | none |
| 13 | Small items: Awards `getBoundingClientRect` on every pointermove (:383); `setPondActive` on every scroll event (ScrollMonolith:517; React bails out, but it is a dispatch per event); the wind canvas stays a full-viewport layer at `opacity:.76` when idle (Cursor:1056) | — | — | proven | Cache rects; ref instead of state; `display:none` when asleep | S | none |

No per-frame React rendering was found; every `setState` fires on state transitions only.

**Duplication (G):**
- 11 independent scroll-progress implementations.
- 7 copies of the "coarse && same vw && Δvh<150" lock. Missing in CloudShader, the sky controller and gallery parallax.
- 5 copies of the WeakMap OffscreenCanvas bridge (50 ms vs 60 ms timeouts).
- 7 per-context re-detections of GPU tier, with different override rules.
- 11 different resolution policies: DPR 1.5 / 1.25 / 1.0, and 0.75 / 0.6 / 0.48 / 0.5× CSS.
- ~14 reduced-motion subscriptions; 14 visibilitychange handlers.
- Pause thresholds are ad hoc: 0.40 vh, 0.95 vh, 0.96 vh (stable vh), 98lvh, featuredTop + vh/1.12.

**H (viewport units):** the page is almost all `lvh`/`svh` (StudioSite and the stages) and the JS vh is locked in 7 places, so layout does not reflow on URL-bar collapse. Heavy resize-during-scroll work remains in sky-canvas reallocation (#9), gallery parallax snapping, and forced layouts in Monolith/H2/Monument `measure`.

**I (globals.css):** the grain/scanline/crt rules are not used by Studio. The cost that matters is `* { scrollbar-width:none }` (globals.css:85-90). It hides the scrollbar, so desktop users have no scrollbar drag, which is the damper's main escape to native scrolling.

**Docs out of date:**
- ARCHITECTURE says the wind initializes at 1.5 s; the code uses 5.5 s.
- It says Awards prewarms 2400 px ahead; the code uses 700.
- It says the terrarium worker clamps DPR to 1.5; the code uses 1.25.
- It says fog runs at 60 Hz; the code uses 30 Hz.
- It says the effective cloud renderScale is 0.75; it is ≤0.48.
- It says the page uses `dvh`; it uses `lvh`.
- The damper comment says the stale check is 500 ms; it is 5000 ms.

## 4. Shared runtime proposal (`studio/core/`)
- **`viewport.ts`**: one resize/orientation listener. Exposes `{vw, stableVh, dpr, coarse}` with the URL-bar lock in one place.
- **`scrollHub.ts`**: one passive scroll listener and one RAF. Order per frame: damper step (if enabled) → read `scrollY` once → run registered callbacks for active sections in the same frame. Frame-divisor cadences (`1, 2, 4`) replace the ms throttles.
- **`sectionRegistry.ts`**: a section calls
  `register({el, range:(geom,vp)=>[startY,endY], occluders, cadence, surfaces, onFrame(dt, y, p), onPause, onResume})`.
  Geometry is cached by a single ResizeObserver plus one IO per section. The registry owns the hidden/offscreen/occluded/reduced-motion gating.
- **`gpuGovernor.ts`**: static tier plus a runtime frame-time monitor. It assigns each surface a DPR and scale from a policy table (`full | scene | atmos | tiny`), enforces a cap on concurrently rendering surfaces (e.g. high 4, low 2), and stages context creation and release: create one screen ahead, release beyond N screens on mobile.
- **`workerSurface.ts`**: the generic StrictMode-safe bridge (transfer, resize, visibility, dispose).

Files that shrink: SmoothScrollDamper (becomes a hub plugin), HeroBgD02AlpineHills, CloudShader, NovapharmWaveOverlay, ScrollMonolithSection, AsciiKoiPondCanvas, FaceParticleStage, CustomWindCursor, StudioFeaturedH2, StudioGalleryBackdrop, kozoAndSkySprites, ConwestEditorialSection, MonumentRidgelineFooter, RidgelineDitherFooter, AwardsThrowableMedallions. Each loses roughly 80–250 lines of observers, listeners and gating. A new section only registers a range and an `onFrame`.

## 5. What static reading could not settle
1. GPU ms per context during the wave sweep on an iGPU at 125% Windows scaling. Measure with a timer-query HUD and a Performance trace (GPU track).
2. Damper versus native feel: A/B with a `?native` flag on a 144 Hz trackpad and on a throttled-CPU profile, recording LoAF and input-to-scroll latency.
3. What tier Opera, and Chrome with hardware acceleration off, actually report. Check `chrome://gpu` and log `getClientGpuTier()`.
4. Live-context count and memory on mid-range Android and iOS: watch for `webglcontextlost` events and Safari memory warnings while scrolling to the footer.
5. Compositor cost of the clip-path, mask and fog layers: Layers panel plus paint flashing.
6. First-touchmove blocking latency on the hero: Chrome trace on Android, filtered to input events.