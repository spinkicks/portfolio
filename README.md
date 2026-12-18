<div align="center">

# DAVID ORDONEZ — PORTFOLIO

**Computer Science · The University of Texas at Austin**

[![Live Site](https://img.shields.io/badge/Live-terrify.vercel.app-050608?style=for-the-badge&logo=vercel&logoColor=F2EFE9)](https://terrify.vercel.app/)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-050608?style=for-the-badge&logo=next.js&logoColor=F2EFE9)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-050608?style=for-the-badge&logo=react&logoColor=F2EFE9)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-050608?style=for-the-badge&logo=typescript&logoColor=F2EFE9)](https://www.typescriptlang.org/)
[![WebGL2](https://img.shields.io/badge/WebGL2-GLSL_300_es-050608?style=for-the-badge&logo=webgl&logoColor=F2EFE9)](https://www.khronos.org/webgl/)

*An interactive, three-view software engineering portfolio built around a 90,000-particle WebGL2 portrait engine, spatial 3D exhibition ring, and live physics interactions.*

</div>

---

## Three Switchable Views

| View | Role | Highlights |
| :--- | :--- | :--- |
| **Studio** *(Default)* | Flagship monochrome experience | 90,000-particle interactive portrait (`"Hi."` → portrait morph), Cormorant Garamond specular backdrop, 3D cylindrical Selected Works exhibition ring with mirror reflections, and a 2D physics-colliding Recognition vault. |
| **Synthwave** | Retro-futuristic CRT showcase | Custom multi-pass GLSL shaders offloaded to an `OffscreenCanvas` worker, 3D circular project carousel with zoom inspector, CRT film grain/scanline compositor, and full career/skills breakdown. |
| **Terminal** | Interactive developer CLI | Phosphor monochrome TTY shell with command navigation (`help`, `projects`, `work`, `skills`, `awards`, `ask`) powered by a server-side Gemini Q&A route (`/api/ask`) grounded strictly in portfolio JSON. |

---

## Engineering Highlights

### 90,000-Particle WebGL2 Engine (`OffscreenCanvas` Worker)
- **Dedicated Worker Thread:** Binary decoding (`FPC1` packed format), `"Hi."` text-target spatial bucketing, GLSL compilation, GPU pre-warming, and the Transform Feedback render loop run completely off the main thread in [worker.ts](app/components/studio/worker.ts).
- **Sub-2ms GPU Frame Budget:** Measured at **`0.96–1.65 ms` GPU time** (`0` dropped frames at 120Hz, `1440×900 @ 2× DPR`) across cold load, morph, hover wakes, and hold-to-vortex storms:
  - Single 32-byte cache-aligned interleaved static VBO + ping-pong Transform Feedback buffers.
  - Analytical $C^2$ quintic morph & vertex-hoisted 3D micro-sphere impostor shading (`antialias: false` with analytical `smoothstep` edge AA).
  - CPU-computed tight 2D trail AABB + fast-skip gating 2-octave Simplex curl noise and the 12-segment wake loop strictly to active particles.
  - Automatic `IntersectionObserver` pause at `0%` GPU usage when scrolled below the hero.
- **Offline Point-Cloud Pipeline:** [tools/face-particles.py](tools/face-particles.py) runs `BiRefNet_lite` matting + stratified jittered grid sampling to produce the compact `720 KB` `FPC1` binary at [public/scenes/face-particles.bin](public/scenes/face-particles.bin).

### Interactive Studio Sections
- **Selected Works:** Full-viewport 3D cylindrical exhibition ring with drag-to-spin angular inertia, glossy obsidian floor reflections, click-to-inspect lightbox, and spotlight strips for non-visual systems/ML projects ([StudioSections.tsx](app/components/studio/StudioSections.tsx)).
- **Recognition:** Real-time 2D rigid-body vault where Honors plaques physically respond to pointer push, grab, toss, wall bounce, and plaque-to-plaque impulse collisions.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Core** | Next.js 16 (App Router · Turbopack), React 19, TypeScript 5, Tailwind CSS v4 |
| **Graphics & Motion** | Raw WebGL2 (Transform Feedback, GLSL 300 es, `OffscreenCanvas`), Canvas 2D Physics, Framer Motion |
| **Typography** | `Cormorant Garamond` (500 Medium), `Geist Sans`, `Geist Mono`, `Space Grotesk`, `Monoton` |
| **AI Route** | Server-side Google Gemini API wrapper (`/api/ask`) with in-memory per-IP throttling |
| **Testing & Asset Pipeline** | Playwright (parity & animation-lag benchmarks), Python (`onnxruntime`, `numpy`, `scipy`, `pillow`) |

---

## Project Structure

```text
app/
├── api/ask/                  # Server-side Gemini Q&A route + grounded portfolio knowledge
├── components/
│   ├── studio/               # Default Studio view: WebGL2 particle engine, worker, 3D ring, physics vault
│   ├── scenes/               # OffscreenCanvas Shadertoy runtime + multi-pass GLSL scenes
│   ├── terminal/             # Interactive CLI console & command parser
│   ├── hero/                 # Synthwave hero marquee & chrome
│   ├── CircularCarousel.tsx  # 3D project carousel with zoom inspector
│   └── MainSite.tsx          # Synthwave layout
├── content.ts                # Source-of-truth portfolio data (experience, projects, skills, awards)
├── layout.tsx                # Font configuration & SEO metadata
└── page.tsx                  # Lazy view switcher (Studio / Synthwave / Terminal)
public/
├── scenes/face-particles.bin # Pre-baked 90,000-particle FPC1 portrait cloud
├── projects/                 # Project showcase imagery
└── shaders/                  # GLSL fragment shaders (matrix rain, sunset drive, synthwave)
tools/
└── face-particles.py         # BiRefNet_lite portrait → FPC1 point-cloud generator
```

---

## Getting Started

```bash
git clone https://github.com/spinkicks/portfolio.git
cd portfolio
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Optional Environment Variables

To enable the terminal's `ask` command locally, add `.env.local`:

```bash
GEMINI_API_KEY=your_api_key_here
# Optional: override the default rolling Gemini Flash alias
# GEMINI_MODEL=gemini-flash-latest
```

### Scripts

```bash
npm run dev           # Start Next.js dev server
npm run build         # Production build + TypeScript check
npm run start         # Run production build locally
npm run typecheck     # Standalone TypeScript check
npm run lint          # Cached ESLint + perf ratchet check
npm run test:unit     # Fast pure-Node unit & CSS-cost guards
npm run perf:budget   # Bundle & asset size budget check
npm run test:studio   # Local Studio v3 Playwright specs (desktop + phone)
npm run test:parity   # Playwright v1/v2 content-parity verification
```

---

## Links

- **Live Site:** [terrify.vercel.app](https://terrify.vercel.app/)
- **GitHub:** [@spinkicks](https://github.com/spinkicks)
- **LinkedIn:** [linkedin.com/in/calmguy](https://www.linkedin.com/in/calmguy/)
- **X:** [@audiuphile](https://x.com/audiuphile)
- **Devpost:** [devpost.com/davidos](https://devpost.com/davidos)
- **Email:** [fear@utexas.edu](mailto:fear@utexas.edu)

---

<div align="center">

Licensed under the [MIT License](LICENSE).

</div>
