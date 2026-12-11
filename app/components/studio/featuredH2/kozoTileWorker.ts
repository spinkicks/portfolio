/// <reference lib="webworker" />

import { createRandomFromState, paintKozoPaper } from "./kozoPaper";

export type KozoTileWorkerIn = {
  type: "bake";
  size: number;
  /** Seed-mixed generator state (`createRandomFromState`). */
  state: number;
};

export type KozoTileWorkerOut =
  | { type: "tile"; blob: Blob }
  | { type: "error" };

// Guard worker message registration with a runtime WorkerGlobalScope check.
// NOTE: Never gate with `typeof window === "undefined"`: Next.js/Turbopack
// constant-folds `typeof window` to `"object"` in [app-client] chunks and
// dead-code-eliminates the handler. Use the runtime check.
const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  const workerSelf = self as unknown as DedicatedWorkerGlobalScope;
  workerSelf.onmessage = (event: MessageEvent<KozoTileWorkerIn>) => {
    const msg = event.data;
    if (!msg || msg.type !== "bake") return;
    const fail = () => workerSelf.postMessage({ type: "error" } satisfies KozoTileWorkerOut);
    try {
      const canvas = new OffscreenCanvas(msg.size, msg.size);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        fail();
        return;
      }
      paintKozoPaper(ctx, msg.size, createRandomFromState(msg.state));
      canvas
        .convertToBlob({ type: "image/png" })
        .then(
          (blob) => workerSelf.postMessage({ type: "tile", blob } satisfies KozoTileWorkerOut),
          fail
        );
    } catch {
      fail();
    }
  };
}
