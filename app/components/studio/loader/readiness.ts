/**
 * Loader readiness orchestrator (stage 1).
 *
 * Named items register, optionally report a fraction, and report done or
 * failed. The loader's counter is driven by `counterTarget()`. Rules:
 *
 *  - Progress is the weight-averaged fraction of all items and never
 *    decreases, even when an item is added late.
 *  - `ready` needs two things: the set is sealed (`seal()`, called once the
 *    manifest and the first mount's items are registered) and every item is
 *    done or failed. Until then `counterTarget()` is capped at 59, so the
 *    counter can never show 60 early; the moment `ready` becomes true it
 *    returns 60.
 *  - There is no timeout and no cap anywhere. A failed item counts as
 *    complete so the loader can finish, and the failure is logged with
 *    `console.warn` and kept in `snapshot().failures`; it is never hidden.
 *
 * Pure TypeScript: no DOM, no React, so it runs under the unit-test runner.
 * How to add an item: `docs/perf/loader/READINESS.md`.
 */

export const COUNTER_CAP_BEFORE_READY = 59;
/** `progress()` stays below 1 until ready, so `floor(60 * progress)` is at most 59. */
const PROGRESS_CAP_BEFORE_READY = 59.99 / 60;

/**
 * A GPU pipeline (koi pond, terrarium, wind fluid, Awards arena) that has not reported warm or
 * failed this long after its timer was armed is marked failed. It exists only for the case where
 * some step of the pipeline silently never completes in a browser we cannot test here (no error,
 * no message): the loader would otherwise stay up forever. It is never applied to network-bound
 * items (fonts, images, the Hero particles, the warm-up scheduler's image decodes): the loader has
 * no time cap on loading itself. A healthy cold first visit takes about 6 s for these items.
 *
 * `koi`, `terrarium` and `wind` are armed when the loader starts. `awards-arena` is armed later
 * (`armPipelineGuard`, once its lazily loaded chunk has arrived and the fonts it draws with are
 * in): until then it is waiting for the network, which has no limit.
 */
export const GPU_PIPELINE_REPORT_TIMEOUT_MS = 30_000;
export const GPU_PIPELINE_ITEMS: readonly string[] = ["koi", "terrarium", "wind", "awards-arena"];
/** The subset whose timer starts with the loader. */
export const GPU_PIPELINE_ITEMS_AT_START: readonly string[] = ["koi", "terrarium", "wind"];
export const GPU_PIPELINE_TIMEOUT_REASON = "no report after 30 s";

/** Timer functions, replaceable by a fake clock in tests. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const REAL_TIMERS: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type ItemStatus = "pending" | "done" | "failed";

export interface ItemSnapshot {
  id: string;
  weight: number;
  status: ItemStatus;
  fraction: number;
  reason?: string;
}

export interface ReadinessReport {
  ready: boolean;
  sealed: boolean;
  progress: number;
  items: ItemSnapshot[];
  failures: { id: string; reason: string }[];
}

/** What a registered item hands back to its owner. */
export interface ItemHandle {
  /** Partial progress 0..1 (optional). Never lowers an item. */
  report(fraction: number): void;
  done(): void;
  fail(reason: string): void;
}

interface Item {
  id: string;
  weight: number;
  status: ItemStatus;
  fraction: number;
  reason?: string;
}

const DEFAULT_WEIGHT = 100;

export class Readiness {
  private readonly items = new Map<string, Item>();
  private readonly listeners = new Set<() => void>();
  private sealed = false;
  private ready = false;
  private high = 0;
  private resolveReady!: (report: ReadinessReport) => void;
  private readonly readyPromise: Promise<ReadinessReport>;
  private readonly log: (message: string) => void;
  private readonly guardCancels = new Set<() => void>();

  constructor(log: (message: string) => void = (m) => console.warn(m)) {
    this.log = log;
    this.readyPromise = new Promise((resolve) => {
      this.resolveReady = resolve;
    });
  }

  /**
   * Declare an item before it can finish. Declaring fixes the denominator, so
   * progress cannot fall when a late section registers. Declaring an id twice
   * returns the same item (the larger weight wins). After `ready` it is
   * ignored with a warning: the loader has already finished.
   */
  register(id: string, weight: number = DEFAULT_WEIGHT): ItemHandle {
    if (this.ready) {
      this.log(`[loader] readiness item "${id}" registered after ready; ignored`);
    } else {
      const existing = this.items.get(id);
      if (existing) existing.weight = Math.max(existing.weight, weight);
      else this.items.set(id, { id, weight, status: "pending", fraction: 0 });
      this.changed();
    }
    return {
      report: (fraction) => this.report(id, fraction),
      done: () => this.done(id),
      fail: (reason) => this.fail(id, reason),
    };
  }

  /**
   * Fails each of `ids` that is still open after `ms` (through `fail`: logged, the loader goes on).
   * The timer is cleared the moment the set is ready, and by the returned function, so it never
   * outlives the loader. A report that comes after the failure is ignored. Returns the cancel function.
   */
  failIfOpenAfter(
    ids: readonly string[],
    ms: number,
    reason: string,
    timers: Timers = REAL_TIMERS
  ): () => void {
    if (this.ready) return () => {};
    const handle = timers.setTimeout(() => {
      this.guardCancels.delete(cancel);
      for (const id of ids) {
        if (this.items.get(id)?.status === "pending") this.fail(id, reason);
      }
    }, ms);
    const cancel = () => {
      this.guardCancels.delete(cancel);
      timers.clearTimeout(handle);
    };
    this.guardCancels.add(cancel);
    return cancel;
  }

  report(id: string, fraction: number): void {
    const item = this.items.get(id);
    if (!item || item.status !== "pending") return;
    const f = Math.max(0, Math.min(1, fraction));
    if (f > item.fraction) {
      item.fraction = f;
      this.changed();
    }
  }

  /** Done for an id that was never registered registers it (before ready). */
  done(id: string): void {
    const item = this.ensure(id);
    if (!item || item.status !== "pending") return;
    item.status = "done";
    item.fraction = 1;
    this.changed();
  }

  fail(id: string, reason: string): void {
    const item = this.ensure(id);
    if (!item || item.status !== "pending") return;
    item.status = "failed";
    item.fraction = 1;
    item.reason = reason;
    this.log(`[loader] readiness item "${id}" failed: ${reason}`);
    this.changed();
  }

  /** The set is complete. After this, `ready` is true once every item has settled. */
  seal(): void {
    if (this.sealed) return;
    this.sealed = true;
    this.changed();
  }

  /** 0..1, never decreases, below 1 until ready. */
  progress(): number {
    if (this.ready) return 1;
    let total = 0;
    let got = 0;
    for (const item of this.items.values()) {
      total += item.weight;
      got += item.weight * item.fraction;
    }
    const raw = total > 0 ? got / total : 0;
    if (raw > this.high) this.high = raw;
    return Math.min(this.high, PROGRESS_CAP_BEFORE_READY);
  }

  /** What the counter should read: `floor(60 * progress)`, at most 59 until ready, 60 when ready. */
  counterTarget(): number {
    if (this.ready) return 60;
    return Math.min(COUNTER_CAP_BEFORE_READY, Math.floor(60 * this.progress()));
  }

  isReady(): boolean {
    return this.ready;
  }

  /** Resolves once, never rejects. */
  whenReady(): Promise<ReadinessReport> {
    return this.readyPromise;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  snapshot(): ReadinessReport {
    const items: ItemSnapshot[] = [];
    const failures: { id: string; reason: string }[] = [];
    for (const item of this.items.values()) {
      items.push({ ...item });
      if (item.status === "failed") failures.push({ id: item.id, reason: item.reason ?? "" });
    }
    return { ready: this.ready, sealed: this.sealed, progress: this.progress(), items, failures };
  }

  private ensure(id: string): Item | undefined {
    const existing = this.items.get(id);
    if (existing) return existing;
    if (this.ready) {
      this.log(`[loader] readiness item "${id}" reported after ready; ignored`);
      return undefined;
    }
    const item: Item = { id, weight: DEFAULT_WEIGHT, status: "pending", fraction: 0 };
    this.items.set(id, item);
    return item;
  }

  private changed(): void {
    if (!this.ready && this.sealed) {
      let allSettled = true;
      for (const item of this.items.values()) {
        if (item.status === "pending") {
          allSettled = false;
          break;
        }
      }
      if (allSettled) {
        this.ready = true;
        this.high = 1;
        for (const cancel of [...this.guardCancels]) cancel();
        this.resolveReady(this.snapshot());
      }
    }
    for (const listener of [...this.listeners]) listener();
  }
}
