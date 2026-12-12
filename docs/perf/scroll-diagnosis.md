# Scroll lag diagnosis (headless traces, one real-display pass)

Measured on 2026-12-11 against the production build of `perf/studio-v3` (tip 34553df). Nothing in the app was changed. The scripts are in `tests/perf/scroll/` (usage header in each file).

## Method (ten lines)

1. `npm run perf:serve` (production build, `next start` on 8433). A local, uncommitted `productionBrowserSourceMaps: true` was used so profiles map back to `file:line`; it is reverted.
2. Chrome 158.0.8127.108 started by a driver script (own profile folder, remote debugging port), connected with `playwright-core` over CDP. Headless runs: `--headless=new`, `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`, 1440x844 CSS px, device pixel ratio 2 (emulated).
3. Input is `Input.dispatchMouseEvent` type `mouseWheel` at the page centre, fire-and-forget, so it goes through the site's wheel handler. The page sees the intended deltas (the driver multiplies by the device pixel ratio when it is emulated; headed runs calibrate it from the first event, factor 1).
4. Touchpad style: 64 events per gesture, 5 to 40 px, every 8 to 16 ms (ramp, hold, exponential decay), 250 to 450 ms between gestures. Mouse wheel style: bursts of 3 to 6 notches of 100/120 px, 80 ms apart, 350 to 700 ms between bursts. Each run is top to bottom and back to the top (about 50 s touchpad, 65 s wheel).
5. Frame and input timing: an in-page `requestAnimationFrame` logger (scrollY per frame), a passive wheel listener (event time stamp versus handler time), `long-animation-frame` observer.
6. Cost: Chrome trace (devtools.timeline, stack, frame, toplevel, user timing, gpu.angle, v8 CPU profiler) of the whole run, no URL parameter. `sy:<scrollY>` user-timing marks (from a passive scroll listener) place every event in a zone. Frames are delimited by `BeginMainThreadFrame`; busy time is the sum of top-level tasks, split by self time per event name.
7. Zones are scroll ranges of the viewport top (from `zonemap.mjs`, the `[data-zone]` boxes overlap by design): hero 0-1700, monolith 1700-3200, featured 3200-6600, gallery 6600-8600, editorial 8600-11000, footer 11000-12466. For other viewport heights the y values are normalised by max scroll / 12466.
8. Passes: touchpad traces x3 (median and range), mouse wheel trace x1, frame-logger passes touchpad x3 and wheel x3 headless, touchpad x3 and wheel x2 headed. Layers via the CDP `LayerTree` domain at the start and middle of each zone. Registry loops via `?perf=headless`.
9. Attribution: the zone was walked with `?without=<layer>` and with no parameter, same input, trace without the CPU profiler (`base-*` versus `wo-*` runs), one pass each.
10. Real display: a headed Chrome window with only `--remote-debugging-port`, `--user-data-dir`, window size and position (no automation, GPU or headless flags), warm profile, same input scripts, same frame logger.

## Environment actually used

| Item | Value |
| --- | --- |
| Browser | Chrome 158.0.8127.108, Windows 11 |
| GPU in headless | Real GPU obtained: WebGL unmasked renderer `ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) ... Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| Page GPU tier | `high` (registry `snapshot().tier`) |
| Headless viewport | 1440x844 CSS px, device pixel ratio 2 (emulated metrics) |
| Headed viewport | 1440x822 CSS px (the screen reports 1440x900 CSS px, so 844 does not fit with the browser frame), real device pixel ratio 2, same real GPU. Page height 13000 instead of 13310 because the page uses `lvh` units. |
| Headless pacing | requestAnimationFrame ran at 8.3 ms intervals (120 Hz) with p99 8.7 ms outside the gallery. What drives that clock in headless was not determined; it is not proof of a display. |
| Input | touchpad style and mouse wheel style as above, wheel deltaY as the page sees them |
| Profile | warm (same profile folder, page loaded before) for all main numbers; one fresh-profile first visit for the differences |
| Noise | Other work may have been running on the machine (another agent's build/lock holder, my own analysis scripts between passes). The one long mineral worker task was 8 s in trace pass 1 and about 20 s in passes 2 and 3; the reason (load from other processes or run-to-run variation) was not determined. The headed passes were not isolated from other load either. |

## 1. How scrolling works here

- **The page is scrolled by JavaScript on the main thread.** `SmoothScrollDamper.tsx` registers `window.addEventListener("wheel", onWheel, { passive: false })` (line 429) and calls `e.preventDefault()` (line 348) for every vertical wheel event that is not inside a nested scroller. It then runs a `requestAnimationFrame` loop (`tick`, line 278) that applies exponential damping (`DAMP_RATE = 12`, 0.75 x delta) and writes `window.scrollTo({ top, behavior: "instant" })` (line 243) each frame until within 0.35 px. The compositor cannot scroll on its own for wheel input; every frame of motion needs a main-thread frame.
- Other listeners (from `DOMDebugger.getEventListeners`): 12 passive `scroll` listeners on `window` (CloudShader, ConwestEditorialSection, CustomWindCursor, MonumentRidgelineFooter, NovapharmWaveOverlay, ScrollMonolithSection, SmoothScrollDamper, StudioArchiveM3, StudioFeaturedH2, StudioGalleryBackdrop, HeroBgD02AlpineHills x2); a passive wheel listener in `StudioGalleryBackdrop.tsx:229`; non-passive `touchmove` listeners on `document` in `FaceParticleStage.tsx:205`, `RidgelineDitherFooter.tsx:1116`, `StudioExperienceP3.tsx:868` (touch screens only; they would block compositor scrolling for a finger on a touch panel).
- Per wheel event the handler costs 0.19 to 0.23 ms on average (trace, `EventDispatch` type wheel, 2368 events per touchpad pass). Per scroll event the 12 listeners cost 0.40 to 0.87 ms on average (0.87 ms in the gallery zone). Per frame the requestAnimationFrame callbacks cost 0.12 ms (monolith, editorial, footer) to 0.51 ms (featured).
- Input to motion (touchpad / wheel, median of passes, range): wheel event time stamp to its handler 14.8 ms (14.3-15.3) / 14.3 ms (14.2-14.9), p95 23 ms. First wheel event of a gesture to the first frame in which `scrollY` changes: 32 ms (29-32) / 20 ms (20-21), p95 45 / 29 ms. After the last input the page keeps moving 311 ms (305-313) after touchpad gestures and 478 ms (478-481) after wheel bursts (p95 382 / 491 ms), which is the damper's exponential tail.
- The in-page `scrollY` values change in whole CSS pixels in the headless runs (every frame delta an integer). Frames with no motion inside fast motion (neighbouring frames moving 2 px or more): 0 to 1 of about 3700 per pass.
- Headed (real display), same measures: handler delay 22 ms (21-23) p95 54 ms (48-60) touchpad; 16 ms p95 61 ms wheel; first motion 21 ms; tail 335 ms touchpad / 507 ms wheel.
- Without the damper (`?without=damper`, native scrolling): input latency and tail not measured (the headed pass for it was not done).

## 2. Main-thread cost while scrolling (touchpad, 3 passes, median and range)

Busy ms per main frame (sum of top-level tasks that start in the frame), no URL parameter:

| Zone | frames/pass | p50 | p95 | max | mean | frames > 8.33 ms | frames > 16.7 ms | busy ms per second | tasks > 8 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hero | 1173 | 2.12 (2.02-2.23) | 5.92 (5.33-6.71) | 25.4 (21.4-39.0) | 2.69 | 16 (15-34) | 3 (1-8) | 319 (301-354) | 12 (10-28) |
| monolith | 724 | 1.72 (1.71-1.81) | 2.64 (2.58-2.77) | 30.2 (13.1-63.0) | 1.81 | 1 (1-4) | 1 (0-2) | 212 (204-213) | 1 (0-4) |
| featured | 1652 | 4.00 (3.81-4.20) | 6.23 (5.54-6.40) | 27.8 (19.8-45.5) | 3.99 | 32 (26-32) | 3 (1-4) | 476 (451-498) | 24 (16-25) |
| gallery | 947 | 3.59 (3.51-3.62) | 6.14 (6.10-6.56) | 45.6 (36.4-53.7) | 4.18 | 26 (22-32) | 12 (8-12) | 467 (453-469) | 20 (18-30) |
| editorial | 1176 | 2.29 (2.28-2.43) | 3.95 (3.82-3.98) | 12.4 (10.2-13.1) | 2.37 | 5 (3-8) | 0 | 276 (276-289) | 2 (0-5) |
| footer | 942 | 2.16 (2.13-2.48) | 4.83 (4.55-5.53) | 18.1 (14.6-21.1) | 2.53 | 9 (4-9) | 1 (0-1) | 300 (280-334) | 5 (3-6) |

Mean ms per frame by kind of work (touchpad, median of passes): scripting 0.57-1.24, style 0.07 (monolith) / 0.18 (hero) / 1.13 (featured) / 0.65 (gallery) / 0.20 (editorial, footer), layout 0.08-0.18, paint 0.14 (monolith) to 0.97 (gallery), commit 0.37-0.50, other (native, not itemised) 0.46-0.68. One mouse-wheel pass gave the same picture (featured mean 3.74 ms, gallery 3.55 ms, 47 frames over 8.33 ms in featured).

Every zone is busy 21 to 48 percent of the time on the main thread while scrolling. Most frames fit the 8.33 ms budget; the problem frames are in the gallery entry and the featured zone (below).

**Tasks over 8 ms, touchpad pass 1, with the function responsible** (CPU profile, nearest `app/` frame; positions are scroll y):

| y | ms | what |
| --- | --- | --- |
| 6766, 6769, 7045, 7351 (10+ tasks of 13 to 45 ms between y 6500 and 7450) | 13-45 | `watercolorMountains.ts:240` `drawSumiPine` (and :485, :89), run one job per frame by the paint queue `kozoAndSkySprites.ts:515-580` |
| 6685-6710 (6 tasks) | 14-39 | `AwardsThrowableMedallions.tsx:435` / `:524`, `awards/medallionTextures.ts:675, :803` (measureText, fillText, createImageBitmap inside a requestAnimationFrame callback) |
| 1162 | 19 | `featuredH2/skyAtmosphere.ts:382` (`canvas.toBlob` 14 ms) |
| 5850 | 28 | `StudioFeaturedH2.tsx:616` (10 ms) plus the damper tick |
| 4148 | 10 | `SmoothScrollDamper.tsx:278` (8 ms: style recalculation, see 3) |
| 0-720, 3200, 11761 | 10-13 | native style, layout and commit work with no app frame (first scroll, the featured sheet entering, footer reveal) |

**Top functions by self time** (CPU profile, mean of 3 passes; ms per second of zone time; excluding idle and the native `(program)` bucket, which is 180-320 ms/s everywhere):

- hero: native `requestAnimationFrame` bucket 77, `NovapharmWaveOverlay.tsx:700` 13.7, `CloudShader.tsx:786` 4.8, `HeroBgD02AlpineHills.tsx:289` 2.2.
- monolith: native rAF 32, damper `A` (onScroll, line 378) 2.3.
- featured: **`SmoothScrollDamper.tsx:278` (tick) 108**, native rAF 64, `StudioFeaturedH2.tsx:616` 6.4, `:555` 1.1.
- gallery: native rAF 71, scroll listeners (native bucket) 29, damper tick 27, damper onScroll 16, `kozoAndSkySprites.ts:1039` 10.5, `createImageBitmap` 5.1, `watercolorMountains.ts:240` 4.1.
- editorial: native rAF 38, `ConwestEditorialSection.tsx:188` 5.4. footer: native rAF 37, `MonumentRidgelineFooter.tsx:147` 3.5.
- Garbage collection on the main thread: 58 ms/s in featured (43-62), 48 in gallery (48-65), 17-21 in hero and editorial.

## 3. Forced synchronous style and layout from script

Style recalculation and layout started inside a script event (nested under FunctionCall, rAF, scroll or wheel dispatch). Counts per pass (touchpad median and range), and milliseconds:

| Zone | count | ms |
| --- | --- | --- |
| hero | 1443 (1172-1663) | 160 (133-199) |
| monolith | 616 (542-623) | 41 (35-42) |
| featured | 2397 (2174-2559) | 1646 (1157-1660) |
| gallery | 1643 (1642-1867) | 582 (561-636) |
| editorial | 1044 (1021-1135) | 109 (109-117) |
| footer | 619 (615-657) | 80 (76-89) |

Source locations (all passes): `SmoothScrollDamper.tsx:288` (`window.scrollY` read in `tick`): 1645 to 1933 forced `UpdateLayoutTree` per pass, 0.76 to 0.88 ms each, 1.26 to 1.71 s per pass, mostly in featured (830-1064) and gallery (602-692). `SmoothScrollDamper.tsx:381` (scrollY read in `onScroll`): about 5000 per pass, 0.14-0.15 ms each (in the first trace set the same events were charged to my own scroll-mark listener; with the driver-sampled marks they are charged to the damper's listener, so the cost belongs to whichever listener reads `scrollY` first in the frame). Smaller: `kozoAndSkySprites.ts:1045` 214-311 (0.25 ms), `NovapharmWaveOverlay.tsx:704` 207-447 (0.19 ms), `CloudShader.tsx:783` 186 (0.2 ms), `StudioFeaturedH2.tsx:236`, `ConwestEditorialSection.tsx:197`.

Interpretation, from the `?without=damper` pass in featured: forced style cost 364 ms to 21 ms, but style per frame rose from 0.58 to 0.77 ms and main busy per frame stayed 2.56 to 2.68 ms. The recalculation is not extra work created by the damper; it is style invalidated earlier in the frame by other scripts (sheet tilt, parallax transforms), which the first reader of `scrollY` pays for. The real cost is the invalidation itself (style 1.0-1.2 ms per frame in featured, see 8).

## 4. React work during scroll

React is not a scroll-time cost. The in-page DevTools hook counted **16 commits in the whole 51 s run**: 8 in hero (first scroll, at y 6 and y 837; `next/image` wrappers, the project and experience cards `tr`/`tv` mounting, a sky component `t6`), 5 in featured (`t6`, `t8`, hero/featured wrappers, at y 3978, 3989, 5995), 3 in footer (footer components mounting at y 11740-11771). In the trace, scheduler tasks containing React frames: hero 3 tasks (9 ms total, max 7.6 ms), featured 2 (10.6 ms, max 9.9 ms), footer 3 (6 ms), gallery, monolith and editorial 0. React self time is under 0.4 ms per second in every zone.

## 5. Workers and loops

Busy ms per second of zone time per thread (touchpad, median of passes; thread identified from its CPU profile):

| Thread | hero | monolith | featured | gallery | editorial | footer |
| --- | --- | --- | --- | --- | --- | --- |
| `monolithWorker.ts` (terrarium) | 145 | 145 | 35 | 0 | 0 | 3 |
| `asciiKoiPondWorker.ts` | 61 | 54 | 13 | 0 | 0 | 1 |
| `worker.ts` (face particles) | 32 | 0 | 0 | 0 | 0 | 0 |
| `windFluidWorker.ts` | 32 | 0 | 0 | 0 | 0 | 0 |
| `awardsArenaWorker.ts` | 0 | 0 | 3 | 266 | 7 | 0 |
| `awardsMineralWorker.ts` | 0 | 0 | 0 | one task of 8.3 s (pass 1; 19-20 s in passes 2-3, reason not determined) | 3 | 0 |
| GPU process `CrGpuMain` | 293 | 151 | 334 | 255 | 94 | 109 |
| renderer `Compositor` | 163 | 105 | 177 | 198 | 149 | 152 |
| GPU `VizCompositorThread` | 114 | 77 | 113 | 98 | 68 | 61 |

`awardsMineralWorker.ts` starts at y 6720-7080 (gallery entry) and runs one synchronous task (`awardsMineralWorker.ts:118-176, :376`) that keeps one core at 100 percent for 8 s or more; it appears in no other zone.

Registry loops (`?perf=headless`, touchpad walk through each zone; ticks per second of moving time, then at rest 3 s at the end of the zone):

- hero walk (0-1550): `damper:tick` 118, `hero-clouds` 47, `hero-plates:parallax` 46, `wave:frame` 46, `hero-particles` 47, `hero-fog` 11, **`koi:frame` 118 and `terrarium:tick` 118** (rest 120/s).
- monolith (1700-3050): `projects-sheet:scroll` 89, `koi`/`terrarium` 120 (rest 120), `projects-sky:atmos` 4 (rest 121/s). Hero loops: 0.
- featured (3200-6450): `projects-sheet` 116, `projects-sky` 34 (rest 120/s), `gallery-sky:tick` 35 (rest 120/s), `gallery-mountains:parallax` 17, `koi`/`terrarium` 14 (then 0).
- gallery: `gallery-mountains:parallax` 116, `gallery-sky` 52, `projects-sheet` 41, `editorial:scroll` 13. editorial: `editorial:scroll` 52. footer: `footer-ridgeline:draw` 102 (rest 121), `wipe` 64.
- Loops that tick where their output is not visible or not yet visible: `koi` and `terrarium` at 118/s during the hero walk (the monolith is mostly behind the hero and the wave); `projects-sky:atmos` and `gallery-sky` tick at 120/s at rest at the end of featured (y about 6450) before the gallery is on screen; `projects-sheet:scroll` ticks 41/s in the gallery and `projects-sky` 34/s in featured while the sheet is off screen. These rates are over total moving time including gaps between gestures.

## 6. GPU process, raster, decodes

- `CrGpuMain` busy: 293 / 151 / 334 / 255 / 94 / 109 ms per second (hero ... footer); `VizCompositorThread` 61-114 ms/s; renderer `Compositor` thread 105-198 ms/s.
- **GPU tasks over 8 ms: 19 to 25 per warm pass** (headless). The big ones are 25 to 76 ms `GPUTask`s at y 6560-7440 (consistently in all passes: 6589-6592, 6620, 6766-6770, 6817-6876, 7006-7107, 7351-7439) and a few at y 7768-8257. One carries `Program::MainLinkLoadEvent::wait` (shader program link). The rest have no finer events in the trace (texture upload or sync with the renderer, not separated).
- **First visit (fresh profile): 76 GPU tasks over 8 ms** (warm: 19-25), including 120 ms at y 684, 96 ms at y 1186, 93 ms at y 517, 76 ms at y 22, 74 ms at y 6496, 68 ms at y 6696. These are shader compiles and first-use work that a warm profile has cached. The mineral worker task was 3.3 s on that pass. Hero main frame max 41.7 ms (warm 21-39).
- Raster thread work is small: 0.2 to 9 ms per second (hero 7.5-8.9, footer 4-5, others under 2).
- **Image decodes during scroll** (cc `Decode Image`, off the main thread, `ThreadPoolForegroundWorker`): gallery 9 decodes, 1.29 to 2.09 s in total per pass, the biggest three WebP decodes of 162, 151 and 117 ms at y 7797, 7592, 7928 (passes 2 and 3 are about 1.6x longer); monolith 11 to 16 decodes, 0.39 to 0.79 s (largest 53 ms at y 1915). Which image each decode belongs to was not identified: the trace carries only a pixel-ref id and an `<img>` probe at those y values found none in view (the sources are probably CSS or canvas drawn). Not attributed.
- Fresh-profile versus warm: GPU tasks over 8 ms 76 versus 25; main-thread long tasks in hero 1 versus 10 (the warm pass is the one with the extra first-scroll work); gallery decode time 0.74 s versus 1.29 s; network not measured.

## 7. Layers (CDP LayerTree, sizes in CSS px)

| Anchor | layers | drawing | compositing reasons (count) | canvases |
| --- | --- | --- | --- | --- |
| hero start | 80 | 39 | Trivial3DTransform 41, WillChangeTransform 27, WillChangeOpacity 18, Overlap 20, ActiveTransformAnimation 12, OverflowScrolling 8, Canvas 3 | 3 |
| monolith mid | 85 | 43 | same, Canvas 6, FixedPosition 1 | 6 |
| featured mid | 112 | 64 | Trivial3DTransform 56, WillChangeTransform 44, Overlap 28, Canvas 7 | 7 |
| gallery start / mid | 142 | 83 / 86 | Trivial3DTransform 63, WillChangeTransform 47-49, Overlap 29, **Canvas 29** | 29 |
| editorial | 142 | 86 | WillChangeTransform 27, Canvas 29 | 29 |
| footer start | 131 | 80 | Canvas 27, Trivial3DTransform 58 | 27 |

Layer pixel area (each layer clipped to one viewport): about 20 viewports at hero, 23 at monolith, 30 at featured mid, 38-39 from the gallery on. Ten largest at featured/gallery: the root scroller 1440x13310 (RootScroller), `bg-white` editorial container 1440x4600 (Overlap), the gallery container 1440x1452 (Overlap), its bottom fog gradient 1440x1452 (Overlap), the featured sticky stage 1440x845 (Overlap, `contain: layout style`), the hero sticky stage 1440x844 (Overlap), three hero plates 1440x844 each (WillChangeTransform + Trivial3DTransform), the hero copy layer (WillChangeOpacity), the 90k-particle canvas (Canvas), and in the gallery the 4010x662 experience track (Trivial3DTransform).

Re-raster while scrolling: paint counts stay at 0 to 2 for nearly every layer (one layer at 3 from the gallery on, 3 layers at 3 and 27 at the footer, which are the footer canvases). Raster tasks are 0.2-9 ms/s. So the layers are not repainted by scrolling; their cost is compositing and the GPU time to draw them, not raster. The count and the area of layers is high (142 layers, about 39 viewport areas, 29 canvases) but a cost per layer was not isolated.

## 8. Attribution (`?without=<layer>`, touchpad, one pass each, zone walked once)

| Zone | layer off | frames | main ms/frame mean | p95 | max | frames > 8.33 | main busy ms/s | style ms/frame | tasks > 8 ms | workers busy ms/s | GPU main ms/s | GPU tasks > 8 ms (run) | compositor ms/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hero | (none) | 348 | 3.11 | 5.11 | 53.6 | 6 | 364 | 0.21 | 4 | 296 | 298 | 2 | 149 |
| hero | wave | 316 | 2.53 | 3.14 | 121.6* | 2 | 293 | 0.10 | 2 | 372 | 168 | 1 | 109 |
| hero | hero-clouds + hero-fog | 344 | 3.05 | 5.12 | 12.9 | 3 | 360 | 0.25 | 2 | 313 | 317 | 1 | 156 |
| monolith | (none) | 317 | 1.37 | 2.23 | 5.1 | 0 | 160 | 0.05 | 0 | 165 | 98 | 0 | 68 |
| monolith | koi + terrarium | 302 | 1.07 | 1.91 | 4.7 | 0 | 128 | 0.04 | 0 | 0 | 28 | 0 | 63 |
| featured | (none) | 759 | 2.56 | 3.37 | 12.6 | 3 | 305 | 0.58 | 0 | 31 | 215 | 9 | 119 |
| featured | damper | 242 | 2.68 | 3.81 | 8.1 | 0 | 322 | 0.77 | 0 | 16 | 244 | 9 | 144 |
| featured | projects-sheet | 657 | 1.45 | 2.37 | 10.2 | 1 | 174 | 0.05 | 1 | 47 | 74 | 8 | 87 |
| gallery | (none) | 499 | 3.37 | 4.68 | 31.5 | 8 | 383 | 0.56 | 6 | 783 | 228 | 9 | 170 |
| gallery | gallery-mountains | 436 | 2.97 | 4.42 | 34.4 | 7 | 327 | 0.49 | 7 | 1080 | 255 | 11 | 171 |
| gallery | gallery-sky | 473 | 3.66 | 5.39 | 36.3 | 11 | 414 | 0.63 | 6 | 927 | 235 | 10 | 187 |
| gallery | awards-arena | 432 | 2.70 | 3.74 | 11.6 | 1 | 324 | 0.44 | **0** | **0** | 143 | **0** | 155 |

\* one 121 ms frame in that pass is the first-scroll cost of the page, not the layer.

Reading it: `projects-sheet` accounts for about 1.1 ms of main thread per frame (style 0.58 to 0.05), 140 ms/s of GPU main thread and 32 ms/s of the compositor thread in the featured zone. `awards-arena` accounts for every main-thread task over 8 ms and every GPU task over 8 ms in the gallery entry, and a whole worker core. `wave` accounts for 0.6 ms of main thread per frame (p95 5.1 to 3.1), 130 ms/s of GPU main thread and almost all raster in hero. `koi + terrarium` account for 0.3 ms of main thread per frame, 165 ms/s of worker time and 70 ms/s of GPU main thread in the monolith zone. `hero-clouds + hero-fog`, `gallery-mountains` and `gallery-sky` change little (differences within pass-to-pass spread; the watercolor pine tasks are attributed through the CPU profile in section 2, not through this table, because the attribution passes started by jumping to the zone and the bake finished during the settle time before the trace). The damper's forced style cost moves rather than disappears (see 3). One pass per row, so differences under about 0.2 ms per frame are not distinguishable.

## 9. Real display (headed Chrome, 1440x822, device pixel ratio 2, real GPU)

rAF intervals while the page is moving (any frame within 150 ms of a scroll change). Touchpad 3 passes, wheel 2 passes, median and range. Intervals are rAF timestamps, so they are frame starts on the main thread (one per display refresh when the page keeps up); a 16.7 ms interval is one missed refresh at 120 Hz.

| Zone | touchpad fps | p95 ms | p99 ms | max ms | > 9 ms | > 17.2 ms | > 33 ms | wheel fps | > 17.2 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hero | 93.9 (76.8-96.1) | 16.7 | 33.4 (33-125) | 125 (50-217) | 134 (123-139) | 24 (16-33) | 6 (5-16) | 90.2 (90-95) | 23 (23-28) |
| monolith | 115 (114.6-116.4) | 8.4 | 16.7 | 141 (133-150) | 8 (4-10) | 3 (3-5) | 1 (1-3) | 111 (111-116) | 9 |
| featured | 108.8 (106.1-112.9) | 8.5 | 25 | 167 (42-167) | 68 (57-75) | 21 (16-26) | 4 (1-14) | 101 (101-111) | 29 (29-37) |
| gallery | 92.3 (90.4-92.5) | 16.7 | 58.4 | 192 (142-208) | 84 (84-85) | 32 (20-38) | 14 (12-18) | 73.9 (73.9-105.5) | 14 (14-56) |
| editorial | 113.4 (108.3-113.5) | 8.4 | 16.7 | 208 (142-208) | 18 (17-21) | 9 (7-11) | 5 (3-6) | 114 | 6 (6-8) |
| footer | 117.1 (113.8-118.1) | 8.4 | 8.5 | 108 (42-108) | 5 (4-11) | 3 (3-9) | 2 (1-3) | 114 | 3 (3-7) |

Median rAF interval is 8.3 ms in every zone (120 Hz panel). Headless, same input, same code: 115.8-120 fps in every zone, frames over 17.2 ms: 0 everywhere except gallery (6, range 2-6), max interval 9 ms outside the gallery. **On the real display the same page misses refreshes in every zone.**

Worst stalls (ms at scroll y, headless-equivalent px): touchpad pass 1: 333@12466 (end of page), 208@9082, 167@4911, 167@4933, 167@4728, 142@7617, 133@2107; pass 2: 208@7854, 167@5433, 158@9919, 142@9075, 141@1797, 125@1452; pass 3: 217@783, 208@10244, 192@7582, 158@978, 150@760, 150@3059. Wheel: 308@308, 233@576, 167@2412, 142@9803, 133@7434; 375@6709, 292@5618, 233@5866, 225@7344, 208@7875. Stalls of 100 to 375 ms occur in every zone and the positions differ from pass to pass, apart from clusters around y 4700-4930 (featured), 7430-7620 and 7850-7940 (gallery), 9080 (editorial). `long-animation-frame` entries of 50 ms or more: 26, 18, 29 per touchpad pass and 23, 32 per wheel pass; the longest 183 to 309 ms; 4 of the 8 longest had blocking time of 100 ms or more, several have no script attributed (blocked in rendering or waiting, not in JavaScript). Scripts named in them: `FrameRequestCallback` (most, e.g. `d50d66a73a11799f.js:153307` = the damper tick `S`, 15 entries; `:232661`, `:238843`), `onscroll` (14), `MessagePort.onmessage` (6), `IntersectionObserverCallback` (3).

What this does not show: the cause. No headed trace was taken (it was planned and not done). The headless trace shows main-thread costs far below the headed stall lengths (worst main task in a warm headless run 45 ms), so the headed stalls are mostly not main-thread script cost: they look like presentation or GPU contention on the real display path (the page keeps 80 to 140 layers, 29 canvases from the gallery on, and 4 to 7 workers drawing into the same GPU). That is a reading, not a measurement.

Not done: headed registry intervals (`?perf` per zone), headed trace, headed `?without=` passes. They were stopped when the owner returned.

## 10. Real display after the fixes

Same machine, same method as section 9 (headed Chrome started by the script with only a debugging port and a temporary profile, 1440x822 viewport, DPR 2, 120 Hz panel, touchpad stream through all zones, one visible window at a time, machine otherwise idle). BEFORE is the commit measured in sections 1 to 9; AFTER is the branch with the loading screen, the rewritten wheel smoothing, the warm-up scheduler, the wave fix and the hero fix. Power setting PROCTHROTTLEMAX was 100/100 (AC/DC) at the start and at the end. Passes alternate B, A, B, A, each after a fresh page load and 20 s left alone (the AFTER loader gone first). Only two passes per build fit the time budget: medians below are of two, so the range is the whole spread. A pass lasts about 50 s; "stall" means a gap of 50 ms or more between two rAF callbacks.

### 10.1 BEFORE vs AFTER, settled, touchpad (fps of moving frames; frames over 17.2 ms; stalls of 50 ms or more: count, total ms)

| zone | BEFORE fps | AFTER fps | BEFORE >17.2 ms | AFTER >17.2 ms | BEFORE stalls | AFTER stalls |
|---|---|---|---|---|---|---|
| hero | 107.7-109.8 | 93.1-105.5 | 2-4 | 4-50 | 0 | 0-1 (50 ms) |
| monolith | 120 | 116.8-116.9 | 0 | 2-3 | 0 | 1-2 (125-183 ms) |
| featured | 117-118.7 | 111.8-112.9 | 5-7 | 12-13 | 0-1 (67 ms) | 2-4 (150-266 ms) |
| gallery | 107.9-114.6 | 99.7-104.2 | 5-18 | 6-9 | 1-4 (150-358 ms) | 0-2 (0-208 ms) |
| editorial | 120 | 120 | 0 | 0 | 0 | 0 |
| footer | 120 | 119.8-120 | 0 | 0 | 0 | 0 |

Stalls per pass: BEFORE 5 (425 ms) and 1 (150 ms), all but one in the gallery (y 6621-7458, the Awards and pine bake region); AFTER 7 (599 ms) and 5 (383 ms), spread over monolith, featured and the gallery start (y 0-6879), longest 150 ms. Measured, not a win: the gallery stalls of 150 to 358 ms are gone or smaller, but the AFTER build has as many or more 50 to 125 ms stalls elsewhere, and the settled AFTER passes have slightly lower fps in hero, monolith, featured. With n=2 per build I cannot call that difference real, only that AFTER is not measurably better on a settled page. Input to first motion p50 was 21 ms BEFORE and 24-26 ms AFTER; the tail after the stream stops (smoothing) is 332 ms in both.

### 10.2 AFTER, realistic first visit (fresh profile, loader gone, scroll starts 1 s later)

| zone | fresh fps | fresh >17.2 | fresh stalls | warm-profile fps | warm >17.2 | warm stalls |
|---|---|---|---|---|---|---|
| hero | 105.7 | 8 | 2 (183 ms at y 304, 58 ms at y 1088) | 105.9 | 9 | 1 (108 ms at y 0) |
| monolith | 120 | 0 | 0 | 120 | 0 | 0 |
| featured | 118.7 | 4 | 2 (50 at y 3208, 58 at y 6279) | 119.8 | 0 | 0 |
| gallery | 117.1 | 1 | 0 | 118 | 0 | 0 |
| editorial, footer | 120 | 0 | 0 | 120 | 0 | 0 |

One pass each. The first visit is as smooth as the settled passes or smoother, and the gallery entry has no stall at all (the warm-up scheduler works there). Remaining first-visit stalls are in the hero.

### 10.3 AFTER with `?scroll=native` (damper off), settled, one pass

| zone | fps | frames over 17.2 | stalls of 50 ms or more |
|---|---|---|---|
| hero | 101.1 | 13 | 7 (558 ms, y 50-663) |
| monolith | 114.4 | 3 | 1 (142 ms) |
| featured | 116.1 | 7 | 3 (184 ms) |
| gallery | 108.5 | 3 | 4 (2267 ms, one of 1867 ms at y 7525) |
| editorial / footer | 119.7 / 117.9 | 1 / 2 | 0 |

Native scrolling does not remove the stalls: it changes them. Input to first motion falls to 14 ms (from 24-26) and the 332 ms smoothing tail becomes 18 ms, but the hero shows a burst of 50 to 75 ms frames at y 650 to 740 (also in the traced native pass, section 10.4), so those stalls are not bound to main-thread scrolling. The 1867 ms gallery stall at y 7525 appeared once and did not repeat in the traced native pass; its cause is not known (no trace of it exists).

### 10.4 Headed traces and what each stall waited for

Two traces with source maps (settled pass, realistic first visit), plus the native pass. Script: `tests/perf/scroll/an_stalls.mjs`. For each stall it sums the busy time of every thread inside the gap (renderer main, compositor, raster, GPU main, Viz, workers) and prints what the GPU main thread and the main thread were doing. Traces were taken with the CPU profiler on, so fps in these passes differs a little from 10.1.

Every stall of 50 ms or more, with the thread that was busy for the whole gap:

| pass | stall (ms at y, zone) | what was busy |
|---|---|---|
| settled | 58 at y 0 hero | renderer main, 61 ms inside one `FunctionCall` of the measurement rAF callback (no child event over 4 ms, no resolvable app function) |
| settled | 58 at y 3208 featured | GPU main thread: `Program::MainLinkLoadEvent::wait` 42 ms (shader program link) + `CompileEvent::wait` 6 ms; renderer main 3 ms busy |
| settled | 58 at y 6248 featured | GPU main thread: shader link wait 38 ms + compile wait 5 ms; renderer main 5 ms |
| settled | 58 at y 6678 gallery | GPU main thread: shader link wait 29 ms + compile wait 5 ms; renderer main 6 ms |
| first visit | 58 at y 0 hero | nothing busy (no pipeline frame in the window: the very first scroll frame waited for the compositor) |
| first visit | 117 at y 0 hero | renderer main, 121 ms inside one `FunctionCall` (same pattern as the settled pass); GPU main 29 ms (shader link wait 20 ms) |
| first visit | 59 at y 276 hero | Awards arena worker (`awardsArenaWorker.ts` / `awardsMineralWorker.ts`) busy the whole gap; GPU main thread busy 58 ms (link wait 21 ms, GPU task 34 ms) |
| first visit | 192 at y 387 hero | the same two workers busy the whole gap; GPU main thread in one unbroken `GPUTask` of 189 ms; renderer main 6 ms |
| first visit | 75 at y 3217 featured | GPU main: shader link wait 58 ms |
| first visit | 67 at y 6287 featured | GPU main: shader link wait 40 ms |
| first visit | 50 at y 6537 featured | GPU main: shader link wait 32 ms |
| native | 9 stalls of 50-75 ms at y 651-743 hero, 1 of 75 at y 7184 | GPU main thread: `Graphics.Pipeline` 32-68 ms per frame, renderer main 3-4 ms, compositor 3 ms, raster 0 |
| native | 58 at y 0 | renderer main 58 ms (program idle samples, no app function) |

In no stall was the compositor thread, the raster workers or the Viz thread the busy one (each at most 9 ms). The renderer main thread was the busy one only for the y 0 first-frame stalls; in all the others it was idle (3 to 7 ms of 50 to 190).

Ranked causes, settled plus first-visit traces (11 stalls, 850 ms total), total stalled time:

1. GPU process waiting on shader program link (ANGLE D3D11, `Program::MainLinkLoadEvent::wait`): 366 ms in 6 stalls, at y 3208-3217 (Featured start), 6248-6287, 6537, 6678 (gallery entry). Not our script time: the renderer main thread was idle. The trace does not say which program is linked (the link is requested earlier than the frame that waits for it). Candidates by scroll position are the Featured heading and wave surfaces (`app/components/studio/StudioFeaturedH2.tsx`, `featuredH2/skyAtmosphere.ts`, `NovapharmWaveOverlay.tsx`) and the gallery backdrop sprites (`StudioGalleryBackdrop.tsx`, `galleryBackdrop/kozoAndSkySprites.ts`); not proven.
2. A worker holding the GPU: 251 ms in 2 stalls (hero y 276 and 387, first visit only): the Awards arena start-up (`app/components/studio/awardsArenaWorker.ts`, `awardsMineralWorker.ts`, started from `AwardsThrowableMedallions.tsx`) produced a single 189 ms GPU task while the page was already scrolling. The warm-up scheduler is meant to pause during scrolling, but this task, once started, is not interruptible.
3. Renderer main thread inside the measurement rAF callback at the first frame of a scroll: 175 ms in 2 stalls (y 0). The slow frame is charged to my rAF probe (it reads `scrollY`), and the trace shows no child event, so I cannot tell a real layout or style cost on the first scroll frame from a probe artifact. Treat as unattributed.
4. Nothing busy: 58 ms in 1 stall (first scroll frame, y 0).

Native pass only: GPU `Graphics.Pipeline` frames of 32-68 ms at hero y 650-743 (508 ms in 9 stalls): the app frames running were `CloudShader.tsx` and `AsciiKoiPondCanvas.tsx`. The burst is GPU-bound; why the damper pass does not show it is not established (a difference in scroll speed or timing is possible).

### 10.5 What was not done

Three passes per build (two only), a BEFORE first-visit pass, a BEFORE trace, identification of which shader program is linked in cause 1 (needs GPU-process command-buffer ids), a repeat of the 1867 ms native stall, and a check with the instrumentation rAF probe removed (cause 3).

## 10b. What costs frame rate, layer by layer (headed, AFTER build, settled 20 s, touchpad)

Method: the same headed driver as section 10, a persistent profile that was warmed once, 20 s left alone, `--up 0` (down only, no return trip), one pass per `?without=<layer>` switch. Hero variants scroll y 0-1700; featured and gallery variants scroll y 0-8600 (or 0-6600 for the two projects switches), so every layer that is normally warmed by scrolling past it still is. Zone numbers use absolute scroll ranges (no page-height normalisation), because `projects-sheet` shortens the page. Baselines: three plain passes at the start, middle and end (`base1`, `base2`, `base3`) plus two full down-and-up passes from the end of the sitting (`fullA1`, `fullA2`, same shape as section 10). Columns: frames of 12 ms or more and 17.2 ms or more while moving; stalls of 50 ms or more (count, ms). One pass per switch, so one sample each.

**Result: in this sitting the AFTER build already ran at the panel's 120 Hz in every zone. There is nothing to rank.** The sub-120 numbers of section 10 (hero 93-106, featured 112-113, gallery 100-104) did not reproduce:

| zone | baselines, down only (fps, frames>12 ms, stalls) | baselines, down and up (fullA1, fullA2) |
|---|---|---|
| hero | 120, 120, 120; 0, 0, 0; no stall | 119.3 / 113.5; 2 / 37; no stall |
| featured | 118.9, 119.9, 117.9; 4, 1, 12; no stall | 119.9 / 119.7; 1 / 3; no stall |
| gallery | 120, 120, 120; 0, 0, 0; no stall | 120 / 118.5; 0 / 11; no stall |

So the only sub-120 behaviour is intermittent bursts of 16.7 ms frames (hero fullA2: 37 frames over 12 ms in one pass; featured base3: 12; gallery fullA2: 11), not a steady cost, and it varies by 10 times between identical passes. Section 10 measured the same build on a different sitting with a lower floor; I cannot tell what changed (a background process outside my control is the usual suspect on a laptop, not measured here).

Layer removal passes (all one sample):

| zone | switch | fps | frames>12 ms | frames>17.2 ms | stalls |
|---|---|---|---|---|---|
| hero | `hero-particles` | 120 | 0 | 0 | 0 |
| hero | `hero-clouds` | 120 | 0 | 0 | 0 |
| hero | `hero-fog` | 120 | 0 | 0 | 0 |
| hero | `hero-plates` | 120 | 0 | 0 | 0 |
| hero | `wave` | 120 | 0 | 0 | 0 |
| hero | `koi` | 120 | 0 | 0 | 0 |
| hero | `terrarium` | 120 | 0 | 0 | 0 |
| hero | `koi,terrarium` | 120 | 0 | 0 | 0 |
| hero | `wind` | 120 | 0 | 0 | 0 |
| featured | `projects-sky` | 119.9 | 1 | 0 | 0 |
| featured | `projects-sheet` (page 5,184 px shorter, so the zone is gone; the numbers are for whatever sits at y 3200-6600 then) | 120 | 0 | 0 | 0 |
| featured | `awards-arena` | 119.9 | 1 | 0 | 0 |
| featured | `gallery-sky` | 117.8 | 9 | 2 | 1 (50 ms) |
| featured | `gallery-mountains` | 119.1 | 5 | 1 | 0 |
| featured | `gallery-fog` | 119.9 | 1 | 0 | 0 |
| gallery | `awards-arena` | 118.6 | 5 | 0 | 0 |
| gallery | `gallery-sky` | 120 | 0 | 0 | 0 |
| gallery | `gallery-mountains` | 120 | 0 | 0 | 0 |
| gallery | `gallery-fog` | 120 | 0 | 0 | 0 |

The two projects passes stop at y 6600, so they say nothing about the gallery zone (their gallery rows are only the first 100-130 frames and are left out above). Every layer has a switchable id; none of the requested layers lacked one. Because the baseline already holds 120, frames gained is 0 for every layer in hero and gallery, and within the baseline's own spread (1 to 12 frames over 12 ms) in featured; ranking by frames gained would only rank noise, so I do not give one. No pair or triple was needed, and none was tried. A short trace of what the GPU does for the top layers was not taken, for the same reason: no layer shows a cost to explain.

What this does show: the earlier sub-120 numbers are bursts, and the burst causes found in section 10.4 (shader link waits, an Awards arena GPU task) are first-use costs, which a warm, repeated pass can mostly avoid. Section 10c lists what links when.

## 10c. Shader programs and large GPU allocations, by when they happen (headless with real GPU, AFTER build, full scroll)

Script: `tests/perf/scroll/links.mjs` (patches `linkProgram`, `shaderSource`, `attachShader`, `texImage2D`, `texSubImage2D`, `texStorage2D` and `renderbufferStorage` on both WebGL prototypes, on the page through `addInitScript` and in every worker through `Target.setAutoAttach` with `waitForDebuggerOnStart`, so the patch runs before the worker's first line) and `links-sum.mjs` (maps stack frames through the source maps). Scroll starts about 1.2 s after `loader:end` and runs to the bottom in about 27 s. One fresh-profile run and one warm-profile run; both give the same list (32 links before the loader ended, 23 after; 14 and 44 large allocations), only the timing differs (warm: wind at 0.3 s, arena at 14.0 s). Only dedicated workers are covered; a program a nested worker creates would appear too (none did). Allocations listed are 512x512 and larger.

Linked before the loader ended (32 links, all within about 1.2 s of each other, 4.3 to 3.4 s before `loader:end`):

| thread | file | programs |
|---|---|---|
| terrarium worker | `monolithWorker.ts:466`, `:610` (three.js materials and PMREM environment) | 23 |
| main | `CloudShader.tsx:569` (2), `heroThemes/HeroBgD02AlpineHills.tsx:196` (valley fog), `ridgeline/ridgelineEngine.ts:571`, `NovapharmWaveOverlay.tsx:304` | 5 |
| koi worker | `asciiKoiPondWorker.ts:1315` | 2 |
| face particle worker | `particleEngine.ts:561` | 2 |

Linked after the loader ended (23 links), the list that can stall the GPU during scrolling:

| when (after `loader:end`), scroll y | thread | creator | what triggers it |
|---|---|---|---|
| 1.43-1.48 s (warm 0.30 s), y 190-250: 9 programs (fluid solver passes and a display pass) | wind fluid worker | `windFluidWorker.ts:576` called from `windFluidWorker.ts:1531`; the worker is created by `CustomWindCursor.tsx:91` | a timer: `DEFERRED_INIT_IDLE_TIMEOUT_MS` = 5500 ms after mount (`CustomWindCursor.tsx:34`, `:494`), or the first pointer move; the loader ends only 4.2 s after mounting, so the timer fires about 1.3 s into the page the visitor sees |
| 15.25-15.51 s (warm 14.0-14.13 s), y 6988-7121: 13 programs (three.js PMREM environment passes and material programs) | Awards arena worker | `awards/cabochonGeometry.ts:338`, `:399` and `awardsArenaWorker.ts:1701`, all reached from `awardsArenaWorker.ts:2485` (the message handler); the worker is created by `AwardsThrowableMedallions.tsx:171` | `initArena()`: the `IntersectionObserver` pre-warm with `PREWARM_MARGIN_PX` = 700 px (`AwardsThrowableMedallions.tsx:55`, `:1156`) fired as the visitor scrolled in. The registered warm-up task (`:1123`, `AWARDS_WARMUP_ORDER` 40) did not run first: the warm-up scheduler runs only in idle time and `warmup:running:awards-arena` appeared at 25.6 s, after the scroll had ended |

No page-owned program is linked on the main thread after the loader, and none at the scroll positions of the section 10.4 link-wait stalls (y 3210, 6250-6290, 6540, 6680). So those waits are not WebGL programs of ours: the likely owner is Chrome's own shader variants (Skia or the display compositor compiling a variant the first time a mask, filter, blend mode or gradient effect appears), which this trace does not name and which I did not prove.

First-use GPU work other than links, after the loader (44 allocations of 512x512 or larger, same moments):

| when, y | thread | what |
|---|---|---|
| 1.46-1.51 s, y 230-330 | wind worker | two `texImage2D` 874x512 (`windFluidWorker.ts:617`) |
| 15.7-17.4 s, y 7200-8000 | Awards arena worker | 15 `texStorage2D` plus `texSubImage2D` of 1024x384, 5 of 1024x1024, one 512x512 (`three.module.js` texture upload, called from the arena worker) |

Before the loader ended there were 14 such allocations (koi worker `asciiKoiPondWorker.ts:1916` images, 1280x720, 768x768 and three 512x680; terrarium worker 640x1140 render targets). The Awards arena allocations spread over 2 s of scrolling in the gallery, which is the same place where section 10.4 found the 189 ms GPU task on a first visit.

## 10d. Browser-owned program links during the first scroll

Measured on 2026-12-11 with Chrome 158.0.8127.108, headless with the real GPU (ANGLE D3D11, Intel Arc integrated GPU), 1440x844 CSS px at device pixel ratio 2, production build of `perf/studio-v3` plus the prototype below. Headless only: no visible window was opened, so none of this was measured on a real display.

Scripts (usage header in each, all under `tests/perf/scroll/`): `gpu-trace.mjs` (one browser-wide Chrome trace of load, loader and one full touchpad-style scroll, GPU process included), `gpu-links-sum.mjs` (every program link in the GPU process, with context, scroll position, owner, late frame), `gpu-links-agg.mjs` (table of runs), `gpu-programs.mjs` (distinct programs, and which run a switch removes), `gpu-batch.mjs` (fresh and warm runs of several URL variants), `first-frame.mjs` (renderer main thread between loader end and the first scroll frame), `links.mjs` and `links-sum.mjs` (page-owned program links and large allocations), `tour-probe.mjs` (marks, frame gaps, requests and the loader's counter during the tour), `tour-state.mjs` (loop state and withheld fade-in with and without the tour), `tour-cover.mjs` (the loader against a loader without the tour, pixel by pixel), `tour-stills.mjs` (stills at N positions after a real loader run), `gap-what.mjs` (what ran during a frame gap, from a trace with `--cats timeline`), `prewarm-stills.mjs` (older, frozen stills of the first prototype). `sm.mjs` gained `NEXT_DIST_DIR`. `gpu-trace.mjs --up 1` scrolls back up after the way down.

### 10d.1 What carries the program events

The browser-wide trace categories `gpu.angle`, `gpu` and `viz` are enough (the 450 MB of `cc`, timeline and Skia categories add nothing for this). In the GPU process:

- `Program::MainLinkLoadEvent::wait` (category `gpu.angle`, GPU main thread) is the wait. It covers a link and also a load from the GPU disk cache (a load has no `LinkTaskD3D::link` task and takes about 0.1 ms).
- `ShaderTranslateTaskD3D::run`, `GetPixelExecutableTask::run`, `GetVertexExecutableTask::run` and `D3DCompile` (pool threads) carry the shader source in `args.source`. Skia's programs are recognisable by `sk_FragColor`, `sk_RTAdjust` and uniform names such as `uinnerRect_S1` (rounded-rect clip), `ublurRadius_S1` (rounded-rect shadow), `uthresholds_S1` and `uscale_S1` (gradient), `uedgeArray_S1` (anti-aliased polygon edge), `uoffsetsAndKernel_S1` (Gaussian blur), `uclamp_S1` (clamped texture); the page's own programs have its own names. Sources exist only on a fresh profile (a warm profile loads the binary).
- The command-buffer context that was running is the innermost enclosing `gpu` event on the GPU main thread: `WebGL` (page and worker WebGL contexts), `RendererMainThread` (canvas 2D on the main thread), `RendererBlinkWorker` (canvas 2D in workers), `RendererRasterWorker` (tile raster of the DOM), `BrowserRasterWorker` (browser UI), or `SkiaOutputSurfaceImplOnGpu::*` (the display compositor's draw, called `viz-draw` below).
- Scroll position comes from `sy:<y>` user-timing marks of a passive scroll listener; frames from an in-page requestAnimationFrame logger. A wait is "late" when a rAF gap over 16.7 ms overlaps it.

The earlier guess in 10c is confirmed: after the loader the GPU waits are Skia programs of Chrome, in four contexts, plus the page's own WebGL links that 10c already listed (wind worker, Awards arena worker).

### 10d.2 Links after the loader's end (three fresh runs, three warm runs on the same profiles)

| profile | before `loader:end` (waits / ms) | after `loader:end` (waits / ms) | during the scroll (waits / ms) | waits with a late frame (n / ms) | frames over 16.7 ms | stalls of 50 ms or more |
|---|---|---|---|---|---|---|
| fresh, median (range of ms after) | 61 / 971 | 103 / 918 (621-953) | 80 / 674 | 30 / 356 | 22 (13-24) | 5 (2-5) |
| warm, median | 70 / 136 | 94 / 38 | 66 / 28 | 0 / 0 | 4 (4-21) | 2 (1-6) |

(Second batch, no switch, run next to the prototype. The first batch, same build without the prototype code, gave fresh after 101 / 893, 30 frames over 16.7 ms, 5 stalls; warm after 95 / 44, 8 frames, 1 stall.) The warm profile loads its programs from the GPU disk cache: the after-loader waits are about 0.1 ms each and sum to 30-80 ms, so the 366 ms of 10.4 is a fresh-GPU-cache effect in this measurement. Why the headed passes of 10.4 saw 30-40 ms waits on a profile that had been used before is not established (their profile folders may not have kept the GPU cache). The warm profile's frames over 16.7 ms (4, and 21 in one run) and its 1-6 stalls are not link waits (the late-frame column is 0): something else costs frames there.

Fresh profile, after `loader:end`, by context and owner (count / ms, three runs; owner by source, Skia unless noted):

| context | count | ms |
|---|---|---|
| `RendererMainThread` (canvas 2D) | 32 | 321-338 |
| `viz-draw` (display compositor) | 15-19 | 100-353 |
| `RendererRasterWorker` | 20-22 | 156-179 |
| `RendererBlinkWorker` (worker canvas 2D) | 6 | 47-52 |
| `WebGL`, the page's own programs (wind worker, Awards arena worker) | 14-16 | 209-223 |

### 10d.3 What triggers them (fresh profile)

Method: one fresh-profile run per `?without=<layer>` (19 layers) and per injected style removing one effect everywhere (`mix-blend-mode`, `filter` and `backdrop-filter`, `mask-image`, `clip-path`, `box-shadow`, `will-change`, `border-radius`, `background-image`). A program counts as removed by a switch when it was linked in all three base runs and is absent in the switch run. One run per switch: shared programs (the same program linked by two drawers) are not attributed, and several rows are not removed by any single switch. Scroll positions are headless ones; the headed ones of 10.4 (3210, 6250-6290, 6540, 6680) line up with the 3217, 6208-6214, 6543-6555 and 6627-6724 rows.

| scroll y | context | programs (ms, mean of 3 runs) | what is drawn for the first time (effect) | trigger | removed by |
|---|---|---|---|---|---|
| none, 0.86-1.2 s after `loader:end` | main-thread canvas 2D, worker canvas 2D | about 21 + 2 (230-280 ms; the three late frames of 140, 100 and 33 ms) | gradients (linear, radial, many stops), Gaussian blur, hairlines, clamped texture draws | the gallery backdrop bakes started by the warm-up scheduler after the Hero intro: `galleryBackdrop/kozoAndSkySprites.ts`, `galleryBackdrop/watercolorMountains.ts`, `featuredH2/kozoTileWorker.ts` | `gallery-mountains` (7), `gallery-sky` (3), `gallery-fog` (1, 32 ms), rest shared |
| none, +1.4 s | page WebGL | 9 (85-90 ms) | wind fluid solver | `CustomWindCursor.tsx` timer (10c) | `wind` |
| 1181-1218 | main-thread canvas 2D | 5 (26 ms) | clamped and bordered texture draws | Projects sky atmosphere, `StudioFeaturedH2.tsx` with `featuredH2/skyAtmosphere.ts` | `projects-sky` |
| 3217-3253 | raster | 7 (45-70 ms; 4-7 late frames) | rounded-rect clip with coverage, circle edge, two-stop gradients under a clip, clamped image | the Projects sheet entering: cards with `rounded-[3px]`, ring, `shadow-[0_14px_30px_-18px]`, gradient surface, `StudioFeaturedH2.tsx` lines 1121-1192 | `projects-sheet`, `border-radius`, `box-shadow`, `background-image` |
| 3306-4955 | `viz-draw` | 15-17 (80-330 ms; late frames at 3874-3958 of 42-133 ms) | the tilted sheet drawn as 3D-transformed anti-aliased quads (`uedgeArray`, `vcoverage`), render surfaces with a rounded-corner mask (`uinnerRect`, 4953-4955) | the sheet's tilt (`will-change: transform` during `0 < pIn < 1`, `StudioFeaturedH2.tsx:737`), reacting to scroll events | `projects-sheet`, `border-radius`, `will-change` |
| 4790-4842, 6208-6214 | raster | 1-3 (8-13 ms each) | multi-stop gradients with clamp | sheet and gallery section gradients | `projects-sheet` (4790), `background-image` (6214) |
| 6543-6555 | raster | 4-5 (30 ms; 5 late frames) | rounded-rect blur (`ublurRadius`, `uproxyRect`): `box-shadow` on a rounded element; circle edges | gallery entry cards and rings | `box-shadow`, `border-radius` |
| 6693-6851 | main-thread canvas 2D | 9-13 (90-120 ms; late frames of 58-75 ms) | radial and linear gradients, round-cap lines, text atlas draws, Gaussian blur | Awards medallion texture bakes, `awards/medallionTextures.ts` (`bCtx.filter = "blur(2.5px)"`) from `AwardsThrowableMedallions.tsx` | `awards-arena` |
| 6777-6800 | page WebGL | 7 (130-190 ms; two of 40 ms) | three.js PMREM and materials | Awards arena worker (10c) | `awards-arena` |
| 6945, 6991-7066 | raster, worker canvas 2D | 5 (40 ms) | rounded-rect blur, gradients, clamped textures | Awards arena worker 2D and cards | `awards-arena`, `box-shadow` |
| 12158, 12258 | raster, `viz-draw` | 2-3 (10-20 ms) | polygon edge (`clip-path`), blur kernel, blend | footer ridgeline, `MonumentRidgelineFooter.tsx:374` | `footer-ridgeline`, `clip-path` |

Not triggers: `?without=wave` removes no program (the wave overlay does not cause the y 3210 wait; the Projects sheet does), `koi` none, `terrarium` one, the blend-mode and CSS-filter styles none or three small ones.

### 10d.4 The first scroll frame at y 0

Tracing only (no in-page probe, no scroll listener; categories `devtools.timeline`, `cc` and the CPU profiler added), two fresh and two warm runs, scroll stopped at y 1300. No main-thread task of 12 ms or more lies within 300 ms of the first wheel event; the longest is 5.7-8.4 ms. The only task of 12 ms or more between `loader:end` and the first wheel (the wheel comes 1.3 s later) is a 17-22 ms frame 10-11 ms after `loader:end` (`FunctionCall` `CloudShader.tsx:912`, the cloud shader's frame, with 12-16 ms of style update), once per run. The 175 ms of 10.4 does not reproduce here: it was either specific to the headed window or an artefact of the measuring probe (the headed probe was not run again). The V8 CPU profiler produced no samples in a browser-wide trace, so no function name comes from samples; the name above comes from the timeline's `FunctionCall` event with source maps.

### 10d.5 The product: the `prewarm` readiness item (the tour)

Code: `loader/prewarmStart.ts` (registers the item, weight 6000, and loads the tour as its own chunk so the initial bundle stays inside its budget), `loader/prewarm.ts` (the tour), `loader/prewarmPlan.ts` (pure parts: stops, frame pacer, dwell; unit-tested in `tests/unit/prewarm-plan.test.ts`), `core/pendingImages.ts` (a registry of image loads that detached `new Image()` objects start; `StudioArchiveM3.tsx` registers its five previews), a parse of `?prewarm` in `loader/params.ts` and three lines in `loader/controller.ts`. Behaviour, the switches and the marks are in `docs/perf/loader/READINESS.md`. The tour:

1. waits until every other readiness item has settled (`readiness.subscribe`), so it starts after the warm-ups, the wind effect and the Awards arena;
2. covers nothing and hides nothing: the loader stays up, drawn at opacity 0.999 so that the display compositor still draws the page beneath it (see 10d.6);
3. measures the page's maximum scroll once, then moves `window.scrollTo` down in steps of a quarter viewport (about 211 px, 59 stops at 844 px) and back up the same stops (353 scroll positions in all, counting the ramps), every second stop half a CSS pixel off the pixel grid; each move is a 3-frame ramp (the page's transforms and clips are drawn differently while moving), and at each stop it waits an adaptive dwell: at least 4 frames and 40 ms, then until 4 consecutive frames come on time (a pacer learns the display's frame time from the lowest median-of-5 interval, so 60, 120 and 240 Hz all work), at most 700 ms;
4. returns to the start position (`scrollY` as it was, 0 on a normal visit) and waits at least 6 frames, quiet, with the Hero uncovered (`data-hero-covered` false, which the page's own observers set);
5. waits until every `<img>` it brought into view (an `IntersectionObserver` over the page's images) and every image a section fetched ahead is loaded and decoded: network-bound, no time limit;
6. reports done. The counter follows the item's progress (stops 80 percent, return 90, images to 100) and reaches 60 only then; the reveal (60, 450 ms hold, 1100 ms expansion) is unchanged: `loader:end` 1.55-1.56 s after `loader:sixty` in every run below, `sixty` 74 ms after `prewarm:end`.

`?prewarm=off` runs no tour. `?loader=skip` and a pinned `?loader=<0..1>` run none. `?loaderHold=prewarm` holds the item open until `window.__loader.finish("prewarm")`. Reduced motion keeps the tour (it is a loader-time measure with no visible motion). All tiers run it, including `software` (10d.9).

### 10d.6 Coverage: what the tour moves under the loader, and the cover

Method (`gpu-batch.mjs`: per variant and run, a FRESH profile (empty GPU shader cache) with load, loader and one full touchpad scroll down and back up to y 40, then the same profile again (WARM); `gpu-links-agg.mjs` and `stalls.mjs`). Chrome 158, headless, real GPU (ANGLE D3D11, Intel Arc), 1440x844 CSS px, device pixel ratio 2, production build, three runs each. The headless rAF runs at about 8.3 ms, so frame-count floors take about twice as long on a 60 Hz display (not measured). "After" is after `loader:end`.

| build | profile | before `loader:end` (waits / ms) | after (waits / ms) | late-frame waits | frames over 16.7 ms | stalls of 50 ms or more | `loader:end` (s) |
|---|---|---|---|---|---|---|---|
| `?prewarm=off` | fresh, median | 119 / 1510 | 44 / 234 | 10 / 54 | 5 (3-6) | 0 | 6.1 |
| `?prewarm=off` | warm, median | 127 / 149 | 39 / 10 | 0 / 0 | 1 | 1 | 5.2 |
| tour, final build | fresh, median (3 runs) | 169 / 1387 (1356-1815) | **0 / 0** (all 3) | 0 / 0 | 1 (1-2) | 1 (1-2) | 13.4 |
| tour, final build | warm, median (3 runs) | 171 / 150 | **0 / 0** (all 3) | 0 / 0 | 1 | 1 | 13.1 |

All six final runs have zero program links after `loader:end`; `links.mjs` on a fresh and a warm profile (CDP hook on `linkProgram` in the page and its workers, with and without the tour) finds 0 page-owned links and 0 large allocations after the loader in all four runs, as before the tour. The remaining stalls in the final runs are one per run, 58-67 ms at y 982-1008 on the way back up (7 frames), plus one of 50 ms at y 5054 on the way down in one run: not link waits (no wait is late). The y 1000 one was traced (renderer timeline, two runs, 75 ms rAF gaps at y 995 and 1007): the main thread sits in `Commit` for 80 ms waiting for `GpuImageDecodeCache::DecodeImage` (40-43 ms, a raster worker) when the Hero comes back into view, that is the Hero's own image re-decode after its layers were `visibility:hidden` (the pause observers); it also occurs without the tour (warm `?prewarm=off` runs: 50-58 ms at y 978-1011; the fresh `off` runs had none, why is not established). The owner's pause rules say to leave that state as it is, so it is left, and a decode-cache pin of the Hero plates is the next thing to try (not done).

Before `loader:end` the waits go from 119 to 169 (about 50 more links, about 0.4 s of GPU time under the loader, the display compositor's among them), and after it from 44 to 0. The tour had to be finer than the first prototype (one 0.8-viewport jump per stop left 14 waits / 115 ms; 0.5-viewport steps with a translucent cover left 4 / 23 ms):

| tour variant (fresh, 3 runs unless noted) | after (waits / ms), medians | tour (s) | frames over 16.7 / stalls |
|---|---|---|---|
| quarter-viewport steps, adaptive dwell, ramps, half pixels, bounce, cover 1 | 3 / 17.1 (3-3, 13.5-18.3) | 8.2 | 4 / 2 |
| the same, fixed dwell of 8 frames, cover 1 | 4 / 17.5 (3-4) | 11.0 | 1 / 1 |
| the same as the first row, cover 0.999 (the product) | 0 / 0 (all 3) | 8.2 | 4 / 1 |
| cover 0.9999 and 0.99999 (2 runs each) | 0 / 0 | 8.2 | n/a |

The three display-compositor programs left with an opaque cover (13-18 ms) are the ones for the tilted Projects sheet at y 4100-4130 (a texture quad with a plain colour attribute) and the rounded-rect clips at y 4416 and 6400-6490 (`uinnerRect_S1`, `uradiusPlusHalf_S1`): the compositor does not draw what an opaque cover hides, and any cover opacity below 1 (down to 0.99999) makes it draw them. An earlier measurement with a coarser tour saw no difference from the cover, because other programs were still standing; with this tour the cover is the last step.

**Adaptive against fixed dwell.** At the same cover (opacity 1) the adaptive dwell leaves 3 waits (17.1 ms) against 4 (17.5 ms) for 8 fixed frames per stop: equal coverage, and the tour is 8.2 s instead of 11.0 s (the fixed dwell cannot know when a stop's links have finished; the adaptive one waits only while frames are late). The adaptive dwell is kept. I did not run the fixed dwell with the 0.999 cover.

**Does the loader look the same?** `tour-cover.mjs`: one screenshot about every 250 ms of the real tour (22 shots, scroll positions 70 to 12027, down and up), against a loader held with nothing moving (`?loaderHold=gate&prewarm=off`), every pixel outside the picture window and the counter text (rectangles grown by 12 CSS px), 2880x1688 px: maximum channel difference 0 in all 22 shots, 0 differing pixels. A cover at 0.999 mixes 0.1 percent of the page in, at most 0.26 of an 8-bit level, so the page cannot show through or move behind it. While the tour runs the loader shows its first picture, the counter (38 to 55 in the probe, about one step per 0.5 s) and the same panels; at the end of the tour the counter goes to 60 and the reveal runs as before. `prewarm:end` to `loader:sixty` is 74-75 ms.

Loader frame gaps (`tour-probe.mjs`, rAF, one first visit): before the tour (start-up) gaps of 58-417 ms exist as without the tour; during the tour (8.2 s, 951 frames) 9 frames over 16.7 ms, 3 over 33 ms, and exactly 3 gaps of 50 ms or more (50, 58 and 67 ms); after `loader:sixty` none over 33 ms. `loader-time.mjs`, gaps over 100 ms: none in the tour and none after `sixty` in the 10 first-visit and 5 repeat-visit desktop runs, the 2 phone runs (first and repeat) and the 2 `noParallelCompile=1` runs of the table below (the software tier was run without a tour there, see below) (the earlier 150 ms gap 0.6 s after `sixty`, which the prototype caused by starting the warm-up scheduler at tour start, is gone: the warm-ups are readiness items now and have finished before the tour starts).

Loader time added (`loader-time.mjs`; `ready` is when the counter can reach 60):

| visit | no tour: `loader:end` | with the tour: `loader:end` | tour |
|---|---|---|---|
| first visit (desktop) | 5.0-5.6 s (3 runs) | 13.2-13.8 s (5 runs) | 8.1-8.2 s |
| repeat visit (desktop, warm HTTP cache) | 3.8-3.9 s (3 runs) | 11.5-11.7 s (5 runs) | 7.9 s |
| phone 412x915 (first, repeat) | not measured | 11.2-11.5 s, 9.9-10.2 s (2 runs) | 6.3-6.4 s |
| `&tier=software` (first) | 3.0-3.4 s (2 runs) | 10.8 s (probe), 11.2 s (batch median of 2) | 8.1 s |
| `&noParallelCompile=1` (first, repeat) | not measured | 13.8-13.9 s, 11.6-11.7 s (2 runs) | 8.1-8.4 s |

The owner's decision is that the loader's length is not a goal. At 60 Hz the tour would take about twice as long (frame-count floors); not measured.

### 10d.7 Images

The tour causes these requests (CDP network log during the tour, hardware tier; every one was already going to load on the first scroll): `/_next/image?url=/projects/{utmax,keyac,utmap,audioSLM,blazingaudio}.png&w=828&q=75`, 14,509 + 34,805 + 63,043 + 30,234 + 16,612 = 159,203 bytes, the five Archive hover previews that `StudioArchiveM3` fetches (detached `new Image()`) once its observer (1200 px margin) sees the section. All `<img>` elements of the page (4 project, 3 editorial) were already loaded by the stage 3 warm-ups, so nothing else is requested. The tour's end waits for these five to load and decode (`core/pendingImages.ts`; `img.decode()`), and for every on-page image the observer saw (`whenDecoded`), with no time limit.

On the software tier the tour brings in 22 requests, 2,334,489 bytes, because that tier loads more on its first scroll: the koi pond sprites (7 webp, 653 KB), two cloud puffs (50 KB), the four project images at `w=1920&q=90` (419 KB), the three editorial JPEGs at `w=1200&q=90` (1.05 MB) and the five previews (159 KB).

### 10d.8 Side effects of the tour and how each is handled

| place | trips? | effect and handling |
|---|---|---|
| `ScrollMonolithSection.tsx` `onEarlyScroll` | yes | hardware tiers: none (`startedUnderLoader` already starts koi and terrarium). Software tier: the first scroll latches the main-thread koi pond and terrarium, so the tour creates them under the loader; after the tour their loops are registered and inactive at y 0 (`tour-state.mjs`: `koi:koi:frame` present and not active, absent without the tour). That is the same state a visitor's first scroll creates, a few seconds earlier. |
| `SmoothScrollDamper.tsx` | yes | re-syncs on each external `scrollTo` and at the return; its state after the loader is the state after a `scrollTo(0)` (the loader itself calls one at start and in `dispose`). |
| `core/warmup.ts` | yes | no effect: every task has run (items) before the tour starts. |
| hero observers (`StudioSite.tsx`, `FaceParticleStage`) | yes | the Hero is covered and paused while the tour is away and uncovered at the return; the tour waits for `data-hero-covered` false before it ends. After the loader: same loops active, same `data-hero-covered` (false), same final y 0 as `?prewarm=off` (`tour-state.mjs`, base against base and tour against base: 0 differing hardware loops except the one below). |
| koi and terrarium pause by scroll position | yes | pause and resume once; state at y 0 equals the state without the tour. |
| experience deck physics loop (`StudioExperienceP3.tsx`) | no (found by the tour's state check) | not the tour: in the baseline (`?prewarm=off`) the loop was "active" at y 0 for the whole visit in about one visit in two (ticks 0, cards unmoved, probe stuck active). Cause: the tick was installed in a passive `useEffect`; when the first frame ran before it, the empty placeholder ran, the frame id stayed set and `wakePhysics` never scheduled again (so later card moves would not animate either). The effect is now a `useLayoutEffect` declared before the one that wakes the loop. 5 of 5 visits afterwards: inactive at y 0 with and without the tour. |
| hero hills parallax, software tier | yes (found by stills) | the software tier has no parallax, but `resnap()` on every pause/resume wrote the current scroll position into the layer offsets, so after any visit to the paused Hero (the tour, or a visitor who scrolls down and back) the hills sat about 10 px off their rest position; the tour made this visible at the first frame. `HeroBgD02AlpineHills.tsx` `resnap()` no longer snaps the scroll position on the software tier. |
| the withheld parts' fade-in | no | opacity series from `loader:end` for 2.5 s, 301 frames both ways: largest difference 0.001 (base against base 0.001; hardware) and 0.001 (software). |
| wheel, keys, scrollbar, touch | blocked or ignored | the loader already stops wheel (capture listener) and makes the page `inert`; `html:has(.studio-loader){overflow:hidden}` stops scrollbar and touch scrolling. The tour re-writes its position every frame of a move and keeps no state that input can change; the spec drives `wheel`, `PageDown`, `End`, `Space` and a scrollbar drag during a held tour and checks the tour's trace and the final y. |
| scroll restoration, hash links | no | `app/layout.tsx` sets `history.scrollRestoration = "manual"` and scrolls to 0, so a reload from mid-page or a `#hash` link ends at 0 today; the tour records `scrollY` at its start and returns to it. The spec checks the final y against the `?prewarm=off` result after a mid-page reload and a hash link. |
| the handover to the live page | yes | the last expansion frame against the first frame after the unmount (`loader.spec.ts`, frozen Hero, DPR 1): identical to within noise without the tour (24-245 pixels off by 1); after the tour, 1 200 to 4 000 pixels of the Hero's hills differ by 1 or 2 levels of 255 (6 runs, every tour variant, also with cover 1 and down-only), nowhere else. Invisible, and the 12 frozen stills at position 0 are identical (maximum channel difference 0); the cause is open (see 10d.11: ruled out are the plates' transforms, `will-change`, the `visibility` toggle and the cover opacity). The spec's bound for the tour case is 8 000 pixels and 2 levels. |
| frozen page at rest, tour against `loader=skip` | yes | `loader.spec.ts` (frozen Hero, DPR 1, one run each): without the tour 0 pixels differ from `loader=skip` (noise 0); after the tour 504 pixels (cover 1) to 2 463 pixels (cover 0.999, every variant between 1 138 and 2 460), never more than 1 level of 255, in rows 282-831 (the Hero's hills); a plain scroll down and back on `loader=skip` gives 26 pixels. Invisible; the cause is open (10d.11). The spec bounds the tour case at 0.5 percent of the pixels and 1 level. |
| 60 Hz displays | n/a | the pacer reads the display's frame time; the tour is longer (not measured). |

Stills (`tour-stills.mjs`, `?freeze=5000&seed=1`, after a real loader run, 12 positions evenly from 0 to the bottom, 2880x1688 px; `off` is `?prewarm=off`, `off2` is the same again as the noise floor):

| tier | off2 against off: worst channel difference | tour against off: worst channel difference |
|---|---|---|
| hardware | 6 | 9 (one pixel over 8 at position 6) |
| software, after the hills fix | 5 | 5 |

(Before the hills fix the software tier showed a channel difference of 141 over 3.0 million pixels at position 0: that was the offset above.) Phone stills were not taken.

### 10d.11 Follow-up: the tour's budget, the hills difference, the picture rhythm

**Budget (owner decision: loader time does not matter, only stutter in either scroll direction).** I tried budgeted stop lists taken from the traces (about 0.5 s, 1 s and 2 s of tour, stops only where the traces show a program linking, `prewarmStops` / `prewarmUp` switches, 35 stops at most) against `?prewarm=off`, alternating, one round each (fresh / warm; after-loader waits and ms; frames over 16.7 ms and stalls of 50 ms or more over the whole scroll):

| variant | tour (s) fresh / warm | after fresh | after warm | frames over 16.7 / stalls >= 50 ms, fresh | warm |
|---|---|---|---|---|---|
| `off` | 0 | 44 / 423 ms | 39 / 21 ms | 43 / 9 | 36 / 8 |
| about 0.5 s | 1.3 / 1.0 | 4 / 29 ms | 0 / 0 | 94 / 10 | 42 / 7 |
| about 1 s | 1.5 / 2.4 | 3 / 25 ms | 2 / 1 ms | 30 / 4 | 60 / 1 |
| about 2 s | 3.4 / 2.6 | 2 / 19 ms | 2 / 1 ms | 119 / 6 | 68 / 1 |

One round only (the machine was shared; the second and third round were cancelled when the owner's decision came in), so none of this is a median and the late-frame counts are noise. What it shows: every short list left a few waits (2 to 4) and stalls of 50 ms or more (1 to 10 per scroll, at the up-only positions 985, 6471, 7104-7245 and 7807 px among others), where the full tour of 10d.5 left none after the loader in its three fresh runs; none of the short lists reached zero in both directions. The product therefore keeps the full-coverage tour of 10d.5 (every quarter viewport, down and back), 8 to 9 s at 120 Hz, fresh or warm (the dwell's floor, not the cache, sets the length). No stop was dropped: the traces list programs, not the tile rasters and image decodes the quarter-viewport grid also covers. The switches were removed again.

**Hills (not fixed, bound kept).** After the tour the frozen page differs from `loader=skip` by 1 level of 255 on 500 to 2 500 pixels of the Hero's hills (rows 282-831), while the stills at position 0 (tour against off, tiers high, low and software: 0 pixels) are identical. Ruled out with frozen A/B runs: the plates' inline transforms (identical strings and computed matrices after the tour), `will-change: transform` removed on the plates (worse: 3 600 pixels), the plates forced `visibility: visible` while the Hero is covered (990 pixels), both together (2 700 pixels), the cover's opacity (1 or 0.999), down-only, ramp 1 and step 1.0 (all 500 to 2 500). It needs a layer raster/tile-level explanation that page code cannot see; the spec keeps the tour case's bound (0.5 percent of the pixels, 1 level) and the strict no-tour case.

**Awards backdrop in the stills (tier high and low, position 2).** Tour against off differs by up to 7 levels on about 25 percent of the pixels, all in the misty backdrop above the stones (the five stones are identical); off against off2 differs by 0 there on tier high. The backdrop is ambient (wind and fog driven by scroll), so a state that depends on the visit's scroll history is expected and a visitor's own first scroll produces the same; I did not test that explanation (a loader=skip run with a scroll down and back).

**Picture rhythm (merged `perf/loader-picture-beat`).** The tour does not disturb it: one visit, fresh, 7 s tour start: the pictures changed every 500 to 511 ms through the whole tour (slots at 6917, 7418, 7928, 8431, 8937, ... 14984 ms: 502, 510, 502, 507, 508, 501, 500, 501, 500, 508, 511, 507, 501, 509, 500, 500, 505 ms), `loader:sixty` at 15695, `loader:cut` at 15997 (302 ms after sixty, on the beat) and `loader:end` at 17616 (1619 ms after the cut). `tour-probe.mjs` now lists the picture slots (`pictureSlots`, `pictureSlotsDuringTour`).

### 10d.9 The software tier

Measured with `?tier=software` on this machine's real GPU (so these are the software tier's code paths and canvas shaders on a hardware GPU, not a machine without a GPU; two fresh runs each):

| `&tier=software` | before `loader:end` | after (waits / ms) | late waits | frames over 16.7 ms | stalls of 50 ms or more | `loader:end` (s) |
|---|---|---|---|---|---|---|
| no tour | 70 / 474 | 53 / 302 | 18.5 / 128 | 6.5 | 1 (117 ms at y 24-54 on the first scroll frames) | 3.1 |
| tour (`&prewarm=on`) | 122 / 891 | 2 / 7.8 | 0 / 0 | 1 | 0 | 11.2 |

The tour takes the software tier's first-scroll link waits from 53 to 2 and removes its 117 ms stall, so the tour is on for every tier; the cost is the same 8 s. Not established: a machine without a GPU (SwiftShader). Its programs link on the CPU, its frames are slower and the adaptive dwell would stretch the tour (at most 700 ms per stop).

### 10d.10 Not built, and what is not established

`?prewarm=effects` (replaying the paints with hand-made elements) was not built: there are 85-100 distinct programs per fresh run in four contexts defined by the exact paint structure, and the display-compositor ones depend on the sheet's tilt state; a replay of the real content is simpler and, with 10d.6, complete in these runs.

Not established: anything on a real display (a visible window was never opened); 60 Hz and 240 Hz timing (the pacer is unit-tested at 60, 120 and 240 Hz, the tour was measured at the headless 120 Hz-like cadence only); phone stills; a software machine without a GPU; why `off` fresh runs show no Hero re-entry stall and warm ones do; whether a cleared GPU cache with a warm HTTP cache is common; the official-suite results are in the commit message and the run log, not here.

## 11. Limits of the evidence

- **Costs** (busy ms, task lengths, thread busy, forced style, layers, listeners, long tasks, decodes, attribution deltas) are measured and valid on this machine and GPU; they come from a headless Chrome with the real GPU and the same code paths as a visitor on this laptop. Numbers are from a loaded machine and vary pass to pass; ranges are given where there were several passes.
- **Frame pacing** in headless is not a display. The page ran its requestAnimationFrame at 8.3 ms, but headless has no physical display to present to, so "120 fps, zero missed frames outside the gallery" is not a pacing claim. The only frame-pacing numbers are in section 9, from one headed window on the real panel, with other work possibly running; positions of the stalls changed between passes.
- The headed viewport is 1440x822, not 1440x844 (screen height); y values were normalised.
- Headless device metrics were emulated (device pixel ratio 2). Scroll offsets changed in whole CSS pixels there; the headed value was not checked.
- Garbage collection, the native `requestAnimationFrame` self-time bucket and `(program)` are native time that the profile cannot attribute to a function.
- Image decode sources, per-task causes of GPU tasks, input latency without the damper, first-visit network cost, a GPU-process profile and any touch-panel behaviour were not measured.
- Attribution rows are single passes; the mineral worker task length varied 3.3 s to about 20 s between passes.
- Instrumentation: a passive scroll listener read `scrollY` in the first trace set (it absorbed forced style cost that the next listener would have paid); a second set sampled marks from the driver instead and gave the same totals for the damper line.
