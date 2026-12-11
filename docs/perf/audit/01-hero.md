> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## Hero zone (Zone 1) performance audit (read-only, static reading only)

### 1. Verdict
Shader math is not what costs the most in the Hero. Composited pixels and update frequency are. The Hero stacks about 8 full-viewport layers at native DPR:
- 4 image layers with `will-change: transform`
- the cloud canvas behind a CSS mask
- the DAVID layer
- the full-viewport particle canvas
- the fog canvas
- plus the wind-cursor canvas on desktop

The particle canvas covers the whole viewport, so every particle commit damages the full screen. On desktop the particle loop never goes idle while the mouse is anywhere in the window, so the whole stack is recomposited at the display's refresh rate (144/240 Hz). The hardest-hit desktops are those with an integrated GPU, and especially an iGPU driving a 4K screen. On phones, native-DPR image layers (about 50 MB) plus three unsynchronised ~30 Hz producers dominate. Non-passive touch handlers and whole-site React re-renders add main-thread latency on top.

### 2. Findings, ranked by expected real-world impact

| # | Finding | Evidence | Who it hurts | Confidence | Fix that keeps the look | Effort | Visual risk |
|---|---|---|---|---|---|---|---|
| 1 | **The particle loop never idles on desktop.** `pointerOver` resets `idleSeconds` every frame, and "inside" means anywhere in the full-viewport canvas. High tier has `minIntervalMs = 0`, so the worker renders and commits at 144/240 Hz while the cursor merely rests on the page. A resting cursor still drives a 0.82-radius "breeze" curl-noise for about 40% of beads. | `particleEngine.ts:1201-1211`, `FaceParticleStage.tsx:349-356`, `worker.ts:101-110` | weak desktop/iGPU, high-refresh displays | proven | Run at full rate only while the pointer moves, is held, the vortex/kick is active, or the morph is running. After about 300 ms of stillness, cap to 60 Hz (the slow breeze looks the same). | S | needs tuning |
| 2 | **Compositor overdraw from the full-viewport layer stack.** Per composite: sky 1.0 + cloud render pass 0.7×2 + far 1.0 + mid 1.0 + DAVID ~0.3 + particles 1.0 + fg 1.0 + fog 0.34 + wind canvas ≈ **6.5–7.5 screens**. That is ≈15 Mpx per composite at 1080p (≈2.2 Gpx/s at 144 Hz, about 18 GB/s of blend traffic on a 25 GB/s iGPU bus); ≈62 Mpx at 4K; ≈17 Mpx per composite on a 412×915@2.625 phone. | `HeroBgD02AlpineHills.tsx:872-987`, `DavidBackdrop.tsx:23-35`, `FaceParticleStage.tsx:662-666`, `CustomWindCursor.tsx:1059` | all, worst on iGPU at 4K and on phones | likely (traffic numbers are estimates) | (a) Size the particle canvas to the bust bounding box plus a margin: ~44% fewer pixels on 16:9 desktop, ~55% fewer on phone. (b) Long term: a single Hero compositor canvas that draws sky, clouds, far, mid, DAVID, particles, fg and fog in one GL pass, caching the static plates in an FBO. | (a) M, (b) L | (a) needs tuning (wisps/vortex can leave the box), (b) none if done exactly |
| 3 | **Three unsynchronised ~30 Hz producers.** Idle particles (worker, 32 ms), clouds (main thread, 32 ms) and fog (main thread, 32 ms) each keep their own `lastTimestamp`. When idle this can mean up to about 90 full-screen composites/s instead of 30. | `worker.ts:101-115`, `CloudShader.tsx:908-926`, `HeroBgD02AlpineHills.tsx:600-631` | phone, iGPU | proven that they are independent; the interleave needs measurement | Gate all three on a shared slot such as `floor((performance.timeOrigin + now) / 33.3)`, or move clouds and fog into the particle worker as extra OffscreenCanvases. | S–M | none |
| 4 | **The cloud canvas has a runtime CSS `mask-image`.** It costs an extra render surface of about 0.7 viewport on every composite. The software tier already strips it and bakes the fade into Canvas2D. | `CloudShader.tsx:55-56, 1172-1179` (used with `horizonFade`); software path at `:736-737` | all GPU tiers | proven | Bake `HORIZON_FADE_MASK` into the shader's output alpha (`alpha: true`, premultiplied). | S | none |
| 5 | **Main-thread RAF loops spin at display rate just to skip frames.** Clouds and fog both re-request rAF every vsync while throttled, so the main frame pipeline runs at 120–240 Hz. Each draw also needs a main-thread commit. | `CloudShader.tsx:911-915`, `HeroBgD02AlpineHills.tsx:608-612` | high-refresh displays, phones (power) | proven | Schedule from one shared ticker, or move to a worker as in #3. | S | none |
| 6 | **Whole-site React re-renders.** `StudioSite` state changes (`heroVisualsReady`, `heroParticlesReady`, `settled`, and `heroPaused` both ways at the 98lvh scroll point) re-render every zone. No zone is memoised. The `heroPaused` re-render lands mid-scroll. | `StudioSite.tsx:40-45, 81-107, 164-186`; the only `memo()` in `app/components` is `terminal/Console.tsx` | phone | proven that the re-renders happen; their cost needs measurement | Keep `heroPaused`/`settled` in a ref or external store read only by the Hero, or memoise the lower-zone subtree. | S | none |
| 7 | **Non-passive `touchmove` on the full-viewport canvas.** The first touchmove of every gesture that starts on the Hero waits for the main thread before scrolling. | `FaceParticleStage.tsx:239` | phone | likely | Make the listener passive by default and handle the horizontal "interact" intent through `touch-action` (pan-y already set) or pointer events. | M | needs tuning |
| 8 | **The phone workload is barely lighter.** The only width-based change is 52k vs 90k particles, and point size is scaled up by √(90k/52k) = 1.32, so fill stays the same. Clouds, fog, parallax and all 4 native-DPR layers are identical. Landscape phones and tablets (≥768 px) get 90k. Nearly all phones (Adreno 6xx/7xx, Mali-G, Apple) and Iris Xe / Ryzen "Radeon Graphics" laptops land in `high`. | `FaceParticleStage.tsx:277`, `particleEngine.ts:1066-1068`, `gpuTier.ts:14-15` | phone, iGPU laptop | proven | Add a capability/frame-time governor (step DPR, count and cadence down when the worker's frame interval runs over budget). Use `pointer:coarse` or device memory, not width alone. | M | none on capable hardware |
| 9 | **The point-cloud file is not preloaded.** `face-particles.bin` (720,016 B, uncompressed format) is fetched only after the worker chunk loads and evaluates. Phones download all of it and use 58%. The curtain has a 2,200 ms ceiling. | `worker.ts:255`, `app/layout.tsx` (head contains only the scroll script), `StudioEntryCurtain.tsx:40-44` | phone, slow networks | proven (whether the ceiling actually triggers needs measurement) | Add `<link rel="preload" as="fetch" crossorigin>` (main-thread fetch, transfer the buffer), or ship a 52k-prefix file. | S | none |
| 10 | **Full-size images to phones.** Four 1920×1080 `unoptimized` WebPs decode to 33 MB of CPU memory on phones; about 75% of each is cropped away by object-cover. | `HeroBgD02AlpineHills.tsx:880-978`, `StudioSite.tsx:24-29` | phone memory | proven | Serve responsive sources (an 828/1080 variant via `srcset`, or `/_next/image?q=75`). | S | none |
| 11 | **Particles idle at ~31 Hz forever on high/low tiers.** Only software stops when idle; the always-animating wisps (1.4%) keep the full 91k draw and full-screen commit running. | `worker.ts:96-110, 129` | phone, battery | proven | Lower idle cadence for the bust (24–30 Hz is already near the floor); the real win comes from #2(a) and #3. | S | needs tuning |
| 12 | **Settle triggers koi/monolith init right away.** `heroSettled` starts the koi/monolith worker init immediately while the Hero may be at full rate. | `ScrollMonolithSection.tsx:329` | iGPU, phone | needs measurement | Wait for `settled` plus an idle period, or for the particle loop to go idle. | S | none |

### 3. Direct answers, with numbers

**1. GPU cost per frame**

| | Particle fragments per frame | Point size |
|---|---|---|
| Phone 412×915, DPR clamped to 1.5 (canvas 618×1373) | 52.7k × ~8.8 px² ≈ **0.46 M** | base 3.02 px |
| 1080p @1 (canvas 1920×1080) | 91.3k × ~15.5 px² ≈ **1.41 M** | base 4.02 px |
| 1536×864 @1.5 | ≈2.1 M | – |
| 4K @2 | ≈3.3 M | – |

- Fragments use premultiplied blending, depth LEQUAL, and `discard`, which forces late-Z. Each is about 35 ALU ops plus 1 `sqrt`.
- Two passes per frame: a transform-feedback update and a render pass.
- Settled beads fast-exit. Curl noise is 2 `snoiseGrad` calls and runs only for displaced beads, beads in the breeze/trail/vortex region, and the 1.26k wisps. The trail loop is 12 iterations.
- Buffer traffic is about 112 B per particle per frame, i.e. 10.2 MB per frame on desktop (1.5 GB/s at 144 Hz).

Clouds:
- 22 value-noise octaves per cloud fragment (8+5+6+3), i.e. 88 sin-hashes.
- The canvas is 0.48× CSS pixels, capped at 960 px wide (not 0.75): 922×363 on desktop, 198×308 on phone.
- Scissor rects cover about 40% of the canvas on desktop and about 90% on phone; frame interval 32 ms.
- Total ≈ 8–9 M hashes per frame. That is under 1–2% of the GPU.

Fog:
- 5 fBm × 3 octaves × 4 gradient hashes = 60 hashes per pixel.
- 480×160 on desktop, 160×100 on phone, 32 ms interval. Negligible.

**2. Canvases and contexts**
- 1 throwaway probe context: `gpuTier.ts:52-77` creates a WebGL2 context and then loses it.
- 1 WebGL2 context in the worker: the particles.
- 2 on the main thread: clouds (WebGL1, `alpha: false`, opaque over the sky image) and fog (WebGL2).
- Plus the wind-cursor canvas (other zone).
- Particle backing store includes a depth buffer: 1920×1080 is about 25–33 MB, the phone canvas about 10–14 MB.
- Overlays: 4 `will-change: transform` layers, plus 2 more nested scales on mobile; DAVID uses `will-change: opacity` + `translateZ`, and sits at opacity 0.0001 so it is still drawn; 1 `mask-image`.
- No filter, blend mode or backdrop in the Hero. `globals.css` has nothing that applies here.

**3. Boot timeline**
1. HTML: the 4 image preloads, plus about 10 font preloads. `Inter` is used nowhere and `Monoton` only in v2.
2. Hydration of the whole site.
3. Main-thread probe context, created synchronously.
4. Worker is created, then fetches the `.bin`, parses it, rasterises "Hi." (1024×512 + `getImageData`), compiles shaders synchronously in the worker, runs 4 pre-warm frames and `gl.finish()`.
5. The worker waits for `fontsReady` (2 rAFs after `document.fonts.ready`, or a 600 ms fallback), posts `ready`, then runs 4 calibration ticks.
6. Cloud and fog contexts are created one rAF after mount and compile with `KHR_parallel_shader_compile` (polled each rAF). Without that extension the link blocks the main thread.
7. The curtain lifts when `ready` and the 4 decodes plus fonts are done, or at 2,200 ms, with a 500 ms fade.
8. Settled at a morph time of 1.40 s, which triggers whole-site re-render #3 and the monolith init.

**4. Per tier**

| | high | low | software |
|---|---|---|---|
| Particle count | 90k/52k | 42k | 20k (Canvas2D worker) |
| Particle DPR cap | 1.5 | 1.0 | backing ≤540 px |
| Active rate | uncapped | 62.5 Hz | 30 Hz |
| Idle rate | 31 Hz | 25 Hz | stops |
| Clouds | 0.48× CSS, ≤960 px, 32 ms | 0.36× CSS, ≤640 px, 48 ms | static Canvas2D |
| Fog | ≤480×160, 32 ms | ≤360×120, 42 ms | static |
| Parallax | on | on | off |

Below 768 px only the particle count changes, and the larger point size keeps fill the same.

**5. Pause behaviour**
- Hidden tab, the 98lvh sentinel, fog at 0.40vh and clouds at 0.95vh are all honoured.
- Loops that do not pause properly are covered in findings #1, #5 and #11.

**6. Resize behaviour**
- The Hero uses **lvh**, not dvh (`StudioSite.tsx:118-125`), and the ResizeObservers watch lvh boxes.
- Fog and parallax ignore height changes under 150 px on coarse pointers; the cloud resize handler only updates `vh`.
- So collapsing the mobile URL bar causes **no** canvas reallocation or shader re-initialisation. This part is good.

**7. Main thread**
- Per pointer event: about 1 `postMessage` (pointermove is already rAF-aligned) and a parallax target update.
- While the parallax lerps (about 1 s after each move or scroll), 4 `style.transform` writes per frame.
- Clouds and fog each do a GL draw and commit at about 30 Hz.
- 4–6 whole-tree React commits per visit (finding #6).

**8. Memory**

| Item | Size |
|---|---|
| Particle buffers (91.3k × 64 B) | 5.8 MB (3.4 MB on phone) |
| Worker heap kept for context restore | ~2.2 MB (about 9 MB transient at build) |
| Decoded images | 33 MB |
| Image layer tiles | ≈40 MB at 1080p, ≈50 MB on phone, ≈160 MB at 4K (if rasterised) |

None of this is released after the Hero is scrolled past. All 3 contexts and the worker stay alive for the whole session.

### 4. `PERFORMANCE_MASTER_PLAN.md` claims checked
- **8.1, merge clouds and fog into one worker:** partly right. They are at different z-levels (behind the far mountains vs above the foreground ridge), so one canvas cannot replace both unless the images are drawn too. The real gains are main-thread relief and phase alignment, not fewer swapchains.
- **8.3, CloudShader mask:** confirmed (finding #4).
- **9.1, "~22 octaves; LUT 10–15× speedup":** the octave count is confirmed, but the cost is about 1% of the GPU, so the return is low for the Hero.
- **6.1, beat-frequency judder:** wrong for the Hero. The throttles are 32 ms, not 15.5 ms, and `lastTimestamp = now` gives a constant frame count at 60/120/144/240 Hz.
- **5.2.1, preload the `.bin`:** confirmed missing.
- **Phase 7, FBO cache / 16-byte VBO / Morton sort:** low return. Settled beads already fast-exit, and none of these reduce compositor damage.
- **Coalesce `postMessage` to ≤1 per rAF:** already effectively true for this zone.
- **Software tier, zero WebGL in the Hero:** confirmed, apart from the probe context.

`docs/ARCHITECTURE.md` is wrong on:
- Hero `dvh` (the code uses `lvh`)
- cloud `0.75`, 60 Hz (actual: 0.48×, 32 ms)
- fog `0.62×`, 60 Hz (actual: ≤480×160, 32 ms)

### 5. What static reading could not settle, and how to measure it
1. **Composite rate and damage:** Perfetto trace (viz + cc) or DevTools Frame Rendering Stats with the cursor resting on the Hero vs outside the window, on a 144 Hz display and on a phone. This shows whether composites/s match #1 and #3.
2. **Layer memory and image compositing:** DevTools Layers panel at 412×915@2.625 and at 3840×2160. This confirms the layer memory figures and whether the image layers are directly composited or rasterised.
3. **Per-pass GPU time:** `EXT_disjoint_timer_query_webgl2` where available, or the GPU track in a trace, for the TF update, render pass, clouds and fog. This validates "shader ALU is minor".
4. **Phone GPU load and input delay:** Android GPU Inspector or `dumpsys gfxinfo` on an Adreno 610-class phone, plus touch-to-first-scroll latency with and without finding #7.
5. **React commit cost:** React Profiler commit times for `setHeroPaused` / `setSettled` at 4× CPU throttle.
6. **Network:** Fast-4G waterfall, to see when the `.bin` fetch starts and whether the 2,200 ms curtain ceiling fires.
7. **Opera/Firefox:** whether `KHR_parallel_shader_compile` is exposed, and how long the main-thread link takes without it.

Out of scope but noticed: iOS Safari 16.4–16.x has `transferControlToOffscreen` but no WebGL in OffscreenCanvas. The worker then posts `error` and those users get no particles at all. Older browsers without the transfer API run the uncapped particle loop on the main thread.

Files: `app/components/studio/{FaceParticleStage.tsx, worker.ts, particleEngine.ts, CloudShader.tsx, heroThemes/HeroBgD02AlpineHills.tsx, DavidBackdrop.tsx, StudioSite.tsx, StudioEntryCurtain.tsx, gpuTier.ts}`, `app/layout.tsx`.