/// <reference lib="webworker" />

import {
  applyBottomMistFeather,
  paintSeamlessFogStrip,
  RIDGE_PAINTERS,
  runToEnd,
  setGallerySeedHash,
  type RidgeId,
} from "./galleryPaintCore";

export type GalleryPaintJobIn =
  | {
      type: "paintRidge";
      id: number;
      ridgeId: RidgeId;
      cssW: number;
      cssH: number;
      backingW: number;
      backingH: number;
      seedHash: number;
    }
  | {
      type: "paintFog";
      id: number;
      seed: number;
      density: number;
      tint: readonly [number, number, number];
      tileW: number;
      tileH: number;
      seedHash: number;
    };

export type GalleryPaintJobOut =
  | { type: "painted"; id: number; bitmap: ImageBitmap }
  | { type: "error"; id: number };

// Platform invariant #1: always gate worker message registration with WorkerGlobalScope.
const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  const workerSelf = self as unknown as DedicatedWorkerGlobalScope;
  let surface: OffscreenCanvas | null = null;

  const ensureSurface = (w: number, h: number): OffscreenCanvas => {
    if (!surface) {
      surface = new OffscreenCanvas(w, h);
    } else if (surface.width !== w || surface.height !== h) {
      surface.width = w;
      surface.height = h;
    }
    return surface;
  };

  workerSelf.onmessage = (event: MessageEvent<GalleryPaintJobIn>) => {
    const msg = event.data;
    if (!msg) return;
    try {
      setGallerySeedHash(msg.seedHash);
      if (msg.type === "paintRidge") {
        const painter = RIDGE_PAINTERS[msg.ridgeId];
        if (!painter) {
          workerSelf.postMessage({ type: "error", id: msg.id } satisfies GalleryPaintJobOut);
          return;
        }
        const canvas = ensureSurface(msg.backingW, msg.backingH);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          workerSelf.postMessage({ type: "error", id: msg.id } satisfies GalleryPaintJobOut);
          return;
        }
        ctx.setTransform(msg.backingW / msg.cssW, 0, 0, msg.backingH / msg.cssH, 0, 0);
        ctx.clearRect(0, 0, msg.cssW, msg.cssH);
        const gen = painter(ctx, msg.cssW, msg.cssH);
        if (gen) runToEnd(gen);
        applyBottomMistFeather(ctx, msg.cssW, msg.cssH);
        const bitmap = canvas.transferToImageBitmap();
        workerSelf.postMessage(
          { type: "painted", id: msg.id, bitmap } satisfies GalleryPaintJobOut,
          [bitmap],
        );
      } else if (msg.type === "paintFog") {
        const canvas = ensureSurface(msg.tileW * 2, msg.tileH);
        paintSeamlessFogStrip(canvas, msg.seed, msg.density, msg.tint, msg.tileW, msg.tileH);
        const bitmap = canvas.transferToImageBitmap();
        workerSelf.postMessage(
          { type: "painted", id: msg.id, bitmap } satisfies GalleryPaintJobOut,
          [bitmap],
        );
      }
    } catch {
      workerSelf.postMessage({ type: "error", id: msg.id } satisfies GalleryPaintJobOut);
    }
  };
}
