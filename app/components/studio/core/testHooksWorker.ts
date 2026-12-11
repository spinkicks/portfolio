/**
 * Worker side of the P0-05 test switches. A worker calls `holdForHooks` first
 * in its init handler. With no switch the init message has no `hooks` key, so
 * it returns `false` at once and the worker starts exactly as before; nothing
 * else is loaded.
 *
 * With switches it holds the worker: the init message and every message that
 * arrives meanwhile are kept, `testHooksWorkerApi.ts` is imported on demand
 * and installs the switches (`applyWorkerHooks`, which also replaces
 * `Math.random` under `?seed`), then the kept messages are handed to the
 * worker's own `onmessage` in their order. So the switches are in place before the worker's first
 * tick and first random draw.
 */

import type { TestHooks } from "./testHooksCore";

type Handler = (event: MessageEvent) => void;

let seedHash = 0;

/**
 * `seedMix` for a worker that does not import `testHooksCore.ts`
 * (`awardsMineralWorker.ts`: importing it there splits the mineral worker's
 * chunk in two, about 3.7 KB gz). Same result as `seedMix` once the switches
 * are installed.
 */
export function workerSeedMix(base: number): number {
  return seedHash === 0 ? base : (base ^ seedHash) >>> 0;
}

let held = false;

/**
 * Returns `true` when the worker must stop handling `event` now (it is handed
 * back once the switches are installed). Call it again on that replay: it
 * then returns `false`.
 */
export function holdForHooks(hooks: TestHooks | undefined, event: MessageEvent): boolean {
  if (!hooks || held) return false;
  held = true;
  const g = globalThis as unknown as { onmessage: Handler | null };
  const handler = g.onmessage;
  const queue: MessageEvent[] = [event];
  g.onmessage = (e) => {
    queue.push(e);
  };
  const resume = () => {
    g.onmessage = handler;
    for (const e of queue) {
      try {
        handler?.call(g, e);
      } catch (error) {
        // Report it as an uncaught error of its own task, as a normal dispatch would.
        setTimeout(() => {
          throw error;
        });
      }
    }
  };
  import("./testHooksWorkerApi").then(
    (m) => {
      seedHash = m.applyWorkerHooks(hooks);
      resume();
    },
    (error) => {
      console.warn("[testHooks] testHooksWorkerApi failed to load; switches ignored", error);
      resume();
    }
  );
  return true;
}
