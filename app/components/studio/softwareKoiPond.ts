import { loopProbe } from "./core/perfProbe";
import { nullDraw } from "./core/testHooks";
import { frameDt, layerNull } from "./core/testHooksCore";

export type SoftwareKoiPondHandle = {
  resize: (cssWidth: number, cssHeight: number, dpr: number) => void;
  setActive: (active: boolean) => void;
  setPointer: (x: number, y: number) => void;
  dispose: () => void;
};

type KoiOrbit = {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  speed: number;
  phase: number;
  lengthFrac: number;
  spriteKey: "kohaku" | "tangerine" | "asagi";
  alpha: number;
};

const KOI_ORBITS: readonly KoiOrbit[] = [
  { cx: 0.36, cy: 0.56, rx: 0.12, ry: 0.09, speed: 0.24, phase: 0.3, lengthFrac: 0.21, spriteKey: "kohaku", alpha: 0.94 },
  { cx: 0.26, cy: 0.44, rx: 0.09, ry: 0.11, speed: -0.20, phase: 1.8, lengthFrac: 0.16, spriteKey: "tangerine", alpha: 0.88 },
  { cx: 0.57, cy: 0.52, rx: 0.10, ry: 0.08, speed: 0.18, phase: 3.1, lengthFrac: 0.15, spriteKey: "asagi", alpha: 0.84 },
  { cx: 0.75, cy: 0.52, rx: 0.09, ry: 0.10, speed: -0.22, phase: 4.4, lengthFrac: 0.18, spriteKey: "tangerine", alpha: 0.9 },
  { cx: 0.44, cy: 0.34, rx: 0.13, ry: 0.07, speed: 0.16, phase: 5.2, lengthFrac: 0.13, spriteKey: "asagi", alpha: 0.72 },
  { cx: 0.20, cy: 0.64, rx: 0.08, ry: 0.08, speed: 0.26, phase: 2.5, lengthFrac: 0.14, spriteKey: "kohaku", alpha: 0.82 },
];

const MAX_BACKING_W = 640;
const FRAME_INTERVAL_MS = 40; // 25Hz calm koi glide

let cachedAsciiPatternCanvas: HTMLCanvasElement | null = null;

function getAsciiStippleTile(): HTMLCanvasElement {
  if (cachedAsciiPatternCanvas) return cachedAsciiPatternCanvas;
  const tile = document.createElement("canvas");
  tile.width = 48;
  tile.height = 48;
  const tctx = tile.getContext("2d");
  if (tctx) {
    tctx.fillStyle = "rgba(182, 224, 216, 0.085)";
    tctx.font = "9px ui-monospace, Menlo, Consolas, monospace";
    tctx.textBaseline = "middle";
    const glyphs = [".", ":", "+", "~"];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const idx = (r * 7 + c * 13) & 3;
        tctx.fillText(glyphs[idx], 6 + c * 12, 6 + r * 12);
      }
    }
  }
  cachedAsciiPatternCanvas = tile;
  return tile;
}

export function createSoftwareKoiPond(
  canvas: HTMLCanvasElement,
  options: {
    origin: string;
    cssWidth: number;
    cssHeight: number;
    active: boolean;
  }
): SoftwareKoiPondHandle {
  const ctx = canvas.getContext("2d", { alpha: false });
  const basinCache = document.createElement("canvas");
  const basinCtx = basinCache.getContext("2d", { alpha: false });

  let disposed = false;
  let active = options.active;
  let w = 640;
  let h = 360;
  let rafId = 0;
  let lastDrawMs = 0;
  let lastTickMs = 0;
  let simTime = 1.4;

  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrEnergy = 0;

  const images: Record<string, HTMLImageElement | null> = {
    basin: null,
    kohaku: null,
    tangerine: null,
    asagi: null,
    lotus: null,
    lilyPair: null,
    willow: null,
  };

  let basinDirty = true;

  const loadImg = (key: string, relUrl: string) => {
    const img = new window.Image();
    img.decoding = "async";
    img.onload = () => {
      if (disposed) return;
      images[key] = img;
      if (key === "basin") {
        basinDirty = true;
      }
      renderFrame(simTime);
    };
    img.src = `${options.origin}${relUrl}`;
  };

  loadImg("basin", "/koi-pond/pond-basin.webp");
  loadImg("kohaku", "/koi-pond/koi-kohaku.webp");
  loadImg("tangerine", "/koi-pond/koi-tangerine.webp");
  loadImg("asagi", "/koi-pond/koi-asagi.webp");
  loadImg("lotus", "/koi-pond/lily-lotus-cluster.webp");
  loadImg("lilyPair", "/koi-pond/lily-pair.webp");
  loadImg("willow", "/koi-pond/willow-curtain.webp");

  const rebuildBasinCache = () => {
    if (!basinCtx) return;
    basinCache.width = w;
    basinCache.height = h;

    // Fallback calm emerald-jade pond water before pond-basin.webp arrives
    const bgGrad = basinCtx.createRadialGradient(
      w * 0.48,
      h * 0.45,
      w * 0.04,
      w * 0.5,
      h * 0.5,
      w * 0.72
    );
    bgGrad.addColorStop(0, "#143d41");
    bgGrad.addColorStop(0.55, "#0a272a");
    bgGrad.addColorStop(1, "#041315");
    basinCtx.fillStyle = bgGrad;
    basinCtx.fillRect(0, 0, w, h);

    const basinImg = images.basin;
    if (basinImg && basinImg.naturalWidth > 0) {
      const imgAspect = basinImg.naturalWidth / basinImg.naturalHeight;
      const canAspect = w / Math.max(h, 1);
      let dw = w;
      let dh = h;
      let dx = 0;
      let dy = 0;
      if (canAspect > imgAspect) {
        dh = w / imgAspect;
        dy = (h - dh) * 0.5;
      } else {
        dw = h * imgAspect;
        dx = (w - dw) * 0.5;
      }
      basinCtx.drawImage(basinImg, dx, dy, dw, dh);
      // Deep calm veil to anchor brightness and contrast for swimming koi & vitrine
      basinCtx.fillStyle = "rgba(4, 19, 21, 0.24)";
      basinCtx.fillRect(0, 0, w, h);
    }

    // Single createPattern repeat fill of pre-baked 48x48 ASCII stipple tile (<0.5ms vs 1,620 fillText calls)
    const pattern = basinCtx.createPattern(getAsciiStippleTile(), "repeat");
    if (pattern) {
      basinCtx.fillStyle = pattern;
      basinCtx.fillRect(0, 0, w, h);
    }

    basinDirty = false;
  };

  const nullFill = layerNull("koi");
  const renderFrame = (t: number) => {
    if (disposed || !ctx) return;
    if (nullFill) {
      // `?only=koi&null=1` (P0-05): flat fill at the same cadence.
      nullDraw(ctx);
      return;
    }
    if (basinDirty || basinCache.width !== w || basinCache.height !== h) {
      rebuildBasinCache();
    }

    ctx.drawImage(basinCache, 0, 0);

    // Sunlit dappled water highlight near center
    const causticGlow = ctx.createRadialGradient(
      w * (0.48 + Math.sin(t * 0.25) * 0.03),
      h * (0.46 + Math.cos(t * 0.21) * 0.02),
      0,
      w * 0.5,
      h * 0.48,
      w * 0.36
    );
    causticGlow.addColorStop(0, "rgba(134, 206, 202, 0.14)");
    causticGlow.addColorStop(0.55, "rgba(86, 166, 164, 0.06)");
    causticGlow.addColorStop(1, "rgba(4, 19, 21, 0)");
    ctx.fillStyle = causticGlow;
    ctx.fillRect(0, 0, w, h);

    // Draw 6 swimming koi
    for (let i = 0; i < KOI_ORBITS.length; i++) {
      const k = KOI_ORBITS[i];
      const sprite = images[k.spriteKey];
      const th = t * k.speed + k.phase;
      const x = (k.cx + Math.cos(th) * k.rx) * w;
      const y = (k.cy + Math.sin(th * 1.1) * k.ry) * h;
      const vx = -Math.sin(th) * k.rx * k.speed * w;
      const vy = Math.cos(th * 1.1) * 1.1 * k.ry * k.speed * h;
      const heading = Math.atan2(vy, vx);

      const koiLen = Math.min(w, h) * k.lengthFrac;
      const koiWid = koiLen * (512 / 680);

      // Soft submerged cast shadow
      ctx.save();
      ctx.translate(x + 8, y + 10);
      ctx.rotate(heading + Math.PI * 0.5);
      ctx.fillStyle = "rgba(2, 10, 12, 0.34)";
      ctx.beginPath();
      ctx.ellipse(0, 0, koiWid * 0.26, koiLen * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (sprite && sprite.naturalWidth > 0) {
        const wiggle = 1 + Math.sin(t * 4.2 + k.phase) * 0.045;
        ctx.save();
        ctx.globalAlpha = k.alpha;
        ctx.translate(x, y);
        ctx.rotate(heading + Math.PI * 0.5);
        ctx.scale(wiggle, 1);
        ctx.drawImage(sprite, -koiWid * 0.5, -koiLen * 0.5, koiWid, koiLen);
        ctx.restore();
      }
    }

    // Floating lily pads & lotus blossoms (mirroring main shader anchors)
    const drawPad = (
      img: HTMLImageElement | null,
      cxFrac: number,
      cyFrac: number,
      radFrac: number,
      baseRot: number,
      bobAmp: number
    ) => {
      if (!img || img.naturalWidth === 0) return;
      const bx = Math.sin(t * 0.32 + baseRot) * bobAmp * w;
      const by = Math.cos(t * 0.26 + baseRot) * bobAmp * h;
      const r = Math.min(w, h) * radFrac;
      ctx.save();
      ctx.translate(cxFrac * w + bx, cyFrac * h + by);
      ctx.rotate(baseRot + Math.sin(t * 0.22 + baseRot) * 0.02);
      ctx.drawImage(img, -r, -r, r * 2, r * 2);
      ctx.restore();
    };

    drawPad(images.lilyPair, 0.30, 0.76, 0.145, -0.14, 0.0022);
    drawPad(images.lilyPair, 0.72, 0.74, 0.145, 1.62, 0.002);
    drawPad(images.lotus, 0.71, 0.27, 0.29, -0.16, 0.002);

    // Soft swaying weeping willow fronds across upper left rim
    if (images.willow && images.willow.naturalWidth > 0) {
      const sway = Math.sin(t * 0.7) * 5;
      ctx.save();
      ctx.globalAlpha = 0.76;
      const ww = w * 0.44;
      const wh = Math.min(h * 0.54, ww * (images.willow.naturalHeight / images.willow.naturalWidth));
      ctx.drawImage(images.willow, w * 0.08 + sway, -6, ww, wh);
      ctx.restore();
    }

    // Subtle expanding water ripple rings near pointer
    if (ptrEnergy > 0.02) {
      const rx = ptrX * w;
      const ry = (1 - ptrY) * h;
      ctx.save();
      for (let r = 0; r < 2; r++) {
        const phase = (t * 0.75 + r * 0.5) % 1;
        const radius = 8 + phase * 44;
        const alpha = (1 - phase) * ptrEnergy * 0.32;
        ctx.strokeStyle = `rgba(195, 232, 226, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  const tickProbe = loopProbe({ id: "koi:frame", layer: "koi" });
  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTickMs = 0;
    lastDrawMs = 0;
    tickProbe.setActive(false);
  };

  const tick = (now: number) => {
    const t0 = tickProbe.begin();
    rafId = 0;
    if (disposed || !active || document.hidden) {
      lastTickMs = 0;
      lastDrawMs = 0;
      tickProbe.setActive(false);
      tickProbe.end(t0, false);
      return;
    }
    if (lastDrawMs > 0 && now - lastDrawMs < FRAME_INTERVAL_MS) {
      rafId = window.requestAnimationFrame(tick);
      tickProbe.end(t0, false);
      return;
    }
    const dt = frameDt(lastTickMs > 0 ? Math.min(0.06, (now - lastTickMs) * 0.001) : 0.04);
    lastTickMs = now;
    lastDrawMs = now;
    simTime += dt;
    ptrEnergy *= Math.exp(-dt * 1.4);
    if (ptrEnergy < 0.01) ptrEnergy = 0;

    renderFrame(simTime);
    rafId = window.requestAnimationFrame(tick);
    tickProbe.end(t0, true);
  };

  const startLoop = () => {
    if (disposed || !active || document.hidden || rafId) return;
    lastTickMs = 0;
    lastDrawMs = 0;
    rafId = window.requestAnimationFrame(tick);
    tickProbe.setActive(true);
  };

  const resize = (cssWidth: number, cssHeight: number) => {
    if (disposed) return;
    const cw = Math.max(1, cssWidth);
    const ch = Math.max(1, cssHeight);
    const nextW = Math.min(MAX_BACKING_W, Math.max(240, Math.round(cw * 0.45)));
    const nextH = Math.max(160, Math.round((nextW / cw) * ch));
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
      w = nextW;
      h = nextH;
      basinDirty = true;
      renderFrame(simTime);
    }
  };

  resize(options.cssWidth, options.cssHeight);
  renderFrame(simTime);
  if (active && !document.hidden) {
    startLoop();
  }

  return {
    resize(cssWidth: number, cssHeight: number) {
      resize(cssWidth, cssHeight);
    },
    setActive(nextActive: boolean) {
      active = nextActive;
      if (active && !document.hidden) {
        renderFrame(simTime);
        startLoop();
      } else {
        stopLoop();
      }
    },
    setPointer(x: number, y: number) {
      ptrX = x;
      ptrY = y;
      ptrEnergy = 1;
    },
    dispose() {
      disposed = true;
      stopLoop();
      basinCache.width = 0;
      basinCache.height = 0;
    },
  };
}
