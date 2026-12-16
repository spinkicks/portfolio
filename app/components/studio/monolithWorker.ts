/// <reference lib="webworker" />

import * as THREE from "three";
import { detectGpuTierFromContext, type GpuTier } from "./gpuTier";
import {
  createVitrineChassis,
  type VitrineChassisHandle,
} from "./monolithScene/vitrineChassis";
import {
  populateBotanicalDioramasStaged,
  type StagedDioramasHandle,
} from "./monolithScene/botanicalDioramas";
import { NOOP_PROBE, type LoopProbe } from "./core/perfCore";
import { createWorkerPerf, type WorkerPerf } from "./core/perfWorker";
import { frameDt, frameTime, isFrozen, layerNull, NULL_FILL, type TestHooks } from "./core/testHooksCore";
import { holdForHooks } from "./core/testHooksWorker";
import { warmMessage, type WarmResult } from "./core/warmMessage";
import { hideParallelCompileOn } from "./core/noParallelCompile";

export type MonolithWorkerIn =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      origin?: string;
      width: number;
      height: number;
      dpr: number;
      gpuTier?: GpuTier;
      /** Present (true) only under `?perf`. */
      perf?: boolean;
      /** Present only when a P0-05 test parameter is set. */
      hooks?: TestHooks;
      /** Present (true) only under `?scissorProbe=1`: unrevealed rows are painted magenta. */
      scissorProbe?: boolean;
      /** Present (true) only under `?noParallelCompile=1`: behave as without KHR_parallel_shader_compile. */
      noParallelCompile?: boolean;
    }
  | {
      type: "textures";
      bitmaps: ImageBitmap[];
    }
  | {
      type: "cloudTextures";
      bitmaps: ImageBitmap[];
    }
  | {
      type: "resize";
      width: number;
      height: number;
      dpr: number;
    }
  | {
      type: "scroll";
      targetAngleY: number;
    }
  | {
      type: "pointer";
      nx: number;
      ny: number;
    }
  | {
      type: "drag";
      dragging: boolean;
      deltaX?: number;
    }
  | {
      type: "visibility";
      inView: boolean;
    }
  | {
      /** Rows the wave has revealed: CSS px from the canvas bottom, 0 = none, "all" = every row. */
      type: "reveal";
      revealPx: number | "all";
    }
  | {
      /**
       * The page has sent every texture bitmap it ever will (or gave up on them):
       * once those are applied and drawn, the worker can report warm.
       */
      type: "assetsSettled";
    }
  | {
      type: "dispose";
    };

/**
 * Instant (<0.2ms) luminous museum daylight + crisp studio skylight reflection map
 * for the sunlit botanical dioramas inside the optical crystal vitrine.
 */
function createGalleryDaylightEnvMap(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const data = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);

      let r = 98 + v * 92;
      let g = 96 + v * 92;
      let b = 94 + v * 94;

      const topStrip = Math.max(0, 1 - Math.abs(v - 0.88) / 0.16);
      const topVal = Math.pow(topStrip, 1.5) * 125;
      r += topVal;
      g += topVal;
      b += topVal;

      const dxL = Math.min(Math.abs(u - 0.22), 1 - Math.abs(u - 0.22));
      const dyL = Math.abs(v - 0.62);
      const leftBox = Math.max(0, 1 - Math.hypot(dxL / 0.18, dyL / 0.28));
      const leftVal = Math.pow(leftBox, 1.4) * 155;
      r += leftVal;
      g += leftVal * 0.94;
      b += leftVal * 0.84;

      const dxR = Math.min(Math.abs(u - 0.78), 1 - Math.abs(u - 0.78));
      const dyR = Math.abs(v - 0.56);
      const rightBox = Math.max(0, 1 - Math.hypot(dxR / 0.14, dyR / 0.28));
      const rightVal = Math.pow(rightBox, 1.6) * 84;
      r += rightVal * 0.86;
      g += rightVal * 0.95;
      b += rightVal;

      const horizonDark = Math.max(0, 1 - Math.abs(v - 0.34) / 0.18);
      const darkCut = Math.pow(horizonDark, 1.5) * 76;
      r -= darkCut;
      g -= darkCut * 1.02;
      b -= darkCut * 1.06;

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createTerrariumShadowTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.hypot(dx, dy) * 2;
      let a = 0;
      if (d < 1) {
        const t = 1 - d;
        a = Math.pow(t, 2.4) * 0.26;
      }
      const idx = (y * size + x) * 4;
      data[idx] = 8;
      data[idx + 1] = 18;
      data[idx + 2] = 24;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let monolithGroup: THREE.Group | null = null;

let chassis: VitrineChassisHandle | null = null;
let dioramas: StagedDioramasHandle | null = null;
let shadowMesh: THREE.Mesh | null = null;

let galleryEnvTex: THREE.DataTexture | null = null;
let shadowTex: THREE.DataTexture | null = null;
let shadowGeo: THREE.BufferGeometry | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;
const textTextures: THREE.Texture[] = [];
const cloudTextures: THREE.Texture[] = [];

let canvasRef: OffscreenCanvas | null = null;
let sceneCompiled = false;
/** Chambers 1 to 3 are built, compiled and drawn once (`stageRemainingChambers` finished). */
let chambersStaged = false;
/** The page has sent all the texture bitmaps it will send. */
let assetsSettled = false;
let warmReported = false;
const warmPixel = new Uint8Array(4);
let contextLost = false;
let initGen = 0;
let pendingTextBitmaps: ImageBitmap[] | null = null;
let pendingCloudBitmaps: ImageBitmap[] | null = null;
let canvasW = 760;
let canvasH = 760;
let canvasDpr = 1;
let rafId = 0;
let disposed = false;
let inView = false;
/** CSS px the wave has revealed from the canvas bottom (0 = nothing, so no loop) or "all". */
let revealPx: number | "all" = 0;
let scissorProbe = false;
let noParallelCompile = false;
let targetAngleY = -0.28;
let currentAngleY = -0.28;
let dragOffsetY = 0;
let dragVelY = 0;
let dragging = false;
let pointerX = 0;
let pointerY = 0;
let smoothPtrX = 0;
let smoothPtrY = 0;
let prevTime = 0;
let lastDrawNow = 0;
let gpuTier: GpuTier = "high";
let perf: WorkerPerf | null = null;
let tickProbe: LoopProbe = NOOP_PROBE;

function getMonolithDprCap(): number {
  return gpuTier === "software" ? 0.55 : gpuTier === "low" ? 1.0 : 1.25;
}

/** `?only=terrarium&null=1` (P0-05): `renderer.clear()` to `NULL_FILL` instead of the scene. */
let nullFill = false;

/** In the visible range with at least one revealed row: the loop runs and draws. */
function isDrawing(): boolean {
  return inView && revealPx !== 0;
}

function present(r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera) {
  if (nullFill) {
    r.setClearColor(new THREE.Color(NULL_FILL), 1);
    r.clear();
    return;
  }
  r.render(s, c);
}

/** One frame of the loop: only the rows the wave has revealed (scissor), or all rows. */
function presentRevealed(r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera) {
  if (nullFill || revealPx === "all" || revealPx >= canvasH) {
    present(r, s, c);
    return;
  }
  if (scissorProbe) {
    r.setScissorTest(false);
    r.setClearColor(0xff00ff, 1);
    r.clear();
    r.setClearColor(0x000000, 0);
  }
  // Three floors the scissor in device px; one extra CSS px keeps the last row.
  r.setScissor(0, 0, canvasW, Math.min(canvasH, revealPx + 1));
  r.setScissorTest(true);
  r.render(s, c);
  r.setScissorTest(false);
}

function renderOnce() {
  if (!renderer || !scene || !camera || !sceneCompiled || contextLost) return;
  present(renderer, scene, camera);
}

function reportWarm(result: WarmResult) {
  if (warmReported) return;
  warmReported = true;
  self.postMessage(warmMessage("terrarium", result));
}

/**
 * Warm means: scene and all four chambers compiled, every texture the page sends
 * uploaded, a real draw submitted and forced to completion (a one-pixel read), so
 * the driver's lazy first-use work is over before the loader reports ready. Once.
 */
const CLOUD_TEXTURE_PATHS = [
  "/monolith/cloud-puff-a.webp",
  "/monolith/cloud-puff-b.webp",
  "/monolith/cloud-wisp-c.webp",
] as const;

let workerCloudsSettled = true;

function startWorkerCloudFetch(origin: string, gen: number) {
  workerCloudsSettled = false;
  void Promise.all(
    CLOUD_TEXTURE_PATHS.map(async (p) => {
      const res = await fetch(`${origin}${p}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      return createImageBitmap(blob, {
        imageOrientation: "flipY",
        premultiplyAlpha: "none",
      });
    })
  )
    .then((bitmaps) => {
      if (disposed || gen !== initGen) {
        for (const b of bitmaps) b.close();
        return;
      }
      applyCloudTextures(bitmaps);
      workerCloudsSettled = true;
      tryWarm();
    })
    .catch(() => {
      if (disposed || gen !== initGen) return;
      workerCloudsSettled = true;
      tryWarm();
    });
}

function tryWarm() {
  if (
    warmReported ||
    disposed ||
    contextLost ||
    !renderer ||
    !scene ||
    !camera ||
    !sceneCompiled ||
    !chambersStaged ||
    !assetsSettled ||
    !workerCloudsSettled ||
    pendingTextBitmaps ||
    pendingCloudBitmaps
  ) {
    return;
  }
  const t0 = perf ? performance.now() : 0;
  renderOnce();
  const gl = renderer.getContext();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, warmPixel);
  if (perf) perf.task("terrarium:warm-finish", performance.now() - t0);
  reportWarm({ ok: true });
}

function updateCameraDistance() {
  if (!camera) return;
  camera.position.set(0, 0.04, canvasW < 520 ? 9.4 : 8.15);
  camera.updateProjectionMatrix();
}

function tick(now: number) {
  const t0 = tickProbe.begin();
  if (
    disposed ||
    !isDrawing() ||
    !sceneCompiled ||
    contextLost ||
    !renderer ||
    !scene ||
    !camera ||
    !monolithGroup
  ) {
    rafId = 0;
    tickProbe.setActive(false);
    tickProbe.end(t0, false);
    return;
  }

  const minInterval =
    gpuTier === "software" ? 62 : gpuTier === "low" ? 32 : 15.5;
  if (lastDrawNow > 0 && now - lastDrawNow < minInterval) {
    rafId = self.requestAnimationFrame(tick);
    tickProbe.end(t0, false);
    return;
  }
  lastDrawNow = now;

  const dt = frameDt(Math.max(0.001, Math.min((now - prevTime) * 0.001, 0.06)));
  prevTime = now;
  // `?freeze` (P0-05): springs snap to their targets, no spin tilt.
  const frozen = isFrozen();

  if (!dragging) {
    dragOffsetY += dragVelY;
    dragVelY *= Math.exp(-dt * 6.5);
    dragOffsetY *= Math.exp(-dt * 2.2);
  }

  const desiredY = targetAngleY + dragOffsetY;
  const follow = frozen ? 1 : 1 - Math.exp(-dt * 9.0);
  const prevY = currentAngleY;
  currentAngleY += (desiredY - currentAngleY) * follow;
  const spinVel = frozen ? 0 : (currentAngleY - prevY) / Math.max(dt, 0.008);

  const ptrFollow = frozen ? 1 : 1 - Math.exp(-dt * 6.5);
  smoothPtrX += (pointerX - smoothPtrX) * ptrFollow;
  smoothPtrY += (pointerY - smoothPtrY) * ptrFollow;

  const tSec = frameTime(now) * 0.001;
  const viewAngleY = currentAngleY + smoothPtrX * 0.14;
  monolithGroup.rotation.y = viewAngleY;
  monolithGroup.rotation.x =
    0.035 +
    smoothPtrY * 0.085 +
    Math.max(-0.08, Math.min(0.08, spinVel * 0.01));
  monolithGroup.rotation.z =
    Math.max(-0.05, Math.min(0.05, -spinVel * 0.007)) - smoothPtrX * 0.022;

  const bob = gpuTier === "software" ? 0 : Math.sin(tSec * 1.35) * 0.045;
  monolithGroup.position.y = bob;
  if (shadowMesh) {
    shadowMesh.rotation.z = -viewAngleY;
    const shadowScale = 1 - bob * 0.5;
    shadowMesh.scale.set(shadowScale, shadowScale, 1);
  }

  chassis?.update(tSec, viewAngleY);
  dioramas?.update(tSec, dt);

  presentRevealed(renderer, scene, camera);

  if (
    gpuTier === "software" &&
    !dragging &&
    Math.abs(desiredY - currentAngleY) < 0.002 &&
    Math.abs(dragVelY) < 0.002 &&
    Math.abs(pointerX - smoothPtrX) < 0.005 &&
    Math.abs(pointerY - smoothPtrY) < 0.005
  ) {
    rafId = 0;
    tickProbe.setActive(false);
    tickProbe.end(t0, true);
    return;
  }

  rafId = self.requestAnimationFrame(tick);
  tickProbe.end(t0, true);
}

function startLoop() {
  if (
    !rafId &&
    !disposed &&
    isDrawing() &&
    sceneCompiled &&
    !contextLost &&
    renderer
  ) {
    prevTime = performance.now();
    lastDrawNow = 0;
    rafId = self.requestAnimationFrame(tick);
    tickProbe.setActive(true);
  }
}

function stopLoop() {
  if (rafId) {
    self.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  tickProbe.setActive(false);
}

function onContextLost(e: Event) {
  e.preventDefault();
  contextLost = true;
  stopLoop();
  // Before the first warm draw nothing will ever finish: let the loader go on and log it.
  reportWarm({ ok: false, reason: "WebGL context lost" });
}

function onContextRestored() {
  contextLost = false;
  if (!disposed && canvasRef) {
    void initScene(canvasRef, canvasW, canvasH, canvasDpr);
  }
}

function nextWorkerFrame(): Promise<void> {
  return new Promise((resolve) => {
    self.requestAnimationFrame(() => resolve());
  });
}

async function stageRemainingChambers(gen: number) {
  for (const idx of [1, 2, 3] as const) {
    await nextWorkerFrame();
    if (
      disposed ||
      contextLost ||
      gen !== initGen ||
      !renderer ||
      !scene ||
      !camera ||
      !dioramas
    ) {
      return;
    }
    const chamberRoot = dioramas.buildChamber(idx);
    if (!chamberRoot) continue;
    if (typeof renderer.compileAsync === "function") {
      await renderer.compileAsync(chamberRoot, camera, scene);
    } else {
      renderer.compile(chamberRoot, camera, scene);
    }
    if (disposed || contextLost || gen !== initGen) return;
    // Warm frame (upload, first draw) while nothing is drawn yet, so the wave reveals a ready chamber.
    if (!isDrawing()) {
      renderOnce();
    }
  }
  if (disposed || gen !== initGen) return;
  chambersStaged = true;
  tryWarm();
}

function cleanupSceneResources() {
  stopLoop();
  if (monolithGroup && chassis) {
    monolithGroup.remove(chassis.group);
  }
  if (scene && shadowMesh) {
    scene.remove(shadowMesh);
  }
  dioramas?.dispose();
  dioramas = null;
  chassis?.dispose();
  chassis = null;
  shadowMesh = null;
  monolithGroup = null;

  for (const t of textTextures) t.dispose();
  textTextures.length = 0;

  for (const t of cloudTextures) t.dispose();
  cloudTextures.length = 0;

  shadowGeo?.dispose();
  shadowGeo = null;
  shadowMat?.dispose();
  shadowMat = null;
  shadowTex?.dispose();
  shadowTex = null;
  galleryEnvTex?.dispose();
  galleryEnvTex = null;
  renderer?.dispose();
  renderer = null;
  scene = null;
  camera = null;
}

async function initScene(
  canvas: OffscreenCanvas,
  width: number,
  height: number,
  dpr: number
) {
  const gen = ++initGen;
  const perfT0 = perf ? performance.now() : 0;
  cleanupSceneResources();
  canvasRef = canvas;
  canvasW = Math.max(1, width);
  canvasH = Math.max(1, height);
  canvasDpr = dpr;
  sceneCompiled = false;
  chambersStaged = false;

  try {
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    if (noParallelCompile) hideParallelCompileOn(canvas);
    renderer = new THREE.WebGLRenderer({
      canvas: canvas as unknown as HTMLCanvasElement,
      alpha: true,
      antialias: gpuTier === "high",
      powerPreference: "high-performance",
    });
    const rawGl = renderer.getContext();
    const detected = detectGpuTierFromContext(rawGl);
    if (detected === "software" || (detected === "low" && gpuTier === "high")) {
      gpuTier = detected;
    }
    renderer.setPixelRatio(Math.min(dpr || 1, getMonolithDprCap()));
    renderer.setSize(canvasW, canvasH, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene = new THREE.Scene();

    galleryEnvTex = createGalleryDaylightEnvMap();
    scene.environment = galleryEnvTex;
    scene.environmentIntensity = 1.1;

    camera = new THREE.PerspectiveCamera(
      33,
      canvasW / canvasH,
      0.1,
      40
    );
    updateCameraDistance();

    const ambientLight = new THREE.HemisphereLight(0xfffaf0, 0x48523e, 0.88);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff0d0, 2.75);
    keyLight.position.set(-4.2, 5.4, 6.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd6ebff, 1.12);
    rimLight.position.set(5.4, 2.6, -3.2);
    scene.add(rimLight);

    const frontFill = new THREE.DirectionalLight(0xfff5e2, 0.52);
    frontFill.position.set(1.2, 0.8, 5.4);
    scene.add(frontFill);

    monolithGroup = new THREE.Group();
    monolithGroup.rotation.y = currentAngleY;
    monolithGroup.rotation.x = 0.035;
    scene.add(monolithGroup);

    // Build crystal vitrine chassis + dioramas. While hidden (under the loader), build all
    // 4 chambers upfront so a single batched `compileAsync(scene, camera)` compiles every
    // program in parallel on the GPU driver instead of 4 sequential compile/render barriers.
    const batchAllChambers = !isDrawing();
    chassis = createVitrineChassis();
    monolithGroup.add(chassis.group);
    dioramas = populateBotanicalDioramasStaged(chassis.alcoveRoots);
    if (batchAllChambers) {
      dioramas.buildChamber(1);
      dioramas.buildChamber(2);
      dioramas.buildChamber(3);
    }
    chassis.update(0, currentAngleY);

    shadowTex = createTerrariumShadowTexture();
    shadowGeo = new THREE.PlaneGeometry(3.9, 3.9);
    shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI * 0.5;
    shadowMesh.position.set(0, -2.04, 0);
    scene.add(shadowMesh);

    if (typeof renderer.compileAsync === "function") {
      await renderer.compileAsync(scene, camera);
    } else {
      renderer.compile(scene, camera);
    }
    if (disposed || gen !== initGen) return;

    sceneCompiled = true;
    // Sync any resize or texture uploads that arrived while shaders compiled asynchronously
    renderer.setPixelRatio(Math.min(canvasDpr || 1, getMonolithDprCap()));
    renderer.setSize(canvasW, canvasH, false);
    camera.aspect = canvasW / canvasH;
    updateCameraDistance();

    if (pendingTextBitmaps) {
      const bmps = pendingTextBitmaps;
      pendingTextBitmaps = null;
      applyTextOverlays(bmps);
    }
    if (pendingCloudBitmaps) {
      const bmps = pendingCloudBitmaps;
      pendingCloudBitmaps = null;
      applyCloudTextures(bmps);
    }

    // Wall time from init to compiled scene, async shader compile included.
    if (perf) perf.task("terrarium:scene-build", performance.now() - perfT0);
    if (isDrawing()) {
      renderOnce();
      startLoop();
    }

    if (batchAllChambers) {
      chambersStaged = true;
      tryWarm();
    } else {
      renderOnce();
      // Phase 2: stage Chambers 1, 2, 3 across non-blocking background frames
      stageRemainingChambers(gen).catch((error: unknown) => {
        reportWarm({ ok: false, reason: `chamber build failed: ${describeError(error)}` });
      });
    }
  } catch (error) {
    sceneCompiled = false;
    reportWarm({ ok: false, reason: `scene build failed: ${describeError(error)}` });
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function applyTextOverlays(bitmaps: ImageBitmap[]) {
  if (disposed) {
    for (const b of bitmaps) b.close();
    return;
  }
  const mats = chassis?.textMaterials;
  if (!renderer || !mats || !sceneCompiled) {
    if (pendingTextBitmaps) {
      for (const b of pendingTextBitmaps) b.close();
    }
    pendingTextBitmaps = bitmaps;
    return;
  }
  const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);

  for (const t of textTextures) t.dispose();
  textTextures.length = 0;

  bitmaps.forEach((bmp, idx) => {
    const tex = new THREE.Texture(bmp);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.flipY = false;
    tex.needsUpdate = true;
    textTextures.push(tex);
    const mat = mats[idx];
    if (mat) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
  });

  if (scene && camera) {
    renderOnce();
  }
}

function applyCloudTextures(bitmaps: ImageBitmap[]) {
  if (disposed) {
    for (const b of bitmaps) b.close();
    return;
  }
  if (!renderer || !chassis || !sceneCompiled) {
    if (pendingCloudBitmaps) {
      for (const b of pendingCloudBitmaps) b.close();
    }
    pendingCloudBitmaps = bitmaps;
    return;
  }
  const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);

  for (const t of cloudTextures) t.dispose();
  cloudTextures.length = 0;

  for (const bmp of bitmaps) {
    const tex = new THREE.Texture(bmp);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = maxAniso;
    tex.flipY = false;
    tex.needsUpdate = true;
    cloudTextures.push(tex);
  }

  chassis.setCloudTextures(cloudTextures);

  if (scene && camera) {
    renderOnce();
  }
}

function disposeAll() {
  disposed = true;
  ++initGen;
  sceneCompiled = false;
  if (canvasRef) {
    canvasRef.removeEventListener("webglcontextlost", onContextLost);
    canvasRef.removeEventListener("webglcontextrestored", onContextRestored);
    canvasRef = null;
  }
  if (pendingTextBitmaps) {
    for (const b of pendingTextBitmaps) b.close();
    pendingTextBitmaps = null;
  }
  if (pendingCloudBitmaps) {
    for (const b of pendingCloudBitmaps) b.close();
    pendingCloudBitmaps = null;
  }
  cleanupSceneResources();
}

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope;

if (isDedicatedWorker) {
  self.onmessage = (e: MessageEvent<MonolithWorkerIn>) => {
    const msg = e.data;
    if (perf && perf.handle(msg)) return;
    switch (msg.type) {
      case "init":
        if (holdForHooks(msg.hooks, e)) return;
        nullFill = layerNull("terrarium");
        scissorProbe = msg.scissorProbe === true;
        noParallelCompile = msg.noParallelCompile === true;
        if (msg.perf && !perf) {
          perf = createWorkerPerf("monolith", (m) => self.postMessage(m));
          tickProbe = perf.loopProbe({ id: "terrarium:tick", layer: "terrarium" });
          perf.setDescribe(() => ({
            active: rafId !== 0,
            tier: gpuTier,
            canvas: canvasRef ? { w: canvasRef.width, h: canvasRef.height } : null,
            cssWidth: canvasW,
            cssHeight: canvasH,
            dpr: canvasDpr,
            dprCap: getMonolithDprCap(),
            cadenceMs: gpuTier === "software" ? 62 : gpuTier === "low" ? 32 : 15.5,
            inView,
            revealPx,
            sceneCompiled,
            contextLost,
          }));
        }
        gpuTier = msg.gpuTier ?? "high";
        if (msg.origin) {
          startWorkerCloudFetch(msg.origin, initGen + 1);
        }
        void initScene(msg.canvas, msg.width, msg.height, msg.dpr);
        break;
      case "textures":
        applyTextOverlays(msg.bitmaps);
        tryWarm();
        break;
      case "cloudTextures":
        applyCloudTextures(msg.bitmaps);
        tryWarm();
        break;
      case "assetsSettled":
        assetsSettled = true;
        tryWarm();
        break;
      case "resize":
        canvasW = Math.max(1, msg.width);
        canvasH = Math.max(1, msg.height);
        canvasDpr = msg.dpr;
        if (renderer && camera && sceneCompiled) {
          renderer.setPixelRatio(Math.min(msg.dpr || 1, getMonolithDprCap()));
          renderer.setSize(canvasW, canvasH, false);
          camera.aspect = canvasW / canvasH;
          updateCameraDistance();
          if (isDrawing()) renderOnce();
        }
        break;
      case "scroll":
        targetAngleY = msg.targetAngleY;
        if (!rafId && isDrawing() && sceneCompiled) startLoop();
        break;
      case "pointer":
        pointerX = msg.nx;
        pointerY = msg.ny;
        if (!rafId && isDrawing() && sceneCompiled && gpuTier === "software") {
          startLoop();
        }
        break;
      case "drag":
        dragging = msg.dragging;
        if (dragging && typeof msg.deltaX === "number") {
          dragOffsetY += msg.deltaX * 0.0095;
          dragVelY = msg.deltaX * 0.008;
        } else if (dragging) {
          dragVelY = 0;
        }
        if (!rafId && isDrawing() && sceneCompiled) startLoop();
        break;
      case "visibility":
        inView = msg.inView;
        if (isDrawing()) startLoop();
        else stopLoop();
        break;
      case "reveal":
        revealPx = msg.revealPx;
        if (isDrawing()) startLoop();
        else stopLoop();
        break;
      case "dispose":
        disposeAll();
        break;
    }
  };
}
