"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import PetinaDitherHeader from "./PetinaDitherHeader";
import {
  createPetinaAsciiPlayer,
  PETINA_FPS,
  PETINA_TOTAL_FRAMES,
} from "./petinaAsciiScene";
import { startPetinaLoveIntro } from "./petinaLoveIntro";
import type { SecretAudioHandle } from "./useSecretTrigger";

const EQ_GLYPHS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;
const CURSOR_GLYPHS = ["♪", "♫", "♩", "✦", "✧", "˚", "♡"] as const;
const CLICK_CHEERS = ["わぁ!", "ヤハ!", "フゥ〜!", "♪~", "(•◡•)", "✦", "♡!"] as const;
const AMBIENT_GLYPHS = ["♪", "♫", "✦", "✧", "▯", "◊", "◦"] as const;
const CURSOR_INKS = [
  "#1E85B8",
  "#D94B78",
  "#BA870D",
  "#279667",
  "#7852C7",
] as const;

interface CursorParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  swaySeed: number;
  isCheer: boolean;
}

interface AmbientConfetti {
  xFrac: number;
  yFrac: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  glyph: string;
  color: string;
  size: number;
  alpha: number;
}

function createAmbientConfetti(): AmbientConfetti[] {
  const items: AmbientConfetti[] = [];
  for (let i = 0; i < 24; i += 1) {
    // Bias xFrac toward outer flanks + top sky so center characters stay completely clear
    const lane = i % 3 === 0 ? 0.04 + ((i * 37) % 100) * 0.0022 : i % 3 === 1 ? 0.74 + ((i * 53) % 100) * 0.0022 : 0.16 + ((i * 71) % 100) * 0.0068;
    const isCenterLane = lane > 0.28 && lane < 0.72;
    items.push({
      xFrac: lane,
      yFrac: ((i * 43) % 100) / 100,
      speedY: 0.018 + (i % 5) * 0.005,
      swayAmp: 12 + (i % 4) * 5,
      swayFreq: 0.8 + (i % 3) * 0.35,
      phase: i * 1.17,
      glyph: AMBIENT_GLYPHS[i % AMBIENT_GLYPHS.length]!,
      color: CURSOR_INKS[i % CURSOR_INKS.length]!,
      size: 13 + (i % 4) * 3,
      alpha: isCenterLane ? 0.28 : 0.56,
    });
  }
  return items;
}

const subscribeReducedMotion = (cb: () => void) => {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const getReducedMotionSnapshot = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const getReducedMotionServerSnapshot = () => false;

/**
 * Full-viewport secret Chiikawa Pajama Parties ASCII stage triggered by typing "petina".
 *
 * Opening sequence:
 *   Reads Studio's `/scenes/face-particles.bin` portrait, smoothly morphs the
 *   3D micro-sphere bust into "i love you", pauses, and dissolves the particles
 *   into thin air as the full-screen 240x96 colored-ASCII dance reveals beneath.
 *
 * Interactive stage:
 *   Locked 24fps WebGL2 ASCII playback, Peach Pit's "Tommy's Party" looping
 *   from 0:52, ambient floating pastel confetti/notes, 50% bigger cursor trail
 *   & click cheers, framed Japanese print crest & corner badges, and Escape exit.
 */
export default function PetinaStage({
  getAudio,
  onExit,
}: {
  getAudio: () => SecretAudioHandle | null;
  onExit: () => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const asciiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const introCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const introVeilRef = useRef<HTMLDivElement | null>(null);
  const eqTextRef = useRef<HTMLSpanElement | null>(null);
  const pendingParticlesRef = useRef<CursorParticle[]>([]);

  const onExitRef = useRef(onExit);
  useEffect(() => {
    onExitRef.current = onExit;
  }, [onExit]);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(() => Boolean(getAudio()?.isMuted()));
  const [needsGesture, setNeedsGesture] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const [introDone, setIntroDone] = useState(false);
  const [chromeRevealed, setChromeRevealed] = useState(false);

  const handleTogglePlay = useCallback(() => {
    const handle = getAudio();
    if (!handle) return;
    const playing = handle.togglePlay();
    setIsPlaying(playing);
    setNeedsGesture(false);
  }, [getAudio]);

  const handleToggleMute = useCallback(() => {
    const handle = getAudio();
    if (!handle) return;
    setIsMuted(handle.toggleMute());
  }, [getAudio]);

  // Phase 1: Face bust -> "i love you" -> dissolve particle intro
  useEffect(() => {
    const introCanvas = introCanvasRef.current;
    if (!introCanvas || introDone) return;

    const handle = startPetinaLoveIntro(introCanvas, {
      reducedMotion,
      onVeilOpacity: (opacity) => {
        if (introVeilRef.current) {
          introVeilRef.current.style.opacity = String(opacity);
        }
        if (opacity < 0.45) {
          setChromeRevealed(true);
        }
      },
      onComplete: () => {
        setChromeRevealed(true);
        setIntroDone(true);
      },
    });

    return () => handle.dispose();
  }, [introDone, reducedMotion]);

  // Keyboard shortcuts: Escape exits, Space toggles play/pause, M mutes
  useEffect(() => {
    const handle = getAudio();
    if (handle) {
      handle.ensurePlaying();
      const checkAutoplay = window.setTimeout(() => {
        if (handle.audio.paused) {
          setNeedsGesture(true);
          setIsPlaying(false);
        }
      }, 450);
      const onPlay = () => {
        setIsPlaying(true);
        setNeedsGesture(false);
      };
      const onPause = () => setIsPlaying(false);
      handle.audio.addEventListener("play", onPlay);
      handle.audio.addEventListener("pause", onPause);

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onExitRef.current();
          return;
        }
        if (event.key === " " || event.code === "Space") {
          event.preventDefault();
          handleTogglePlay();
          return;
        }
        if (event.key.toLowerCase() === "m") {
          event.preventDefault();
          handleToggleMute();
        }
      };

      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.clearTimeout(checkAutoplay);
        handle.audio.removeEventListener("play", onPlay);
        handle.audio.removeEventListener("pause", onPause);
        window.removeEventListener("keydown", onKeyDown);
      };
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onExitRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [getAudio, handleToggleMute, handleTogglePlay]);

  // Locked smooth 24fps WebGL2 ASCII stage + combined ambient confetti & +50% cursor overlay
  useEffect(() => {
    const stageEl = stageRef.current;
    const asciiCanvas = asciiCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!stageEl || !asciiCanvas || !overlayCanvas) return;

    const overlayCtx = overlayCanvas.getContext("2d", { alpha: true });
    const player = createPetinaAsciiPlayer(asciiCanvas);
    const ambient = createAmbientConfetti();

    let vw = window.innerWidth || 1280;
    let vh = window.innerHeight || 720;
    let overlayDpr = 1;

    const syncSizes = () => {
      vw = window.innerWidth || 1280;
      vh = window.innerHeight || 720;
      const asciiDpr = Math.min(window.devicePixelRatio || 1, 1.75);
      player.resize(vw, vh, asciiDpr);

      overlayDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      overlayCanvas.width = Math.round(vw * overlayDpr);
      overlayCanvas.height = Math.round(vh * overlayDpr);
      if (overlayCtx) {
        overlayCtx.setTransform(overlayDpr, 0, 0, overlayDpr, 0, 0);
      }
    };
    syncSizes();
    window.addEventListener("resize", syncSizes, { passive: true });

    const audioHandle = getAudio();
    const analyser = audioHandle?.analyser ?? null;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    const particles: CursorParticle[] = [];
    let lastTrailAt = 0;
    let lastTrailX = -999;
    let lastTrailY = -999;

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion || particles.length > 80) return;
      const x = e.clientX;
      const y = e.clientY;
      const now = performance.now();
      const distSq = (x - lastTrailX) ** 2 + (y - lastTrailY) ** 2;
      if (now - lastTrailAt > 42 && distSq > 75) {
        lastTrailAt = now;
        lastTrailX = x;
        lastTrailY = y;
        particles.push({
          x: x + (Math.random() - 0.5) * 12,
          y: y + (Math.random() - 0.5) * 12,
          vx: (Math.random() - 0.5) * 28,
          vy: -44 - Math.random() * 34,
          text: CURSOR_GLYPHS[Math.floor(Math.random() * CURSOR_GLYPHS.length)]!,
          color: CURSOR_INKS[Math.floor(Math.random() * CURSOR_INKS.length)]!,
          // +50% larger than 15..20 -> 22.5..30
          size: 22.5 + Math.random() * 7.5,
          life: 0,
          maxLife: 1.05 + Math.random() * 0.45,
          swaySeed: Math.random() * Math.PI * 2,
          isCheer: false,
        });
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    let rafId = 0;
    let lastMs = performance.now();
    let elapsedSec = 0;
    let lastEqAt = 0;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      if (!document.hidden) {
        elapsedSec += dt;
        audioHandle?.syncLoop();

        const frameIndex = reducedMotion
          ? 0
          : Math.floor(elapsedSec * PETINA_FPS) % PETINA_TOTAL_FRAMES;
        player.drawFrame(frameIndex);

        if (eqTextRef.current && nowMs - lastEqAt >= 50) {
          lastEqAt = nowMs;
          const audioPlaying = Boolean(audioHandle && !audioHandle.audio.paused);
          if (!audioPlaying || reducedMotion) {
            eqTextRef.current.textContent = "▁ ▂ ▁ ▂ ▁ ▂ ▁";
          } else if (analyser && freqData) {
            analyser.getByteFrequencyData(freqData);
            let bars = "";
            for (let b = 0; b < 7; b += 1) {
              const bin = Math.min(freqData.length - 1, 1 + b * 3);
              const level = freqData[bin]! / 255;
              const idx = Math.min(7, Math.max(0, Math.floor(level * 7.99)));
              bars += (b > 0 ? " " : "") + EQ_GLYPHS[idx]!;
            }
            eqTextRef.current.textContent = bars;
          } else {
            let bars = "";
            for (let b = 0; b < 7; b += 1) {
              const level = 0.25 + 0.55 * Math.abs(Math.sin(elapsedSec * 5.8 + b * 0.85));
              const idx = Math.min(7, Math.max(0, Math.floor(level * 7.99)));
              bars += (b > 0 ? " " : "") + EQ_GLYPHS[idx]!;
            }
            eqTextRef.current.textContent = bars;
          }
        }

        while (pendingParticlesRef.current.length > 0) {
          particles.push(pendingParticlesRef.current.shift()!);
        }

        if (overlayCtx && !reducedMotion) {
          overlayCtx.clearRect(0, 0, vw, vh);

          // 1. Subtle drifting Pajama Parties pastel confetti & notes
          for (let i = 0; i < ambient.length; i += 1) {
            const c = ambient[i]!;
            c.yFrac = (c.yFrac + c.speedY * dt) % 1;
            const ax = c.xFrac * vw + Math.sin(elapsedSec * c.swayFreq + c.phase) * c.swayAmp;
            const ay = c.yFrac * vh;

            overlayCtx.save();
            overlayCtx.globalAlpha = c.alpha;
            overlayCtx.font = `700 ${c.size}px "JetBrains Mono", monospace`;
            overlayCtx.textAlign = "center";
            overlayCtx.textBaseline = "middle";
            overlayCtx.lineJoin = "round";
            overlayCtx.lineWidth = 2.6;
            overlayCtx.strokeStyle = "rgba(247, 244, 236, 0.88)";
            overlayCtx.strokeText(c.glyph, ax, ay);
            overlayCtx.fillStyle = c.color;
            overlayCtx.fillText(c.glyph, ax, ay);
            overlayCtx.restore();
          }

          // 2. +50% larger cursor trails & click cheers
          for (let i = particles.length - 1; i >= 0; i -= 1) {
            const p = particles[i]!;
            p.life += dt;
            if (p.life >= p.maxLife) {
              particles.splice(i, 1);
              continue;
            }
            const tNorm = p.life / p.maxLife;
            p.x += (p.vx + Math.sin(elapsedSec * 4 + p.swaySeed) * 16) * dt;
            p.y += p.vy * dt;
            p.vy += (p.isCheer ? 46 : 14) * dt;

            const alpha = tNorm < 0.14 ? tNorm / 0.14 : 1 - (tNorm - 0.14) / 0.86;
            const popScale = p.isCheer && tNorm < 0.14 ? 0.82 + (tNorm / 0.14) * 0.24 : 1;
            const fontPx = Math.round((p.size + (p.isCheer ? 4.5 : 3)) * popScale);

            overlayCtx.save();
            overlayCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
            overlayCtx.font = p.isCheer
              ? `700 ${fontPx}px var(--font-geist-sans), sans-serif`
              : `700 ${fontPx}px "JetBrains Mono", monospace`;
            overlayCtx.textAlign = "center";
            overlayCtx.textBaseline = "middle";
            overlayCtx.lineJoin = "round";
            overlayCtx.lineWidth = 5.6;
            overlayCtx.strokeStyle = "rgba(255, 253, 248, 0.98)";
            overlayCtx.strokeText(p.text, p.x, p.y);
            overlayCtx.fillStyle = p.color;
            overlayCtx.fillText(p.text, p.x, p.y);
            overlayCtx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncSizes);
      window.removeEventListener("pointermove", onPointerMove);
      player.dispose();
    };
  }, [getAudio, reducedMotion]);

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const handle = getAudio();
    if (handle && handle.audio.paused && needsGesture) {
      handle.ensurePlaying();
      setIsPlaying(true);
      setNeedsGesture(false);
    }

    if (reducedMotion) return;
    const x = event.clientX;
    const y = event.clientY;

    // +50% larger cheer symbol (16 -> 24 base -> ~29-31px bold)
    pendingParticlesRef.current.push({
      x,
      y: y - 10,
      vx: (Math.random() - 0.5) * 24,
      vy: -68,
      text: CLICK_CHEERS[Math.floor(Math.random() * CLICK_CHEERS.length)]!,
      color: CURSOR_INKS[Math.floor(Math.random() * CURSOR_INKS.length)]!,
      size: 24,
      life: 0,
      maxLife: 1.15,
      swaySeed: Math.random() * 6,
      isCheer: true,
    });

    // +50% larger burst notes (14..19 -> 21..28.5 base)
    for (let i = 0; i < 7; i += 1) {
      const ang = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 62 + Math.random() * 52;
      pendingParticlesRef.current.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 34,
        text: CURSOR_GLYPHS[i % CURSOR_GLYPHS.length]!,
        color: CURSOR_INKS[(i + 1) % CURSOR_INKS.length]!,
        size: 21 + Math.random() * 7.5,
        life: 0,
        maxLife: 0.95 + Math.random() * 0.35,
        swaySeed: i,
        isCheer: false,
      });
    }
  };

  return (
    <div
      ref={stageRef}
      onPointerDown={handleStagePointerDown}
      role="region"
      aria-label="Petina secret daytime stage"
      className="fixed inset-0 z-50 overflow-hidden bg-[#F7F4EC] text-[#14211A] select-none"
    >
      {/* Full-viewport 240x96 colored-ASCII Pajama Parties playback */}
      <canvas
        ref={asciiCanvasRef}
        aria-label="Animated ASCII dance of Hachiware and the Pajama Parties crew"
        className="absolute inset-0 z-0 block h-full w-full"
      />

      {/* Tactile editorial paper hairline frame + corner print ticks */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-2.5 z-10 border border-[#F7F4EC]/70 shadow-[inset_0_0_0_1px_rgba(20,33,26,0.14)] transition-opacity duration-700 sm:inset-4 ${
          chromeRevealed ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="absolute -left-px -top-px h-3 w-3 border-l-2 border-t-2 border-[#4E9EC9]" />
        <span className="absolute -right-px -top-px h-3 w-3 border-r-2 border-t-2 border-[#DC7E9A]" />
        <span className="absolute -bottom-px -left-px h-3 w-3 border-b-2 border-l-2 border-[#C7A32E]" />
        <span className="absolute -bottom-px -right-px h-3 w-3 border-b-2 border-r-2 border-[#54B689]" />
      </div>

      {/* Combined ambient pastel confetti + 50% larger cursor notes & click cheers */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
      />

      {/* Top corner editorial tags (desktop) + dead-center Bayer "petina" crest */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-4 z-20 flex justify-center px-5 transition-opacity duration-700 sm:top-6 sm:px-7 ${
          chromeRevealed ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="absolute left-7 top-0 hidden items-center gap-2 border border-[#14211A]/18 bg-[#F7F4EC]/92 px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-[#14211A]/75 shadow-[0_8px_20px_-8px_rgba(20,33,26,0.22)] uppercase md:flex">
          <span className="h-1.5 w-1.5 bg-[#4E9EC9]" aria-hidden="true" />
          <span>ch. 149 · 0:52</span>
        </div>

        <header>
          <PetinaDitherHeader reducedMotion={reducedMotion} />
        </header>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExitRef.current();
          }}
          aria-label="Return to studio (Escape)"
          title="Return (Escape)"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute right-7 top-0 hidden cursor-pointer items-center gap-1.5 border border-[#14211A]/18 bg-[#F7F4EC]/92 px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-[#14211A]/75 shadow-[0_8px_20px_-8px_rgba(20,33,26,0.22)] transition-colors hover:bg-[#F7F4EC] hover:text-[#14211A] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#14211A] md:inline-flex"
        >
          <span>esc</span>
          <span className="text-[#14211A]/45">·</span>
          <span>return</span>
        </button>
      </div>

      {/* Opening Studio face bust -> "i love you" -> upward particle dissolve curtain */}
      {!introDone ? (
        <>
          <div
            ref={introVeilRef}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[35] bg-[#F7F4EC]"
          />
          <canvas
            ref={introCanvasRef}
            aria-label="Particle transition spelling i love you"
            className="pointer-events-none fixed inset-0 z-40 h-full w-full"
          />
        </>
      ) : null}

      {/* Autoplay gesture fallback only if browser blocked playback */}
      {needsGesture ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleTogglePlay();
          }}
          className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-[#14211A]/15"
        >
          <span className="border border-[#14211A]/20 bg-[#F7F4EC] px-4 py-2 font-mono text-xs tracking-wide text-[#14211A] shadow-sm">
            click or press space to play ♪
          </span>
        </button>
      ) : null}

      {/* Bottom: Tactile Japanese liner-note audio player bar */}
      <footer
        className={`pointer-events-none fixed inset-x-0 bottom-5 z-20 flex flex-col items-center gap-1.5 px-4 transition-opacity duration-700 sm:bottom-7 ${
          chromeRevealed ? "opacity-100" : "opacity-0"
        }`}
      >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto relative flex items-center gap-3 border border-[#14211A]/20 bg-[#F7F4EC]/94 px-4 py-2 font-mono text-[11px] tracking-tight text-[#14211A] shadow-[0_14px_34px_-12px_rgba(20,33,26,0.34)] sm:gap-4 sm:px-5 sm:text-xs"
        >
          <span aria-hidden="true" className="absolute -left-px -top-px h-1 w-1 bg-[#4E9EC9]" />
          <span aria-hidden="true" className="absolute -right-px -bottom-px h-1 w-1 bg-[#DC7E9A]" />

          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? "Pause music (Space)" : "Play music (Space)"}
            title="Play / Pause (Space)"
            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center text-[#14211A]/85 transition-colors hover:text-[#14211A] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#14211A]"
          >
            {isPlaying ? "❚❚" : "▶"}
          </button>

          <span className="flex items-center gap-2 whitespace-nowrap font-sans font-medium tracking-normal text-[#14211A]/92">
            <span
              aria-hidden="true"
              className={`font-mono text-[#4E9EC9] ${isPlaying && !reducedMotion ? "animate-pulse" : ""}`}
            >
              ♪
            </span>
            <span>Peach Pit — Tommy&apos;s Party</span>
          </span>

          <span
            ref={eqTextRef}
            aria-hidden="true"
            className="hidden w-[92px] bg-gradient-to-r from-[#4E9EC9] via-[#9678D3] to-[#DC7E9A] bg-clip-text text-center text-transparent sm:inline-block"
          >
            ▁ ▂ ▃ ▄ ▃ ▂ ▁
          </span>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? "Unmute music (M)" : "Mute music (M)"}
            title="Mute / Unmute (M)"
            className="cursor-pointer border-l border-[#14211A]/15 pl-3 text-[#14211A]/72 transition-colors hover:text-[#14211A] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#14211A]"
          >
            {isMuted ? "muted" : "sound"}
          </button>
        </div>
      </footer>
    </div>
  );
}
