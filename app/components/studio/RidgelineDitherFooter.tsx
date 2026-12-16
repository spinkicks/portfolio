"use client";

import * as React from "react";
import { getClientGpuTier } from "./gpuTier";
import { loopProbe, PERF, task as perfTask } from "./core/perfProbe";
import { layerEnabled, nullDraw } from "./core/testHooks";
import { frameDt, frameTime, layerNull, seedMix } from "./core/testHooksCore";
import { registerWarmup } from "./core/warmup";
import { identity } from "./studioData";
import type { AlpineEyeKinematics } from "./ridgeline/alpineEyeKinematics";
import type {
  AlpineFooterAssets,
  AlpineFooterGLState,
} from "./ridgeline/alpineFooterEngine";

type FooterRuntimeModules = {
  engine: typeof import("./ridgeline/alpineFooterEngine");
  EyeKinematics: typeof AlpineEyeKinematics;
};

let runtimePromise: Promise<FooterRuntimeModules> | null = null;
function loadFooterRuntime(): Promise<FooterRuntimeModules> {
  if (!runtimePromise) {
    runtimePromise = Promise.all([
      import("./ridgeline/alpineFooterEngine"),
      import("./ridgeline/alpineEyeKinematics"),
    ]).then(([engine, kin]) => ({
      engine,
      EyeKinematics: kin.AlpineEyeKinematics,
    }));
  }
  return runtimePromise;
}

export interface RidgelineNavLink {
  label: string;
  href: string;
}

export interface RidgelineDitherFooterProps {
  /** Accessible name (rendered as sr-only; monumental DAVID / ORDONEZ sits in the alpine sky). */
  name?: string;
  /** Contact email shown on the bottom-left. Defaults to identity.email. */
  email?: string;
  /** External profile links with SVG icons. Defaults to identity.links. */
  links?: readonly RidgelineNavLink[];
  /** Optional override for the back-to-top action. */
  onBackToTop?: () => void;
  /** Preserved prop signature for callers. */
  preset?: string;
  /** Size of one dither pixel in CSS px. Defaults to 2. */
  pixel?: number;
  /** Deterministic PRNG seed for ocular kinematics. */
  seed?: number;
  /** Widest the outer frame gets. Defaults to "100%". */
  maxWidth?: string;
  /** Root height. Defaults to "100%". */
  height?: string;
  /** Minimum height of the scene. Defaults to "240px". */
  sceneMinHeight?: string;
  /**
   * Externally controlled reveal gate (used by MonumentRidgelineFooter):
   * `false` keeps RAF paused at 0% CPU/GPU across Zones 1–5; `true` activates live rendering.
   */
  revealActive?: boolean;
  className?: string;
}

const LINK_ICON_PATHS: Record<string, string> = {
  github: "/icons/github.svg",
  linkedin: "/icons/linkedin.svg",
  x: "/icons/x.svg",
  devpost: "/icons/devpost.svg",
};

const ALPINE_FOOTER_CSS = `
.adf-root {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  isolation: isolate;
  background: #14211a;
  color: #f4f7f5;
  font-family: var(--font-geist-sans), "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
.adf-canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}
.adf-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 24px;
  padding: 16px clamp(20px, 3vw, 48px) 16px;
  background: linear-gradient(to top, rgba(12, 22, 18, 0.68) 0%, rgba(12, 22, 18, 0.24) 68%, rgba(12, 22, 18, 0) 100%);
  color: #f4f7f5;
}
.adf-email {
  position: relative;
  display: inline-flex;
  align-items: center;
  color: rgba(242, 248, 244, 0.90);
  text-decoration: none;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.005em;
  transition: color 200ms ease;
}
.adf-email::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: 0 50%;
  transition: transform 320ms cubic-bezier(.2,.7,.1,1);
}
.adf-email:hover { color: #ffffff; }
.adf-email:hover::after { transform: scaleX(1); }

.adf-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 20px;
}
.adf-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
}
.adf-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: rgba(242, 248, 244, 0.92);
  text-decoration: none;
  font-family: inherit;
  font-size: 13px;
  font-weight: 450;
  line-height: 1.3;
  cursor: pointer;
  transition: color 200ms ease, transform 320ms cubic-bezier(.2,.7,.1,1);
}
.adf-link::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -3px;
  height: 1px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: 0 50%;
  transition: transform 320ms cubic-bezier(.2,.7,.1,1);
}
.adf-link:hover { color: #ffffff; transform: translateY(-1px); }
.adf-link:hover::after { transform: scaleX(1); }
.adf-divider {
  display: inline-block;
  width: 1px;
  height: 12px;
  background: rgba(255, 255, 255, 0.30);
}
.adf-theme-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 13px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  color: #14211a;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
  transition: transform 150ms ease, background-color 220ms ease, color 220ms ease, border-color 220ms ease;
}
.adf-theme-pill:hover { transform: translateY(-1px); }
.adf-root[data-theme="night"] .adf-theme-pill {
  background: rgba(16, 28, 42, 0.92);
  color: #e4f2ec;
  border-color: rgba(154, 214, 192, 0.36);
}
.adf-link:focus-visible, .adf-email:focus-visible, .adf-theme-pill:focus-visible {
  outline: 1px solid #9ad6c0;
  outline-offset: 4px;
  border-radius: 4px;
}
@media (max-width: 760px) {
  .adf-bar {
    padding: 12px 16px 14px;
    gap: 9px 10px;
    background: linear-gradient(to top, rgba(12, 22, 18, 0.78) 0%, rgba(12, 22, 18, 0.34) 72%, rgba(12, 22, 18, 0) 100%);
  }
  .adf-email { font-size: 12px; order: 1; }
  .adf-actions { display: contents; }
  .adf-theme-pill { order: 2; margin-left: auto; padding: 4px 11px; font-size: 11px; }
  .adf-nav { order: 3; gap: 6px 12px; }
  .adf-top-btn { order: 4; margin-left: auto; }
  .adf-link { font-size: 12px; gap: 4px; }
  .adf-divider { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .adf-link, .adf-link::after, .adf-email, .adf-email::after, .adf-theme-pill { transition: none; }
}
`;

export default function RidgelineDitherFooter({
  name = identity.name,
  email = identity.email,
  links = identity.links,
  onBackToTop,
  pixel = 2,
  seed = 7,
  height = "100%",
  sceneMinHeight = "240px",
  revealActive,
  className = "",
}: RidgelineDitherFooterProps) {
  const rootRef = React.useRef<HTMLElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const pillRef = React.useRef<HTMLButtonElement | null>(null);

  const revealActiveRef = React.useRef<boolean | undefined>(revealActive);
  const wakeRef = React.useRef<(() => void) | null>(null);
  const stopRef = React.useRef<(() => void) | null>(null);
  const toggleThemeRef = React.useRef<(() => void) | null>(null);

  const [theme, setTheme] = React.useState<"day" | "night">("day");

  React.useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    if (!layerEnabled("footer-ridgeline")) return;

    const gpuTier = getClientGpuTier();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isSoftware = gpuTier === "software";
    const nullFill = layerNull("footer-ridgeline");
    const cellCssPx = Math.max(1.5, isSoftware ? 3 : gpuTier === "low" ? 2.5 : pixel);

    let disposed = false;
    let contextLost = false;
    let runtime: FooterRuntimeModules | null = null;
    let eye: AlpineEyeKinematics | null = null;
    let glState: AlpineFooterGLState | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;
    let assets: AlpineFooterAssets | null = null;

    // Cached rects — updated strictly inside ResizeObserver / resize / IO (0 layout reads in hot loops)
    let stageRect = { left: 0, top: 0, width: 1280, height: 420 };
    let transOriginX = 0.93;
    let transOriginY = 0.06;
    let visible = true;

    let raf = 0;
    let lastMs = performance.now();
    const startMs = lastMs;
    let targetMouseX = 0;
    let smoothMouseX = 0;
    let currentTheme: "day" | "night" = "day";
    let settledThemeVal = 0;
    let transProg = 1;
    let transDir = 1;
    const TRANS_DURATION = 1.55;

    // Intermittent traveling wind gust state (autonomous gusts every ~5-9s)
    let gustActive = false;
    let gustElapsed = 0;
    let gustDuration = 2.6;
    let gustStrength = 0;
    let gustPeak = 1.0;
    let gustPos = -0.35;
    let nextAutoGust = 2.6;

    const launchGust = (peak = 1.0) => {
      gustActive = true;
      gustElapsed = 0;
      gustDuration = 2.2 + Math.random() * 0.9;
      gustPeak = peak;
      gustPos = -0.28;
      nextAutoGust = 5.0 + Math.random() * 4.5;
    };

    const updateCachedLayout = () => {
      const r = root.getBoundingClientRect();
      stageRect = {
        left: r.left,
        top: r.top,
        width: Math.max(320, r.width),
        height: Math.max(200, r.height),
      };
      visible = r.bottom > 0 && r.top < window.innerHeight;

      const pill = pillRef.current;
      if (pill && stageRect.width > 10 && stageRect.height > 10) {
        const pr = pill.getBoundingClientRect();
        if (pr.width > 0) {
          transOriginX = Math.max(0.02, Math.min(0.98, (pr.left + pr.width * 0.5 - stageRect.left) / stageRect.width));
          transOriginY = Math.max(0.02, Math.min(0.98, 1 - (pr.top + pr.height * 0.5 - stageRect.top) / stageRect.height));
        }
      }

      // Finer Bayer pixel cell on narrow phone screens (<640px) so mobile stays razor-crisp (~340px wide cells, still lighter than desktop!)
      const effectiveCell =
        !isSoftware && stageRect.width < 640 ? Math.min(cellCssPx, 1.15) : cellCssPx;
      const targetW = isSoftware
        ? Math.min(960, Math.round(stageRect.width))
        : Math.max(160, Math.ceil(stageRect.width / effectiveCell));
      const targetH = isSoftware
        ? Math.min(360, Math.round(stageRect.height))
        : Math.max(120, Math.ceil(stageRect.height / effectiveCell));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const canRun = () =>
      !disposed &&
      !contextLost &&
      !document.hidden &&
      visible &&
      revealActiveRef.current !== false;

    const ensureRenderer = () => {
      if (!runtime) return;
      if (isSoftware) {
        if (!ctx2d) ctx2d = canvas.getContext("2d");
        return;
      }
      if (!glState) {
        const t0 = PERF ? performance.now() : 0;
        glState = runtime.engine.initAlpineFooterWebGL2(canvas, false);
        if (PERF) perfTask("footer-ridgeline:gl-init", performance.now() - t0);
        if (!glState && !ctx2d) ctx2d = canvas.getContext("2d");
      }
      if (glState && assets && !glState.texturesUploaded) {
        runtime.engine.uploadAlpineFooterTextures(glState, assets);
      }
    };

    const drawFrame = (nowMs: number, isWarmDraw = false) => {
      const dt = isWarmDraw ? 0 : frameDt(Math.min(64, Math.max(0, nowMs - lastMs))) / 1000;
      lastMs = nowMs;
      const elapsed = isWarmDraw ? 0 : Math.max(0, (frameTime(nowMs) - startMs) / 1000);

      if (nullFill) {
        if (glState && !contextLost) nullDraw(glState.gl);
        else if (ctx2d) nullDraw(ctx2d);
        return;
      }

      if (!runtime || !assets || !eye) return;

      if (ctx2d && (!glState || isSoftware)) {
        runtime.engine.drawAlpineFooterSoftware2D(ctx2d, canvas.width, canvas.height, assets, currentTheme === "night");
        return;
      }

      if (!glState || !glState.texturesUploaded) return;

      const damp = reducedMotion || isWarmDraw ? 1 : 1 - Math.exp(-dt * 4.5);
      smoothMouseX += ((reducedMotion ? 0 : targetMouseX) - smoothMouseX) * damp;

      if (!reducedMotion && !isWarmDraw) {
        if (gustActive) {
          gustElapsed += dt;
          const p = Math.min(1, gustElapsed / gustDuration);
          gustStrength = gustPeak * Math.pow(Math.sin(p * Math.PI), 0.72);
          gustPos = -0.28 + p * 1.56;
          if (p >= 1) {
            gustActive = false;
            gustStrength = 0;
          }
        } else {
          gustStrength = 0;
          nextAutoGust -= dt;
          if (nextAutoGust <= 0) launchGust(0.78 + Math.random() * 0.34);
        }
        if (transProg < 1) {
          transProg = Math.min(1, transProg + dt / TRANS_DURATION);
        }
      }

      const st = eye.step(reducedMotion || isWarmDraw ? 0 : dt);
      runtime.engine.drawAlpineFooterWebGL2(glState, {
        width: canvas.width,
        height: canvas.height,
        time: reducedMotion ? 1.5 : elapsed,
        mouseX: smoothMouseX,
        gazeX: reducedMotion ? 0 : st.gazeX / eye.maxYaw,
        gazeY: reducedMotion ? 0 : -(st.gazeY / eye.maxPitch),
        blink: reducedMotion ? 0 : st.blink,
        pupilScale: reducedMotion ? 1 : st.pupil,
        glitch: reducedMotion ? 0 : st.glitch,
        glitchSeed: st.glitchSeed,
        gust: reducedMotion ? 0 : gustStrength,
        gustPos,
        theme: settledThemeVal,
        transProg,
        transDir,
        transOriginX,
        transOriginY,
      });
    };

    const drawProbe = loopProbe({ id: "footer-ridgeline:draw", layer: "footer-ridgeline" });

    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      drawProbe.setActive(false);
    };

    const loop = (now: number) => {
      const t0 = drawProbe.begin();
      raf = 0;
      if (!canRun() || !assets || !runtime) {
        drawProbe.setActive(false);
        drawProbe.end(t0, false);
        return;
      }
      drawFrame(now, false);
      const shouldKeepRunning = !isSoftware && (!reducedMotion || transProg < 1);
      if (shouldKeepRunning && canRun()) {
        raf = requestAnimationFrame(loop);
      } else {
        drawProbe.setActive(false);
      }
      drawProbe.end(t0, true);
    };

    let loadingOnDemand = false;
    const ensureReadyAsync = async () => {
      const mod = await loadFooterRuntime();
      if (disposed) return false;
      runtime = mod;
      if (!eye) eye = new mod.EyeKinematics(seedMix(seed));
      assets = mod.engine.getCachedAlpineFooterAssets() ?? (await mod.engine.loadAlpineFooterAssets());
      return !disposed;
    };

    const wake = () => {
      if (!assets || !runtime) {
        if (!loadingOnDemand && !disposed) {
          loadingOnDemand = true;
          void ensureReadyAsync()
            .then((ok) => {
              if (!ok || disposed) return;
              updateCachedLayout();
              ensureRenderer();
              if (canRun()) wake();
            })
            .catch(() => {
              loadingOnDemand = false;
            });
        }
        return;
      }
      ensureRenderer();
      if (isSoftware || reducedMotion) {
        if (canRun()) drawFrame(performance.now(), false);
        return;
      }
      if (!raf && canRun()) {
        lastMs = performance.now();
        raf = requestAnimationFrame(loop);
        drawProbe.setActive(true);
      }
    };

    wakeRef.current = wake;
    stopRef.current = stop;
    toggleThemeRef.current = () => {
      const next: "day" | "night" = currentTheme === "day" ? "night" : "day";
      currentTheme = next;
      settledThemeVal = next === "night" ? 1 : 0;
      setTheme(next);
      if (isSoftware || reducedMotion) {
        transProg = 1;
        wake();
      } else {
        transDir = next === "night" ? 1 : -1;
        transProg = 0;
        wake();
      }
    };

    // Cooperative warm-up registered with Studio's loader scheduler (`core/warmup.ts`):
    // hands off immediately so chunk import + 5 plate fetches + parallel WebGL2 shader compile
    // run concurrently from boot instead of waiting behind CPU bakes.
    const unregisterWarmup = registerWarmup(
      "footer-alpine",
      async (ctx) => {
        ctx.handoff();
        const ok = await ensureReadyAsync();
        if (!ok || disposed || !runtime) return;
        updateCachedLayout();
        if (!isSoftware && !glState) {
          const t0 = PERF ? performance.now() : 0;
          const asyncState = await runtime.engine.initAlpineFooterWebGL2Async(
            canvas,
            false,
            () => disposed
          );
          if (disposed) {
            if (asyncState) runtime.engine.disposeAlpineFooterWebGL2(asyncState);
            return;
          }
          if (!glState && asyncState) glState = asyncState;
          else if (asyncState) runtime.engine.disposeAlpineFooterWebGL2(asyncState);
          if (PERF) perfTask("footer-ridgeline:gl-init", performance.now() - t0);
        }
        if (disposed) return;
        ensureRenderer();
        drawFrame(performance.now(), true);
        if (canRun()) wake();
      },
      16
    );

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || revealActiveRef.current === false) return;
      if (stageRect.width <= 0 || stageRect.height <= 0) return;
      const nx = ((e.clientX - stageRect.left) / stageRect.width) * 2 - 1;
      targetMouseX = Math.max(-1, Math.min(1, nx));
      const imgAspect = assets?.imgAspect ?? 1344 / 756;
      const overEye = !isSoftware && Boolean(runtime?.engine.isPointInCloudEye(e.clientX, e.clientY, stageRect, imgAspect));
      root.style.cursor = overEye ? "pointer" : "";
      if (eye) {
        const ex = (e.clientX - (stageRect.left + stageRect.width * 0.5)) / (stageRect.width * 0.45);
        const ey = -((e.clientY - (stageRect.top + stageRect.height * 0.24)) / (stageRect.height * 0.55));
        eye.setPointer(Math.max(-1, Math.min(1, ex)), Math.max(-1, Math.min(1, ey)), true);
      }
    };

    const onPointerLeave = () => {
      targetMouseX = 0;
      root.style.cursor = "";
      eye?.setPointer(0, 0, false);
    };

    const onClick = (e: MouseEvent) => {
      if (revealActiveRef.current === false || isSoftware || !runtime || !eye) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(".adf-bar, a, button")) return;
      const imgAspect = assets?.imgAspect ?? 1344 / 756;
      if (runtime.engine.isPointInCloudEye(e.clientX, e.clientY, stageRect, imgAspect)) {
        eye.triggerGlitch(1.2);
        eye.triggerBlink(true);
        wake();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else if (canRun()) wake();
    };

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLost = true;
      stop();
    };

    const onContextRestored = () => {
      contextLost = false;
      glState = null;
      ensureRenderer();
      if (canRun()) wake();
    };

    updateCachedLayout();

    const ro = new ResizeObserver(() => {
      updateCachedLayout();
      if (canRun()) wake();
    });
    ro.observe(root);

    const io = new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible) {
        updateCachedLayout();
        if (canRun()) wake();
      } else {
        stop();
      }
    });
    io.observe(root);

    root.addEventListener("pointermove", onPointerMove, { passive: true });
    root.addEventListener("pointerleave", onPointerLeave, { passive: true });
    root.addEventListener("click", onClick);
    window.addEventListener("resize", updateCachedLayout, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      disposed = true;
      unregisterWarmup();
      stop();
      wakeRef.current = null;
      stopRef.current = null;
      toggleThemeRef.current = null;
      ro.disconnect();
      io.disconnect();
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("click", onClick);
      window.removeEventListener("resize", updateCachedLayout);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      runtime?.engine.disposeAlpineFooterWebGL2(glState);
      glState = null;
    };
  }, [pixel, seed]);

  React.useEffect(() => {
    revealActiveRef.current = revealActive;
    if (revealActive === false) {
      stopRef.current?.();
    } else if (revealActive === true) {
      wakeRef.current?.();
    }
  }, [revealActive]);

  const handleBackToTop = () => {
    if (onBackToTop) {
      onBackToTop();
      return;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer
      ref={rootRef}
      data-perf-layer="footer-ridgeline"
      data-theme={theme}
      aria-label="Alpine Dither Footer"
      className={`adf-root${className ? ` ${className}` : ""}`}
      style={{ height, minHeight: sceneMinHeight }}
    >
      <style>{ALPINE_FOOTER_CSS}</style>
      <span className="sr-only">{name}</span>
      <canvas ref={canvasRef} className="adf-canvas" aria-hidden="true" />

      <div className="adf-bar">
        <a className="adf-email" href={`mailto:${email}`}>
          {email}
        </a>

        <div className="adf-actions">
          <nav className="adf-nav" aria-label="External profiles">
            {links.map((link) => {
              const iconUrl = LINK_ICON_PATHS[link.label.trim().toLowerCase()];
              return (
                <a
                  key={link.label}
                  className="adf-link"
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {iconUrl ? (
                    <span
                      aria-hidden="true"
                      style={{
                        width: 14,
                        height: 14,
                        display: "inline-block",
                        flexShrink: 0,
                        backgroundColor: "currentColor",
                        maskImage: `url("${iconUrl}")`,
                        WebkitMaskImage: `url("${iconUrl}")`,
                        maskSize: "contain",
                        WebkitMaskSize: "contain",
                        maskRepeat: "no-repeat",
                        WebkitMaskRepeat: "no-repeat",
                        maskPosition: "center",
                        WebkitMaskPosition: "center",
                      }}
                    />
                  ) : null}
                  {link.label}
                </a>
              );
            })}
          </nav>

          <span className="adf-divider" aria-hidden="true" />

          <button type="button" onClick={handleBackToTop} className="adf-link adf-top-btn">
            <span>Back to top</span>
            <span aria-hidden="true">&uarr;</span>
          </button>

          <button
            ref={pillRef}
            type="button"
            className="adf-theme-pill"
            aria-label="Toggle Day and Night"
            onClick={() => toggleThemeRef.current?.()}
          >
            <span aria-hidden="true">{theme === "night" ? "\u263E" : "\u2600"}</span>
            <span>{theme === "night" ? "Night" : "Day"}</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
