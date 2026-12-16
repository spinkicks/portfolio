import type { GalleryPaintJobIn, GalleryPaintJobOut } from "./galleryPaintWorker";

type JobWithoutId =
  | Omit<Extract<GalleryPaintJobIn, { type: "paintRidge" }>, "id">
  | Omit<Extract<GalleryPaintJobIn, { type: "paintFog" }>, "id">;

interface PoolSlot {
  worker: Worker;
  inFlight: number;
}

const IDLE_TERMINATE_MS = 2000;

let nextJobId = 1;
const slots: PoolSlot[] = [];
const pending = new Map<
  number,
  { slot: PoolSlot; resolve: (bitmap: ImageBitmap | null) => void }
>();
const idleWaiters: Array<() => void> = [];
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let workerFailed = false;

function desiredPoolSize(): number {
  if (typeof navigator === "undefined") return 2;
  const cores = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(3, cores - 2));
}

function flushIdleWaiters(): void {
  if (pending.size > 0) return;
  while (idleWaiters.length > 0) {
    idleWaiters.shift()?.();
  }
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (pending.size > 0) return;
    for (const slot of slots) {
      slot.worker.onmessage = null;
      slot.worker.onerror = null;
      slot.worker.terminate();
    }
    slots.length = 0;
  }, IDLE_TERMINATE_MS);
}

/** Single-callsite worker factory so Turbopack emits exactly one worker chunk. */
function spawnSlot(): PoolSlot | null {
  try {
    const worker = new Worker(
      new URL("./galleryPaintWorker.ts", import.meta.url),
      { type: "module" },
    );
    const slot: PoolSlot = { worker, inFlight: 0 };
    worker.onmessage = (event: MessageEvent<GalleryPaintJobOut>) => {
      const msg = event.data;
      if (!msg) return;
      const entry = pending.get(msg.id);
      if (!entry) {
        if (msg.type === "painted") msg.bitmap.close();
        return;
      }
      pending.delete(msg.id);
      entry.slot.inFlight = Math.max(0, entry.slot.inFlight - 1);
      entry.resolve(msg.type === "painted" ? msg.bitmap : null);
      flushIdleWaiters();
    };
    worker.onerror = () => {
      workerFailed = true;
      const idx = slots.indexOf(slot);
      if (idx >= 0) slots.splice(idx, 1);
      for (const [id, entry] of pending) {
        if (entry.slot === slot) {
          pending.delete(id);
          entry.resolve(null);
        }
      }
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      flushIdleWaiters();
    };
    slots.push(slot);
    return slot;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function canUseGalleryPaintPool(): boolean {
  return (
    !workerFailed &&
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined"
  );
}

export function submitGalleryPaintJob(
  job: JobWithoutId,
): Promise<ImageBitmap | null> {
  if (!canUseGalleryPaintPool()) return Promise.resolve(null);
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  const target = desiredPoolSize();
  while (slots.length < target) {
    if (!spawnSlot()) break;
  }
  if (slots.length === 0) return Promise.resolve(null);

  // Pick least-busy worker so all 20 canvases balance cleanly across cores.
  let chosen = slots[0];
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].inFlight < chosen.inFlight) chosen = slots[i];
  }

  const id = nextJobId++;
  chosen.inFlight += 1;
  return new Promise<ImageBitmap | null>((resolve) => {
    pending.set(id, { slot: chosen, resolve });
    const payload = { ...job, id } as GalleryPaintJobIn;
    chosen.worker.postMessage(payload);
  });
}

export function hasGalleryPoolPending(): boolean {
  return pending.size > 0;
}

export function whenGalleryPoolIdle(): Promise<void> {
  if (pending.size === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    idleWaiters.push(resolve);
  });
}
