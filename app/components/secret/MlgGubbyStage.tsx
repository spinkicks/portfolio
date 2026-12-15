/* eslint-disable @next/next/no-img-element */
"use client";

import React, { useEffect, useRef, useState } from "react";
import type { SecretAudioHandle } from "./useSecretTrigger";

const GUBBY_SRC = "/secret/gubby.jpg";

const MLG_FLYERS = [
  "/secret/mlg/dorito-chip.webp",
  "/secret/mlg/doritos-bag.webp",
  "/secret/mlg/dew-can.webp",
  "/secret/mlg/glasses.webp",
  "/secret/mlg/sniper.webp",
  "/secret/mlg/sanic.webp",
  "/secret/mlg/frog-dance.webp",
  "/secret/mlg/doge.webp",
  "/secret/mlg/illuminati.webp",
  "/secret/mlg/explosion.webp",
  "/secret/mlg/dorito-chip.webp",
  "/secret/mlg/dew-can.webp",
  "/secret/mlg/sniper.webp",
  "/secret/mlg/glasses.webp",
  "/secret/mlg/doritos-bag.webp",
  "/secret/mlg/sanic.webp",
  "/secret/mlg/frog-rainbow.webp",
  "/secret/mlg/explosion.webp",
] as const;

const MLG_PHRASES = [
  "360 NO SCOPE",
  "MLG",
  "GET REKT",
  "MOM GET THE CAMERA",
  "OH BABY A TRIPLE",
  "420",
  "DAMN SON",
  "1v1 ME",
  "SAMPLE TEXT",
  "ILLUMINATI CONFIRMED",
  "GUBBY",
  "HEADSHOT",
  "EZ",
  "OVER 9000",
  "CRITICAL HIT",
  "WOKE",
  "NO SCOPE",
  "BACK FROM THE DEAD",
] as const;

const MLG_LETTERS = [
  "M",
  "L",
  "G",
  "X",
  "D",
  "4",
  "2",
  "0",
  "W",
  "R",
  "E",
  "K",
  "T",
] as const;

const BANNER_CALLOUTS = [
  "360 NO SCOPE",
  "MOM GET THE CAMERA",
  "GUBBY GAMING",
  "OH BABY A TRIPLE",
  "SAMPLE TEXT",
  "ILLUMINATI CONFIRMED",
  "GET REKT",
  "1v1 ME RUST",
] as const;

const NEON_COLORS = [
  "#FFFF00",
  "#00FF66",
  "#00FFFF",
  "#FF00FF",
  "#FF3B30",
  "#FFFFFF",
  "#FF9500",
] as const;

const IMPACT_FONT = 'Impact, Haettenschweiler, "Arial Black", sans-serif';

interface FlyerState {
  mode: "bounce" | "streak" | "spinBurst";
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  size: number;
  scale: number;
  flipX: boolean;
  flashRate: number;
  opacity: number;
}

interface TextState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  baseScale: number;
  pulseScale: number;
  colorIndex: number;
  flashHz: number;
  text: string;
  isBigLetter: boolean;
  slamTimer: number;
}

interface HitBurst {
  id: number;
  x: number;
  y: number;
  label: string;
  color: string;
}

interface CanvasParticle {
  kind: "hitmarker" | "shard" | "ring" | "flare";
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  hue: number;
  life: number;
  maxLife: number;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

export default function MlgGubbyStage({
  getAudio,
  onExit,
}: {
  getAudio: () => SecretAudioHandle | null;
  onExit: () => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gubbyWrapRef = useRef<HTMLDivElement | null>(null);
  const gubbyRgbCyanRef = useRef<HTMLImageElement | null>(null);
  const gubbyRgbMagentaRef = useRef<HTMLImageElement | null>(null);
  const gubbyAuraRef = useRef<HTMLDivElement | null>(null);
  const leftAnchorRefs = useRef<(HTMLImageElement | null)[]>([]);
  const rightAnchorRefs = useRef<(HTMLImageElement | null)[]>([]);
  const flyerRefs = useRef<(HTMLImageElement | null)[]>([]);
  const textRefs = useRef<(HTMLDivElement | null)[]>([]);
  const scopeFlashRef = useRef<HTMLDivElement | null>(null);
  const strobeFlashRef = useRef<HTMLDivElement | null>(null);
  const topBannerRef = useRef<HTMLDivElement | null>(null);
  const bottomBannerRef = useRef<HTMLDivElement | null>(null);

  const onExitRef = useRef(onExit);
  useEffect(() => {
    onExitRef.current = onExit;
  }, [onExit]);

  const [bannerPair, setBannerPair] = useState<[string, string]>([
    "360 NO SCOPE",
    "SAMPLE TEXT",
  ]);
  const [clickBursts, setClickBursts] = useState<HitBurst[]>([]);
  const burstIdRef = useRef(1);
  const pendingCanvasBurstsRef = useRef<Array<{ x: number; y: number }>>([]);

  // Exit on Escape and guarantee audio playback on any pointer/key fallback
  useEffect(() => {
    const handle = getAudio();
    handle?.ensurePlaying();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onExitRef.current();
        return;
      }
      getAudio()?.ensurePlaying();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [getAudio]);

  // Main 60-120fps Web Audio beat engine + Canvas2D FX + flying sprites/words
  useEffect(() => {
    const bgCanvas = bgCanvasRef.current;
    const stageEl = stageRef.current;
    if (!bgCanvas || !stageEl) return;

    const ctx2d = bgCanvas.getContext("2d", { alpha: false });
    if (!ctx2d) return;

    let vw = window.innerWidth || 1280;
    let vh = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      vw = window.innerWidth || 1280;
      vh = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      bgCanvas.width = Math.max(1, Math.floor(vw * dpr));
      bgCanvas.height = Math.max(1, Math.floor(vh * dpr));
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize, { passive: true });

    // Initialize flying sprites across the scene
    const flyers: FlyerState[] = MLG_FLYERS.map((src, i) => {
      const isStreak = src.includes("sanic") || src.includes("glasses");
      const isExplosion = src.includes("explosion");
      const canFlip =
        src.includes("sanic") ||
        src.includes("frog") ||
        src.includes("dorito-chip");
      const mode: FlyerState["mode"] = isExplosion
        ? "spinBurst"
        : isStreak
          ? "streak"
          : "bounce";
      const angle = rand(0, Math.PI * 2);
      const speed =
        mode === "streak" ? rand(420, 760) : rand(140, 340);
      return {
        mode,
        x: rand(60, Math.max(120, vw - 60)),
        y: rand(60, Math.max(120, vh - 60)),
        vx:
          mode === "streak"
            ? (i % 2 === 0 ? 1 : -1) * speed
            : Math.cos(angle) * speed,
        vy:
          mode === "streak" ? rand(-45, 45) : Math.sin(angle) * speed,
        rot: rand(-25, 25),
        vRot:
          src.includes("sniper") || src.includes("dorito") || src.includes("dew")
            ? rand(-360, 360)
            : rand(-75, 75),
        size: isExplosion ? rand(130, 210) : rand(84, 155),
        scale: 1,
        flipX: canFlip && i % 2 === 1,
        flashRate: i % 3 === 0 ? rand(7, 14) : 0,
        opacity: 1,
      };
    });

    // Initialize 16 kinetic MLG words & individual letters flying/flashing
    const texts: TextState[] = Array.from({ length: 16 }, (_, i) => {
      const isBigLetter = i % 3 === 2;
      const dir = i % 2 === 0 ? 1 : -1;
      return {
        x: rand(0, vw),
        y: rand(vh * 0.08, vh * 0.92),
        vx: dir * rand(180, 480),
        vy: rand(-110, 110),
        rot: rand(-18, 18),
        vRot: isBigLetter ? rand(-240, 240) : rand(-36, 36),
        baseScale: isBigLetter ? rand(1.15, 1.85) : rand(0.85, 1.35),
        pulseScale: 1,
        colorIndex: i % NEON_COLORS.length,
        flashHz: rand(6, 16),
        text: isBigLetter
          ? MLG_LETTERS[i % MLG_LETTERS.length]!
          : MLG_PHRASES[i % MLG_PHRASES.length]!,
        isBigLetter,
        slamTimer: rand(0, 1.5),
      };
    });

    const particles: CanvasParticle[] = [];

    const spawnBurst = (bx: number, by: number, count: number, hueOffset = 0) => {
      for (let i = 0; i < count; i += 1) {
        const ang = rand(0, Math.PI * 2);
        const spd = rand(180, 760);
        const isHitmarker = i % 3 === 0;
        particles.push({
          kind: isHitmarker ? "hitmarker" : "shard",
          x: bx,
          y: by,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: isHitmarker ? rand(24, 52) : rand(10, 26),
          rot: rand(0, Math.PI * 2),
          vRot: rand(-10, 10),
          hue: (hueOffset + i * 28 + rand(0, 60)) % 360,
          life: 0,
          maxLife: rand(0.45, 0.95),
        });
      }
      particles.push({
        kind: "ring",
        x: bx,
        y: by,
        vx: 0,
        vy: 0,
        size: 30,
        rot: 0,
        vRot: 0,
        hue: hueOffset % 360,
        life: 0,
        maxLife: 0.55,
      });
    };

    const audioHandle = getAudio();
    const analyser = audioHandle?.analyser ?? null;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let rollingBass = 0.36;
    let avgBass = 0.25;
    let smoothBass = 0;
    let kickPulse = 0;
    let strobeAlpha = 0;
    let scopeFlash = 0;
    let shakeMag = 0;
    let lastBeatAt = -1;
    let beatCount = 0;
    let hueBase = 0;

    // Kick off initial drop impact particles immediately on mount
    spawnBurst(vw * 0.5, vh * 0.5, 28, 0);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      // Consume click-triggered canvas bursts
      while (pendingCanvasBurstsRef.current.length > 0) {
        const b = pendingCanvasBurstsRef.current.shift()!;
        spawnBurst(b.x, b.y, 18, hueBase);
        strobeAlpha = Math.max(strobeAlpha, 0.24);
        shakeMag = Math.max(shakeMag, 10);
      }

      // Sample real-time audio spectrum (bins 0..2 = 0-270Hz sub-bass & kick)
      let rawBass = 0;
      let rawHigh = 0;
      let audioActive = false;

      if (analyser && freqData && audioHandle && !audioHandle.audio.paused) {
        analyser.getByteFrequencyData(freqData);
        let bassSum = 0;
        for (let i = 0; i <= 3; i += 1) bassSum += freqData[i]!;
        rawBass = bassSum / (4 * 255);

        let highSum = 0;
        for (let i = 8; i < Math.min(28, freqData.length); i += 1) {
          highSum += freqData[i]!;
        }
        rawHigh = highSum / (20 * 255);
        audioActive = rawBass > 0.015 || rawHigh > 0.015;
      }

      // Fallback gentle synthetic pulse only before audio buffers/starts
      if (!audioActive) {
        const beatPhase = (elapsed * (174 / 60)) % 1;
        rawBass = Math.pow(1 - beatPhase, 3) * 0.52 + 0.14;
        rawHigh = 0.22 + Math.sin(elapsed * 12) * 0.08;
      }

      rollingBass = Math.max(0.32, rollingBass * 0.996, rawBass);
      const normBass = Math.min(1, rawBass / rollingBass);
      avgBass = avgBass * 0.92 + normBass * 0.08;

      if (normBass > smoothBass) {
        smoothBass = smoothBass * 0.45 + normBass * 0.55;
      } else {
        smoothBass = smoothBass * 0.86 + normBass * 0.14;
      }

      // Detect beat peak / kick transient
      if (
        normBass > Math.max(0.56, avgBass * 1.2) &&
        elapsed - lastBeatAt > 0.18
      ) {
        lastBeatAt = elapsed;
        beatCount += 1;
        kickPulse = 1;
        strobeAlpha = Math.min(0.42, 0.22 + normBass * 0.2);
        shakeMag = Math.max(shakeMag, 11 + normBass * 14);

        if (beatCount % 2 === 0) {
          spawnBurst(vw * 0.5, vh * 0.5, 14, hueBase);
        }
        if (beatCount % 4 === 0) {
          scopeFlash = 1;
          setBannerPair([
            BANNER_CALLOUTS[beatCount % BANNER_CALLOUTS.length]!,
            BANNER_CALLOUTS[(beatCount + 3) % BANNER_CALLOUTS.length]!,
          ]);
        }
        if (beatCount % 3 === 0) {
          // Pop an explosion flyer near edges on drop hits
          for (let f = 0; f < flyers.length; f += 1) {
            if (flyers[f]!.mode === "spinBurst") {
              const side = Math.random() < 0.5;
              flyers[f]!.x = side ? rand(vw * 0.06, vw * 0.26) : rand(vw * 0.74, vw * 0.94);
              flyers[f]!.y = rand(vh * 0.12, vh * 0.88);
              flyers[f]!.scale = 1.45;
              break;
            }
          }
        }
      }

      kickPulse *= Math.pow(0.015, dt);
      strobeAlpha *= Math.pow(0.008, dt);
      scopeFlash *= Math.pow(0.02, dt);
      shakeMag *= Math.pow(0.02, dt);
      hueBase = (hueBase + dt * (95 + smoothBass * 220)) % 360;

      // 1. Whole-stage beat camera shake + zoom punch
      const shakeX = (Math.random() * 2 - 1) * shakeMag;
      const shakeY = (Math.random() * 2 - 1) * shakeMag;
      const shakeRot = (Math.random() * 2 - 1) * shakeMag * 0.12;
      const stageScale = 1 + kickPulse * 0.032;
      stageEl.style.transform = `translate3d(${shakeX.toFixed(1)}px, ${shakeY.toFixed(1)}px, 0) rotate(${shakeRot.toFixed(2)}deg) scale(${stageScale.toFixed(4)})`;

      // 2. Canvas2D: rainbow pinwheel rays, lasers, lens flares, hitmarkers & rings
      const cx = vw * 0.5;
      const cy = vh * 0.5;
      const maxR = Math.hypot(cx, cy) * 1.15;

      ctx2d.fillStyle = `hsl(${hueBase.toFixed(0)}, 60%, ${(7 + smoothBass * 12).toFixed(0)}%)`;
      ctx2d.fillRect(0, 0, vw, vh);

      // Rotating 24-wedge psychedelic rainbow pinwheel behind Gubby
      const wedgeCount = 24;
      const spinAngle = elapsed * (1.1 + smoothBass * 1.6);
      for (let w = 0; w < wedgeCount; w += 1) {
        const a0 = spinAngle + (w * Math.PI * 2) / wedgeCount;
        const a1 = a0 + Math.PI / wedgeCount;
        const hue = (hueBase + w * (360 / wedgeCount)) % 360;
        ctx2d.beginPath();
        ctx2d.moveTo(cx, cy);
        ctx2d.lineTo(cx + Math.cos(a0) * maxR, cy + Math.sin(a0) * maxR);
        ctx2d.lineTo(cx + Math.cos(a1) * maxR, cy + Math.sin(a1) * maxR);
        ctx2d.closePath();
        ctx2d.fillStyle =
          w % 2 === 0
            ? `hsla(${hue.toFixed(0)}, 95%, 52%, ${(0.18 + smoothBass * 0.28).toFixed(2)})`
            : `hsla(${((hue + 180) % 360).toFixed(0)}, 90%, 24%, 0.18)`;
        ctx2d.fill();
      }

      // Diagonal MLG laser beams pulsing on bass
      ctx2d.save();
      ctx2d.globalCompositeOperation = "lighter";
      const beamCount = 6;
      for (let b = 0; b < beamCount; b += 1) {
        const bAngle =
          elapsed * (b % 2 === 0 ? 1.6 : -1.3) + (b * Math.PI) / beamCount;
        const beamHue = (hueBase + b * 60) % 360;
        ctx2d.strokeStyle = `hsla(${beamHue.toFixed(0)}, 100%, 60%, ${(0.25 + kickPulse * 0.45).toFixed(2)})`;
        ctx2d.lineWidth = 3 + smoothBass * 10;
        ctx2d.beginPath();
        ctx2d.moveTo(
          cx - Math.cos(bAngle) * maxR,
          cy - Math.sin(bAngle) * maxR
        );
        ctx2d.lineTo(
          cx + Math.cos(bAngle) * maxR,
          cy + Math.sin(bAngle) * maxR
        );
        ctx2d.stroke();
      }

      // Anamorphic horizontal JJ Abrams lens flare streaks across center on beats
      if (kickPulse > 0.08 || smoothBass > 0.45) {
        const flareAlpha = Math.min(0.85, kickPulse * 0.75 + smoothBass * 0.25);
        const flareY = cy + Math.sin(elapsed * 7) * (vh * 0.14);
        const grad = ctx2d.createLinearGradient(0, flareY, vw, flareY);
        grad.addColorStop(0, "rgba(0,255,255,0)");
        grad.addColorStop(0.25, `rgba(0,220,255,${(flareAlpha * 0.55).toFixed(2)})`);
        grad.addColorStop(0.5, `rgba(255,255,255,${flareAlpha.toFixed(2)})`);
        grad.addColorStop(0.75, `rgba(255,0,220,${(flareAlpha * 0.55).toFixed(2)})`);
        grad.addColorStop(1, "rgba(255,0,220,0)");
        ctx2d.fillStyle = grad;
        ctx2d.fillRect(0, flareY - (6 + kickPulse * 18), vw, 12 + kickPulse * 36);
      }

      // Particles: expanding rings, neon shards, and crisp CoD hitmarker X's
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i]!;
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        const alpha = 1 - t;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;

        if (p.kind === "ring") {
          const radius = p.size + t * Math.max(vw, vh) * 0.55;
          ctx2d.strokeStyle = `hsla(${p.hue.toFixed(0)}, 100%, 62%, ${(alpha * 0.85).toFixed(2)})`;
          ctx2d.lineWidth = 4 + (1 - t) * 14;
          ctx2d.beginPath();
          ctx2d.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx2d.stroke();
        } else if (p.kind === "hitmarker") {
          ctx2d.save();
          ctx2d.translate(p.x, p.y);
          ctx2d.rotate(p.rot * 0.25);
          ctx2d.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
          ctx2d.lineWidth = 3.2;
          const s = p.size * 0.5;
          const gap = s * 0.34;
          ctx2d.beginPath();
          ctx2d.moveTo(-s, -s);
          ctx2d.lineTo(-gap, -gap);
          ctx2d.moveTo(s, -s);
          ctx2d.lineTo(gap, -gap);
          ctx2d.moveTo(-s, s);
          ctx2d.lineTo(-gap, gap);
          ctx2d.moveTo(s, s);
          ctx2d.lineTo(gap, gap);
          ctx2d.stroke();
          ctx2d.restore();
        } else {
          ctx2d.save();
          ctx2d.translate(p.x, p.y);
          ctx2d.rotate(p.rot);
          ctx2d.fillStyle = `hsla(${p.hue.toFixed(0)}, 100%, 60%, ${alpha.toFixed(2)})`;
          ctx2d.fillRect(-p.size * 0.5, -p.size * 0.25, p.size, p.size * 0.5);
          ctx2d.restore();
        }
      }
      ctx2d.restore();

      // 3. Strobe & Sniper Scope Flash Overlays
      if (strobeFlashRef.current) {
        strobeFlashRef.current.style.opacity = strobeAlpha.toFixed(3);
        strobeFlashRef.current.style.backgroundColor =
          beatCount % 3 === 0
            ? "#ffffff"
            : beatCount % 3 === 1
              ? "#00ffff"
              : "#ff00ff";
      }
      if (scopeFlashRef.current) {
        scopeFlashRef.current.style.opacity = (scopeFlash * 0.65).toFixed(3);
      }

      // 4. Centerpiece GUBBY pulsing to the real-time song beat + RGB split on kicks
      if (gubbyWrapRef.current) {
        const gScale = 1 + smoothBass * 0.23 + kickPulse * 0.16;
        const gTilt = Math.sin(elapsed * 7.5) * (1.8 + smoothBass * 3.8);
        const gY = -kickPulse * 14;
        gubbyWrapRef.current.style.transform = `translate3d(0, ${gY.toFixed(1)}px, 0) scale(${gScale.toFixed(4)}) rotate(${gTilt.toFixed(2)}deg)`;
      }
      if (gubbyAuraRef.current) {
        const glowHue = hueBase.toFixed(0);
        const auraScale = 1 + smoothBass * 0.35 + kickPulse * 0.25;
        gubbyAuraRef.current.style.transform = `scale(${auraScale.toFixed(3)})`;
        gubbyAuraRef.current.style.boxShadow = `0 0 ${Math.round(45 + kickPulse * 70)}px ${Math.round(14 + smoothBass * 28)}px hsla(${glowHue}, 100%, 58%, ${(0.55 + kickPulse * 0.4).toFixed(2)})`;
      }
      const splitPx = kickPulse > 0.1 ? kickPulse * 24 : smoothBass * 5;
      if (gubbyRgbCyanRef.current && gubbyRgbMagentaRef.current) {
        const rgbOp = Math.min(0.85, kickPulse * 0.85 + smoothBass * 0.25);
        gubbyRgbCyanRef.current.style.opacity = rgbOp.toFixed(3);
        gubbyRgbCyanRef.current.style.transform = `translate3d(${(-splitPx).toFixed(1)}px, ${(splitPx * 0.35).toFixed(1)}px, 0)`;
        gubbyRgbMagentaRef.current.style.opacity = rgbOp.toFixed(3);
        gubbyRgbMagentaRef.current.style.transform = `translate3d(${splitPx.toFixed(1)}px, ${(-splitPx * 0.35).toFixed(1)}px, 0)`;
      }

      // 5. Left/Right Anchor Dancers pulsing to the beat
      for (let i = 0; i < leftAnchorRefs.current.length; i += 1) {
        const el = leftAnchorRefs.current[i];
        if (!el) continue;
        const s = 1 + smoothBass * 0.22 + kickPulse * 0.14;
        const bob = Math.sin(elapsed * 9 + i * 1.4) * (8 + smoothBass * 12);
        const rot = Math.sin(elapsed * 5 + i) * 6;
        el.style.transform = `translate3d(0, ${bob.toFixed(1)}px, 0) scale(${s.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
      }
      for (let i = 0; i < rightAnchorRefs.current.length; i += 1) {
        const el = rightAnchorRefs.current[i];
        if (!el) continue;
        const s = 1 + smoothBass * 0.22 + kickPulse * 0.14;
        const bob = Math.cos(elapsed * 9 + i * 1.4) * (8 + smoothBass * 12);
        const rot = Math.cos(elapsed * 5 + i) * 6;
        el.style.transform = `translate3d(0, ${bob.toFixed(1)}px, 0) scaleX(-1) scale(${s.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
      }

      // 6. Flying MLG Meme Sprites
      for (let i = 0; i < flyers.length; i += 1) {
        const f = flyers[i]!;
        const el = flyerRefs.current[i];
        if (!el) continue;

        if (f.mode === "spinBurst") {
          f.scale = Math.max(0.01, f.scale - dt * 1.6);
          f.rot += f.vRot * dt;
          f.opacity = f.scale > 0.1 ? Math.min(1, f.scale * 1.4) : 0;
        } else {
          f.x += f.vx * dt * (1 + smoothBass * 0.65);
          f.y += f.vy * dt * (1 + smoothBass * 0.65);
          f.rot += f.vRot * dt;
          f.scale = 1 + kickPulse * 0.22;

          if (f.mode === "streak") {
            const pad = f.size + 40;
            if (f.vx > 0 && f.x > vw + pad) {
              f.x = -pad;
              f.y = rand(vh * 0.08, vh * 0.92);
            } else if (f.vx < 0 && f.x < -pad) {
              f.x = vw + pad;
              f.y = rand(vh * 0.08, vh * 0.92);
            }
            if (f.y < 30 || f.y > vh - 30) f.vy = -f.vy;
          } else {
            const half = f.size * 0.45;
            if (f.x < half) {
              f.x = half;
              f.vx = Math.abs(f.vx);
            } else if (f.x > vw - half) {
              f.x = vw - half;
              f.vx = -Math.abs(f.vx);
            }
            if (f.y < half) {
              f.y = half;
              f.vy = Math.abs(f.vy);
            } else if (f.y > vh - half) {
              f.y = vh - half;
              f.vy = -Math.abs(f.vy);
            }
          }

          f.opacity =
            f.flashRate > 0 && Math.sin(elapsed * f.flashRate * Math.PI) < -0.55
              ? 0.25
              : 1;
        }

        const dirScale = f.flipX ? -f.scale : f.scale;
        el.style.opacity = f.opacity.toFixed(2);
        el.style.transform = `translate3d(${(f.x - f.size * 0.5).toFixed(1)}px, ${(f.y - f.size * 0.5).toFixed(1)}px, 0) rotate(${f.rot.toFixed(1)}deg) scale(${dirScale.toFixed(3)}, ${f.scale.toFixed(3)})`;
      }

      // 7. Kinetic Impact-Font MLG Words & Letters streaking and flashing across screen
      for (let i = 0; i < texts.length; i += 1) {
        const tState = texts[i]!;
        const el = textRefs.current[i];
        if (!el) continue;

        tState.x += tState.vx * dt * (1 + smoothBass * 0.85);
        tState.y += tState.vy * dt * (1 + smoothBass * 0.85);
        tState.rot += tState.vRot * dt;
        tState.slamTimer += dt;

        const padX = 280;
        if (tState.vx > 0 && tState.x > vw + padX) {
          tState.x = -padX;
          tState.y = rand(vh * 0.08, vh * 0.92);
          tState.colorIndex = (tState.colorIndex + 1) % NEON_COLORS.length;
        } else if (tState.vx < 0 && tState.x < -padX) {
          tState.x = vw + padX;
          tState.y = rand(vh * 0.08, vh * 0.92);
          tState.colorIndex = (tState.colorIndex + 1) % NEON_COLORS.length;
        }
        if (tState.y < 36 || tState.y > vh - 36) {
          tState.vy = -tState.vy;
        }

        const flashCycle = Math.sin(elapsed * tState.flashHz * Math.PI);
        const visible = flashCycle > -0.58;
        const sc = tState.baseScale * (1 + kickPulse * 0.32);

        el.style.opacity = visible ? "1" : "0";
        el.style.color =
          NEON_COLORS[
            (tState.colorIndex + Math.floor(elapsed * 8)) % NEON_COLORS.length
          ]!;
        el.style.transform = `translate3d(${tState.x.toFixed(1)}px, ${tState.y.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${tState.rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
      }

      // 8. Top & Bottom Impact Banner Callouts slamming on beat
      const bannerColor =
        NEON_COLORS[Math.floor(elapsed * 10) % NEON_COLORS.length]!;
      const bannerScale = 1 + kickPulse * 0.24;
      if (topBannerRef.current) {
        topBannerRef.current.style.color = bannerColor;
        topBannerRef.current.style.transform = `scale(${bannerScale.toFixed(3)}) rotate(${(Math.sin(elapsed * 8) * 2.5).toFixed(2)}deg)`;
      }
      if (bottomBannerRef.current) {
        bottomBannerRef.current.style.color =
          NEON_COLORS[(Math.floor(elapsed * 10) + 3) % NEON_COLORS.length]!;
        bottomBannerRef.current.style.transform = `scale(${bannerScale.toFixed(3)}) rotate(${(Math.cos(elapsed * 8) * 2.5).toFixed(2)}deg)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [getAudio]);

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    getAudio()?.ensurePlaying();
    const x = event.clientX;
    const y = event.clientY;
    pendingCanvasBurstsRef.current.push({ x, y });

    const id = burstIdRef.current++;
    const label = pick(["+420", "+360", "HIT!", "REKT", "HEADSHOT", "+100"]);
    const color = pick(NEON_COLORS);
    setClickBursts((prev) => [...prev.slice(-10), { id, x, y, label, color }]);
    window.setTimeout(() => {
      setClickBursts((prev) => prev.filter((item) => item.id !== id));
    }, 650);
  };

  return (
    <div
      onPointerDown={handleStagePointerDown}
      role="region"
      aria-label="Secret MLG Gubby Stage"
      className="fixed inset-0 z-50 cursor-crosshair overflow-hidden bg-black select-none"
    >
      {/* Shakeable full-screen stage */}
      <div
        ref={stageRef}
        className="relative h-full w-full will-change-transform"
      >
        {/* Layer 0: 120fps Canvas2D rainbow pinwheel, lasers, lens flares & hitmarkers */}
        <canvas
          ref={bgCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Subtle hitmarker spam animated overlay */}
        <img
          src="/secret/mlg/hitmarker.webp"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-screen"
        />

        {/* Layer 1A: Wingman MLG dancers framing left & right edges */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2 z-10 flex flex-col items-start justify-between py-12 sm:left-8"
        >
          <img
            ref={(el) => {
              leftAnchorRefs.current[0] = el;
            }}
            src="/secret/mlg/illuminati.webp"
            alt=""
            className="h-20 w-20 object-contain sm:h-28 sm:w-28"
          />
          <img
            ref={(el) => {
              leftAnchorRefs.current[1] = el;
            }}
            src="/secret/mlg/snoop-2.webp"
            alt=""
            className="h-36 w-36 object-contain sm:h-52 sm:w-52"
          />
          <img
            ref={(el) => {
              leftAnchorRefs.current[2] = el;
            }}
            src="/secret/mlg/frog-rainbow.webp"
            alt=""
            className="h-24 w-24 object-contain sm:h-36 sm:w-36"
          />
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-2 z-10 flex flex-col items-end justify-between py-12 sm:right-8"
        >
          <img
            ref={(el) => {
              rightAnchorRefs.current[0] = el;
            }}
            src="/secret/mlg/doge.webp"
            alt=""
            className="h-24 w-24 object-contain sm:h-32 sm:w-32"
          />
          <img
            ref={(el) => {
              rightAnchorRefs.current[1] = el;
            }}
            src="/secret/mlg/snoop-1.webp"
            alt=""
            className="h-36 w-36 object-contain sm:h-52 sm:w-52"
          />
          <img
            ref={(el) => {
              rightAnchorRefs.current[2] = el;
            }}
            src="/secret/mlg/frog-dance.webp"
            alt=""
            className="h-24 w-24 object-contain sm:h-36 sm:w-36"
          />
        </div>

        {/* Layer 1B: Flying / bouncing / 360-spinning MLG meme sprites */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
        >
          {MLG_FLYERS.map((src, idx) => (
            <img
              key={`${src}-${idx}`}
              ref={(el) => {
                flyerRefs.current[idx] = el;
              }}
              src={src}
              alt=""
              className="absolute left-0 top-0 h-24 w-24 object-contain sm:h-32 sm:w-32"
            />
          ))}
        </div>

        {/* Layer 2: CENTERPIECE — Full rectangular Gubby photo pulsing to the beat */}
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div
            ref={gubbyWrapRef}
            className="relative flex items-center justify-center will-change-transform"
          >
            {/* Beat-reactive rainbow aura behind Gubby */}
            <div
              ref={gubbyAuraRef}
              aria-hidden="true"
              className="absolute inset-0 rounded-sm"
            />
            {/* Cyan RGB split layer (flares out on bass kicks) */}
            <img
              ref={gubbyRgbCyanRef}
              src={GUBBY_SRC}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0 mix-blend-screen [filter:hue-rotate(150deg)_saturate(3)]"
            />
            {/* Magenta RGB split layer (flares out on bass kicks) */}
            <img
              ref={gubbyRgbMagentaRef}
              src={GUBBY_SRC}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0 mix-blend-screen [filter:hue-rotate(-60deg)_saturate(3)]"
            />
            {/* Clean unmodified rectangular Gubby centerpiece */}
            <img
              src={GUBBY_SRC}
              alt="Gubby"
              draggable={false}
              className="relative z-10 w-[min(64vw,380px)] border-4 border-white shadow-[0_0_40px_rgba(255,255,255,0.65)] sm:w-[min(36vw,430px)]"
            />
          </div>
        </div>

        {/* Layer 3: Impact-font MLG words & letters flying behind (z-15) & in front of (z-30) Gubby */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {Array.from({ length: 16 }, (_, idx) => {
            const isBigLetter = idx % 3 === 2;
            const isForeground = idx % 4 === 0;
            const text = isBigLetter
              ? MLG_LETTERS[idx % MLG_LETTERS.length]!
              : MLG_PHRASES[idx % MLG_PHRASES.length]!;
            return (
              <div
                key={`mlg-text-${idx}`}
                ref={(el) => {
                  textRefs.current[idx] = el;
                }}
                style={{
                  fontFamily: IMPACT_FONT,
                  WebkitTextStroke: isBigLetter ? "4px #000" : "2.5px #000",
                  textShadow:
                    "4px 4px 0 #000, -3px -3px 0 #000, 0 0 18px rgba(255,255,255,0.7)",
                }}
                className={`absolute left-0 top-0 whitespace-nowrap font-black uppercase tracking-wider ${
                  isForeground ? "z-30" : "z-[15]"
                } ${
                  isBigLetter
                    ? "text-6xl sm:text-8xl"
                    : "text-3xl sm:text-5xl"
                }`}
              >
                {text}
              </div>
            );
          })}

          {/* Top & Bottom Sony Vegas beat-slam callout banners */}
          <div className="absolute inset-x-0 top-5 z-30 flex justify-center px-4 sm:top-7">
            <div
              ref={topBannerRef}
              style={{
                fontFamily: IMPACT_FONT,
                WebkitTextStroke: "3px #000",
                textShadow: "5px 5px 0 #000, 0 0 28px rgba(255,255,255,0.8)",
              }}
              className="text-center text-4xl font-black uppercase tracking-widest sm:text-6xl"
            >
              {bannerPair[0]}
            </div>
          </div>

          <div className="absolute inset-x-0 bottom-5 z-30 flex justify-center px-4 sm:bottom-7">
            <div
              ref={bottomBannerRef}
              style={{
                fontFamily: IMPACT_FONT,
                WebkitTextStroke: "3px #000",
                textShadow: "5px 5px 0 #000, 0 0 28px rgba(255,255,255,0.8)",
              }}
              className="text-center text-4xl font-black uppercase tracking-widest sm:text-6xl"
            >
              {bannerPair[1]}
            </div>
          </div>
        </div>

        {/* Layer 4A: Crisp SVG sniper reticle flash on heavy drops */}
        <div
          ref={scopeFlashRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center opacity-0"
        >
          <svg
            viewBox="0 0 400 400"
            className="h-[88vmin] w-[88vmin] opacity-80"
          >
            <circle
              cx="200"
              cy="200"
              r="182"
              fill="none"
              stroke="#000"
              strokeWidth="14"
            />
            <circle
              cx="200"
              cy="200"
              r="182"
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.5"
              strokeOpacity="0.6"
            />
            <line
              x1="18"
              y1="200"
              x2="382"
              y2="200"
              stroke="#000"
              strokeWidth="2.5"
            />
            <line
              x1="200"
              y1="18"
              x2="200"
              y2="382"
              stroke="#000"
              strokeWidth="2.5"
            />
            <circle cx="200" cy="200" r="4" fill="#ff2d20" />
          </svg>
        </div>

        {/* Layer 4B: Beat strobe flash */}
        <div
          ref={strobeFlashRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-40 opacity-0 mix-blend-screen"
        />

        {/* CRT / Vignette subtle framing */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-40 bg-[radial-gradient(circle_at_center,transparent_45%,rgba(0,0,0,0.72)_100%)]"
        />
      </div>

      {/* Silent visual-only CoD hitmarker + score bursts where user clicks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-50 overflow-hidden"
      >
        {clickBursts.map((burst) => (
          <div
            key={burst.id}
            style={{ left: burst.x, top: burst.y }}
            className="absolute -translate-x-1/2 -translate-y-1/2"
          >
            <svg viewBox="0 0 64 64" className="h-16 w-16 drop-shadow-[0_0_8px_#fff]">
              <path
                d="M12 12 L24 24 M52 12 L40 24 M12 52 L24 40 M52 52 L40 40"
                stroke="#ffffff"
                strokeWidth="4.5"
                strokeLinecap="square"
              />
            </svg>
            <div
              style={{
                fontFamily: IMPACT_FONT,
                color: burst.color,
                WebkitTextStroke: "2px #000",
                textShadow: "3px 3px 0 #000",
              }}
              className="-mt-3 text-center text-2xl font-black uppercase"
            >
              {burst.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
