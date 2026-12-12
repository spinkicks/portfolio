import type {
  LimestoneGrainPayload,
  MineralPattern,
  RGB,
  StoneMineralPayload,
} from "../awardsMineralWorker";
import type { GpuTier } from "../gpuTier";
import type { TestHooks } from "../core/testHooksCore";

export type { MineralPattern, RGB };

export type CursorMode = "default" | "grab" | "grabbing";

export type MineralPalette = {
  id: string;
  pattern: MineralPattern;
  seed: number;
  // Marbled river-stone body colors (RGB 0..255)
  stoneBase: RGB;
  stoneDeep: RGB;
  stoneVein: RGB;
  stoneHighlight: RGB;
  // Physical stone sheen & dew halo
  sheenHex: number;
  emissiveHex: number;
  dewTintHex: number;
  clearcoat: number;
  clearcoatRoughness: number;
  baseRoughness: number;
  // Front inlaid alabaster / limestone / travertine face
  inlayCenter: string;
  inlayMid: string;
  inlayEdge: string;
  inlayWashInner: string;
  inlayWashOuter: string;
  inlayRingOuter: string;
  inlayRingInner: string;
  // Botanical illustration & crisp high-contrast typography inks
  inkTitle: string;
  inkIssuer: string;
  inkBotanicalDark: string;
  inkBotanicalMid: string;
  inkYear: string;
  // Rear carved stone monogram inks
  rearInk: string;
  rearHighlight: string;
};

export type AwardsArenaWorkerIn =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      width: number;
      height: number;
      dpr: number;
      reducedMotion: boolean;
      visible: boolean;
      palettes: MineralPalette[];
      useExternalMineralWorker?: boolean;
      gpuTier?: GpuTier;
      /** `?noParallelCompile=1`: the worker's context behaves as without `KHR_parallel_shader_compile`. */
      noParallelCompile?: boolean;
      /** Frame registry (P0-03): sent only under `?perf`. */
      perf?: boolean;
      /** Test hooks (P0-05): sent only when a hook parameter is present. */
      hooks?: TestHooks;
    }
  | {
      type: "resize";
      width: number;
      height: number;
      dpr: number;
    }
  | {
      type: "setVisible";
      visible: boolean;
    }
  | {
      type: "setReducedMotion";
      reducedMotion: boolean;
    }
  | {
      type: "frontInlay";
      index: number;
      bitmap: ImageBitmap;
    }
  | {
      type: "rearOverlay";
      index: number;
      albedoOverlay: ImageBitmap;
      bumpOverlay: ImageBitmap;
    }
  | ({
      type: "limestoneGrain";
    } & LimestoneGrainPayload)
  | ({
      type: "stoneMineral";
    } & StoneMineralPayload)
  | {
      type: "mineralDone";
    }
  | {
      type: "fallbackMineralSynthesis";
    }
  | {
      type: "pointerenter";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      timeMs: number;
    }
  | {
      type: "pointermove";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      timeMs: number;
    }
  | {
      type: "pointerdown";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      pointerId: number;
      timeMs: number;
    }
  | {
      type: "pointerup";
      nx: number;
      ny: number;
      clientX: number;
      clientY: number;
      allowClick: boolean;
      timeMs: number;
    }
  | {
      type: "pointerleave";
    }
  | {
      type: "dblclick";
      nx: number;
      ny: number;
    }
  | {
      type: "dispose";
    };

export type AwardsArenaWorkerOut =
  | {
      type: "interactiveState";
      activeIndex: number | null;
      cursorMode: CursorMode;
    }
  | {
      type: "grabState";
      grabbing: boolean;
      pointerId: number;
    }
  | {
      type: "initError";
    }
  | {
      /**
       * Everything the first frame needs is in place and has been drawn once off
       * screen (synthesis, front and rear inlays, uploads), so showing the arena
       * costs no further one-time work. Sent once.
       */
      type: "warm";
    };

export type ArenaSurfaceSource = ImageBitmap | HTMLCanvasElement;

export interface AwardsArenaEngine {
  resize: (width: number, height: number, dpr: number) => void;
  setVisible: (visible: boolean) => void;
  setReducedMotion: (reducedMotion: boolean) => void;
  applyFrontInlay: (index: number, source: ArenaSurfaceSource) => void;
  applyRearOverlay: (
    index: number,
    albedoOverlay: ArenaSurfaceSource,
    bumpOverlay: ArenaSurfaceSource
  ) => void;
  applyExternalLimestoneGrain: (payload: LimestoneGrainPayload) => void;
  applyExternalStoneMineral: (payload: StoneMineralPayload) => void;
  finishExternalMineralSynthesis: () => void;
  fallbackToLocalMineralSynthesis: () => void;
  onPointerEnter: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    timeMs: number
  ) => void;
  onPointerMove: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    timeMs: number
  ) => void;
  onPointerDown: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    pointerId: number,
    timeMs: number
  ) => void;
  onPointerUp: (
    nx: number,
    ny: number,
    clientX: number,
    clientY: number,
    allowClick: boolean,
    timeMs: number
  ) => void;
  onPointerLeave: () => void;
  onDoubleClick: (nx: number, ny: number) => void;
  dispose: () => void;
}

export interface CreateAwardsArenaOptions {
  mode: "worker" | "main";
  canvas: OffscreenCanvas | HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
  visible: boolean;
  palettes: MineralPalette[];
  useExternalMineralWorker?: boolean;
  gpuTier?: GpuTier;
  onInteractiveState: (activeIndex: number | null, cursorMode: CursorMode) => void;
  onGrabState: (grabbing: boolean, pointerId: number) => void;
  /** Called once when the arena is fully warm (see `AwardsArenaWorkerOut` "warm"). */
  onWarm?: () => void;
  isCancelled?: () => boolean;
}
