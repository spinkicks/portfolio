> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## 1. Verdict
Today the boot is fairly light. Before the curtain lifts, about 1.6 MiB is on the critical path: 263 KB gz of initial JS, 179 KiB of fonts, 401 KiB of Hero WebP and the 703 KiB particle `.bin`. Everything else loads lazily during the first few seconds or mid-scroll. Preloading everything the Studio view needs adds up to **about 3.2 MiB on a 1x desktop, 3.9 MiB on a 2x desktop and 3.6 MiB on a phone**. The heaviest items are the particle `.bin` (703 KiB), the Conwest portraits at q90 (0.5 to 1.0 MiB), the koi textures (471 KiB) and three.js (182 KB gz). The multi-MB PNGs are **not** among them, because `next/image` transcodes them. Network cost is fine on Wi-Fi and 4G (about 3 s at 10 Mbps) but means **about 20 s on slow 4G**. On a phone the CPU cost is larger than the network cost: mineral synthesis alone takes **2.1 s single-threaded on this desktop (measured)**. Preloading everything on phones is feasible only if Conwest is shrunk, the mineral synthesis is cached or made cheaper, and the loader has a cap.

## 2. Tables

**Bundles for `/` (built, Turbopack; gzip -9)**
| Chunk | Raw KB | gz KB | Contents | When |
|---|---|---|---|---|
| e5ff04f7 + a6dad97d + 78f6be3c + e1bbc028 + 247eb132 + 9f36708f + turbopack-d4ac + ff1a16 | 548 | 164 | React/Next runtime | initial |
| a04fbbe7 | 244 | 78 | Every Studio component as one hoisted 240 KB module (all 6 zones, CloudShader, wave, ridgeline, Featured, Experience, Archive, Conwest, plus `softwareKoiPond` and `SoftwareVitrine3D`) and page.tsx | initial |
| 13d69403 | 54 | 19 | studioData, next/image, gpuTier, **main-thread `particleEngine` fallback (28.8 KB)** | initial |
| 1d89ed97 | 3 | 1.4 | Vercel Analytics | initial |
| **Initial total** | **843** | **263** | No framer-motion, lucide, three or v0/v1/v2 code | |
| CSS a42c89ef | 104 | 20 | global CSS including v0/v1/v2 styles | initial, render-blocking |
| 2db338d7 | 579 | 142.5 | three (shared by the monolith and arena workers: one download, **parsed twice**) | heroSettled / 2.6 s |
| de011592 | 112 | 35.6 | terrarium scene (vitrine, dioramas) | same |
| e36d86da | 56 | 17.2 | koi worker (same chunk reused by the main-thread fallback) | same |
| 710f01cb | 33 | 11.1 | particle worker | boot |
| 0e48f65a | 38 | 13.4 | softwareFaceWorker | software tier only |
| 7412062d | 21 | 6.8 | wind worker | 5.5 s / first pointer |
| 90b11fd2 | 29 | 9.8 | AwardsThrowableMedallions (`dynamic` with ssr:false, so fetched at hydration, not on approach) | hydration |
| ba799da0 + 0d2736a3 | 39 | 14.5 | arena worker | 700 px IO |
| 7485914f | 6 | 2.6 | mineral worker | 700 px IO |
| ac315344 | 7 | 2.9 | softwareMineralArena | software only |
| 9× turbopack-* | 9.6 each | 3.8 each | worker runtimes | per worker |
| v2 / v1 / v0 groups | | | framer-motion core (107 KB) emitted **twice**, 48 KB and 22 KB pieces three times | on switch only |

Studio total JS on a hardware-GPU desktop: **about 1.78 MB raw, about 527 KB gz**.

**Assets used by v3**
| File(s) | Bytes | Pixels / format | How and when loaded | Delivered |
|---|---|---|---|---|
| hero/d02 ×4 | 401 KiB | 1920×1080 WebP (3 with alpha) | `<Image unoptimized priority>` with auto preload link, plus `decode()` in StudioSite; boot | 401 KiB. Not oversized: object-cover on a portrait phone already upscales them |
| scenes/face-particles.bin | 703 KiB | about 8 B per particle | `fetch` in the particle worker; boot, **no preload hint**; phones use 52k of 90k but download all of it | brotli would give 491 KiB, gzip 561 KiB |
| koi-pond ×6 (willow is software-only) | 471 KiB | 512–1280 px WebP | worker `fetch` + `createImageBitmap`; heroSettled | 471 KiB |
| monolith/cloud-* ×3 | 98 KiB | 512×256 | main thread `fetch` + ImageBitmap; idle after the worker starts | 98 KiB |
| projects ×4 (Featured) | 5.6 MB source PNG | 1800–2880 px | next/image q90, sizes `84vw/880px`, lazy until eager at 2.2 s | **177 KiB at 1080w, 407 KiB at 1920w** (sharp simulation) |
| projects ×5 (Archive) | 4.5 MB source | | `new Image()` of `/_next/image?w=828&q=75` at 1200 px IO, **no decode**, not gated on touch | 154 KiB |
| editorial ×3 | 1.27 MB JPG | 1200×1800 | next/image **q90**, native lazy, sizes `70vw/38vw/600px` | **508 KiB (750w), 908 KiB (1080w), about 1 MB (1200w)**; at q75: 186 / 346 KiB |
| fonts | 179 KiB, 8 preloads | | `next/font`; Monoton, Inter and JetBrains Mono are unused in v3; Space Grotesk only appears as a name in the worker canvas | |
| icons, cursors | 11 KiB | | CSS mask/cursor | |

Unreferenced by live code: `hooded.svg` (200 KB), `fukibokashi/*` (1.2 MB), `hero/d01,d03,d05/*` (2.6 MB), all archive-only. Owned by other views: `v0/moonless-bg.png` (7.4 MB, a v0 CSS background), `v0/moon-overlay.png` (v0), `scenes/wireframe-*` (2.2 MB, v2 ArtScene), `shaders/*` (v1/v2), and `projects/illuminate.png` / `virgilioacoustics.png` (v1/v2). v2 also loads the raw project PNGs in a plain `<img>` (MainSite.tsx:610, `utmap.png` is 3.6 MB).

**Boot timeline (code as written)**
| t | Event |
|---|---|
| 0 | HTML (16 KB gz) preloads 8 fonts and 4 Hero images; 11 scripts |
| hydration | gpuTier probe context; CloudShader and fog compile 1 RAF later (KHR_parallel); **Ridgeline WebGL2 context and shader compile synchronously at mount** (RidgelineDitherFooter.tsx:407); Awards JS chunk fetched; particle worker fetches `.bin`, compiles, `gl.finish`, then 4 warm ticks |
| ready, or 2.2 s ceiling | Curtain lifts (StudioEntryCurtain.tsx:42) when particles are ready **and** `fonts.ready` and the 4 Hero decodes are done |
| about +1.4 s | `settled` triggers the monolith and koi workers (three, 182 KB gz, parsed; textures; compileAsync). Fallback is **2.6 s after mount** or the first scroll (ScrollMonolithSection.tsx:355) |
| 2.2 s | Novapharm wave GL compile (NovapharmWaveOverlay.tsx:861); Featured images switch to eager (StudioFeaturedH2.tsx:71) |
| 5.5 s | Wind fluid init (CustomWindCursor.tsx:31), or the first pointer |
| mid-scroll | Featured sky/kozo bake (1200 px IO), Archive fetch (1200 px), Gallery 20-canvas bake (**420 px**), Conwest portraits (native lazy), Footer IO (350 px), **Awards arena + 2.1 s mineral synth + compileAsync at 700 px** (AwardsThrowableMedallions.tsx:31) |

## 3. Findings, ranked
| # | Finding | Evidence | Hurts | Conf. | Fix sketch | Effort | Visual risk |
|---|---|---|---|---|---|---|---|
| 1 | Mineral synthesis takes about 2.1 s of CPU (grain 36 ms, stones 306–507 ms each) and starts only 700 px ahead, so on phones (est. 3–5× slower) the stones arrive textureless or late | Node benchmark of `synthesizeStoneMineralAssets` at 1024×384 / 512; PREWARM_MARGIN_PX=700 | phones, all mid-scroll | High (desktop), Med (phone) | Bake offline into compressed textures (about 33 MB raw RGBA in total), or cache in IndexedDB; start in the loader | M | low |
| 2 | Conwest portraits at q90 dominate image bytes; WebP at q90 is no smaller than the JPG because of film grain | sharp simulation: 324/282/302 KiB at 1080w | phones, 2x | High | q75 (−63%), or AVIF | S | low–med (grain) |
| 3 | Monolith and koi workers never post a ready message; the wave has no warm frame; Awards and Gallery are IO-gated | `postMessage` grep: neither worker posts back | the loader design | High | Add `ready` messages and a `prewarm()` entry to each pipeline | M | none |
| 4 | `public/` assets have no cache headers: on Vercel, `max-age=0, must-revalidate`, so about 20 revalidation round trips per visit, including the 703 KiB `.bin`; `/_next/image` gets 4 h (`minimumCacheTTL` 14400, Next 16 default); `/_next/static` is immutable for 1 year | no `headers()`, no vercel.json | returning visitors | High (Next), Med (Vercel default) | `headers()` with a long max-age on hashed or renamed assets | S | none |
| 5 | three is parsed twice (two worker isolates) | 2db338d7 listed in both worker manifests | phones (parse time) | High | Merge the terrarium and arena into one worker/renderer, or accept the cost; named imports would gain little (loaders and audio are already shaken out) | L | none |
| 6 | 4 unused font preloads compete with the Hero; 2 unused families in CSS | layout.tsx:28–69 | everyone | High | Scope Monoton, Inter, JetBrains Mono and Space Grotesk to v0–v2 (`preload:false` or a nested layout) | S | none (v3) |
| 7 | Ridgeline GL context and shader compile at boot on the main thread, a 4th main-thread GL context during the Hero intro | RidgelineDitherFooter.tsx:407 | weak PCs | High | Defer until after settle | S | none |
| 8 | `.bin` has no preload hint and may be served uncompressed (octet-stream) | FaceParticleStage.tsx:29 | first paint | Med | `<link rel=preload as=fetch>`; ship it brotli'd or with a different extension | S | none |
| 9 | Fallback-only code ships to everyone: the main-thread `particleEngine` (28.8 KB), `softwareKoiPond`, `SoftwareVitrine3D` | chunks 13d69403, a04fbbe7 (`willow-curtain` string) | everyone (about 15 KB gz) | High | `import()` on the fallback path | S | none |
| 10 | gpuTier never classifies phones as `low` (Apple GPU, Adreno 6xx/7xx and Mali-G all count as `high`), so phones get MSAA in the terrarium and arena and full settings | gpuTier.ts:14 | phones | High | Add a coarse-pointer or deviceMemory heuristic | S | low |
| 11 | Raw `.ts` worker sources are published to `/_next/static/media/*.ts` (unreferenced at runtime) | 13d69403 module 97963 | none (source exposure) | High | ignore, or restructure the `new URL` usages | S | none |

## 4. Preload readiness
| Pipeline | Init entry / trigger | Warm + park possible today? | Change needed | Held when parked (est.) |
|---|---|---|---|---|
| Hero particles | worker `init` at mount | Yes (gates the curtain) | none | VBOs about 6–9 MB, `.bin` |
| Clouds, valley fog | 1 RAF after mount | Yes (boot) | none | 2 main-thread contexts |
| Wave | 2.2 s timer / scroll → `ensureGLInitialized` | Compile only, no frame | export `prewarm()` that renders 1 hidden frame | full-viewport WebGL2 context (≈8 MB at 1080p) |
| Koi pond | `canInit` → worker; uploads while inactive | Mostly | `ready` message after the last upload plus 1 composite | ≈15 MB textures with mips, plus FBOs |
| Terrarium | same; compileAsync + `renderOnce` when !inView | Yes | `ready` message | three scene, 7 bitmaps, MSAA backbuffer |
| Wind cursor | 5.5 s / pointer | Yes (self-sleeps) | call init from the loader; desktop only | ≈4 MB RGBA16F |
| Projects sky / kozo | 1200 px IO → idle chunks | No | expose the bake promise | main-thread canvases |
| Gallery backdrop | 420 px IO, 120 ms paint queue | No | expose the queue flush promise | 20 canvases |
| Archive previews | 1200 px IO, fetch only | No decode | `decode()` in the loader | ≈5×1.5 MB |
| Experience deck | DOM/CSS only, no assets | n/a | none | layers |
| Minerals + arena | 700 px IO | Yes once started (compileAsync, then sleeps) | callable `initArena()`, cached maps | ≈33 MB CPU maps transferred, about 45 MB GPU |
| Portraits | native lazy | No | eager/preload + `decode()` | 10–26 MB decoded |
| Ridgeline | mount | Compiled; loop paused | defer compile instead | small |

**Totals if everything is preloaded**
| | Desktop 1x | Desktop 2x | Phone |
|---|---|---|---|
| Bytes | ≈3.2 MiB | ≈3.9 MiB | ≈3.6 MiB |
| 100 Mbps | ≈0.3 s + RTTs | ≈0.35 s | ≈0.3 s |
| 10 Mbps | ≈2.7 s | ≈3.3 s | ≈3.0 s |
| 1.5 Mbps | ≈18 s | ≈22 s | ≈20 s |
| CPU | mineral 2.1 s (measured); shaders, bakes and decodes unmeasured | | mineral 6–10 s (extrapolated) |

Shrinkable without visible change:
- Conwest at q75 saves 0.3–0.56 MiB.
- Dropping the unused fonts saves about 62–75 KB.
- Brotli on the `.bin` saves about 210 KiB.
- A mineral bake cache removes about 2 s of CPU.

The project PNGs cost visitors nothing in v3. They do cost optimizer time on first hit (0.2–1.2 s per variant locally) and they cost v2 visitors.

## 5. Claims checked against the plan and docs
| Claim | Status |
|---|---|
| Plan: hardware tier eagerly ships `softwareFaceWorker`, `softwareKoiPond`, `SoftwareVitrine3D`, `softwareMineralArena` | **Partly wrong**: `softwareFaceWorker` and `softwareMineralArena` are already lazy; the other two (and `particleEngine`) are eager |
| Plan: framer-motion audit sheds 35–45 KB gz | **Wrong for v3**: no framer-motion in Studio |
| Plan: preload `.bin` and Hero imagery | `.bin` is not preloaded (confirmed); Hero is already preloaded via `priority` |
| Plan: await `fonts.ready` | already done (StudioSite.tsx:65) |
| Plan: `KHR_parallel_shader_compile` / compileAsync | already used in fog, cloud, wave, terrarium and arena |
| Plan: mineral maps 1024×384 | confirmed |
| Plan: Cloud noise LUT and koi atlas "synthesized" | the LUT does not exist; it is a proposal |
| Plan: 32 B/vertex particle VBO | not verified; the file itself is already about 8 B per particle |
| Docs: Awards pre-warms 2400 px ahead | **wrong**: 700 px |
| Docs: monolith 3.2 s fallback | **wrong**: 2.6 s after mount |
| Docs: wind 1.5 s idle | **wrong**: 5.5 s timer |
| Docs: wave "2.6 s + idle" | **wrong**: 2.2 s timer |
| Plan: WebGPU/WASM gains, mobile VRAM | unverifiable without a runtime profile |

## 6. Build hygiene
No dev server or Next process was running (ports 3000–3002 were free; the only node process was an MCP tool). I ran `npm run build`, which succeeded, analyzed `.next`, then ran `Remove-Item -Recurse -Force .next`; `Test-Path .next` now returns False. `git status --short` shows only `?? PERFORMANCE_MASTER_PLAN.md`. No tracked files changed and the plan file was not touched. The helper scripts (dims, chunks, mods, sharp simulation, mineral benchmark) are in ``.