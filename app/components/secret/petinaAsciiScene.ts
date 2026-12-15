/**
 * High-speed full-viewport WebGL2 colored-ASCII playback engine for pre-baked
 * real Chiikawa / Hachiware Pajama Parties frames (`/secret/petina-frames.png`).
 *
 * Packs 320 frames at 240x96 cells in a 16x20 lossless RGBA PNG (`3840x1920`).
 * Uploads once to GPU memory and draws a single fullscreen triangle per frame
 * with zero per-frame CPU classification, plus Canvas2D fallback.
 */

export const PETINA_FRAMES_SRC = "/secret/petina-frames.png";
export const PETINA_FRAME_COLS = 240;
export const PETINA_FRAME_ROWS = 96;
export const PETINA_SHEET_COLS = 16;
export const PETINA_SHEET_ROWS = 20;
export const PETINA_TOTAL_FRAMES = PETINA_SHEET_COLS * PETINA_SHEET_ROWS;
export const PETINA_FPS = 24;

// Exact 16-glyph palette matching bake_petina.py indices 0..15
const GLYPHS = [
  " ", // 0
  ".", // 1
  ":", // 2
  "-", // 3
  "c", // 4
  "+", // 5
  "o", // 6
  "0", // 7
  "S", // 8
  "$", // 9
  "x", // 10
  "8", // 11
  "#", // 12
  "@", // 13
  "/", // 14
  "*", // 15
] as const;

const CELL_ASPECT = 1.40625;
const FRAME_PHYSICAL_ASPECT = PETINA_FRAME_COLS / (PETINA_FRAME_ROWS * CELL_ASPECT); // 16:9

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_framesTex;
uniform sampler2D u_atlasTex;
uniform vec2 u_viewport;
uniform vec2 u_grid;
uniform vec2 u_sheetGrid;
uniform float u_atlasCount;
uniform float u_frame;

void main() {
  float viewAspect = u_viewport.x / max(u_viewport.y, 1.0);
  float frameAspect = u_grid.x / (u_grid.y * 1.40625);

  // Full-bleed cover on landscape viewports (16:10..ultrawide); smooth wide crop
  // on square/portrait mobile viewports with bright daytime ASCII parchment stipple
  // seamlessly feathered around the top/bottom frame edges.
  vec2 span;
  if (viewAspect >= 1.48) {
    if (viewAspect > frameAspect) {
      span = vec2(1.0, frameAspect / viewAspect);
    } else {
      span = vec2(viewAspect / frameAspect, 1.0);
    }
  } else if (viewAspect >= 1.0) {
    float spanX = mix(0.90, viewAspect / frameAspect, (viewAspect - 1.0) / 0.48);
    span = vec2(spanX, spanX * frameAspect / viewAspect);
  } else {
    float spanX = clamp(viewAspect / 0.48, 0.86, 0.98);
    span = vec2(spanX, spanX * frameAspect / viewAspect);
  }

  vec2 frameUv = 0.5 + (v_uv - 0.5) * span;
  vec2 cellPos = frameUv * u_grid;
  vec2 localUv = fract(cellPos);
  vec2 cellCoord = floor(cellPos);

  bool outOfBounds =
    cellCoord.x < 0.0 ||
    cellCoord.x >= u_grid.x ||
    cellCoord.y < 0.0 ||
    cellCoord.y >= u_grid.y;

  float sc = mod(u_frame, u_sheetGrid.x);
  float sr = floor(u_frame / u_sheetGrid.x);
  vec2 sheetDims = u_sheetGrid * u_grid;
  vec2 clampedCoord = clamp(cellCoord, vec2(0.0), u_grid - 1.0);
  vec2 texelUv = (vec2(sc, sr) * u_grid + clampedCoord + 0.5) / sheetDims;

  vec4 raw = texture(u_framesTex, texelUv);
  float rawGlyph = clamp(floor(raw.a * 255.0 + 0.5) - 240.0, 0.0, 15.0);

  vec4 paperStipple = vec4(0.955, 0.935, 0.885, 1.0);
  float h = fract(sin(dot(cellCoord, vec2(12.9898, 78.233))) * 43758.5453);
  float bgGlyph = h < 0.34 ? 1.0 : (h < 0.68 ? 2.0 : (h < 0.88 ? 4.0 : 6.0));

  float outDist = max(
    max(-cellCoord.y, cellCoord.y - (u_grid.y - 1.0)),
    max(-cellCoord.x, cellCoord.x - (u_grid.x - 1.0))
  );
  float edgeDist = min(
    min(cellCoord.y, u_grid.y - 1.0 - cellCoord.y),
    min(cellCoord.x, u_grid.x - 1.0 - cellCoord.x)
  );
  float marginFade = outOfBounds ? 1.0 : (1.0 - smoothstep(0.0, 5.0, edgeDist)) * 0.72;

  bool rawIsOutline = (rawGlyph >= 11.5 && rawGlyph <= 13.5);
  vec3 effectiveRgb = mix(raw.rgb, paperStipple.rgb, marginFade);
  float glyphIdx = outOfBounds ? bgGlyph : (marginFade > 0.45 ? bgGlyph : rawGlyph);
  bool isOutline = (!outOfBounds && rawIsOutline && marginFade < 0.35);

  vec2 atlasUv = vec2(
    (glyphIdx + clamp(localUv.x, 0.03, 0.97)) / u_atlasCount,
    clamp(localUv.y, 0.03, 0.97)
  );
  float alpha = texture(u_atlasTex, atlasUv).r;

  vec3 cellBg;
  vec3 ink;
  if (isOutline) {
    cellBg = vec3(0.055, 0.052, 0.072);
    ink = vec3(0.14, 0.13, 0.18);
  } else if (outOfBounds || marginFade > 0.45) {
    // Match bright interior cream/parchment value (0.58 * 0.955 -> ~0.55 backing + 0.98 stipple)
    float settle = outOfBounds ? smoothstep(0.0, 6.0, outDist) : 0.0;
    vec3 stipBg = mix(vec3(0.56, 0.55, 0.52), vec3(0.62, 0.60, 0.56), settle);
    cellBg = mix(effectiveRgb * 0.60, stipBg, outOfBounds ? 1.0 : marginFade);
    ink = vec3(0.98, 0.96, 0.91);
  } else {
    cellBg = effectiveRgb * 0.60;
    ink = clamp(effectiveRgb * 1.12, 0.0, 1.0);
  }

  vec3 outCol = mix(cellBg, ink, alpha);
  fragColor = vec4(outCol, 1.0);
}
`;

function buildGlyphAtlasCanvas(): HTMLCanvasElement {
  const tileW = 24;
  const tileH = 34;
  const canvas = document.createElement("canvas");
  canvas.width = GLYPHS.length * tileW;
  canvas.height = tileH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 25px "JetBrains Mono", Consolas, "Courier New", monospace';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < GLYPHS.length; i += 1) {
    const ch = GLYPHS[i]!;
    if (ch === " ") continue;
    ctx.fillText(ch, i * tileW + tileW * 0.5, tileH * 0.54);
  }
  return canvas;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export interface PetinaAsciiPlayer {
  ready: Promise<boolean>;
  drawFrame: (frameIndex: number) => void;
  resize: (cssW: number, cssH: number, dpr: number) => void;
  dispose: () => void;
}

export function createPetinaAsciiPlayer(canvas: HTMLCanvasElement): PetinaAsciiPlayer {
  let cssW = 1280;
  let cssH = 720;
  let dpr = 1;
  let disposed = false;
  let isReady = false;
  let lastDrawnFrame = -1;

  const atlasCanvas = buildGlyphAtlasCanvas();

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });

  let glProgram: WebGLProgram | null = null;
  let glVao: WebGLVertexArrayObject | null = null;
  let glFramesTex: WebGLTexture | null = null;
  let glAtlasTex: WebGLTexture | null = null;
  let uFramesLoc: WebGLUniformLocation | null = null;
  let uAtlasLoc: WebGLUniformLocation | null = null;
  let uViewportLoc: WebGLUniformLocation | null = null;
  let uGridLoc: WebGLUniformLocation | null = null;
  let uSheetGridLoc: WebGLUniformLocation | null = null;
  let uAtlasCountLoc: WebGLUniformLocation | null = null;
  let uFrameLoc: WebGLUniformLocation | null = null;
  let useWebGL = false;

  if (gl) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (vs && fs) {
      const prog = gl.createProgram();
      if (prog) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          glProgram = prog;
          glVao = gl.createVertexArray();
          glFramesTex = gl.createTexture();
          glAtlasTex = gl.createTexture();

          gl.bindTexture(gl.TEXTURE_2D, glAtlasTex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

          uFramesLoc = gl.getUniformLocation(prog, "u_framesTex");
          uAtlasLoc = gl.getUniformLocation(prog, "u_atlasTex");
          uViewportLoc = gl.getUniformLocation(prog, "u_viewport");
          uGridLoc = gl.getUniformLocation(prog, "u_grid");
          uSheetGridLoc = gl.getUniformLocation(prog, "u_sheetGrid");
          uAtlasCountLoc = gl.getUniformLocation(prog, "u_atlasCount");
          uFrameLoc = gl.getUniformLocation(prog, "u_frame");
          useWebGL = true;
          gl.clearColor(247 / 255, 244 / 255, 236 / 255, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
        } else {
          gl.deleteProgram(prog);
        }
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }
  }

  // Software fallback Canvas2D sheet buffer when WebGL2 is unavailable
  const c2d = useWebGL ? null : canvas.getContext("2d", { alpha: false });
  let sheetCanvas2D: HTMLCanvasElement | null = null;
  let sheetData2D: Uint8ClampedArray | null = null;

  const drawFallback2D = (frameIdx: number) => {
    if (!c2d || !sheetData2D || !sheetCanvas2D) return;
    const sheetW = sheetCanvas2D.width;
    const sc = frameIdx % PETINA_SHEET_COLS;
    const sr = Math.floor(frameIdx / PETINA_SHEET_COLS);
    const viewAspect = cssW / cssH;

    let spanX = 1;
    let spanY = 1;
    if (viewAspect >= 1.48) {
      if (viewAspect > FRAME_PHYSICAL_ASPECT) {
        spanY = FRAME_PHYSICAL_ASPECT / viewAspect;
      } else {
        spanX = viewAspect / FRAME_PHYSICAL_ASPECT;
      }
    } else if (viewAspect >= 1.0) {
      const t = (viewAspect - 1.0) / 0.48;
      spanX = 0.90 * (1 - t) + (viewAspect / FRAME_PHYSICAL_ASPECT) * t;
      spanY = (spanX * FRAME_PHYSICAL_ASPECT) / viewAspect;
    } else {
      spanX = Math.max(0.86, Math.min(0.98, viewAspect / 0.48));
      spanY = (spanX * FRAME_PHYSICAL_ASPECT) / viewAspect;
    }

    const visCols = Math.ceil(PETINA_FRAME_COLS * spanX);
    const visRows = Math.ceil(PETINA_FRAME_ROWS * spanY);
    const cellW = cssW / (PETINA_FRAME_COLS * spanX);
    const cellH = cssH / (PETINA_FRAME_ROWS * spanY);
    const startCol = (PETINA_FRAME_COLS * (1 - spanX)) * 0.5;
    const startRow = (PETINA_FRAME_ROWS * (1 - spanY)) * 0.5;

    c2d.fillStyle = "#F7F4EC";
    c2d.fillRect(0, 0, cssW, cssH);
    c2d.font = `800 ${Math.max(6, Math.round(cellH * 0.92))}px "JetBrains Mono", Consolas, monospace`;
    c2d.textAlign = "center";
    c2d.textBaseline = "middle";

    for (let vr = 0; vr < visRows; vr += 1) {
      const r = Math.floor(startRow + vr);
      const rowOob = r < 0 || r >= PETINA_FRAME_ROWS;
      const sy = sr * PETINA_FRAME_ROWS + r;
      const py = vr * cellH;
      for (let vc = 0; vc < visCols; vc += 1) {
        const c = Math.floor(startCol + vc);
        const colOob = c < 0 || c >= PETINA_FRAME_COLS;
        const px = vc * cellW;
        if (rowOob || colOob) {
          const idx = Math.abs(r * 31 + c * 17) % 4;
          const bgGlyph = idx === 0 ? 1 : idx === 1 ? 2 : idx === 2 ? 4 : 6;
          c2d.fillStyle = "rgb(194,189,176)";
          c2d.fillRect(px, py, cellW + 0.5, cellH + 0.5);
          c2d.fillStyle = "rgb(245,242,232)";
          c2d.fillText(GLYPHS[bgGlyph]!, px + cellW * 0.5, py + cellH * 0.54);
          continue;
        }
        const sx = sc * PETINA_FRAME_COLS + c;
        const p = (sy * sheetW + sx) * 4;
        const rr = sheetData2D[p]!;
        const gg = sheetData2D[p + 1]!;
        const bb = sheetData2D[p + 2]!;
        const glyphIdx = Math.max(0, Math.min(15, sheetData2D[p + 3]! - 240));
        if (glyphIdx === 12 || glyphIdx === 13) {
          c2d.fillStyle = "#101116";
          c2d.fillRect(px, py, cellW + 0.5, cellH + 0.5);
          c2d.fillStyle = "#24222c";
        } else {
          c2d.fillStyle = `rgb(${Math.round(rr * 0.6)},${Math.round(gg * 0.6)},${Math.round(bb * 0.6)})`;
          c2d.fillRect(px, py, cellW + 0.5, cellH + 0.5);
          c2d.fillStyle = `rgb(${rr},${gg},${bb})`;
        }
        c2d.fillText(GLYPHS[glyphIdx]!, px + cellW * 0.5, py + cellH * 0.54);
      }
    }
  };

  const drawFrame = (rawFrameIndex: number) => {
    const frameIndex =
      ((rawFrameIndex % PETINA_TOTAL_FRAMES) + PETINA_TOTAL_FRAMES) % PETINA_TOTAL_FRAMES;
    if (!isReady || frameIndex === lastDrawnFrame) return;
    lastDrawnFrame = frameIndex;

    if (useWebGL && gl && glProgram && glVao && glFramesTex && glAtlasTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glFramesTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, glAtlasTex);

      gl.useProgram(glProgram);
      gl.bindVertexArray(glVao);
      gl.uniform1i(uFramesLoc, 0);
      gl.uniform1i(uAtlasLoc, 1);
      gl.uniform2f(uViewportLoc, cssW, cssH);
      gl.uniform2f(uGridLoc, PETINA_FRAME_COLS, PETINA_FRAME_ROWS);
      gl.uniform2f(uSheetGridLoc, PETINA_SHEET_COLS, PETINA_SHEET_ROWS);
      gl.uniform1f(uAtlasCountLoc, GLYPHS.length);
      gl.uniform1f(uFrameLoc, frameIndex);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    drawFallback2D(frameIndex);
  };

  const resize = (newW: number, newH: number, newDpr: number) => {
    cssW = Math.max(240, Math.round(newW));
    cssH = Math.max(200, Math.round(newH));
    dpr = Math.min(Math.max(1, newDpr), 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    if (useWebGL && gl) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (!isReady) {
        gl.clearColor(247 / 255, 244 / 255, 236 / 255, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    } else if (c2d) {
      c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const prev = Math.max(0, lastDrawnFrame);
    lastDrawnFrame = -1;
    if (isReady) drawFrame(prev);
  };

  const ready = (async (): Promise<boolean> => {
    try {
      const res = await fetch(PETINA_FRAMES_SRC);
      if (!res.ok || disposed) return false;
      const blob = await res.blob();
      if (disposed) return false;

      const bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      if (disposed) {
        bitmap.close();
        return false;
      }

      if (useWebGL && gl && glFramesTex) {
        gl.bindTexture(gl.TEXTURE_2D, glFramesTex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        bitmap.close();
        isReady = true;
        drawFrame(Math.max(0, lastDrawnFrame));
        return true;
      }

      sheetCanvas2D = document.createElement("canvas");
      sheetCanvas2D.width = bitmap.width;
      sheetCanvas2D.height = bitmap.height;
      const scCtx = sheetCanvas2D.getContext("2d", { willReadFrequently: true });
      if (scCtx) {
        scCtx.drawImage(bitmap, 0, 0);
        sheetData2D = scCtx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        bitmap.close();
        isReady = true;
        drawFrame(Math.max(0, lastDrawnFrame));
        return true;
      }
      bitmap.close();
      return false;
    } catch {
      return false;
    }
  })();

  const dispose = () => {
    disposed = true;
    if (gl) {
      if (glFramesTex) gl.deleteTexture(glFramesTex);
      if (glAtlasTex) gl.deleteTexture(glAtlasTex);
      if (glVao) gl.deleteVertexArray(glVao);
      if (glProgram) gl.deleteProgram(glProgram);
    }
  };

  return { ready, drawFrame, resize, dispose };
}
