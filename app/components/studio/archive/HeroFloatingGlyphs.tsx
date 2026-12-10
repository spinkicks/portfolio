"use client";

/**
 * ARCHIVED: Floating hero code glyphs removed from the active Hero scenes.
 * Preserved intact here in case we ever want to re-mount `<HeroFloatingGlyphs visible={settled} />`
 * inside `StudioSite.tsx` at `z-[3]` (above `DavidBackdrop` at `z-[2]` and behind `FaceParticleStage` at `z-10`).
 */

import { useEffect, useRef, type CSSProperties } from "react";

type GlyphSpec = {
  text: string;
  shape?: boolean;
};

type GlyphItem = GlyphSpec & {
  id: string;
  gx: string;
  gy: string;
  gr: string;
  gt: string;
  gd: string;
};

type DepthLayer = {
  depth: 0 | 1 | 2;
  items: GlyphItem[];
};

const LAYER_SPECS: readonly [
  readonly GlyphSpec[],
  readonly GlyphSpec[],
  readonly GlyphSpec[],
] = [
  // d=0 (far, 11 tokens)
  [
    { text: "</>" },
    { text: "∇L(θ)" },
    { text: "~/" },
    { text: "48kHz" },
    { text: "○", shape: true },
    { text: "0xFF" },
    { text: "p95" },
    { text: "#[inline]" },
    { text: "◇", shape: true },
    { text: "0.00ms" },
    { text: "LoRA" },
  ],
  // d=1 (mid, 10 tokens)
  [
    { text: "git push" },
    { text: "softmax()" },
    { text: "{ }" },
    { text: "GLSL" },
    { text: "✦", shape: true },
    { text: "cargo build" },
    { text: "FFT" },
    { text: "std::move" },
    { text: "∆", shape: true },
    { text: "p < 0.05" },
  ],
  // d=2 (near, 10 tokens)
  [
    { text: "=>" },
    { text: "vec3()" },
    { text: ".tsx" },
    { text: "O(n log n)" },
    { text: "Σ", shape: true },
    { text: "200 OK" },
    { text: "matmul" },
    { text: "async/await" },
    { text: "⌘K", shape: true },
    { text: "Q = 0.707" },
  ],
];

// Deterministic PRNG (Mulberry32) so SSR & client hydration match byte-for-byte
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDepthLayers(): DepthLayer[] {
  const rng = createRng(0xda71d007);
  const angleOffsets = [0.14, 0.49, 0.86];
  const durationRanges: readonly [number, number][] = [
    [14.8, 18.8],
    [12.8, 16.4],
    [11.2, 14.6],
  ];

  return ([0, 1, 2] as const).map((depth) => {
    const specs = LAYER_SPECS[depth];
    const count = specs.length;
    const [minDur, maxDur] = durationRanges[depth];

    // Shuffle phase slots deterministically so adjacent angles have different flight phases
    const phaseOrder = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = phaseOrder[i];
      phaseOrder[i] = phaseOrder[j];
      phaseOrder[j] = tmp;
    }

    const items: GlyphItem[] = specs.map((spec, idx) => {
      const baseAngle =
        ((idx + 0.5) / count) * Math.PI * 2 + angleOffsets[depth];
      const angle = baseAngle + (rng() - 0.5) * 0.34;

      // Span full radial gallery field (-54vw..+54vw, -46vh..+46vh)
      const radX = 37 + rng() * 17;
      const radY = 31 + rng() * 15;
      const gx = Math.cos(angle) * radX;
      const gy = Math.sin(angle) * radY;

      const dur = minDur + rng() * (maxDur - minDur);
      const phaseSlot = (phaseOrder[idx] + rng() * 0.72) / count;
      const delay = -(phaseSlot * dur);
      const rot = (rng() * 2 - 1) * (spec.text.length > 7 ? 7.5 : 11);

      return {
        ...spec,
        id: `d${depth}-${idx}`,
        gx: `${gx.toFixed(2)}vw`,
        gy: `${gy.toFixed(2)}vh`,
        gr: `${rot.toFixed(2)}deg`,
        gt: `${dur.toFixed(2)}s`,
        gd: `${delay.toFixed(2)}s`,
      };
    });

    return { depth, items };
  });
}

const DEPTH_LAYERS: readonly DepthLayer[] = buildDepthLayers();

const PARALLAX_FACTORS: readonly [
  readonly [number, number],
  readonly [number, number],
  readonly [number, number],
] = [
  [16, 10],
  [32, 20],
  [48, 30],
];

const HERO_GLYPHS_CSS = `
.hero-glyphs-root {
  position: absolute;
  inset: -4%;
  pointer-events: none;
  overflow: hidden;
  user-select: none;
  -webkit-mask-image: radial-gradient(
    ellipse min(22vw, 46vh) 36vh at 50% 52%,
    transparent 62%,
    rgba(0, 0, 0, 0.35) 80%,
    #000 100%
  );
  mask-image: radial-gradient(
    ellipse min(22vw, 46vh) 36vh at 50% 52%,
    transparent 62%,
    rgba(0, 0, 0, 0.35) 80%,
    #000 100%
  );
  contain: layout style paint;
}

@media (max-width: 760px) {
  .hero-glyphs-root {
    -webkit-mask-image: radial-gradient(
      ellipse 48vw 24vh at 50% 52%,
      transparent 70%,
      rgba(0, 0, 0, 0.35) 86%,
      #000 100%
    );
    mask-image: radial-gradient(
      ellipse 48vw 24vh at 50% 52%,
      transparent 70%,
      rgba(0, 0, 0, 0.35) 86%,
      #000 100%
    );
  }
}

.hero-glyph-layer {
  position: absolute;
  inset: 0;
  will-change: transform;
  transform: translate3d(0, 0, 0);
}

.hero-glyph-layer[data-d="0"] {
  font-size: 13px;
  color: #d6d6d1;
  text-shadow: 0 0 2.4px rgba(196, 196, 190, 0.55);
}

.hero-glyph-layer[data-d="1"] {
  font-size: 15px;
  color: #c4c4be;
}

.hero-glyph-layer[data-d="2"] {
  font-size: 18px;
  color: #b0b0aa;
  text-shadow: 0 0 1.2px rgba(176, 176, 170, 0.25);
}

.hero-glyph-item {
  position: absolute;
  left: 50%;
  top: 52%;
  white-space: nowrap;
  font-family: var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, monospace;
  font-weight: 500;
  letter-spacing: -0.01em;
  line-height: 1;
  opacity: 0;
  backface-visibility: hidden;
  will-change: transform, opacity;
}

.hero-glyph-item.sh {
  font-family: var(--font-inter), "Inter", system-ui, sans-serif;
  font-weight: 300;
}

.hero-glyphs-root[data-active="true"] .hero-glyph-item {
  animation: heroGlyphFly var(--gt) cubic-bezier(0.16, 0.55, 0.32, 1) var(--gd) infinite both;
}

.hero-glyphs-root[data-paused="true"] .hero-glyph-item {
  animation-play-state: paused !important;
}

@keyframes heroGlyphFly {
  0% {
    transform: translate(-50%, -50%) translate3d(0, 0, 0) scale(0.55) rotate(0deg);
    opacity: 0;
  }
  28% {
    opacity: 1;
  }
  70% {
    opacity: 1;
  }
  100% {
    transform: translate(-50%, -50%) translate3d(var(--gx), var(--gy), 0) scale(1.12) rotate(var(--gr));
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-glyphs-root[data-active="true"] .hero-glyph-item {
    animation: none !important;
    transform: translate(-50%, -50%)
      translate3d(calc(var(--gx) * 0.7), calc(var(--gy) * 0.7), 0)
      scale(0.96)
      rotate(calc(var(--gr) * 0.7));
    opacity: 0.75;
  }
}
`;

export default function HeroFloatingGlyphs({ visible }: { visible: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<[HTMLDivElement | null, HTMLDivElement | null, HTMLDivElement | null]>([
    null,
    null,
    null,
  ]);

  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    if (!visible) {
      rootEl.dataset.paused = "true";
      return;
    }

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;

    let rafId = 0;
    let paused = false;
    let targetMx = 0;
    let targetMy = 0;
    let curMx = 0;
    let curMy = 0;
    let lastTime = 0;

    const applyLayers = (mx: number, my: number) => {
      for (let i = 0; i < 3; i++) {
        const el = layerRefs.current[i];
        if (!el) continue;
        const [fx, fy] = PARALLAX_FACTORS[i];
        el.style.transform = `translate3d(${(-mx * fx).toFixed(2)}px, ${(-my * fy).toFixed(2)}px, 0)`;
      }
    };

    const stopRaf = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (paused || reduceMotion) {
        lastTime = 0;
        return;
      }

      const dt =
        lastTime === 0
          ? 1 / 60
          : Math.min(Math.max((now - lastTime) * 0.001, 0.001), 0.05);
      lastTime = now;

      const alpha = 1 - Math.exp(-dt * 7.5);
      curMx += (targetMx - curMx) * alpha;
      curMy += (targetMy - curMy) * alpha;

      const done =
        Math.abs(targetMx - curMx) < 0.0004 &&
        Math.abs(targetMy - curMy) < 0.0004;

      if (done) {
        curMx = targetMx;
        curMy = targetMy;
        applyLayers(curMx, curMy);
        lastTime = 0;
        return;
      }

      applyLayers(curMx, curMy);
      rafId = requestAnimationFrame(tick);
    };

    const wakeRaf = () => {
      if (paused || reduceMotion || rafId) return;
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    };

    const syncPausedState = () => {
      const vh = Math.max(window.innerHeight, 1);
      const nextPaused = document.hidden || window.scrollY > vh * 1.15;
      if (nextPaused === paused && rootEl.dataset.paused !== undefined) return;
      paused = nextPaused;
      rootEl.dataset.paused = paused ? "true" : "false";
      if (paused) {
        stopRaf();
      } else if (
        Math.abs(targetMx - curMx) >= 0.0004 ||
        Math.abs(targetMy - curMy) >= 0.0004
      ) {
        wakeRaf();
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (paused || reduceMotion) return;
      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      targetMx = e.clientX / vw - 0.5;
      targetMy = e.clientY / vh - 0.5;
      wakeRaf();
    };

    const onMouseLeave = () => {
      targetMx = 0;
      targetMy = 0;
      wakeRaf();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      if (reduceMotion) {
        stopRaf();
        curMx = 0;
        curMy = 0;
        targetMx = 0;
        targetMy = 0;
        applyLayers(0, 0);
      }
    };

    syncPausedState();

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);
    window.addEventListener("scroll", syncPausedState, { passive: true });
    window.addEventListener("resize", syncPausedState, { passive: true });
    document.addEventListener("visibilitychange", syncPausedState);
    motionQuery.addEventListener("change", onMotionChange);

    return () => {
      stopRaf();
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", onMouseLeave);
      window.removeEventListener("scroll", syncPausedState);
      window.removeEventListener("resize", syncPausedState);
      document.removeEventListener("visibilitychange", syncPausedState);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, [visible]);

  return (
    <>
      <style>{HERO_GLYPHS_CSS}</style>
      <div
        ref={rootRef}
        aria-hidden="true"
        data-active={visible ? "true" : "false"}
        data-paused={visible ? "false" : "true"}
        className="hero-glyphs-root z-[3]"
        style={{
          opacity: visible ? 1 : 0,
          transition: "opacity 900ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {DEPTH_LAYERS.map((layer) => (
          <div
            key={layer.depth}
            ref={(el) => {
              layerRefs.current[layer.depth] = el;
            }}
            data-d={layer.depth}
            className="hero-glyph-layer"
          >
            {layer.items.map((item) => (
              <span
                key={item.id}
                className={
                  item.shape ? "hero-glyph-item sh" : "hero-glyph-item"
                }
                style={
                  {
                    "--gx": item.gx,
                    "--gy": item.gy,
                    "--gr": item.gr,
                    "--gt": item.gt,
                    "--gd": item.gd,
                  } as CSSProperties
                }
              >
                {item.text}
              </span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
