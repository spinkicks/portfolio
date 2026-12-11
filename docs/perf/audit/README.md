# Audit reports

Nine read-only code audits of Studio `v3` plus one web-research report, written 2026-12-10 against commit `90af88a`. They are the evidence behind [`PERFORMANCE_MASTER_PLAN.md`](../../../PERFORMANCE_MASTER_PLAN.md).

| Report | Covers |
| --- | --- |
| [01-hero.md](01-hero.md) | Hero: particles, clouds, fog, image plates, parallax |
| [02-wave-koi-terrarium.md](02-wave-koi-terrarium.md) | Zone 2: wave overlay, ASCII koi pond, 3D terrarium |
| [03-projects-gallery-experience.md](03-projects-gallery-experience.md) | Projects, Gallery backdrop, Archive, Experience |
| [04-awards-editorial-footer.md](04-awards-editorial-footer.md) | Awards arena, Editorial, Footer |
| [05-runtime-inventory.md](05-runtime-inventory.md) | Every loop, listener, observer and context across the site |
| [06-module-coupling-layout.md](06-module-coupling-layout.md) | File layout, coupled constants, the proposed section contract |
| [07-gpu-tiers-acceleration.md](07-gpu-tiers-acceleration.md) | Tier detection, the software pipeline, acceleration notices |
| [07b-gpu-webgl-research.md](07b-gpu-webgl-research.md) | Browser and driver facts behind report 07 |
| [08-boot-bundle-assets.md](08-boot-bundle-assets.md) | Boot timeline, bundle sizes, preload cost |
| [09-benchmarks-guardrails.md](09-benchmarks-guardrails.md) | Existing tests, the measurement design, guardrails |

## How to use them

Treat every finding as a lead, not a fact. Line numbers refer to commit `90af88a` and drift as work lands. Before acting on a finding, re-read the code it cites. Almost nothing here was measured on a slow device: Phase 0 of the plan exists to measure.

## Corrections and conflicts

Where reports disagree with each other or with the code, this list wins.

| Topic | Correction |
| --- | --- |
| Awards prewarm distance | Report 06 repeats the stale docs value of 2400 px. The code says `PREWARM_MARGIN_PX = 700` (`AwardsThrowableMedallions.tsx:31`). |
| Koi pond DPR cap | The canvas component declares 1.5 (`AsciiKoiPondCanvas.tsx:14`); the worker clamps to 1.25 (`asciiKoiPondWorker.ts:54`). The worker's value is what runs. |
| Wave outline vertex count | Reports say 49 and 51. Count it in the code before relying on either. |
| Stone texture synthesis time | Two measurements on the dev laptop in Node: 1.56 s and 2.1 s for five stones. Both are dev-machine numbers; phones are estimated, not measured. |
| Merging the wave into the koi canvas | Report 05 endorses it. Report 02 shows it would change the look (the wave's meniscus sits above the terrarium in the stacking order) and would not remove the outline clip. Report 02 is right. Task P4-05 keeps the stacking order. |
| Anti-aliasing cost | The original draft plan had it backwards. MSAA is cheap on tile-based phone GPUs and expensive on integrated laptop GPUs. |
| Uncapping the terrarium | Raising its frame rate without first cutting its per-frame cost multiplies load two to four times. P4-07 cuts cost first. |
| Hero cadence judder | The beat-frequency claim in the original draft does not apply to the Hero's 32 ms producers. It does apply to the 15.5 ms gates elsewhere (48 Hz on a 144 Hz display). |
| Clouds and fog in one canvas | They sit at different depths between the image plates. They can share a canvas only if the plates are drawn in that canvas too. P4-02 does exactly that. |
| `v0` view | `AGENTS.md` lists only `v1`–`v3`. A `v0` view exists (`app/components/v0/V0Site.tsx`). The docs are stale, not the code. |
| `docs/ARCHITECTURE.md` | Stale in many numbers (units, prewarm distance, cadences, DPR caps, timers, section heights). P0-01 corrects it. Do not cite it as a source until then. |

## Low-return items from the original draft

The audits rated these as low return: a cloud noise lookup texture, particle buffer packing and Morton ordering, an FBO cache, `mediump` precision, compressed textures, WebGPU and WASM. The owner wants everything pursued, so they are kept as Phase 5 tasks. Each merges only if it measurably improves the numbers.
