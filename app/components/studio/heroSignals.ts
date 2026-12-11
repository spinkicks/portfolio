import { useCallback, useSyncExternalStore } from "react";

/**
 * Per-mount store for the four Hero flags that used to be `useState` at the top
 * of `StudioSite`. A flip re-renders only the components that subscribe to that
 * flag (`useHeroSignal`), never the whole Studio tree. Non-React consumers read
 * `get` / `subscribe` directly.
 */
export type HeroSignalName =
  | "visualsReady"
  | "particlesReady"
  | "settled"
  | "paused";

export interface HeroSignals {
  get(name: HeroSignalName): boolean;
  /** Notifies subscribers of `name` only when the value actually changes. */
  set(name: HeroSignalName, value: boolean): void;
  subscribe(name: HeroSignalName, cb: () => void): () => void;
}

/** A fresh store, all flags false. `StudioSite` creates one per mount. */
export function createHeroSignals(): HeroSignals {
  const values: Record<HeroSignalName, boolean> = {
    visualsReady: false,
    particlesReady: false,
    settled: false,
    paused: false,
  };
  const listeners: Record<HeroSignalName, Set<() => void>> = {
    visualsReady: new Set(),
    particlesReady: new Set(),
    settled: new Set(),
    paused: new Set(),
  };
  return {
    get: (name) => values[name],
    set: (name, value) => {
      if (values[name] === value) return;
      values[name] = value;
      for (const cb of [...listeners[name]]) cb();
    },
    subscribe: (name, cb) => {
      listeners[name].add(cb);
      return () => {
        listeners[name].delete(cb);
      };
    },
  };
}

/** One flag as a boolean; re-renders only the calling component, only when that flag flips. */
export function useHeroSignal(store: HeroSignals, name: HeroSignalName): boolean {
  const subscribe = useCallback((cb: () => void) => store.subscribe(name, cb), [store, name]);
  const getSnapshot = useCallback(() => store.get(name), [store, name]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
