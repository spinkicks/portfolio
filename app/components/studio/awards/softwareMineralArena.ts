import type {
  ArenaSurfaceSource,
  AwardsArenaEngine,
  CreateAwardsArenaOptions,
  CursorMode,
  MineralPalette,
  RGB,
} from "./arenaTypes";
import { loopProbe } from "../core/perfProbe";
import { nullDraw } from "../core/testHooks";
import { isFrozen, layerNull } from "../core/testHooksCore";

const SPRITE_SIZE = 256;

type StoneBody = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  flip: number;
  targetFlip: number;
  hover: number;
  radius: number;
  frontCanvas: HTMLCanvasElement;
  rearCanvas: HTMLCanvasElement;
};

function rgbStr(rgb: RGB, alpha = 1): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function buildBaseMineralDisc(
  canvas: HTMLCanvasElement,
  palette: MineralPalette,
  isRear: boolean
): CanvasRenderingContext2D | null {
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const r = SPRITE_SIZE * 0.48;
  const cx = SPRITE_SIZE * 0.5;
  const cy = SPRITE_SIZE * 0.5;

  ctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  // Natural marbled mineral stone body gradient (zero gold)
  const stoneGrad = ctx.createRadialGradient(
    cx - r * 0.28,
    cy - r * 0.28,
    r * 0.08,
    cx,
    cy,
    r
  );
  stoneGrad.addColorStop(0, rgbStr(palette.stoneHighlight));
  stoneGrad.addColorStop(0.55, rgbStr(palette.stoneBase));
  stoneGrad.addColorStop(1, rgbStr(palette.stoneDeep));
  ctx.fillStyle = stoneGrad;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

  // Subtle organic mineral veins
  ctx.strokeStyle = rgbStr(palette.stoneVein, 0.38);
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  for (let v = 0; v < 4; v++) {
    const s = palette.seed + v * 1.9;
    const y0 = cy + Math.sin(s) * r * 0.75;
    const y1 = cy + Math.cos(s * 1.4) * r * 0.75;
    ctx.beginPath();
    ctx.moveTo(cx - r, y0);
    ctx.bezierCurveTo(
      cx - r * 0.3,
      y0 + Math.sin(s * 2) * 24,
      cx + r * 0.3,
      y1 - Math.cos(s * 2) * 24,
      cx + r,
      y1
    );
    ctx.stroke();
  }

  // Polished chamfer rim highlight & inner groove
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2, Math.PI * 0.9, Math.PI * 1.85);
  ctx.stroke();

  if (!isRear) {
    // Inner alabaster/limestone inlay resting bed
    const innerR = r * 0.84;
    const bedGrad = ctx.createRadialGradient(
      cx - innerR * 0.2,
      cy - innerR * 0.2,
      innerR * 0.1,
      cx,
      cy,
      innerR
    );
    bedGrad.addColorStop(0, palette.inlayCenter);
    bedGrad.addColorStop(0.7, palette.inlayMid);
    bedGrad.addColorStop(1, palette.inlayEdge);
    ctx.fillStyle = bedGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return ctx;
}

export function createSoftwareMineralArena(
  options: CreateAwardsArenaOptions
): AwardsArenaEngine {
  const { canvas, palettes, onInteractiveState, onGrabState, isCancelled } =
    options;
  const htmlCanvas = canvas as HTMLCanvasElement;
  const ctx = htmlCanvas.getContext("2d", { alpha: true });

  let disposed = false;
  let visible = options.visible;
  let reducedMotion = options.reducedMotion;
  let width = Math.max(1, Math.round(options.width));
  let height = Math.max(1, Math.round(options.height));

  let rafId = 0;
  let prevMs = 0;
  let activeIdx: number | null = null;
  let hoverIdx: number | null = null;
  let grabbedIdx: number | null = null;
  let cursorMode: CursorMode = "default";

  let grabOffX = 0;
  let grabOffY = 0;
  let downX = 0;
  let downY = 0;
  let ptrX = 0;
  let ptrY = 0;
  let ptrVx = 0;
  let ptrVy = 0;
  let lastPtrTime = 0;

  const stones: StoneBody[] = palettes.map((palette) => {
    const frontCanvas = document.createElement("canvas");
    buildBaseMineralDisc(frontCanvas, palette, false);
    const rearCanvas = document.createElement("canvas");
    buildBaseMineralDisc(rearCanvas, palette, true);
    return {
      x: width * 0.5,
      y: height * 0.5,
      vx: 0,
      vy: 0,
      rot: 0,
      vRot: 0,
      flip: 0,
      targetFlip: 0,
      hover: 0,
      radius: 64,
      frontCanvas,
      rearCanvas,
    };
  });

  const layoutStones = (preserveMotion: boolean) => {
    const n = stones.length;
    if (n === 0) return;

    if (width >= 760) {
      const radius = Math.max(
        42,
        Math.min(height * 0.35, width / (n * 2.55), 88)
      );
      const spacing = Math.min(
        (width - radius * 2.8) / Math.max(1, n - 1),
        radius * 2.55
      );
      const startX = width * 0.5 - ((n - 1) * spacing) * 0.5;
      for (let i = 0; i < n; i++) {
        stones[i].radius = radius;
        if (!preserveMotion) {
          stones[i].x = startX + i * spacing;
          stones[i].y =
            height * 0.5 + (i % 2 === 0 ? -12 : 12);
        }
      }
    } else {
      const radius = Math.max(
        38,
        Math.min(width * 0.165, height * 0.155, 68)
      );
      const topGap = Math.min(width * 0.42, radius * 2.5);
      const botGap = Math.min((width - radius * 2.4) * 0.5, radius * 2.45);
      const positions = [
        { x: width * 0.5 - topGap * 0.5, y: height * 0.32 },
        { x: width * 0.5 + topGap * 0.5, y: height * 0.32 },
        { x: width * 0.5 - botGap, y: height * 0.69 },
        { x: width * 0.5, y: height * 0.69 },
        { x: width * 0.5 + botGap, y: height * 0.69 },
      ];
      for (let i = 0; i < n; i++) {
        stones[i].radius = radius;
        if (!preserveMotion) {
          const p = positions[i % positions.length];
          stones[i].x = p.x;
          stones[i].y = p.y;
        }
      }
    }
  };

  const syncCanvasSize = () => {
    if (htmlCanvas.width !== width || htmlCanvas.height !== height) {
      htmlCanvas.width = width;
      htmlCanvas.height = height;
    }
  };

  syncCanvasSize();
  layoutStones(false);

  const ndcToPx = (nx: number, ny: number) => ({
    x: (nx * 0.5 + 0.5) * width,
    y: (0.5 - ny * 0.5) * height,
  });

  const hitTest = (px: number, py: number): number | null => {
    for (let i = stones.length - 1; i >= 0; i--) {
      const s = stones[i];
      const dx = px - s.x;
      const dy = py - s.y;
      if (dx * dx + dy * dy <= s.radius * s.radius * 1.06) {
        return i;
      }
    }
    return null;
  };

  const updateInteractiveFeedback = () => {
    const nextCursor: CursorMode =
      grabbedIdx !== null ? "grabbing" : hoverIdx !== null ? "grab" : "default";
    const nextActive = grabbedIdx ?? hoverIdx ?? activeIdx;
    if (nextCursor !== cursorMode || nextActive !== activeIdx) {
      cursorMode = nextCursor;
      activeIdx = nextActive;
      onInteractiveState(activeIdx, cursorMode);
    }
  };

  const nullFill = layerNull("awards-arena");
  const draw = () => {
    if (disposed || !ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (nullFill) {
      // `?only=awards-arena&null=1` (P0-05): flat fill instead of the stones.
      nullDraw(ctx);
      return;
    }

    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      const scale = 1 + s.hover * 0.045;
      const cosF = Math.cos(s.flip);
      const squashX = Math.max(0.08, Math.abs(cosF));
      const isFront = cosF >= 0;
      const sprite = isFront ? s.frontCanvas : s.rearCanvas;
      const drawR = s.radius * scale;

      // Soft contact shadow underneath stone
      ctx.save();
      ctx.translate(s.x + 3, s.y + drawR * 0.14 + 6);
      ctx.scale(squashX, 1);
      const shad = ctx.createRadialGradient(0, 0, drawR * 0.25, 0, 0, drawR * 1.04);
      shad.addColorStop(0, "rgba(12, 22, 18, 0.22)");
      shad.addColorStop(0.7, "rgba(12, 22, 18, 0.08)");
      shad.addColorStop(1, "rgba(12, 22, 18, 0)");
      ctx.fillStyle = shad;
      ctx.beginPath();
      ctx.arc(0, 0, drawR * 1.04, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Drawn disc sprite
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.scale(squashX, 1);
      ctx.drawImage(sprite, -drawR, -drawR, drawR * 2, drawR * 2);

      // Subtle rim edge thickness during mid-flip
      if (squashX < 0.92) {
        ctx.strokeStyle = rgbStr(palettes[i].stoneDeep, 0.55);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, drawR * 0.96, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  const tickProbe = loopProbe({ id: "awards-arena:tick", layer: "awards-arena" });
  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    prevMs = 0;
    tickProbe.setActive(false);
  };

  const tick = (now: number) => {
    const t0 = tickProbe.begin();
    rafId = 0;
    if (disposed || !visible || isCancelled?.()) {
      tickProbe.setActive(false);
      tickProbe.end(t0, false);
      return;
    }

    const dt = prevMs > 0 ? Math.min(0.04, (now - prevMs) * 0.001) : 0.016;
    prevMs = now;

    // `?freeze` (P0-05): every stone snaps to rest (kinematics only), no loop.
    if (isFrozen()) {
      for (let i = 0; i < stones.length; i++) {
        const s = stones[i];
        s.vx = 0;
        s.vy = 0;
        s.vRot = 0;
        s.flip = s.targetFlip;
        s.hover = i === hoverIdx || i === grabbedIdx ? 1 : 0;
      }
      draw();
      tickProbe.setActive(false);
      tickProbe.end(t0, true);
      return;
    }

    const n = stones.length;
    const damp = Math.exp(-dt * 2.7);
    const rotDamp = Math.exp(-dt * 3.4);
    let moving = grabbedIdx !== null;

    for (let i = 0; i < n; i++) {
      const s = stones[i];
      if (i !== grabbedIdx) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= damp;
        s.vy *= damp;
        s.rot += s.vRot * dt;
        s.vRot *= rotDamp;

        const pad = s.radius + 8;
        if (s.x < pad) {
          s.x = pad;
          s.vx = Math.abs(s.vx) * 0.68;
        } else if (s.x > width - pad) {
          s.x = width - pad;
          s.vx = -Math.abs(s.vx) * 0.68;
        }
        if (s.y < pad) {
          s.y = pad;
          s.vy = Math.abs(s.vy) * 0.68;
        } else if (s.y > height - pad) {
          s.y = height - pad;
          s.vy = -Math.abs(s.vy) * 0.68;
        }
      }

      const targetHover = i === hoverIdx || i === grabbedIdx ? 1 : 0;
      const hoverDiff = targetHover - s.hover;
      s.hover += hoverDiff * (1 - Math.exp(-dt * 14));

      const flipDiff = s.targetFlip - s.flip;
      if (reducedMotion) {
        s.flip = s.targetFlip;
      } else {
        s.flip += flipDiff * (1 - Math.exp(-dt * 10.5));
      }

      if (
        Math.hypot(s.vx, s.vy) > 0.6 ||
        Math.abs(s.vRot) > 0.01 ||
        Math.abs(s.targetFlip - s.flip) > 0.004 ||
        Math.abs(targetHover - s.hover) > 0.01
      ) {
        moving = true;
      } else {
        s.vx = 0;
        s.vy = 0;
        s.vRot = 0;
        s.flip = s.targetFlip;
        s.hover = targetHover;
      }
    }

    // Circle-circle elastic collisions
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = stones[i];
        const b = stones[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius + 4;
        const d2 = dx * dx + dy * dy;
        if (d2 < minDist * minDist && d2 > 0.001) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          const overlap = minDist - d;
          if (i === grabbedIdx) {
            b.x += nx * overlap;
            b.y += ny * overlap;
          } else if (j === grabbedIdx) {
            a.x -= nx * overlap;
            a.y -= ny * overlap;
          } else {
            a.x -= nx * overlap * 0.5;
            a.y -= ny * overlap * 0.5;
            b.x += nx * overlap * 0.5;
            b.y += ny * overlap * 0.5;
          }
          const relVx = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (relVx < 0) {
            const imp = -0.82 * relVx;
            if (i !== grabbedIdx) {
              a.vx -= nx * imp;
              a.vy -= ny * imp;
            }
            if (j !== grabbedIdx) {
              b.vx += nx * imp;
              b.vy += ny * imp;
            }
            moving = true;
          }
        }
      }
    }

    draw();

    if (moving) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      tickProbe.setActive(false);
    }
    tickProbe.end(t0, true);
  };

  const wake = () => {
    if (disposed || !visible || rafId) return;
    prevMs = performance.now();
    rafId = window.requestAnimationFrame(tick);
    tickProbe.setActive(true);
  };

  draw();

  return {
    resize(nextW: number, nextH: number) {
      width = Math.max(1, Math.round(nextW));
      height = Math.max(1, Math.round(nextH));
      syncCanvasSize();
      layoutStones(true);
      draw();
      wake();
    },
    setVisible(nextVisible: boolean) {
      visible = nextVisible;
      if (visible) {
        draw();
        wake();
      } else {
        stopLoop();
      }
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
    },
    applyFrontInlay(index: number, source: ArenaSurfaceSource) {
      const s = stones[index];
      const palette = palettes[index];
      if (!s || !palette) {
        if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
          source.close();
        }
        return;
      }
      const fctx = buildBaseMineralDisc(s.frontCanvas, palette, false);
      if (fctx) {
        const innerR = SPRITE_SIZE * 0.48 * 0.84;
        const cx = SPRITE_SIZE * 0.5;
        const cy = SPRITE_SIZE * 0.5;
        fctx.save();
        fctx.beginPath();
        fctx.arc(cx, cy, innerR, 0, Math.PI * 2);
        fctx.clip();
        fctx.drawImage(source, cx - innerR, cy - innerR, innerR * 2, innerR * 2);
        fctx.restore();
      }
      if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
        source.close();
      }
      draw();
    },
    applyRearOverlay(
      index: number,
      albedoOverlay: ArenaSurfaceSource,
      bumpOverlay: ArenaSurfaceSource
    ) {
      const s = stones[index];
      const palette = palettes[index];
      if (s && palette) {
        const rctx = buildBaseMineralDisc(s.rearCanvas, palette, true);
        if (rctx) {
          const r = SPRITE_SIZE * 0.46;
          const cx = SPRITE_SIZE * 0.5;
          const cy = SPRITE_SIZE * 0.5;
          rctx.save();
          rctx.beginPath();
          rctx.arc(cx, cy, r, 0, Math.PI * 2);
          rctx.clip();
          rctx.drawImage(albedoOverlay, cx - r, cy - r, r * 2, r * 2);
          rctx.restore();
        }
      }
      if (typeof ImageBitmap !== "undefined" && albedoOverlay instanceof ImageBitmap) {
        albedoOverlay.close();
      }
      if (typeof ImageBitmap !== "undefined" && bumpOverlay instanceof ImageBitmap) {
        bumpOverlay.close();
      }
      draw();
    },
    applyExternalLimestoneGrain() {},
    applyExternalStoneMineral() {},
    finishExternalMineralSynthesis() {},
    fallbackToLocalMineralSynthesis() {},
    onPointerEnter(nx, ny, _cx, _cy, timeMs) {
      const p = ndcToPx(nx, ny);
      ptrX = p.x;
      ptrY = p.y;
      lastPtrTime = timeMs;
      hoverIdx = hitTest(p.x, p.y);
      updateInteractiveFeedback();
      wake();
    },
    onPointerMove(nx, ny, _cx, _cy, timeMs) {
      const p = ndcToPx(nx, ny);
      const dtSec = Math.max(0.008, (timeMs - lastPtrTime) * 0.001);
      lastPtrTime = timeMs;
      const ivx = (p.x - ptrX) / dtSec;
      const ivy = (p.y - ptrY) / dtSec;
      ptrVx = Math.max(-1400, Math.min(1400, ptrVx * 0.45 + ivx * 0.55));
      ptrVy = Math.max(-1400, Math.min(1400, ptrVy * 0.45 + ivy * 0.55));
      ptrX = p.x;
      ptrY = p.y;

      if (grabbedIdx !== null) {
        const s = stones[grabbedIdx];
        const pad = s.radius + 8;
        s.x = Math.max(pad, Math.min(width - pad, p.x - grabOffX));
        s.y = Math.max(pad, Math.min(height - pad, p.y - grabOffY));
        s.vx = ptrVx * 0.72;
        s.vy = ptrVy * 0.72;
        s.vRot = Math.max(-2.5, Math.min(2.5, ptrVx * 0.003));
        wake();
        return;
      }

      hoverIdx = hitTest(p.x, p.y);
      updateInteractiveFeedback();
      if (hoverIdx !== null) wake();
    },
    onPointerDown(nx, ny, _cx, _cy, pointerId, timeMs) {
      const p = ndcToPx(nx, ny);
      ptrX = p.x;
      ptrY = p.y;
      downX = p.x;
      downY = p.y;
      ptrVx = 0;
      ptrVy = 0;
      lastPtrTime = timeMs;

      const hit = hitTest(p.x, p.y);
      if (hit !== null) {
        grabbedIdx = hit;
        hoverIdx = hit;
        const s = stones[hit];
        s.vx = 0;
        s.vy = 0;
        grabOffX = p.x - s.x;
        grabOffY = p.y - s.y;
        onGrabState(true, pointerId);
        updateInteractiveFeedback();
        wake();
      }
    },
    onPointerUp(nx, ny, _cx, _cy, allowClick) {
      if (grabbedIdx !== null) {
        const idx = grabbedIdx;
        const s = stones[idx];
        const p = ndcToPx(nx, ny);
        const dragDist = Math.hypot(p.x - downX, p.y - downY);
        grabbedIdx = null;
        onGrabState(false, -1);

        if (allowClick && dragDist < 9) {
          s.vx = 0;
          s.vy = 0;
          s.targetFlip = s.targetFlip < Math.PI * 0.5 ? Math.PI : 0;
        } else {
          s.vx = ptrVx * 0.75;
          s.vy = ptrVy * 0.75;
        }
        updateInteractiveFeedback();
        wake();
      }
    },
    onPointerLeave() {
      hoverIdx = null;
      updateInteractiveFeedback();
      wake();
    },
    onDoubleClick(nx, ny) {
      const p = ndcToPx(nx, ny);
      const hit = hitTest(p.x, p.y);
      if (hit !== null) {
        const s = stones[hit];
        s.targetFlip = s.targetFlip < Math.PI * 0.5 ? Math.PI : 0;
        wake();
      }
    },
    dispose() {
      disposed = true;
      stopLoop();
      for (const s of stones) {
        s.frontCanvas.width = 0;
        s.frontCanvas.height = 0;
        s.rearCanvas.width = 0;
        s.rearCanvas.height = 0;
      }
    },
  };
}
