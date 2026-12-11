/**
 * Context tracking and JSON shaping for the frame registry (P0-03).
 * Realm-agnostic (no DOM, no `typeof window`). Used by the worker registry
 * (`perfWorkerApi.ts`) and by the lazily loaded main-thread API (`perfApi.ts`);
 * never part of the initial JS.
 */

import type { ContextKind, ContextStats, LoopStats, LoopStatsJson } from "./perfCore";

export function loopToJson(s: LoopStats): LoopStatsJson {
  return {
    id: s.id,
    layer: s.layer,
    thread: s.thread,
    ticks: s.ticks,
    draws: s.draws,
    active: s.active,
    interval: Array.from(s.interval),
    cost: Array.from(s.cost),
    maxCostMs: s.maxCostMs,
    maxIntervalMs: s.maxIntervalMs,
    resumes: s.resumes,
    rearms: s.rearms,
    lastTickMs: s.lastTickMs,
    prevBeginMs: s.prevBeginMs,
  };
}

export function emptyContextCounts(): Record<ContextKind, number> {
  return { webgl: 0, webgl2: 0, "2d": 0, bitmaprenderer: 0 };
}

export function contextKindOf(type: unknown): ContextKind | null {
  if (type === "webgl" || type === "experimental-webgl") return "webgl";
  if (type === "webgl2") return "webgl2";
  if (type === "2d") return "2d";
  if (type === "bitmaprenderer") return "bitmaprenderer";
  return null;
}

export type AnyCanvas = {
  width: number;
  height: number;
  getContext: (type: string, ...rest: unknown[]) => unknown;
};
type ListenFn = (target: object, type: string, fn: () => void) => void;

interface CanvasRecord {
  id: string;
  canvas: WeakRef<AnyCanvas>;
  kind: ContextKind;
  lost: boolean;
}

/**
 * Counts contexts reported by a wrapped `getContext` (the wraps live in
 * `perfProbe.ts` and `perfWorker.ts`) and tracks whether
 * each is still live (context loss and `WEBGL_lose_context` are followed).
 * Holds canvases weakly so tracking never extends their lifetime.
 */
export class ContextTracker {
  readonly created = emptyContextCounts();
  readonly records: CanvasRecord[] = [];
  renderer: string | null = null;
  private seen = new WeakSet<object>();
  private firstGl: WeakRef<object> | null = null;
  private nextId = 1;

  constructor(
    private readonly prefix: string,
    private readonly listen: ListenFn
  ) {}

  /** Records a context returned by `getContext` (also fed from the main-thread queue). */
  see(canvas: AnyCanvas, type: string, ctx: object): void {
    if (this.seen.has(ctx)) return;
    const kind = contextKindOf(type);
    if (!kind) return;
    this.seen.add(ctx);
    this.created[kind]++;
    const record: CanvasRecord = {
      id: `${this.prefix}${this.nextId++}`,
      canvas: new WeakRef(canvas),
      kind,
      lost: false,
    };
    this.records.push(record);
    if (kind !== "webgl" && kind !== "webgl2") return;

    // A context replayed from a queue may already be lost: its event fired before we listened.
    try {
      record.lost = (ctx as { isContextLost?: () => boolean }).isContextLost?.() === true;
    } catch {
      // Treat as live.
    }
    if (!this.firstGl) this.firstGl = new WeakRef(ctx);
    this.listen(canvas, "webglcontextlost", () => {
      record.lost = true;
    });
    this.listen(canvas, "webglcontextrestored", () => {
      record.lost = false;
    });
    const gl = ctx as {
      getExtension: (name: string) => unknown;
      getParameter: (p: number) => unknown;
    };
    const originalGetExtension = gl.getExtension;
    if (this.renderer === null) {
      try {
        const dbg = originalGetExtension.call(gl, "WEBGL_debug_renderer_info") as {
          UNMASKED_RENDERER_WEBGL: number;
        } | null;
        if (dbg) this.renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "");
      } catch {
        // Renderer string unavailable.
      }
    }
    // Follow explicit loseContext()/restoreContext() so `live` is right before the event fires.
    gl.getExtension = function (this: unknown, name: string) {
      const ext = originalGetExtension.call(this, name) as {
        loseContext?: () => void;
        restoreContext?: () => void;
        __perfPatched?: boolean;
      } | null;
      if (ext && name === "WEBGL_lose_context" && !ext.__perfPatched) {
        const lose = ext.loseContext;
        const restore = ext.restoreContext;
        ext.__perfPatched = true;
        if (lose) {
          ext.loseContext = function (this: unknown) {
            record.lost = true;
            return lose.call(this);
          };
        }
        if (restore) {
          ext.restoreContext = function (this: unknown) {
            record.lost = false;
            return restore.call(this);
          };
        }
      }
      return ext;
    };
  }

  /** The first WebGL context created in this realm, if still alive. */
  firstWebgl(): object | null {
    return this.firstGl?.deref() ?? null;
  }

  stats(): ContextStats {
    const live = emptyContextCounts();
    const canvases: ContextStats["canvases"] = [];
    for (const r of this.records) {
      const c = r.canvas.deref();
      if (!c) continue;
      if (!r.lost) live[r.kind]++;
      canvases.push({ id: r.id, w: c.width, h: c.height, kind: r.lost ? `${r.kind}(lost)` : r.kind });
    }
    return { created: { ...this.created }, live, canvases };
  }
}
