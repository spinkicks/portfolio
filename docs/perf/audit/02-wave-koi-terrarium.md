> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## Zone 2 audit: wave, koi pond, terrarium (read-only)

### 1. Verdict
Most of this zone's frame time goes to the GPU. Two worker pipelines run at full cost through the whole ~381vh runway: the koi pond (two passes) and the terrarium (80 draws + shadow, ~146k triangles, 4× MSAA). Neither pipeline adapts to the device: the tier classifier labels nearly every phone and many weak iGPU laptops (Iris Xe, Ryzen "Radeon(TM) Graphics") as `high`. The worst window is scrollY 4px → 0.40vh. In that range six WebGL contexts draw at once (the three Hero layers, the main-thread wave, koi, terrarium), and the wave runs an uncapped requestAnimationFrame (RAF) loop that rebuilds a 51-vertex DOM clip-path every frame. Memory is mostly fixed-size textures that ignore viewport size, and nothing is released after the zone has been passed. That hurts phones most.

### 2. Findings, ranked
Who it hurts: iGPU = weak desktop/laptop GPU, Phone, HA-off = hardware acceleration off, HiHz = 144/240 Hz displays.

| # | Finding | Evidence | Who | Conf. | Fix that keeps the look | Effort | Visual risk |
|---|---|---|---|---|---|---|---|
| 1 | The `low` regex only matches Intel HD/UHD, GeForce GT/MX, Vega 3/6/8, Mali-4, Adreno 3xx/4xx and PowerVR. Apple GPU, Adreno 6xx/7xx, Mali-G, Iris Xe and Radeon(TM) Graphics all become `high`. That means terrarium `antialias:true` at DPR 1.25 and koi at DPR 1.25. There is no phone or `<768px` branch anywhere in the zone; the only width check is camera distance when `canvasW<520`. | `gpuTier.ts:14-15`; `monolithWorker.ts:190-192,412`; `asciiKoiPondWorker.ts:54-58` | iGPU, Phone | proven | Add a device class (coarse pointer + width) and demote by measured frame time (GPU timer or rolling p95), not by renderer string alone. | M | none on capable hardware |
| 2 | Koi and terrarium start at `sy >= runwayTop+4`, but the clip shows nothing until progress ≈0.07: `baseY` stays >1 until then. The terrarium canvas bottom (~93% of viewport height) is not reached until p≈0.13. So both render full frames that are fully clipped, on top of the Hero. | `ScrollMonolithSection.tsx:524-531,571`; `NovapharmWaveOverlay.tsx:31` | all | proven | Render one warm frame at p≈0.05, then loop. Send `minNormY` to the koi worker and `gl.scissor` the pass to the revealed rows. | S | none |
| 3 | The wave loop never caps on hardware tiers. It re-arms RAF every frame while 0<sy<0.96vh, including when the user stops mid-wave. Each frame it does 49 `toFixed` calls, ~100 string allocations (~1 KB) and a `clipPath` write, plus a `pointerEvents` write, on the 100vw×100lvh `sheetRef`. That element has two composited OffscreenCanvas children, so a polygon clip probably forces a mask and an offscreen render surface every frame. The sheet is one viewport tall, not multi-viewport. | `NovapharmWaveOverlay.tsx:729-765`; `ScrollMonolithSection.tsx:724-731` | HiHz, iGPU | proven (loop); likely (mask surface) | Integer vsync divider: about 60 Hz drift when scroll is idle; when scroll changed, update on that frame. On `low`, reuse the software path's O(1) `inset()` clip plus a painted crest cap (`:528-553`). | S / M | none / changes look slightly on `low` |
| 4 | The koi composite pass is per pixel (2.07 Mpx at 1080p) but its work is per cell. Each pixel does 8 `texelFetch`, the material votes, a Sobel filter and the glyph pick. Only atlas UV and weave edges depend on the pixel. With 8 px cells, that work is ~64× redundant. | `asciiKoiPondWorker.ts:754-996` | iGPU, Phone | proven (redundancy); needs measurement (ms) | Add a pass at cols×rows (~32k fragments) writing bg/fg/glyph/weave to an RGBA16F MRT. The screen pass then does 1 fetch + 1 atlas sample. | M | none |
| 5 | The terrarium draws all four chambers and all four face shells every frame: 80 draws (30 chassis, 50 dioramas) + shadow mesh, 146k triangles, 26 transparent, 57 materials (27 Standard, 21 Shader, 8 Basic, 1 Lambert). Measured by building the scene in Node: chambers 0–3 are 19k / 33k / 36k / 56k triangles. The opaque core seal hides the rear alcoves. `update()` only fades text and animates the sway on all four chambers. | `vitrineChassis.ts:1774-1789,1828-1949,2037-2049`; `botanicalDioramas.ts:76-107`; `monolithWorker.ts:265-268` | all | proven (counts); needs measurement (ms) | Hide `alcoveRoots[i]` and `faceShell[i]` when `cos(viewAngleY+iπ/2) < -0.1`. Expect ~35 fewer draws and roughly 35–60% fewer triangles depending on angle. Skip sway updates for culled chambers. | S | none |
| 6 | The terrarium never sleeps on hardware tiers. It renders at a 60 Hz cap whenever in view, including idle reading time, because the bob, sway, beacon and clouds always move. Only `software` stops when settled. The buffer is 975×975 device px (780 css × 1.25) × 4 MSAA ≈ 30 MB color+depth. | `monolithWorker.ts:220-226,257,270-282`; `ScrollMonolithSection.tsx:758` | iGPU | proven | On immediate-mode iGPUs, swap MSAA for DPR-matched rendering (or FXAA) chosen by measured cost. Keep MSAA on TBDR phones, where it is close to free. | S | needs tuning |
| 7 | Boot falls into the user's first scroll. `canInit` = `heroSettled`, the first scroll ≥1px, or a 2600 ms fallback. Koi compiles its two large programs synchronously in the worker (no `KHR_parallel_shader_compile`); on ANGLE that work still runs on the shared GPU process. The terrarium builds chambers 1–3 synchronously on three consecutive worker frames (~200 ms CPU in total for all four chambers in Node), which stalls its own tick. Four 640×1140 text bitmaps are drawn on the main thread with `shadowBlur` 18; if `scrollY>=1` this starts on the next RAF, mid-wave. Those textures plus 3 clouds then upload in one `renderOnce`. | `ScrollMonolithSection.tsx:329,353-355,144-263,437-442`; `asciiKoiPondWorker.ts:1263,1295,1507-1512`; `monolithWorker.ts:326-352,534-549` | Phone, iGPU | likely | Run all of this behind the planned loader: KHR polling in koi, chamber builds as idle slices, text drawn before the curtain lifts. | M | none |
| 8 | Fixed-size memory that never shrinks for phones or gets released after the zone: koi ≈15 MB VRAM with mips (basin is 1280×720, but the scene FBO is at most 582 px wide, so mip level 0 is never sampled). Text ≈15.6 MB with mips (640×1140×4, only the bottom ~42% has content). ImageBitmaps are never `close()`d after upload (~13 MB worker heap). All three contexts persist for the whole session. Phone total ≈45–50 MB GPU; 1080p desktop ≈95 MB. | `asciiKoiPondWorker.ts:1142-1147,1777-1805`; `monolithWorker.ts:534-546,570-582` | Phone | proven (sizes); estimate (totals) | Ship basin at 640×360 and koi at 256×340. Crop text to the lower 42%. Close bitmaps after upload. Lose contexts when more than ~2 viewports away on mobile. | S / M | none |
| 9 | Millisecond throttles (15.5 ms; 32 ms on `low`) beat against refresh rate: ~48 fps on 144 Hz, ~55 fps on 165 Hz. | `asciiKoiPondWorker.ts:1432-1437`; `monolithWorker.ts:220-225` | HiHz | proven | Integer vsync divider, or a fixed-step simulation time. | S | none |
| 10 | On `software` (HA off) the zone uses zero WebGL, but the main thread does all the work. The koi pond is Canvas2D at 25 Hz at ≤640 px backing, upscaled to the viewport. It loads 7 `Image`s (including the 1280×720 willow) and draws them with `drawImage` on `onload`, which probably forces a synchronous decode on the main thread at first scroll. | `softwareKoiPond.ts:30,94-114,173,322` | HA-off | likely | `createImageBitmap` or `img.decode()` before the first draw. | S | none |

Minor items:
- Terrarium pointer messages are not throttled (`ScrollMonolithSection.tsx:623-625`); Chrome already aligns `pointermove` to RAF.
- `setPondActive` runs on every scroll event, but React bails out on unchanged values, so there are only 2–4 re-renders per pass.
- Scroll messages go out only during the spin, at most one per scroll event.
- Resize is clean: stage, runway and canvases use `lvh`/`svh`, so mobile URL-bar changes don't trigger the ResizeObservers. Window `resize` runs one forced layout in `measure()` and doesn't reallocate.
- No loop keeps running while hidden or after `featuredCoverY`.

**Concurrency** (runwayTop ≈ 0):

| Scroll range | Running |
|---|---|
| 4px → 0.40vh | Hero particles + clouds + fog, wave, koi, terrarium (worst case) |
| 0.40 → 0.96vh | Hero particles + clouds, wave, koi, terrarium |
| 0.96vh → 380lvh | koi + terrarium |
| 380 → 380.9vh | koi + terrarium + Featured sky |

Worst-case fill at 1080p: wave 1440×810 (cheap early-out) + koi 2.07 Mpx composite + 130k heavy scene fragments + terrarium 0.95 Mpx × 4 MSAA + the clip-mask surface. On a phone (390×844 @3): koi 488×1055 + 110×236, terrarium ≈458×714 × 4 MSAA, wave 293×633. That is ~4× less fill, but the same 81 draws, 146k triangles, ~20 programs and ~31 MB of fixed textures.

**Shader costs:**
- Wave: all hardware tiers do ~4 trig ops per pixel; pixels inside the ~245 px band below the crest do ~10 trig + 6 exp/pow.
- Koi scene: a 6-wave loop, ~7 value-noise calls, a 2×6 koi loop and a 15-strand willow loop per fragment.
- Terrarium: no shadows, transmission, clearcoat or post-processing. ACES tone mapping, a 64×32 PMREM environment map and MeshStandard IBL.

### 3. Plan claims checked
- **"49-vertex clip-path on ScrollMonolithSection":** partly wrong. It has 51 vertices and sits on the inner one-viewport `sheetRef`, not on the 580lvh section. The per-frame JS mutation is confirmed.
- **"Full-viewport transparent main-thread meniscus canvas":** confirmed. Resolution is 0.75× CSS px (0.6× on `low`), not DPR 1.0; ARCHITECTURE.md is stale here.
- **"Merge the wave into the koi worker":** wrong as a way to kill the clip-path. The separate terrarium canvas also needs the clip, and the meniscus is drawn above the terrarium (z-30 over z-20), so moving it into koi (z-10) changes the look. It would retire one context only.
- **Back-face alcove culling:** confirmed feasible and worthwhile; the face shells must be culled too.
- **Geometry merging / instancing:** mostly already done (`mergeAndDispose`, InstancedMesh for foliage and windows). Only about 10–20 draws are left to recover.
- **Disable MSAA on mobile TBDR:** priority inverted. MSAA is cheap on tile GPUs; it is expensive on immediate-mode iGPUs, which currently classify as `high`.
- **Terrarium ~60 Hz (15.5 ms) cap:** confirmed. Removing it would multiply load 2–4× on fast displays.
- **Koi `dpr <= 1.5` (ARCHITECTURE.md):** wrong. The worker clamps to 1.25 / 1.0 / 0.5.
- **`evalKoiPosition` tuple allocation:** confirmed, 18 arrays per frame. Negligible.
- **Software backends bundled eagerly:** confirmed (`ScrollMonolithSection.tsx:5`, `AsciiKoiPondCanvas.tsx:5-8`). They are small, so impact is low.

### 4. What static reading couldn't settle
- **Does the polygon clip create a mask or render surface each frame?** DevTools Layers panel plus a Performance trace with paint instrumentation, scrolled mid-wave and then idle.
- **Koi scene vs composite ms, and terrarium ms before/after culling and with/without MSAA:** `EXT_disjoint_timer_query_webgl2` in each worker, on Iris Xe, UHD 620 and a mid-range Android.
- **GPU-process compile stalls at `heroSettled`:** chrome://tracing with the `gpu.service` / `gpu.angle` categories, watching Hero frame drops.
- **Worker CPU per `buildChamber` on a phone:** `performance.mark` inside the worker.
- **Real zone memory:** chrome://tracing memory-infra, or the Safari Web Inspector memory timeline.
- **Which tier real visitors land in:** an opt-in log of tier and renderer string.

Scratch script used for the triangle, draw and material counts (outside the repo): a scratch script (`count.mjs`, not kept)