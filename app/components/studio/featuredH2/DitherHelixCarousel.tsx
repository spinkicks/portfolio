"use client";

import * as React from "react";
import { getClientGpuTier } from "../gpuTier";
import { loopProbe } from "../core/perfProbe";
import { noParallelCompileRequested } from "../core/noParallelCompile";
import { trackImageLoad } from "../core/pendingImages";
import { layerEnabled } from "../core/testHooks";
import { frameTime, isFrozen, layerNull } from "../core/testHooksCore";
import { registerWarmup } from "../core/warmup";
import type { ProtoProject } from "../studioData";

const FONT_DISPLAY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

const HELIX_WARMUP_ORDER = 12;
const HELIX_PROBE_KEY = { id: "projects-sheet:helix", layer: "projects-sheet" };

/** Kozo Washi warm ground (#F7F4EC) for subtle distant depth taper */
const KOZO_BG_RGB: [number, number, number] = [
  0xf7 / 255,
  0xf4 / 255,
  0xec / 255,
];

/** Balanced uncropped sizing + classic 3D cylinder wrap geometry */
const CARD_AREA = 4.25;
const CARD_MAX_W = 2.8;
const CARD_MAX_H = 1.78;
const CARD_BASE_H = 1.54;
const RADIUS = 3.2;
const RADIUS_STEP = 0.05;
const CAMERA_Z = 8.6;
const FOV = 46;
const NEAR = 0.1;
const FAR = 60;

const WHEEL_SENS = 0.0026;
const DRAG_SENS = 0.006;
const SNAP_IDLE_MS = 180;
const CLICK_SLOP = 6;

const BEND = 0.55;
const BEND_MAX = 0.04;

const HOVER_SETTLE = 10;

const ENTRY_MS = 780;
const ENTRY_STAGGER_MS = 45;
const ENTRY_SPIN = 3.4;
const ENTRY_SPIN_MS = 1300;

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const inOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export function getOptimizedProjectImage(
  src: string,
  width: 1080 | 1920 = 1080,
): string {
  if (src.startsWith("/") && !src.startsWith("//") && !src.startsWith("/_next/")) {
    const q = width === 1920 ? 90 : 75;
    return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${q}`;
  }
  return src;
}

/** Preserves each screenshot's true natural aspect ratio without letting
    tall portraits crash into neighboring helical slots */
function cardWorldSize(aspect: number): [number, number] {
  const safe = clamp(aspect, 0.5, 2.4);
  let w = Math.sqrt(CARD_AREA * safe);
  let h = Math.sqrt(CARD_AREA / safe);
  if (w > CARD_MAX_W) {
    h *= CARD_MAX_W / w;
    w = CARD_MAX_W;
  }
  if (h > CARD_MAX_H) {
    w *= CARD_MAX_H / h;
    h = CARD_MAX_H;
  }
  return [w, h];
}

const CARD_VERT = /* glsl */ `#version 300 es
in vec2 aPos;

uniform float uSlot;
uniform float uAngleStep;
uniform float uPitch;
uniform float uVelocity;
uniform vec2  uCard;
uniform float uFocal;
uniform float uAspect;

out vec2 vUv;
out vec2 vCardUv;
out float vNdcY;
out float vSlot;

const float RADIUS = ${RADIUS.toFixed(3)};
const float RADIUS_STEP = ${RADIUS_STEP.toFixed(4)};
const float CAMERA_Z = ${CAMERA_Z.toFixed(1)};
const float NEAR = ${NEAR.toFixed(2)};
const float FAR = ${FAR.toFixed(1)};
const float BEND = ${BEND.toFixed(2)};

void main() {
  vUv = vec2(aPos.x, 1.0 - aPos.y);
  vCardUv = aPos;
  vSlot = uSlot;
  vec2 local = (aPos - 0.5) * uCard;

  float baseAngle = uSlot * uAngleStep;
  float baseY = uSlot * uPitch;

  // Vertical-falloff trailing bend while turning
  float ty = (aPos.y - 0.5) * 2.0;
  baseAngle += uVelocity * BEND * ty * ty * uAngleStep * 0.5;

  float r = RADIUS + uSlot * RADIUS_STEP;
  float theta = baseAngle + local.x / r;
  vec3 p = vec3(sin(theta) * r, local.y + baseY, cos(theta) * r);

  float vz = p.z - CAMERA_Z;
  vec4 clip = vec4(
    p.x * uFocal / uAspect,
    p.y * uFocal,
    ((FAR + NEAR) * vz + 2.0 * FAR * NEAR) / (NEAR - FAR),
    -vz
  );
  vNdcY = clip.y / max(0.0001, clip.w);
  gl_Position = clip;
}`;

const CARD_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
in vec2 vCardUv;
in float vNdcY;
in float vSlot;

uniform sampler2D uMap;
uniform vec3 uBackground;
uniform float uHover;
uniform float uEntry;

out vec4 fragColor;

void main() {
  if (uEntry >= 0.999) discard;

  float slotDist = abs(vSlot);
  vec3 color = texture(uMap, vUv).rgb;

  // Gentle depth taper as cards wrap around the sides/back of the helix (crisp, zero blur)
  float fogMix = smoothstep(0.55, 2.75, slotDist) * (1.0 - uHover * 0.92) * 0.25;
  color = mix(color, uBackground, fogMix);

  // Subpixel anti-aliased curved silhouette
  vec2 fw = max(fwidth(vCardUv), vec2(0.0006));
  float maskX =
    smoothstep(0.0, fw.x * 1.4, vCardUv.x) *
    smoothstep(0.0, fw.x * 1.4, 1.0 - vCardUv.x);
  float maskY =
    smoothstep(0.0, fw.y * 1.4, vCardUv.y) *
    smoothstep(0.0, fw.y * 1.4, 1.0 - vCardUv.y);
  float silhouette = maskX * maskY;

  // Front card sits at 100%; side & back wrap cards fade cleanly by slot 2.9 to avoid background clutter
  float depthFade = 1.0 - smoothstep(0.3, 2.85, slotDist) * 0.92;
  depthFade = mix(depthFade, 1.0, uHover * 0.85);
  if (slotDist > 2.85) {
    depthFade *= 1.0 - smoothstep(2.85, 3.25, slotDist);
  }
  float edgeFade = 1.0 - smoothstep(0.84, 0.99, abs(vNdcY)) * smoothstep(0.35, 0.9, slotDist);
  float entryAlpha = smoothstep(1.0, 0.06, uEntry);

  float alpha = clamp(silhouette * depthFade * edgeFade * entryAlpha, 0.0, 1.0);
  if (alpha <= 0.002) discard;

  fragColor = vec4(color * alpha, alpha);
}`;

interface KHRParallelShaderCompile {
  readonly COMPLETION_STATUS_KHR: number;
}

interface PendingHelixProgram {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
}

function startHelixProgramLink(
  gl: WebGL2RenderingContext,
  vert: string,
  frag: string,
): PendingHelixProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.shaderSource(vs, vert);
  gl.compileShader(vs);
  gl.shaderSource(fs, frag);
  gl.compileShader(fs);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "aPos");
  gl.linkProgram(program);
  return { program, vs, fs };
}

function finalizeHelixProgram(
  gl: WebGL2RenderingContext,
  pending: PendingHelixProgram,
): WebGLProgram | null {
  const ok = gl.getProgramParameter(pending.program, gl.LINK_STATUS);
  gl.deleteShader(pending.vs);
  gl.deleteShader(pending.fs);
  if (!ok) {
    console.error(gl.getProgramInfoLog(pending.program));
    gl.deleteProgram(pending.program);
    return null;
  }
  return pending.program;
}

function makeUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const cache = new Map<string, WebGLUniformLocation | null>();
  return (name: string) => {
    let loc = cache.get(name);
    if (loc === undefined) {
      loc = gl.getUniformLocation(program, name);
      cache.set(name, loc);
    }
    return loc;
  };
}

export interface SheetVisibilityStore {
  get: () => boolean;
  subscribe: (cb: () => void) => () => void;
}

export interface DitherHelixCarouselProps {
  items: ProtoProject[];
  /** Per-mount sheet visibility signal */
  sheetVisibility: SheetVisibilityStore;
  /** Per-mount signal true only once the slanted sheet is flat & locked on screen */
  sheetLocked: SheetVisibilityStore;
  /** True when the full-screen project showcase is open */
  zoomedOpen: boolean;
  /** Called when the user clicks the frontmost project card or its label */
  onOpenProject: (project: ProtoProject, sourceRect: DOMRect | null) => void;
  twist?: number;
  rise?: number;
}

const subscribeReducedMotion = (cb: () => void) => {
  if (typeof window === "undefined") return () => {};
  const q = window.matchMedia("(prefers-reduced-motion: reduce)");
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
};
const getReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const getServerFalse = () => false;
const subscribeNoop = () => () => {};
const getSoftwareTier = () =>
  typeof window !== "undefined" && getClientGpuTier() === "software";

export default function DitherHelixCarousel({
  items,
  sheetVisibility,
  sheetLocked,
  zoomedOpen,
  onOpenProject,
  twist = 0.8,
  rise = 0.84,
}: DitherHelixCarouselProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [active, setActive] = React.useState(0);
  const reduced = React.useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerFalse,
  );
  const softwareTier = React.useSyncExternalStore(
    subscribeNoop,
    getSoftwareTier,
    getServerFalse,
  );
  const [glFailed, setGlFailed] = React.useState(false);

  const settingsRef = React.useRef({ twist, rise });
  settingsRef.current = { twist, rise };

  const activeStateRef = React.useRef({
    sheetVisible: sheetVisibility.get(),
    sheetLocked: sheetLocked.get(),
    zoomedOpen,
    onOpenProject,
  });
  activeStateRef.current.zoomedOpen = zoomedOpen;
  activeStateRef.current.onOpenProject = onOpenProject;

  const stepRef = React.useRef<(by: number) => void>(() => {});
  const syncLoopRef = React.useRef<() => void>(() => {});
  const wakeLoopRef = React.useRef<() => void>(() => {});
  const projectedFrontRectRef = React.useRef<() => DOMRect | null>(() => null);

  const count = items.length;
  const sourcesKey = items.map((item) => item.image ?? "").join(" ");

  React.useEffect(() => {
    const syncSheet = () => {
      activeStateRef.current.sheetVisible = sheetVisibility.get();
      if (activeStateRef.current.sheetVisible) {
        wakeLoopRef.current();
      } else {
        syncLoopRef.current();
      }
    };
    syncSheet();
    return sheetVisibility.subscribe(syncSheet);
  }, [sheetVisibility]);

  React.useEffect(() => {
    const syncLock = () => {
      activeStateRef.current.sheetLocked = sheetLocked.get();
      if (activeStateRef.current.sheetLocked) {
        wakeLoopRef.current();
      }
    };
    syncLock();
    return sheetLocked.subscribe(syncLock);
  }, [sheetLocked]);

  React.useEffect(() => {
    if (!zoomedOpen) {
      wakeLoopRef.current();
    } else {
      syncLoopRef.current();
    }
  }, [zoomedOpen]);

  React.useEffect(() => {
    if (!layerEnabled("projects-sheet")) return;
    const nullHelix = layerNull("projects-sheet");
    if ((softwareTier && !nullHelix) || !count) {
      // Settle any declared warmup immediately on software / empty fallback so the loader never stalls.
      return registerWarmup("projects-helix", () => {}, HELIX_WARMUP_ORDER);
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return registerWarmup("projects-helix", () => {}, HELIX_WARMUP_ORDER);
    }

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      const id = requestAnimationFrame(() => setGlFailed(true));
      const stopNoop = registerWarmup("projects-helix", () => {}, HELIX_WARMUP_ORDER);
      return () => {
        cancelAnimationFrame(id);
        stopNoop();
      };
    }

    const pendingProgram = startHelixProgramLink(gl, CARD_VERT, CARD_FRAG);
    if (!pendingProgram) {
      const id = requestAnimationFrame(() => setGlFailed(true));
      const stopNoop = registerWarmup("projects-helix", () => {}, HELIX_WARMUP_ORDER);
      return () => {
        cancelAnimationFrame(id);
        stopNoop();
      };
    }
    const parallelExt = noParallelCompileRequested()
      ? null
      : (gl.getExtension("KHR_parallel_shader_compile") as KHRParallelShaderCompile | null);
    let cardProgram: WebGLProgram | null = null;
    let cardU: ((name: string) => WebGLUniformLocation | null) | null = null;
    let programPollTimer: ReturnType<typeof setTimeout> | null = null;
    let programReadyResolve: ((ok: boolean) => void) | null = null;
    const programReady = new Promise<boolean>((resolve) => {
      programReadyResolve = resolve;
    });

    const completeProgramLink = () => {
      if (disposed || cardProgram) return;
      const linked = finalizeHelixProgram(gl, pendingProgram);
      if (!linked) {
        programReadyResolve?.(false);
        setGlFailed(true);
        return;
      }
      cardProgram = linked;
      cardU = makeUniforms(gl, linked);
      programReadyResolve?.(true);
      syncLoop();
    };

    const COLS = 40;
    const ROWS = 8;
    const verts: number[] = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const x0 = x / COLS;
        const x1 = (x + 1) / COLS;
        const y0 = y / ROWS;
        const y1 = (y + 1) / ROWS;
        verts.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
      }
    }
    const cardMesh = gl.createVertexArray();
    gl.bindVertexArray(cardMesh);
    const cardBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cardBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const cardVertexCount = verts.length / 2;

    const cards = items.map(() => ({
      texture: null as WebGLTexture | null,
      aspect: 1.6,
    }));

    let disposed = false;
    let width = 0;
    let height = 0;
    let cachedBox = { left: 0, top: 0 };
    let progress = 0;
    let progVel = 0;
    let goal = 0;
    let throwVel = 0;
    let smoothedBend = 0;
    let lastInput = 0;
    let lastWheelAt = 0;
    let snapped = true;
    let hovered = -1;
    let pointerX = -1;
    let pointerY = -1;
    let pointerSpeed = 0;
    let entryStart = 0;
    let entrySpinDone = false;
    let needsFrame = true;
    let renderedFirstFrame = false;
    let inViewport = false;
    let rafId = 0;
    let lastDrawMs = 0;
    let activeIdxLocal = 0;

    const hover = new Float32Array(count);
    const entryOf = new Float32Array(count).fill(!reduced ? 1 : 0);
    const order = items.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = (i * 7 + 3) % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }

    const drawOrder = Array.from({ length: count }, (_, i) => ({
      idx: i,
      slot: 0,
      away: 0,
    }));

    const focal = 1 / Math.tan((FOV * Math.PI) / 360);
    const getEffFocal = () => {
      const aspect = width / Math.max(height, 1);
      const narrowFit = aspect < 1.05 ? clamp(aspect / 1.05, 0.62, 1) : 1;
      return focal * narrowFit;
    };

    const uploadImage = (i: number, image: HTMLImageElement) => {
      if (disposed || cards[i]?.texture) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      cards[i].texture = tex;
      cards[i].aspect = image.naturalWidth / Math.max(image.naturalHeight, 1);
      wakeLoop();
    };

    const images = items.map((item, i) => {
      const rawSrc = item.image ?? "";
      const optSrc = rawSrc ? getOptimizedProjectImage(rawSrc, 1080) : "";
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.onload = () => uploadImage(i, image);
      image.onerror = () => {
        if (rawSrc && image.dataset.fallback !== "1") {
          image.dataset.fallback = "1";
          image.src = rawSrc;
        }
      };
      if (optSrc) {
        image.src = optSrc;
        trackImageLoad(image);
      }
      return image;
    });

    const wakeLoop = () => {
      needsFrame = true;
      syncLoopRef.current();
    };
    wakeLoopRef.current = wakeLoop;

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = w;
      height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const box = canvas.getBoundingClientRect();
      cachedBox = { left: box.left, top: box.top };
      wakeLoop();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const half = count * 0.5;
    const slotOf = (index: number, refProgress = progress) =>
      ((((index - refProgress + half) % count) + count) % count) - half;

    const projectCard = (index: number, refProgress = progress) => {
      const slot = slotOf(index, refProgress);
      const angle = slot * settingsRef.current.twist;
      const y = slot * settingsRef.current.rise * CARD_BASE_H;
      const z = Math.cos(angle) * (RADIUS + slot * RADIUS_STEP);
      const away = CAMERA_Z - z;
      if (away <= NEAR) return null;
      const [cardW, cardH] = cardWorldSize(cards[index]?.aspect ?? 1.6);
      const aspect = width / Math.max(height, 1);
      const effFocal = getEffFocal();
      const sx =
        ((Math.sin(angle) * (RADIUS + slot * RADIUS_STEP) * effFocal) /
          aspect /
          away) *
          0.5 +
        0.5;
      const sy = 0.5 - ((y * effFocal) / away) * 0.5;
      return {
        x: sx * width,
        y: sy * height,
        halfW: ((cardW * effFocal) / aspect / away) * 0.5 * width * 0.5,
        halfH: ((cardH * effFocal) / away) * 0.5 * height * 0.5,
        away,
      };
    };

    projectedFrontRectRef.current = () => {
      const frontIdx = ((Math.round(goal) % count) + count) % count;
      const at = projectCard(frontIdx);
      if (!at) return null;
      const rect = canvas.getBoundingClientRect();
      return new DOMRect(
        rect.left + at.x - at.halfW,
        rect.top + at.y - at.halfH,
        at.halfW * 2,
        at.halfH * 2,
      );
    };

    const pickCard = (px: number, py: number) => {
      let best = -1;
      let bestAway = Infinity;
      for (let i = 0; i < count; i++) {
        const at = projectCard(i);
        if (!at) continue;
        if (Math.abs(px - at.x) > at.halfW || Math.abs(py - at.y) > at.halfH)
          continue;
        if (at.away < bestAway) {
          bestAway = at.away;
          best = i;
        }
      }
      return best;
    };

    const onWheel = (event: WheelEvent) => {
      if (!activeStateRef.current.sheetLocked || activeStateRef.current.zoomedOpen) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      entrySpinDone = true;
      throwVel = 0;

      // Discrete mouse wheel notches advance directly by full slots -> zero snap-back stall;
      // high-frequency trackpad streams glide continuously then snap forward seamlessly.
      const gap = now - lastWheelAt;
      lastWheelAt = now;
      lastInput = now;
      if (Math.abs(event.deltaY) >= 75 && gap > 95) {
        goal = Math.round(goal) + Math.sign(event.deltaY);
        snapped = true;
      } else {
        goal += event.deltaY * WHEEL_SENS;
        snapped = false;
      }
      wakeLoop();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });

    stepRef.current = (by: number) => {
      entrySpinDone = true;
      throwVel = 0;
      goal = Math.round(goal) + by;
      lastInput = performance.now();
      snapped = true;
      wakeLoop();
    };

    let dragMode: "none" | "mouse" | "touch-undecided" | "touch-horiz" = "none";
    let dragStartX = 0;
    let dragStartY = 0;
    let dragLastX = 0;
    let dragLastY = 0;
    let dragLastTs = 0;
    let dragTravel = 0;
    let dragStepVel = 0;
    let activePointerId: number | null = null;

    const onEnter = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      cachedBox = { left: box.left, top: box.top };
      pointerX = event.clientX - cachedBox.left;
      pointerY = event.clientY - cachedBox.top;
      wakeLoop();
    };

    const onDown = (event: PointerEvent) => {
      if (activeStateRef.current.zoomedOpen) return;
      entrySpinDone = true;
      const box = canvas.getBoundingClientRect();
      cachedBox = { left: box.left, top: box.top };
      pointerX = event.clientX - cachedBox.left;
      pointerY = event.clientY - cachedBox.top;

      activePointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      dragLastX = event.clientX;
      dragLastY = event.clientY;
      dragLastTs = performance.now();
      dragTravel = 0;
      dragStepVel = 0;
      throwVel = 0;

      if (event.pointerType === "touch") {
        dragMode = "touch-undecided";
      } else {
        dragMode = "mouse";
        canvas.setPointerCapture(event.pointerId);
      }
      wakeLoop();
    };

    const onMove = (event: PointerEvent) => {
      const nx = event.clientX - cachedBox.left;
      const ny = event.clientY - cachedBox.top;
      pointerSpeed = Math.hypot(nx - pointerX, ny - pointerY);
      pointerX = nx;
      pointerY = ny;
      wakeLoop();

      if (dragMode === "none" || event.pointerId !== activePointerId) return;

      const now = performance.now();
      const dtDrag = Math.max(0.004, Math.min(0.05, (now - dragLastTs) / 1000));
      dragLastTs = now;

      const totalDx = event.clientX - dragStartX;
      const totalDy = event.clientY - dragStartY;
      const stepDx = event.clientX - dragLastX;
      const stepDy = event.clientY - dragLastY;
      dragLastX = event.clientX;
      dragLastY = event.clientY;

      if (dragMode === "touch-undecided") {
        if (Math.hypot(totalDx, totalDy) < 6) return;
        if (Math.abs(totalDx) > Math.abs(totalDy) * 1.15) {
          dragMode = "touch-horiz";
          try {
            canvas.setPointerCapture(event.pointerId);
          } catch {
            // ignore
          }
        } else {
          dragMode = "none";
          return;
        }
      }

      const deltaSlots =
        dragMode === "touch-horiz"
          ? -stepDx * DRAG_SENS
          : -(Math.abs(stepDx) > Math.abs(stepDy) ? stepDx : stepDy) * DRAG_SENS;

      dragTravel +=
        dragMode === "touch-horiz"
          ? Math.abs(stepDx)
          : Math.hypot(stepDx, stepDy);
      goal += deltaSlots;
      const instVel = clamp(deltaSlots / dtDrag, -12, 12);
      dragStepVel = dragStepVel * 0.62 + instVel * 0.38;
      lastInput = now;
      snapped = false;
    };

    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== activePointerId) return;
      const wasClick =
        (dragMode === "mouse" ||
          dragMode === "touch-undecided" ||
          dragMode === "touch-horiz") &&
        dragTravel < CLICK_SLOP;
      const wasDragging = dragMode === "mouse" || dragMode === "touch-horiz";
      dragMode = "none";
      activePointerId = null;

      if (wasClick) {
        throwVel = 0;
        const hit = pickCard(pointerX, pointerY);
        if (hit < 0) return;

        const frontIdx = ((Math.round(goal) % count) + count) % count;
        if (hit === frontIdx) {
          const at = projectCard(hit);
          const rect = canvas.getBoundingClientRect();
          const cardRect = at
            ? new DOMRect(
                rect.left + at.x - at.halfW,
                rect.top + at.y - at.halfH,
                at.halfW * 2,
                at.halfH * 2,
              )
            : null;
          activeStateRef.current.onOpenProject(items[hit]!, cardRect);
        } else {
          goal = hit + Math.round((goal - hit) / count) * count;
          snapped = true;
        }
        return;
      }

      if (wasDragging && performance.now() - dragLastTs < 95) {
        throwVel = Math.abs(dragStepVel) > 0.3 ? dragStepVel : 0;
      }
    };

    const onCancel = () => {
      dragMode = "none";
      activePointerId = null;
      throwVel = 0;
    };

    const onLeave = () => {
      pointerX = -1;
      pointerY = -1;
      hovered = -1;
      wakeLoop();
    };

    canvas.addEventListener("pointerenter", onEnter);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("pointerleave", onLeave);

    /** Velocity-preserving critically-damped spring for velvet card snapping */
    const stepSpring = (target: number, omega: number, dt: number) => {
      const diff = progress - target;
      const exp = Math.exp(-omega * dt);
      const temp = (progVel + omega * diff) * dt;
      progVel = (progVel - omega * temp) * exp;
      progress = target + (diff + temp) * exp;
    };

    const probe = loopProbe(HELIX_PROBE_KEY);

    const drawFrame = (rawNow: number, forceWarmup = false) => {
      if (disposed || !width || !height) return;
      const now = frameTime(rawNow);
      const dt =
        lastDrawMs > 0
          ? clamp((now - lastDrawMs) / 1000, 1 / 240, 0.04)
          : 1 / 60;
      lastDrawMs = now;

      if (nullHelix) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0.5, 0.5, 0.5, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        renderedFirstFrame = true;
        return;
      }

      const { twist: turn, rise: pitch } = settingsRef.current;

      const ready = Boolean(cards[0]?.texture) || cards.some((card) => card.texture);
      if (!forceWarmup && activeStateRef.current.sheetVisible && ready && !entryStart) {
        entryStart = now;
      }

      const elapsed = entryStart ? now - entryStart : 0;
      if (entryStart && !reduced && !isFrozen()) {
        const entryRevealDone = elapsed >= ENTRY_MS + count * ENTRY_STAGGER_MS;
        if (entryRevealDone) {
          entryOf.fill(0);
        } else {
          for (let rank = 0; rank < count; rank++) {
            const t = (elapsed - rank * ENTRY_STAGGER_MS) / ENTRY_MS;
            entryOf[order[rank]] = 1 - clamp(t, 0, 1);
          }
        }
      } else if (reduced || isFrozen() || forceWarmup) {
        entryOf.fill(0);
        entrySpinDone = true;
        if (forceWarmup) {
          progress = goal;
          progVel = 0;
        }
      }

      if (entryStart && !entrySpinDone && elapsed >= ENTRY_SPIN_MS) {
        entrySpinDone = true;
        progress = goal;
        progVel = 0;
      }

      const arriving =
        Boolean(entryStart) &&
        !entrySpinDone &&
        !reduced &&
        !isFrozen() &&
        ready &&
        elapsed < ENTRY_SPIN_MS;

      if (arriving) {
        const spin = clamp(elapsed / ENTRY_SPIN_MS, 0, 1);
        const eased = inOutCubic(spin);
        const prevP = progress;
        progress = goal - ENTRY_SPIN * (1 - eased);
        progVel = (progress - prevP) / dt;
      } else if (dragMode === "none" && Math.abs(throwVel) > 0.01) {
        goal += throwVel * dt;
        throwVel *= Math.exp(-2.2 * dt);
        lastInput = now;
        if (Math.abs(throwVel) < 0.45) {
          const bias = clamp(throwVel * 0.32, -0.45, 0.45);
          goal = Math.round(goal + bias);
          throwVel = 0;
          snapped = true;
        }
      } else if (
        dragMode === "none" &&
        Math.abs(throwVel) <= 0.01 &&
        !snapped &&
        now - lastInput > SNAP_IDLE_MS
      ) {
        const bias = clamp(progVel * 0.2, -0.42, 0.42);
        goal = Math.round(goal + bias);
        snapped = true;
      }

      const before = progress;
      if (!arriving) {
        if (reduced || isFrozen()) {
          progress = goal;
          progVel = 0;
        } else {
          const omega =
            dragMode !== "none"
              ? 18
              : Math.abs(throwVel) > 0.01
                ? 11
                : snapped
                  ? 5.2
                  : 9.5;
          stepSpring(goal, omega, dt);
        }
      }

      const velPerFrame = ((progress - before) / dt) * (1 / 60);
      const bendAlpha = 1 - Math.exp(-10 * dt);
      smoothedBend +=
        (clamp(velPerFrame, -BEND_MAX, BEND_MAX) - smoothedBend) * bendAlpha;

      const near = ((Math.round(progress) % count) + count) % count;
      if (near !== activeIdxLocal) {
        activeIdxLocal = near;
        setActive(near);
      }

      const isCoasting =
        dragMode !== "none" ||
        Math.abs(throwVel) > 0.05 ||
        Math.abs(progVel) > 0.18;
      if (isCoasting) {
        hovered = -1;
      } else if (pointerX >= 0 && pointerSpeed < HOVER_SETTLE) {
        hovered = pickCard(pointerX, pointerY);
      }
      pointerSpeed *= Math.exp(-12 * dt);

      const hoverInRate = 1 - Math.exp(-7 * dt);
      const hoverOutRate = 1 - Math.exp(-5 * dt);
      let hoverSettled = true;
      for (let i = 0; i < count; i++) {
        const wantHover = i === hovered ? 1 : 0;
        hover[i] +=
          (wantHover - hover[i]) * (wantHover > hover[i] ? hoverInRate : hoverOutRate);
        if (Math.abs(wantHover - hover[i]) > 0.002) {
          hoverSettled = false;
        }
      }

      const entrySettled =
        entrySpinDone &&
        (!entryStart || elapsed >= ENTRY_MS + count * ENTRY_STAGGER_MS);
      const springSettled =
        snapped &&
        dragMode === "none" &&
        Math.abs(throwVel) <= 0.01 &&
        Math.abs(progress - goal) < 0.0008 &&
        Math.abs(progVel) < 0.001 &&
        Math.abs(smoothedBend) < 0.0005;
      if (entrySettled && springSettled && hoverSettled && pointerSpeed < 0.05) {
        progress = goal;
        progVel = 0;
        smoothedBend = 0;
        needsFrame = false;
      } else {
        needsFrame = true;
      }

      for (let i = 0; i < count; i++) {
        const s = slotOf(i, progress);
        const angle = s * turn;
        const z = Math.cos(angle) * (RADIUS + s * RADIUS_STEP);
        drawOrder[i].idx = i;
        drawOrder[i].slot = s;
        drawOrder[i].away = CAMERA_Z - z;
      }
      drawOrder.sort((a, b) => b.away - a.away);

      // Single crisp pass directly onto the canvas (zero blur, clean depth taper)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (!cardProgram || !cardU) return;

      gl.useProgram(cardProgram);
      gl.bindVertexArray(cardMesh);
      gl.uniform1f(cardU("uAngleStep"), turn);
      gl.uniform1f(cardU("uPitch"), pitch * CARD_BASE_H);
      gl.uniform1f(cardU("uVelocity"), smoothedBend);
      gl.uniform1f(cardU("uFocal"), getEffFocal());
      gl.uniform1f(cardU("uAspect"), width / height);
      gl.uniform3fv(cardU("uBackground"), KOZO_BG_RGB);
      gl.uniform1i(cardU("uMap"), 0);
      gl.activeTexture(gl.TEXTURE0);

      for (let k = 0; k < count; k++) {
        const { idx: i, slot } = drawOrder[k]!;
        const card = cards[i];
        if (!card?.texture) continue;
        const [cardW, cardH] = cardWorldSize(card.aspect);
        gl.bindTexture(gl.TEXTURE_2D, card.texture);
        gl.uniform1f(cardU("uSlot"), slot);
        gl.uniform2f(cardU("uCard"), cardW, cardH);
        gl.uniform1f(cardU("uHover"), hover[i]);
        gl.uniform1f(cardU("uEntry"), entryOf[i]);
        gl.drawArrays(gl.TRIANGLES, 0, cardVertexCount);
      }

      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);
      renderedFirstFrame = true;
    };

    const stopWarmup = registerWarmup(
      "projects-helix",
      async (ctx) => {
        ctx.handoff();
        const [programOk] = await Promise.all([
          programReady,
          Promise.all(
            images.map(async (img, idx) => {
              if (disposed) return;
              try {
                if (!img.complete) {
                  await new Promise<void>((res) => {
                    const done = () => res();
                    img.addEventListener("load", done, { once: true });
                    img.addEventListener("error", done, { once: true });
                  });
                }
                if (typeof img.decode === "function") {
                  await img.decode().catch(() => {});
                }
                uploadImage(idx, img);
              } catch {
                // skip broken image
              }
            }),
          ),
        ]);
        if (programOk && !disposed && width > 0 && height > 0 && !renderedFirstFrame) {
          drawFrame(frameTime(performance.now()), true);
        }
      },
      HELIX_WARMUP_ORDER,
    );

    const isLoopAllowed = () =>
      !disposed &&
      !document.hidden &&
      Boolean(cardProgram || nullHelix) &&
      inViewport &&
      activeStateRef.current.sheetVisible &&
      !activeStateRef.current.zoomedOpen &&
      (needsFrame || !renderedFirstFrame);

    const tick = (now: number) => {
      const t0 = probe.begin();
      rafId = 0;
      if (!isLoopAllowed()) {
        lastDrawMs = 0;
        probe.setActive(false);
        probe.end(t0, false);
        return;
      }
      drawFrame(now);
      if (isLoopAllowed()) {
        rafId = requestAnimationFrame(tick);
      } else {
        lastDrawMs = 0;
        probe.setActive(false);
      }
      probe.end(t0, true);
    };

    const syncLoop = () => {
      if (isLoopAllowed()) {
        if (!rafId) {
          lastDrawMs = 0;
          probe.setActive(true);
          rafId = requestAnimationFrame(tick);
        }
      } else {
        lastDrawMs = 0;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        probe.setActive(false);
      }
    };
    syncLoopRef.current = syncLoop;

    const io = new IntersectionObserver(
      (entries) => {
        inViewport = Boolean(entries[entries.length - 1]?.isIntersecting);
        syncLoop();
      },
      { threshold: 0 },
    );
    io.observe(canvas);

    const onVisibility = () => syncLoop();
    document.addEventListener("visibilitychange", onVisibility);

    const pollProgram = () => {
      programPollTimer = null;
      if (disposed || cardProgram) return;
      if (
        !parallelExt ||
        gl.getProgramParameter(
          pendingProgram.program,
          parallelExt.COMPLETION_STATUS_KHR,
        )
      ) {
        completeProgramLink();
      } else {
        programPollTimer = setTimeout(pollProgram, 4);
      }
    };
    if (!parallelExt) {
      completeProgramLink();
    } else {
      programPollTimer = setTimeout(pollProgram, 4);
    }

    syncLoop();

    return () => {
      disposed = true;
      if (programPollTimer !== null) {
        clearTimeout(programPollTimer);
        programPollTimer = null;
      }
      programReadyResolve?.(false);
      stopWarmup();
      probe.setActive(false);
      if (rafId) cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("pointerleave", onLeave);
      for (const image of images) image.onload = null;
      for (const card of cards) if (card.texture) gl.deleteTexture(card.texture);
      gl.deleteBuffer(cardBuffer);
      gl.deleteVertexArray(cardMesh);
      if (cardProgram) {
        gl.deleteProgram(cardProgram);
      } else {
        gl.deleteShader(pendingProgram.vs);
        gl.deleteShader(pendingProgram.fs);
        gl.deleteProgram(pendingProgram.program);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey, count, reduced, softwareTier]);

  const activeProject = items[active] ?? items[0];
  const useFallback = (softwareTier && !layerNull("projects-sheet")) || glFailed;

  if (useFallback) {
    return (
      <div
        aria-roledescription="carousel"
        aria-label="Projects Carousel"
        className="relative w-full"
      >
        <ul className="flex max-h-[560px] snap-y snap-mandatory flex-col gap-5 overflow-y-auto pr-2">
          {items.map((entry) => (
            <li key={entry.name} className="shrink-0 snap-center">
              <button
                type="button"
                onClick={(e) =>
                  onOpenProject(entry, e.currentTarget.getBoundingClientRect())
                }
                className="group block w-full cursor-pointer text-left focus-visible:outline-none"
              >
                {entry.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={getOptimizedProjectImage(entry.image, 1080)}
                    alt={entry.name}
                    loading="lazy"
                    className="block h-auto max-h-[300px] w-auto max-w-full rounded-[2px] object-contain"
                  />
                )}
                <div className="mt-2">
                  <span
                    className="text-[19px] leading-tight text-[#13202E]"
                    style={{ fontFamily: FONT_DISPLAY }}
                  >
                    {entry.name}
                  </span>
                </div>
                <p
                  className="mt-0.5 max-w-[44ch] text-[13px] leading-snug text-[#4B5560]"
                  style={{ fontFamily: FONT_SANS }}
                >
                  {entry.line}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div
      aria-roledescription="carousel"
      aria-label="Projects Spiral"
      className="relative flex w-full flex-col"
    >
      <div className="relative h-[60vh] min-h-[430px] max-h-[760px] w-full md:h-[min(74vh,760px)]">
        <canvas
          ref={canvasRef}
          data-perf-null="projects-sheet"
          tabIndex={0}
          role="listbox"
          aria-label="Projects"
          aria-activedescendant={`dither-helix-${active}`}
          className="absolute inset-0 h-full w-full cursor-grab touch-pan-y bg-transparent outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#13202E]/40 active:cursor-grabbing"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowRight") {
              stepRef.current(1);
            } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
              stepRef.current(-1);
            } else if (event.key === "Enter" || event.key === " ") {
              if (activeProject) {
                onOpenProject(activeProject, projectedFrontRectRef.current());
              }
            } else {
              return;
            }
            event.preventDefault();
          }}
        />

        <ul className="sr-only">
          {items.map((item, i) => (
            <li
              key={item.name}
              id={`dither-helix-${i}`}
              role="option"
              aria-selected={i === active}
            >
              {item.name} — {item.line}
            </li>
          ))}
        </ul>
      </div>

      {/* Restrained editorial caption tucked right beneath the taller spiral */}
      {activeProject ? (
        <div className="mt-1.5 flex justify-start md:pl-2">
          <button
            type="button"
            onClick={() =>
              onOpenProject(activeProject, projectedFrontRectRef.current())
            }
            className="group inline-block max-w-[46ch] cursor-pointer text-left focus-visible:outline-none focus-visible:underline focus-visible:decoration-[#13202E]/45 focus-visible:underline-offset-4"
          >
            <h3
              className="text-[clamp(1.15rem,1.45vw,1.38rem)] leading-[1.15] tracking-[-0.015em] text-[#13202E] transition-transform duration-300 ease-out group-hover:translate-x-0.5"
              style={{ fontFamily: FONT_DISPLAY, fontWeight: 400 }}
            >
              {activeProject.name}
            </h3>
            <p
              className="mt-1 line-clamp-1 text-[13px] leading-[1.45] text-[#4B5560] transition-colors duration-200 group-hover:text-[#13202E]"
              style={{ fontFamily: FONT_SANS }}
            >
              {activeProject.line}
            </p>
          </button>
        </div>
      ) : null}
    </div>
  );
}
