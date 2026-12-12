/**
 * Drawing code of the shared 256x256 handmade *kozo* washi tile, with no DOM or
 * test-hook dependency so the same ops run on a page canvas (fallback) and on an
 * OffscreenCanvas in `kozoTileWorker.ts` (the warm-up path), pixel for pixel.
 */

export type KozoTileContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

/** Same generator as `createSeededRandom`, from an already seed-mixed state. */
export function createRandomFromState(state: number): () => number {
  let s = state >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function paintKozoPaper(
  ctx: KozoTileContext,
  size: number,
  rand: () => number,
): void {
  ctx.clearRect(0, 0, size, size);

  // Soft organic handmade paper pulp density mottling (wrapped seamlessly across 256x256 tile)
  for (let i = 0; i < 16; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 24 + rand() * 48;
    const warmHighlight = rand() > 0.45;
    const color = warmHighlight
      ? `rgba(255, 253, 246, ${(0.18 + rand() * 0.16).toFixed(3)})`
      : `rgba(218, 206, 184, ${(0.08 + rand() * 0.08).toFixed(3)})`;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        if (
          cx + ox + r < 0 ||
          cx + ox - r > size ||
          cy + oy + r < 0 ||
          cy + oy - r > size
        ) {
          continue;
        }
        const grad = ctx.createRadialGradient(
          cx + ox,
          cy + oy,
          0,
          cx + ox,
          cy + oy,
          r,
        );
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(247, 244, 236, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
      }
    }
  }

  // Whisper-faint horizontal *sugeta* bamboo-mold laid screen striations
  ctx.lineWidth = 0.6;
  for (let y = 3; y < size; y += 6) {
    const alpha = 0.018 + rand() * 0.016;
    ctx.strokeStyle = `rgba(148, 134, 108, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5 + (rand() - 0.5) * 0.8);
    ctx.stroke();
  }

  // Long silky *kōzo* mulberry fibers (wrapped seamlessly across tile edges)
  ctx.lineCap = "round";
  for (let i = 0; i < 78; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 10 + rand() * 26;
    const baseAngle = rand() > 0.72 ? Math.PI * 0.5 : 0;
    const angle = baseAngle + (rand() - 0.5) * 1.15;
    const bend = (rand() - 0.5) * 8;
    const mx = x + Math.cos(angle) * len * 0.5 - Math.sin(angle) * bend;
    const my = y + Math.sin(angle) * len * 0.5 + Math.cos(angle) * bend;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;

    const tone = rand();
    if (tone < 0.44) {
      ctx.strokeStyle = `rgba(255, 253, 248, ${(0.34 + rand() * 0.28).toFixed(3)})`;
    } else if (tone < 0.84) {
      ctx.strokeStyle = `rgba(166, 149, 120, ${(0.065 + rand() * 0.065).toFixed(3)})`;
    } else {
      ctx.strokeStyle = `rgba(128, 110, 84, ${(0.085 + rand() * 0.075).toFixed(3)})`;
    }
    ctx.lineWidth = 0.4 + rand() * 0.65;

    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        if (
          x + ox < -38 ||
          x + ox > size + 38 ||
          y + oy < -38 ||
          y + oy > size + 38
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(mx + ox, my + oy, ex + ox, ey + oy);
        ctx.stroke();
      }
    }
  }

  // Sparse tiny organic *chiri* bark flecks
  for (let i = 0; i < 8; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 0.7 + rand() * 1.3;
    const ry = 0.4 + rand() * 0.7;
    const rot = rand() * Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgba(124, 106, 80, ${(0.09 + rand() * 0.08).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
