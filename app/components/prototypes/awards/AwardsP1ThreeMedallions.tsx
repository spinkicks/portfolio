"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { protoAwards, type ProtoAward } from "../../studio/studioData";

const FONT_HARVEY =
  "var(--font-harvey), var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";
const FONT_MONO = "var(--font-geist-mono), ui-monospace, monospace";

// Plaque physical dimensions in world units
const PLAQUE_W = 2.02;
const PLAQUE_H = 2.56;
const PLAQUE_SPACING = 2.34;

type ResolvedFonts = {
  serif: string;
  sans: string;
  mono: string;
};

type MedallionRig = {
  index: number;
  root: THREE.Group;
  body: THREE.Group;
  hitMesh: THREE.Mesh;
  goldBezelMat: THREE.MeshPhysicalMaterial;
  goldCrestMat: THREE.MeshPhysicalMaterial;
  crystalRimMat: THREE.MeshPhysicalMaterial;
  crystalFrontMat: THREE.MeshPhysicalMaterial;
  frontFaceMat: THREE.MeshPhysicalMaterial;
  frontCanvas: HTMLCanvasElement;
  frontTexture: THREE.CanvasTexture;
  rearCanvas: HTMLCanvasElement;
  rearTexture: THREE.CanvasTexture;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  baseX: number;
  basePhase: number;
  // Animated state
  posX: number;
  posY: number;
  posZ: number;
  scale: number;
  tiltX: number;
  tiltY: number;
  dragRotX: number;
  dragRotY: number;
  velX: number;
  velY: number;
  spinAngle: number;
  spinTarget: number;
  hoverAmount: number;
  focusAmount: number;
  idleTimer: number;
};

type StageController = {
  setCaptionHover: (index: number | null) => void;
  selectMedallion: (index: number) => void;
  spinMedallion: (index: number) => void;
  resetGallery: () => void;
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createRoundedRectPath(
  w: number,
  h: number,
  r: number,
  clockwise = false
): THREE.Path {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  const path = new THREE.Path();

  if (!clockwise) {
    path.moveTo(-hw + cr, -hh);
    path.lineTo(hw - cr, -hh);
    path.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    path.lineTo(hw, hh - cr);
    path.quadraticCurveTo(hw, hh, hw - cr, hh);
    path.lineTo(-hw + cr, hh);
    path.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    path.lineTo(-hw, -hh + cr);
    path.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  } else {
    path.moveTo(-hw + cr, -hh);
    path.quadraticCurveTo(-hw, -hh, -hw, -hh + cr);
    path.lineTo(-hw, hh - cr);
    path.quadraticCurveTo(-hw, hh, -hw + cr, hh);
    path.lineTo(hw - cr, hh);
    path.quadraticCurveTo(hw, hh, hw, hh - cr);
    path.lineTo(hw, -hh + cr);
    path.quadraticCurveTo(hw, -hh, hw - cr, -hh);
    path.lineTo(-hw + cr, -hh);
  }

  return path;
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);

  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return shape;
}

function createHollowFrameGeometry(
  outerW: number,
  outerH: number,
  outerR: number,
  innerW: number,
  innerH: number,
  innerR: number,
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments: number
): THREE.ExtrudeGeometry {
  const outer = createRoundedRectShape(outerW, outerH, outerR);
  const hole = createRoundedRectPath(innerW, innerH, innerR, true);
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 20,
  });
  geo.center();
  return geo;
}

function createBrushedMetalTextures(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d");

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext("2d");

  if (bCtx && rCtx) {
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = "#565656";
    rCtx.fillRect(0, 0, size, size);

    // Deterministic micro-anisotropic hairline grain
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 1600; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const len = 48 + rand() * 240;
      const shade = Math.round(108 + rand() * 44);
      const rShade = Math.round(68 + rand() * 42);
      bCtx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
      bCtx.fillRect(x, y, len, 1);
      if (x + len > size) {
        bCtx.fillRect(0, y, x + len - size, 1);
      }

      rCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.3)`;
      rCtx.fillRect(x, y, len, 1);
      if (x + len > size) {
        rCtx.fillRect(0, y, x + len - size, 1);
      }
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { bumpMap, roughnessMap };
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, 0.48);
    const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, w * 0.46);
    grad.addColorStop(0, "rgba(24, 21, 16, 0.24)");
    grad.addColorStop(0.38, "rgba(28, 24, 18, 0.13)");
    grad.addColorStop(0.72, "rgba(32, 28, 22, 0.04)");
    grad.addColorStop(1, "rgba(32, 28, 22, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStudioDaylightEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new RoomEnvironment();

  // Calibrated museum daylight softboxes + architectural dark bounce flags
  // High-contrast specular ribbons make brushed champagne gold & cut crystal facets gleam cleanly
  const softboxGeo = new THREE.PlaneGeometry(1, 1);

  const warmKeyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.15, 2.0, 1.72),
    side: THREE.DoubleSide,
  });
  const warmKey = new THREE.Mesh(softboxGeo, warmKeyMat);
  warmKey.position.set(8.5, 11.0, 8.5);
  warmKey.scale.set(9.5, 6.5, 1);
  warmKey.lookAt(0, 0, 0);
  envScene.add(warmKey);

  const coolSkyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.75, 1.92, 2.18),
    side: THREE.DoubleSide,
  });
  const coolSky = new THREE.Mesh(softboxGeo, coolSkyMat);
  coolSky.position.set(-10.0, 8.5, 6.0);
  coolSky.scale.set(8.5, 7.5, 1);
  coolSky.lookAt(0, 0, 0);
  envScene.add(coolSky);

  const topStripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.35, 2.28, 2.15),
    side: THREE.DoubleSide,
  });
  const topStrip = new THREE.Mesh(softboxGeo, topStripMat);
  topStrip.position.set(0, 14.5, 3.0);
  topStrip.scale.set(16, 3.8, 1);
  topStrip.lookAt(0, 0, 0);
  envScene.add(topStrip);

  // Crisp warm-espresso & slate contrast flags so gold bevels & crystal chamfers show sharp sculptural facets
  const darkFlagMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.08, 0.075, 0.068),
    side: THREE.DoubleSide,
  });
  const flagLeft = new THREE.Mesh(softboxGeo, darkFlagMat);
  flagLeft.position.set(-9.5, 2.2, 4.5);
  flagLeft.scale.set(3.8, 11, 1);
  flagLeft.lookAt(0, 0, 0);
  envScene.add(flagLeft);

  const flagRight = new THREE.Mesh(softboxGeo, darkFlagMat);
  flagRight.position.set(9.5, 0.8, 3.8);
  flagRight.scale.set(3.8, 11, 1);
  flagRight.lookAt(0, 0, 0);
  envScene.add(flagRight);

  const flagLower = new THREE.Mesh(softboxGeo, darkFlagMat);
  flagLower.position.set(0, -6.5, 6.5);
  flagLower.scale.set(14, 3.6, 1);
  flagLower.lookAt(0, 0, 0);
  envScene.add(flagLower);

  const envRT = pmrem.fromScene(envScene, 0.028);

  softboxGeo.dispose();
  warmKeyMat.dispose();
  coolSkyMat.dispose();
  topStripMat.dispose();
  darkFlagMat.dispose();
  envScene.dispose();
  pmrem.dispose();

  return envRT;
}

function drawAwardEmblem(
  ctx: CanvasRenderingContext2D,
  index: number,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(cx, cy);

  const goldGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  goldGrad.addColorStop(0, "#8B6622");
  goldGrad.addColorStop(0.48, "#C29B4B");
  goldGrad.addColorStop(1, "#745218");

  ctx.strokeStyle = goldGrad;
  ctx.fillStyle = goldGrad;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Subtle warm champagne medallion backing wash inside the 3D ring
  const sealBg = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 0.94);
  sealBg.addColorStop(0, "rgba(218, 190, 128, 0.16)");
  sealBg.addColorStop(1, "rgba(218, 190, 128, 0.04)");
  ctx.fillStyle = sealBg;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = goldGrad;

  // Crisp inner ring echoed inside the 3D gold torus ring
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  if (index === 0) {
    // 1st Place, FinTech Hackathon — Faceted prism diamond & cardinal meridian axes
    ctx.lineWidth = 5.2;
    const d = radius * 0.58;
    ctx.beginPath();
    ctx.moveTo(0, -d);
    ctx.lineTo(d * 0.72, 0);
    ctx.lineTo(0, d);
    ctx.lineTo(-d * 0.72, 0);
    ctx.closePath();
    ctx.stroke();

    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, -d);
    ctx.lineTo(0, d);
    ctx.moveTo(-d * 0.72, 0);
    ctx.lineTo(d * 0.72, 0);
    ctx.stroke();

    // Inner brilliant facet
    const d2 = radius * 0.27;
    ctx.beginPath();
    ctx.moveTo(0, -d2);
    ctx.lineTo(d2 * 0.78, 0);
    ctx.lineTo(0, d2);
    ctx.lineTo(-d2 * 0.78, 0);
    ctx.closePath();
    ctx.fill();

    // Cardinal precision ticks
    ctx.lineWidth = 3.4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * radius * 0.71, Math.sin(a) * radius * 0.71);
      ctx.lineTo(Math.cos(a) * radius * 0.85, Math.sin(a) * radius * 0.85);
      ctx.stroke();
    }
  } else if (index === 1) {
    // Grand Prize, Synovate — Twin orbital ellipses & eight-point synthesis star
    ctx.lineWidth = 4.4;
    ctx.save();
    ctx.rotate(-Math.PI / 6);
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.66, radius * 0.29, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.66, radius * 0.29, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Sharp 4-point primary star + 4 minor rays
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const r = i % 2 === 0 ? radius * 0.46 : radius * 0.16;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (index === 2) {
    // Eagle Scout — Minimalist geometric ascending wings & single apex star
    ctx.lineWidth = 5.0;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * radius * 0.08, radius * 0.02);
      ctx.lineTo(dir * radius * 0.65, -radius * 0.22);
      ctx.moveTo(dir * radius * 0.1, radius * 0.17);
      ctx.lineTo(dir * radius * 0.56, -radius * 0.01);
      ctx.moveTo(dir * radius * 0.12, radius * 0.32);
      ctx.lineTo(dir * radius * 0.44, radius * 0.19);
      ctx.stroke();
    }

    // Center shield chevron
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.18, radius * 0.18);
    ctx.lineTo(0, radius * 0.44);
    ctx.lineTo(radius * 0.18, radius * 0.18);
    ctx.stroke();

    // Crisp 5-point apex star
    const starY = -radius * 0.35;
    const outerR = radius * 0.23;
    const innerR = radius * 0.095;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = Math.cos(a) * r;
      const py = starY + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // President's Volunteer Service Award (Gold) — Architectural laurel wreath & seal
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.55, Math.PI * 0.68, Math.PI * 1.42);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.55, -Math.PI * 0.42, Math.PI * 0.32);
    ctx.stroke();

    // Delicate geometric laurel leaves along both arcs
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const angle =
          side === -1
            ? Math.PI * (0.76 + t * 0.6)
            : -Math.PI * (0.36 - t * 0.6);
        const lx = Math.cos(angle) * radius * 0.55;
        const ly = Math.sin(angle) * radius * 0.55;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(angle + (side === -1 ? -0.45 : 0.45));
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 0.125, radius * 0.048, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Center gold medallion seal
    ctx.lineWidth = 4.0;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.125, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function getBalancedTitleLines(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxWidth: number
): string[] {
  // Optical editorial breaks tailored for crisp balance on vertical crystal plaques
  if (title === "1st Place, FinTech Hackathon") {
    return ["1st Place,", "FinTech", "Hackathon"];
  }
  if (title === "Grand Prize, Synovate") {
    return ["Grand Prize,", "Synovate"];
  }
  if (title === "Eagle Scout") {
    return ["Eagle", "Scout"];
  }
  if (title === "President's Volunteer Service Award") {
    return ["President\u2019s", "Volunteer", "Service Award"];
  }

  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawFrontEngraving(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  fonts: ResolvedFonts
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 1. Warm optical alabaster-vellum base surface (restrained luminance so dark serif ink pops cleanly)
  const bg = ctx.createLinearGradient(0, 0, w * 0.35, h);
  bg.addColorStop(0, "#FBF9F4");
  bg.addColorStop(0.55, "#F5F1E8");
  bg.addColorStop(1, "#EBE4D6");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal sunlit paper sheen
  const lightWash = ctx.createLinearGradient(0, 0, w, h * 0.9);
  lightWash.addColorStop(0, "rgba(255, 255, 255, 0.45)");
  lightWash.addColorStop(0.5, "rgba(255, 250, 238, 0.08)");
  lightWash.addColorStop(1, "rgba(182, 148, 86, 0.09)");
  ctx.fillStyle = lightWash;
  ctx.fillRect(0, 0, w, h);

  // 2. Inset champagne-gold double architectural hairline frame
  const inset = 52;
  ctx.strokeStyle = "rgba(156, 120, 56, 0.78)";
  ctx.lineWidth = 3.5;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);

  ctx.strokeStyle = "rgba(156, 120, 56, 0.36)";
  ctx.lineWidth = 1.8;
  ctx.strokeRect(
    inset + 15,
    inset + 15,
    w - (inset + 15) * 2,
    h - (inset + 15) * 2
  );

  // Corner registration ticks
  const tick = 20;
  ctx.strokeStyle = "#946E2B";
  ctx.lineWidth = 4;
  const corners: [number, number, number, number][] = [
    [inset, inset, 1, 1],
    [w - inset, inset, -1, 1],
    [inset, h - inset, 1, -1],
    [w - inset, h - inset, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * tick);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * tick, cy);
    ctx.stroke();
  }

  // 3. Top header metadata: crisp index on left, year on right
  const headerY = 128;
  ctx.fillStyle = "#5B431B";
  ctx.font = `600 38px ${fonts.mono}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(`NO. 0${index + 1}`, inset + 42, headerY);

  ctx.textAlign = "right";
  ctx.fillStyle = "#141519";
  ctx.font = `600 42px ${fonts.mono}`;
  ctx.fillText(award.year, w - inset - 42, headerY);

  // Crisp horizontal divider under header
  ctx.strokeStyle = "rgba(150, 113, 48, 0.5)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(inset + 42, 170);
  ctx.lineTo(w - inset - 42, 170);
  ctx.stroke();

  // 4. Sculpted golden emblem aligned with the 3D gold bezel ring at y = +0.52 world -> ~362px
  const emblemCenterY = 362;
  drawAwardEmblem(ctx, index, w / 2, emblemCenterY, 124);

  // Subtle ornament rule below emblem
  ctx.strokeStyle = "rgba(150, 113, 48, 0.58)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 48, 558);
  ctx.lineTo(w / 2 + 48, 558);
  ctx.stroke();

  // 5. Crisp upright Harvey Serif award title (deep obsidian ink + sub-pixel serif clarity)
  const maxTextWidth = w - 196;
  let fontSize = award.title.length > 24 ? 94 : 106;
  ctx.font = `400 ${fontSize}px ${fonts.serif}`;
  const lines = getBalancedTitleLines(ctx, award.title, maxTextWidth);

  while (
    fontSize > 68 &&
    lines.some((line) => ctx.measureText(line).width > maxTextWidth)
  ) {
    fontSize -= 2;
    ctx.font = `400 ${fontSize}px ${fonts.serif}`;
  }

  const lineHeight = fontSize * 1.12;
  const totalBlockH = (lines.length - 1) * lineHeight;
  const textZoneCenterY = 824;
  const firstLineY = textZoneCenterY - totalBlockH / 2;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Crisp subtle micro-stroke reinforces fine display serif hairlines at gallery distance
  ctx.strokeStyle = "rgba(12, 13, 16, 0.62)";
  ctx.lineWidth = 1.6;
  ctx.fillStyle = "#0B0C10";
  lines.forEach((line, li) => {
    const y = firstLineY + li * lineHeight;
    ctx.strokeText(line, w / 2, y);
    ctx.fillText(line, w / 2, y);
  });

  // 6. Lower gold hairline separator + crisp high-contrast issuer engraving
  ctx.strokeStyle = "rgba(150, 113, 48, 0.68)";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 68, 1086);
  ctx.lineTo(w / 2 + 68, 1086);
  ctx.stroke();

  // Tiny center diamond stop on rule
  ctx.fillStyle = "#946D28";
  ctx.beginPath();
  ctx.moveTo(w / 2, 1077);
  ctx.lineTo(w / 2 + 9, 1086);
  ctx.lineTo(w / 2, 1095);
  ctx.lineTo(w / 2 - 9, 1086);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#1F2127";
  ctx.font = `500 50px ${fonts.sans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(award.issuer, w / 2, 1180);
}

function drawRearHallmark(
  canvas: HTMLCanvasElement,
  award: ProtoAward,
  index: number,
  fonts: ResolvedFonts
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Satin brushed champagne-gold collector reverse
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#E5CD9A");
  grad.addColorStop(0.45, "#D3B274");
  grad.addColorStop(0.8, "#C29C59");
  grad.addColorStop(1, "#D8BC83");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine horizontal satin brush texture
  ctx.strokeStyle = "rgba(255, 250, 236, 0.14)";
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Concentric fine guilloché lathe rings around center
  const cx = w / 2;
  const cy = h * 0.47;
  for (let r = 80; r <= 340; r += 26) {
    ctx.strokeStyle =
      r % 52 === 0 ? "rgba(92, 69, 30, 0.22)" : "rgba(255, 248, 228, 0.24)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Double engraved frame
  const inset = 64;
  ctx.strokeStyle = "rgba(88, 66, 28, 0.48)";
  ctx.lineWidth = 3;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.strokeStyle = "rgba(255, 248, 228, 0.42)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(inset + 14, inset + 14, w - (inset + 14) * 2, h - (inset + 14) * 2);

  // Engraved central medallion monogram
  ctx.fillStyle = "#4A3716";
  ctx.font = `400 112px ${fonts.serif}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("D · O", cx, cy);

  ctx.fillStyle = "rgba(74, 55, 22, 0.85)";
  ctx.font = `500 32px ${fonts.mono}`;
  ctx.fillText(`EDITION 0${index + 1} / 0${protoAwards.length}`, cx, h * 0.77);

  ctx.font = `500 28px ${fonts.mono}`;
  ctx.fillStyle = "rgba(74, 55, 22, 0.7)";
  ctx.fillText(`${award.year} · DAVID ORDONEZ`, cx, h * 0.83);
}

function resolveLoadedFonts(): ResolvedFonts {
  if (typeof window === "undefined") {
    return {
      serif: "Georgia, serif",
      sans: "system-ui, sans-serif",
      mono: "ui-monospace, monospace",
    };
  }
  const style = window.getComputedStyle(document.body);
  const harvey = style.getPropertyValue("--font-harvey").trim();
  const cormorant = style.getPropertyValue("--font-cormorant").trim();
  const geistSans = style.getPropertyValue("--font-geist-sans").trim();
  const geistMono = style.getPropertyValue("--font-geist-mono").trim();

  return {
    serif: [harvey, cormorant, "Georgia", "serif"].filter(Boolean).join(", "),
    sans: [geistSans, "system-ui", "sans-serif"].filter(Boolean).join(", "),
    mono: [geistMono, "ui-monospace", "monospace"].filter(Boolean).join(", "),
  };
}

export default function AwardsP1ThreeMedallions() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<StageController | null>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [cursorMode, setCursorMode] = useState<"default" | "grab" | "grabbing">(
    "default"
  );

  const activeIndex = hoveredIndex ?? focusedIndex;

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = stageRef.current;
    if (!sectionEl || !stageEl) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;

    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute("aria-hidden", "true");
    stageEl.appendChild(canvas);

    // Scene & Architectural Telephoto Perspective Camera
    const scene = new THREE.Scene();
    const fov = 26;
    const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 45);
    camera.position.set(0, 0.08, 8.2);
    camera.lookAt(0, -0.04, 0);

    // Studio Daylight PMREM Environment Map
    const envRT = createStudioDaylightEnvironment(renderer);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.96;

    // Gallery Daylight Three-Point + Raking Hover Accent Lighting
    const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0xe4dac6, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
    keyLight.position.set(5.4, 7.2, 6.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe6f0ff, 0.65);
    fillLight.position.set(-6.0, 4.2, 3.8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfff2d6, 1.45);
    rimLight.position.set(-2.8, 5.4, -6.2);
    scene.add(rimLight);

    const hoverSpot = new THREE.PointLight(0xffdfa3, 0.0, 9.5, 1.8);
    hoverSpot.position.set(1.5, 1.8, 2.2);
    scene.add(hoverSpot);

    // Shared procedural PBR textures & geometries (disposed cleanly on unmount)
    const { bumpMap: brushedBumpMap, roughnessMap: brushedRoughMap } =
      createBrushedMetalTextures();
    const shadowTex = createSoftShadowTexture();

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // 1. Outer diamond-cut beveled optical-crystal prism collar (crisp 45deg cut facets)
    const crystalRimGeo = createHollowFrameGeometry(
      PLAQUE_W + 0.02,
      PLAQUE_H + 0.02,
      0.145,
      PLAQUE_W - 0.24,
      PLAQUE_H - 0.24,
      0.095,
      0.115,
      0.068,
      0.056,
      1
    );

    // 2. Sculpted brushed champagne-gold chamfered bezel frame
    const goldBezelGeo = createHollowFrameGeometry(
      PLAQUE_W - 0.08,
      PLAQUE_H - 0.08,
      0.125,
      PLAQUE_W - 0.34,
      PLAQUE_H - 0.34,
      0.075,
      0.15,
      0.042,
      0.032,
      5
    );

    // 3. Recessed inner stepped gold fillet lip
    const innerFilletGeo = createHollowFrameGeometry(
      PLAQUE_W - 0.3,
      PLAQUE_H - 0.3,
      0.082,
      PLAQUE_W - 0.37,
      PLAQUE_H - 0.37,
      0.068,
      0.095,
      0.014,
      0.012,
      3
    );

    // 4. Front & rear optical crystal cover glass panes (slightly beveled rounded panes)
    const crystalPaneShape = createRoundedRectShape(
      PLAQUE_W - 0.31,
      PLAQUE_H - 0.31,
      0.08
    );
    const crystalPaneGeo = new THREE.ExtrudeGeometry(crystalPaneShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.018,
      bevelSegments: 4,
      curveSegments: 16,
    });
    crystalPaneGeo.center();

    // 5. Recessed front engraved alabaster face & rear engraved gold hallmark plate
    const faceW = PLAQUE_W - 0.33;
    const faceH = PLAQUE_H - 0.33;
    const facePlaneGeo = new THREE.PlaneGeometry(faceW, faceH);

    // 6. Sculpted 3D raised champagne-gold medallion crest ring on front face
    const crestOuterRingGeo = new THREE.TorusGeometry(0.245, 0.014, 18, 56);
    const crestInnerRingGeo = new THREE.TorusGeometry(0.208, 0.006, 12, 48);

    // 7. Precision corner micro-rivet pins
    const pinGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.235, 16);
    pinGeo.rotateX(Math.PI / 2);

    // 8. Invisible raycast bounding slab for forgiving, crisp pointer hits
    const hitGeo = new THREE.BoxGeometry(PLAQUE_W + 0.14, PLAQUE_H + 0.14, 0.42);
    const hitMat = new THREE.MeshBasicMaterial({
      visible: false,
    });

    // 9. Floating contact shadow plane
    const shadowGeo = new THREE.PlaneGeometry(2.38, 0.78);

    // Build all 4 sculpted 3D medallions from protoAwards
    const initialFonts = resolveLoadedFonts();
    const medallions: MedallionRig[] = [];
    const hitMeshes: THREE.Mesh[] = [];
    const disposableMaterials: THREE.Material[] = [hitMat];

    const centerOffset = ((protoAwards.length - 1) * PLAQUE_SPACING) / 2;

    protoAwards.forEach((award, idx) => {
      const baseX = idx * PLAQUE_SPACING - centerOffset;
      const root = new THREE.Group();
      root.position.set(baseX, 0, 0);

      const body = new THREE.Group();
      root.add(body);

      // Per-medallion materials so hover highlights modulate individually
      const goldBezelMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xcba860),
        metalness: 0.94,
        roughness: 0.27,
        bumpMap: brushedBumpMap,
        bumpScale: 0.0055,
        roughnessMap: brushedRoughMap,
        clearcoat: 0.22,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.5,
        emissive: new THREE.Color(0x4f370e),
        emissiveIntensity: 0,
      });

      const goldCrestMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xd2af66),
        metalness: 0.96,
        roughness: 0.19,
        clearcoat: 0.35,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.65,
        emissive: new THREE.Color(0x4f370e),
        emissiveIntensity: 0,
      });

      // Diamond-cut optical crystal outer bevel rim — crisp faceted quartz-platinum reflection on #FAF9F5
      const crystalRimMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xb8c8d8),
        transparent: true,
        opacity: 0.38,
        roughness: 0.03,
        metalness: 0.2,
        ior: 1.58,
        reflectivity: 1.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.015,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffffff),
        iridescence: 0.48,
        iridescenceIOR: 1.46,
        envMapIntensity: 2.35,
        flatShading: true,
        depthWrite: false,
      });

      // Anti-reflective museum optical sapphire cover glass — crystal edge glint with zero fogging over text
      const crystalFrontMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xeef4fa),
        transparent: true,
        opacity: 0.045,
        roughness: 0.03,
        metalness: 0.02,
        ior: 1.52,
        reflectivity: 0.9,
        clearcoat: 0.55,
        clearcoatRoughness: 0.025,
        specularIntensity: 0.75,
        specularColor: new THREE.Color(0xfffaf0),
        iridescence: 0.26,
        iridescenceIOR: 1.38,
        envMapIntensity: 0.9,
        depthWrite: false,
      });

      // High-res 2x front engraved CanvasTexture (1024 x 1352)
      const frontCanvas = document.createElement("canvas");
      frontCanvas.width = 1024;
      frontCanvas.height = 1352;
      drawFrontEngraving(frontCanvas, award, idx, initialFonts);

      const frontTexture = new THREE.CanvasTexture(frontCanvas);
      frontTexture.colorSpace = THREE.SRGBColorSpace;
      frontTexture.anisotropy = maxAnisotropy;
      frontTexture.minFilter = THREE.LinearMipmapLinearFilter;
      frontTexture.magFilter = THREE.LinearFilter;

      // Satin-matte museum alabaster porcelain face — crisp zero-glare dark serif typography
      const frontFaceMat = new THREE.MeshPhysicalMaterial({
        map: frontTexture,
        roughness: 0.84,
        metalness: 0.0,
        clearcoat: 0.0,
        envMapIntensity: 0.16,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: frontTexture,
        emissiveIntensity: 0.12,
      });

      // High-res 2x rear engraved brushed-gold CanvasTexture (1024 x 1352)
      const rearCanvas = document.createElement("canvas");
      rearCanvas.width = 1024;
      rearCanvas.height = 1352;
      drawRearHallmark(rearCanvas, award, idx, initialFonts);

      const rearTexture = new THREE.CanvasTexture(rearCanvas);
      rearTexture.colorSpace = THREE.SRGBColorSpace;
      rearTexture.anisotropy = maxAnisotropy;
      rearTexture.minFilter = THREE.LinearMipmapLinearFilter;
      rearTexture.magFilter = THREE.LinearFilter;

      const rearFaceMat = new THREE.MeshPhysicalMaterial({
        map: rearTexture,
        roughness: 0.34,
        metalness: 0.65,
        bumpMap: brushedBumpMap,
        bumpScale: 0.0025,
        clearcoat: 0.25,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.25,
        emissive: new THREE.Color(0xfff4dd),
        emissiveMap: rearTexture,
        emissiveIntensity: 0.08,
      });

      disposableMaterials.push(
        goldBezelMat,
        goldCrestMat,
        crystalRimMat,
        crystalFrontMat,
        frontFaceMat,
        rearFaceMat
      );

      // Assemble layered 3D sculpture
      const goldBezelMesh = new THREE.Mesh(goldBezelGeo, goldBezelMat);
      body.add(goldBezelMesh);

      const innerFilletMesh = new THREE.Mesh(innerFilletGeo, goldCrestMat);
      body.add(innerFilletMesh);

      // 4 machined gold bezel corner pins
      const px = (PLAQUE_W - 0.23) / 2;
      const py = (PLAQUE_H - 0.23) / 2;
      const pinOffsets: [number, number][] = [
        [-px, py],
        [px, py],
        [-px, -py],
        [px, -py],
      ];
      for (const [ox, oy] of pinOffsets) {
        const pin = new THREE.Mesh(pinGeo, goldCrestMat);
        pin.position.set(ox, oy, 0);
        body.add(pin);
      }

      // Recessed engraved front alabaster plaque
      const frontFaceMesh = new THREE.Mesh(facePlaneGeo, frontFaceMat);
      frontFaceMesh.position.z = 0.044;
      body.add(frontFaceMesh);

      // Sculpted 3D raised brushed-gold crest ring aligned over the engraved emblem
      // Canvas emblem center is at 362 / 1352 -> normalized Y = (0.5 - 362/1352) * faceH
      const emblemWorldY = (0.5 - 362 / 1352) * faceH;
      const crestOuter = new THREE.Mesh(crestOuterRingGeo, goldCrestMat);
      crestOuter.position.set(0, emblemWorldY, 0.06);
      body.add(crestOuter);

      const crestInner = new THREE.Mesh(crestInnerRingGeo, goldCrestMat);
      crestInner.position.set(0, emblemWorldY, 0.056);
      body.add(crestInner);

      // Rear engraved champagne-gold hallmark plate
      const rearFaceMesh = new THREE.Mesh(facePlaneGeo, rearFaceMat);
      rearFaceMesh.position.z = -0.044;
      rearFaceMesh.rotation.y = Math.PI;
      body.add(rearFaceMesh);

      // Optical crystal front & rear glass panes (creating real physical parallax over the engraving)
      const crystalFrontPane = new THREE.Mesh(crystalPaneGeo, crystalFrontMat);
      crystalFrontPane.position.z = 0.095;
      crystalFrontPane.renderOrder = 2;
      body.add(crystalFrontPane);

      const crystalRearPane = new THREE.Mesh(crystalPaneGeo, crystalFrontMat);
      crystalRearPane.position.z = -0.095;
      crystalRearPane.renderOrder = 2;
      body.add(crystalRearPane);

      // Outer sculpted beveled optical-crystal prism collar
      const crystalRimMesh = new THREE.Mesh(crystalRimGeo, crystalRimMat);
      crystalRimMesh.renderOrder = 3;
      body.add(crystalRimMesh);

      // Raycast hit proxy
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.userData.medallionIndex = idx;
      body.add(hitMesh);
      hitMeshes.push(hitMesh);

      // Floating contact shadow grounded beneath each medallion
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      disposableMaterials.push(shadowMat);

      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.set(baseX, -1.64, 0);
      scene.add(shadowMesh);

      scene.add(root);

      medallions.push({
        index: idx,
        root,
        body,
        hitMesh,
        goldBezelMat,
        goldCrestMat,
        crystalRimMat,
        crystalFrontMat,
        frontFaceMat,
        frontCanvas,
        frontTexture,
        rearCanvas,
        rearTexture,
        shadowMesh,
        shadowMat,
        baseX,
        basePhase: idx * 1.45,
        posX: baseX,
        posY: 0,
        posZ: 0,
        scale: 1,
        tiltX: 0,
        tiltY: 0,
        dragRotX: 0,
        dragRotY: 0,
        velX: 0,
        velY: 0,
        spinAngle: 0,
        spinTarget: 0,
        hoverAmount: 0,
        focusAmount: 0,
        idleTimer: 0,
      });
    });

    // Re-engrave high-res CanvasTextures once web fonts finish loading
    let disposed = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready
        .then(() => {
          if (disposed) return;
          const loadedFonts = resolveLoadedFonts();
          medallions.forEach((m, idx) => {
            drawFrontEngraving(m.frontCanvas, protoAwards[idx], idx, loadedFonts);
            m.frontTexture.needsUpdate = true;
            drawRearHallmark(m.rearCanvas, protoAwards[idx], idx, loadedFonts);
            m.rearTexture.needsUpdate = true;
          });
          renderOnce();
        })
        .catch(() => {
          // Fallback fonts already rendered
        });
    }

    // Interaction & animation state
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(99, 99);
    const localPointer = new THREE.Vector2(0, 0);
    const projVec = new THREE.Vector3();

    let raycastHoverIndex: number | null = null;
    let captionHoverIndex: number | null = null;
    let activeFocusIndex: number | null = null;
    let lastReportedHover: number | null = null;
    let lastCursor: "default" | "grab" | "grabbing" = "default";

    let isDragging = false;
    let dragTargetIndex: number | null = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragLastX = 0;
    let dragLastY = 0;
    let dragDistance = 0;
    let stageSwayTarget = 0;
    let stageSway = 0;

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let isInViewport = true;
    let isTabVisible = !document.hidden;
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const syncHoverState = () => {
      const effectiveHover = captionHoverIndex ?? raycastHoverIndex;
      if (effectiveHover !== lastReportedHover) {
        lastReportedHover = effectiveHover;
        setHoveredIndex(effectiveHover);
      }
      const nextCursor: "default" | "grab" | "grabbing" = isDragging
        ? "grabbing"
        : raycastHoverIndex !== null
          ? "grab"
          : "default";
      if (nextCursor !== lastCursor) {
        lastCursor = nextCursor;
        setCursorMode(nextCursor);
      }
    };

    const resize = () => {
      const rect = stageEl.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      renderer.setSize(width, height, false);
      const aspect = width / height;
      camera.aspect = aspect;

      // Dynamically fit all 4 sculpted plaques cleanly across desktop & narrower viewports
      const halfFovRad = THREE.MathUtils.degToRad(fov / 2);
      const tanHalfFov = Math.tan(halfFovRad);
      const requiredHalfH = 1.94;
      const requiredHalfW = 4.92;
      const zForH = requiredHalfH / tanHalfFov;
      const zForW = requiredHalfW / (tanHalfFov * aspect);
      camera.position.z = Math.max(zForH, zForW);
      camera.updateProjectionMatrix();
    };

    const updateFrame = (dt: number, staticPose: boolean) => {
      const effectiveHover = captionHoverIndex ?? raycastHoverIndex;
      const hasFocus = activeFocusIndex !== null;

      if (!staticPose) {
        elapsed += dt;
      }

      const dampFast = staticPose ? 1 : 1 - Math.exp(-9.5 * dt);
      const dampMed = staticPose ? 1 : 1 - Math.exp(-6.2 * dt);
      const dampSpin = staticPose ? 1 : 1 - Math.exp(-5.4 * dt);

      stageSway += (stageSwayTarget - stageSway) * dampMed;
      if (!isDragging) {
        stageSwayTarget *= staticPose ? 0 : Math.exp(-3.2 * dt);
      }

      // Track warm raking hover spotlight obliquely onto the brushed gold bezel & crystal bevels
      const lightIndex = effectiveHover ?? activeFocusIndex;
      if (lightIndex !== null) {
        const targetM = medallions[lightIndex];
        hoverSpot.position.x +=
          (targetM.posX + 1.45 - hoverSpot.position.x) * dampFast;
        hoverSpot.position.y +=
          (targetM.posY + 1.85 - hoverSpot.position.y) * dampFast;
        hoverSpot.position.z +=
          (targetM.posZ + 2.15 - hoverSpot.position.z) * dampFast;
        hoverSpot.intensity += (1.45 - hoverSpot.intensity) * dampFast;
      } else {
        hoverSpot.intensity += (0.0 - hoverSpot.intensity) * dampMed;
      }

      for (let i = 0; i < medallions.length; i++) {
        const m = medallions[i];
        const isHovered = effectiveHover === i;
        const isFocused = activeFocusIndex === i;
        const isBeingDragged = isDragging && dragTargetIndex === i;

        const targetHover = isHovered ? 1 : 0;
        const targetFocus = isFocused ? 1 : 0;
        m.hoverAmount += (targetHover - m.hoverAmount) * dampFast;
        m.focusAmount += (targetFocus - m.focusAmount) * dampMed;

        // Subtle calm gallery levitation when motion is enabled
        const floatY = staticPose
          ? 0
          : Math.sin(elapsed * 1.05 + m.basePhase) *
            0.045 *
            (1 - m.focusAmount * 0.45);
        const idleYaw = staticPose
          ? (i - 1.5) * -0.055
          : Math.sin(elapsed * 0.62 + m.basePhase * 0.85) * 0.05 +
            (i - 1.5) * -0.045;

        // Spatial position targets — zero overlap while focused, preserving column alignment
        let targetX = m.baseX;
        let targetY = floatY;
        let targetZ = 0;
        let targetScale = 1.0;

        if (hasFocus && activeFocusIndex !== null) {
          if (isFocused) {
            targetX = m.baseX * 0.88;
            targetY = 0.08 + floatY * 0.6;
            targetZ = 1.02;
            targetScale = 1.06;
          } else {
            const side = i < activeFocusIndex ? -1 : 1;
            const dist = Math.abs(i - activeFocusIndex);
            const nudge = dist === 1 ? 0.34 : 0.16;
            targetX = m.baseX + side * nudge;
            targetY = floatY * 0.7 - 0.04;
            targetZ = -0.82;
            targetScale = 0.92;
          }
        }

        if (isHovered && !isFocused) {
          targetZ += 0.62;
          targetY += 0.11;
          targetScale += 0.035;
        }

        m.posX += (targetX - m.posX) * dampMed;
        m.posY += (targetY - m.posY) * dampFast;
        m.posZ += (targetZ - m.posZ) * dampFast;
        m.scale += (targetScale - m.scale) * dampFast;

        // Cursor-tracked tactile tilt on hover
        let desiredTiltX = 0;
        let desiredTiltY = 0;
        if (isHovered && !isBeingDragged) {
          if (raycastHoverIndex === i) {
            // Project medallion center to NDC so tilt always faces cursor accurately
            projVec.set(m.posX, m.posY, m.posZ).project(camera);
            const dx = clamp((pointerNdc.x - projVec.x) * 3.4, -1, 1);
            const dy = clamp((pointerNdc.y - projVec.y) * 2.2, -1, 1);
            desiredTiltY = dx * 0.32;
            desiredTiltX = -dy * 0.22;
          } else {
            // Caption hover gentle sculptural turn
            desiredTiltY = i < 2 ? 0.14 : -0.14;
            desiredTiltX = -0.06;
          }
        }
        m.tiltX += (desiredTiltX - m.tiltX) * dampFast;
        m.tiltY += (desiredTiltY - m.tiltY) * dampFast;

        // Physical drag inertia & gentle self-righting return to legible face
        if (!isBeingDragged) {
          if (!staticPose) {
            m.dragRotY += m.velY * dt;
            m.dragRotX = clamp(m.dragRotX + m.velX * dt, -0.78, 0.78);
            const friction = Math.exp(-4.6 * dt);
            m.velY *= friction;
            m.velX *= friction;

            if (Math.abs(m.velY) < 0.04 && Math.abs(m.velX) < 0.04) {
              m.idleTimer += dt;
            } else {
              m.idleTimer = 0;
            }

            // Gently settle back to nearest upright front rotation after coasting
            if (m.idleTimer > 0.75) {
              const nearestTurn =
                Math.round(m.dragRotY / (Math.PI * 2)) * (Math.PI * 2);
              const settle = 1 - Math.exp(-3.4 * dt);
              m.dragRotY += (nearestTurn - m.dragRotY) * settle;
              m.dragRotX += (0 - m.dragRotX) * settle;
            }
          } else {
            m.dragRotX = 0;
            m.dragRotY = 0;
            m.velX = 0;
            m.velY = 0;
          }
        } else {
          m.idleTimer = 0;
        }

        // Smooth 360deg click orbital spin
        if (staticPose) {
          m.spinAngle = m.spinTarget;
        } else {
          m.spinAngle += (m.spinTarget - m.spinAngle) * dampSpin;
        }

        // Apply transforms
        m.root.position.set(m.posX, m.posY, m.posZ);
        m.root.scale.setScalar(m.scale);

        m.body.rotation.x = m.tiltX + m.dragRotX;
        m.body.rotation.y =
          idleYaw * (1 - m.hoverAmount * 0.75) +
          m.tiltY +
          m.dragRotY +
          m.spinAngle +
          stageSway;
        m.body.rotation.z = -m.tiltY * 0.08;

        // Modulate brushed champagne-gold specular rim highlight & cut crystal clarity on hover/focus
        const energy = Math.max(m.hoverAmount, m.focusAmount * 0.85);
        m.goldBezelMat.envMapIntensity = 1.5 + energy * 1.1;
        m.goldBezelMat.roughness = 0.27 - energy * 0.1;
        m.goldBezelMat.emissiveIntensity = energy * 0.22;

        m.goldCrestMat.envMapIntensity = 1.65 + energy * 0.95;
        m.goldCrestMat.emissiveIntensity = energy * 0.18;

        m.crystalRimMat.envMapIntensity = 2.35 + energy * 1.1;
        m.crystalRimMat.opacity = 0.38 + energy * 0.12;
        m.crystalFrontMat.envMapIntensity = 0.9 + energy * 0.45;

        // Keep engraved front face crisp & high-contrast across rest, hover, and focus
        const dimFactor = hasFocus && !isFocused ? 0.06 : 0.12;
        m.frontFaceMat.emissiveIntensity = dimFactor + m.hoverAmount * 0.02;

        // Update floating ground contact shadow proportionally to height & forward lift
        m.shadowMesh.position.x = m.posX;
        m.shadowMesh.position.z = m.posZ * 0.85;
        const heightLift = clamp((m.posY + 0.1) * 0.45 + m.posZ * 0.12, -0.2, 0.5);
        const shadowScale = (1 - heightLift * 0.18) * m.scale;
        m.shadowMesh.scale.set(shadowScale, shadowScale, 1);
        const baseShadowOpacity = hasFocus && !isFocused ? 0.42 : 0.72;
        m.shadowMat.opacity = clamp(
          baseShadowOpacity - heightLift * 0.22,
          0.25,
          0.85
        );
      }
    };

    const renderOnce = () => {
      updateFrame(0.016, prefersReducedMotion);
      renderer.render(scene, camera);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || !isInViewport || !isTabVisible || prefersReducedMotion) {
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      updateFrame(dt, false);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || !isInViewport || !isTabVisible) return;
      if (prefersReducedMotion) {
        renderOnce();
        return;
      }
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const updatePointerFromClient = (clientX: number, clientY: number) => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
      pointerNdc.set(nx, ny);
      localPointer.set(clientX - rect.left, clientY - rect.top);

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.medallionIndex;
        raycastHoverIndex = typeof idx === "number" ? idx : null;
      } else {
        raycastHoverIndex = null;
      }
      syncHoverState();
      if (prefersReducedMotion) renderOnce();
    };

    const triggerSpin = (idx: number) => {
      const m = medallions[idx];
      if (!m) return;
      if (!prefersReducedMotion) {
        m.spinTarget += Math.PI * 2;
      }
      if (prefersReducedMotion) renderOnce();
    };

    const handleSelectMedallion = (idx: number) => {
      if (activeFocusIndex === idx) {
        // Clicking the focused medallion gives it a fresh 360deg inspection spin
        triggerSpin(idx);
      } else {
        activeFocusIndex = idx;
        setFocusedIndex(idx);
        triggerSpin(idx);
      }
      if (prefersReducedMotion) renderOnce();
    };

    const handleResetGallery = () => {
      activeFocusIndex = null;
      setFocusedIndex(null);
      if (prefersReducedMotion) renderOnce();
    };

    controllerRef.current = {
      setCaptionHover: (index) => {
        captionHoverIndex = index;
        syncHoverState();
        if (prefersReducedMotion) renderOnce();
      },
      selectMedallion: handleSelectMedallion,
      spinMedallion: triggerSpin,
      resetGallery: handleResetGallery,
    };

    // Pointer Events on Stage
    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - dragLastX;
        const dy = e.clientY - dragLastY;
        dragDistance += Math.hypot(dx, dy);
        dragLastX = e.clientX;
        dragLastY = e.clientY;

        if (dragTargetIndex !== null) {
          const m = medallions[dragTargetIndex];
          m.dragRotY += dx * 0.012;
          m.dragRotX = clamp(m.dragRotX + dy * 0.008, -0.78, 0.78);
          m.velY = clamp(dx * 0.42, -12, 12);
          m.velX = clamp(dy * 0.25, -6, 6);
          m.idleTimer = 0;
        } else {
          stageSwayTarget = clamp(stageSwayTarget + dx * 0.0032, -0.42, 0.42);
        }

        if (prefersReducedMotion) renderOnce();
        return;
      }

      updatePointerFromClient(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      updatePointerFromClient(e.clientX, e.clientY);
      isDragging = true;
      dragTargetIndex = raycastHoverIndex;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      dragDistance = 0;
      stageEl.setPointerCapture(e.pointerId);
      syncHoverState();
    };

    const finishPointer = (e: PointerEvent, allowClick: boolean) => {
      if (!isDragging) return;
      const wasDragTarget = dragTargetIndex;
      const totalTravel =
        dragDistance +
        Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) * 0.25;

      isDragging = false;
      dragTargetIndex = null;
      if (stageEl.hasPointerCapture(e.pointerId)) {
        stageEl.releasePointerCapture(e.pointerId);
      }

      if (allowClick && totalTravel < 8) {
        if (wasDragTarget !== null) {
          handleSelectMedallion(wasDragTarget);
        } else if (activeFocusIndex !== null) {
          handleResetGallery();
        }
      }

      updatePointerFromClient(e.clientX, e.clientY);
      syncHoverState();
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);

    const onPointerLeave = () => {
      if (!isDragging) {
        raycastHoverIndex = null;
        pointerNdc.set(99, 99);
        syncHoverState();
        if (prefersReducedMotion) renderOnce();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeFocusIndex !== null) {
        handleResetGallery();
      }
    };

    stageEl.addEventListener("pointermove", onPointerMove);
    stageEl.addEventListener("pointerdown", onPointerDown);
    stageEl.addEventListener("pointerup", onPointerUp);
    stageEl.addEventListener("pointercancel", onPointerCancel);
    stageEl.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("keydown", onKeyDown);

    // ResizeObserver for crisp responsive sizing
    const ro = new ResizeObserver(() => {
      resize();
      if (prefersReducedMotion || !rafId) {
        renderOnce();
      }
    });
    ro.observe(stageEl);

    // IntersectionObserver pauses RAF completely (0% GPU) when offscreen
    const io = new IntersectionObserver(
      (entries) => {
        const nextInView = Boolean(entries[0]?.isIntersecting);
        isInViewport = nextInView;
        if (nextInView) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.01 }
    );
    io.observe(sectionEl);

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible && isInViewport) {
        startLoop();
      } else {
        stopLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion) {
        stopLoop();
        renderOnce();
      } else if (isInViewport && isTabVisible) {
        startLoop();
      }
    };
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);

    // Initial sizing & paint
    resize();
    renderOnce();
    startLoop();

    // Exhaustive Three.js & listener cleanup on unmount
    return () => {
      disposed = true;
      controllerRef.current = null;
      stopLoop();

      stageEl.removeEventListener("pointermove", onPointerMove);
      stageEl.removeEventListener("pointerdown", onPointerDown);
      stageEl.removeEventListener("pointerup", onPointerUp);
      stageEl.removeEventListener("pointercancel", onPointerCancel);
      stageEl.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      ro.disconnect();
      io.disconnect();

      medallions.forEach((m) => {
        m.frontTexture.dispose();
        m.rearTexture.dispose();
      });

      crystalRimGeo.dispose();
      goldBezelGeo.dispose();
      innerFilletGeo.dispose();
      crystalPaneGeo.dispose();
      facePlaneGeo.dispose();
      crestOuterRingGeo.dispose();
      crestInnerRingGeo.dispose();
      pinGeo.dispose();
      hitGeo.dispose();
      shadowGeo.dispose();

      disposableMaterials.forEach((mat) => mat.dispose());

      brushedBumpMap.dispose();
      brushedRoughMap.dispose();
      shadowTex.dispose();
      envRT.dispose();

      renderer.dispose();
      if (canvas.parentElement === stageEl) {
        stageEl.removeChild(canvas);
      }
    };
  }, []);

  const handleCaptionEnter = useCallback((idx: number) => {
    controllerRef.current?.setCaptionHover(idx);
  }, []);

  const handleCaptionLeave = useCallback(() => {
    controllerRef.current?.setCaptionHover(null);
  }, []);

  const handleCaptionClick = useCallback((idx: number) => {
    controllerRef.current?.selectMedallion(idx);
  }, []);

  const handleReset = useCallback(() => {
    controllerRef.current?.resetGallery();
  }, []);

  const handleSpinActive = useCallback(() => {
    if (focusedIndex !== null) {
      controllerRef.current?.spinMedallion(focusedIndex);
    }
  }, [focusedIndex]);

  const activeAward = activeIndex !== null ? protoAwards[activeIndex] : null;

  return (
    <section
      ref={sectionRef}
      aria-label="Recognition — Optical Crystal & Brushed Gold Medallions"
      className="relative flex min-h-screen w-full flex-col justify-center overflow-x-clip bg-[#FAF9F5] py-16 text-[#111215] md:py-20"
    >
      {/* Subtle overhead sunlit alabaster gallery ambiance (seamless, zero boxed border) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(68% 54% at 50% 42%, rgba(255, 255, 255, 0.78) 0%, rgba(250, 249, 245, 0) 74%)",
        }}
      />

      <div className="relative z-10 mx-auto w-full max-w-[1380px] px-6 sm:px-10">
        {/* Top-left upright Harvey serif heading & minimal interactive whisper */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2
            className="text-[clamp(2.5rem,4.6vw,4rem)] leading-[0.96] tracking-[-0.025em] text-[#111215]"
            style={{ fontFamily: FONT_HARVEY, fontWeight: 400 }}
          >
            Recognition
          </h2>

          <div className="flex items-center gap-3 pb-1">
            {focusedIndex !== null ? (
              <>
                <button
                  type="button"
                  onClick={handleSpinActive}
                  className="rounded-full border border-[#B89552]/40 bg-white/75 px-3 py-1 text-[10.5px] tracking-[0.16em] text-[#6B5427] uppercase transition-colors hover:border-[#B89552] hover:bg-white"
                  style={{ fontFamily: FONT_MONO }}
                >
                  Spin 360°
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-full border border-[#111215]/15 bg-white/75 px-3 py-1 text-[10.5px] tracking-[0.16em] text-[#111215] uppercase transition-colors hover:border-[#111215]/40 hover:bg-white"
                  style={{ fontFamily: FONT_MONO }}
                >
                  All plaques
                </button>
              </>
            ) : (
              <span
                className="text-[11px] tracking-[0.2em] text-[#6B6D75] uppercase"
                style={{ fontFamily: FONT_MONO }}
              >
                Hover · Drag · Click to inspect
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Seamless full-width transparent Three.js WebGL2 stage directly on #FAF9F5 */}
      <div
        ref={stageRef}
        role="region"
        aria-label="Interactive 3D recognition medallions. Hover to tilt, drag to rotate, click to spin and inspect."
        className={`relative z-10 mt-2 h-[500px] w-full select-none touch-none md:h-[540px] ${
          cursorMode === "grabbing"
            ? "cursor-grabbing"
            : cursorMode === "grab"
              ? "cursor-grab"
              : "cursor-default"
        }`}
      />

      {/* Minimal accessible caption strip synced bidirectionally with the 3D medallions */}
      <div className="relative z-10 mx-auto mt-1 w-full max-w-[1380px] px-6 sm:px-10">
        <div
          className="grid grid-cols-1 border-t border-[#111215]/10 sm:grid-cols-2 lg:grid-cols-4"
          role="list"
          aria-label="Awards index"
        >
          {protoAwards.map((award, idx) => {
            const isHighlighted = activeIndex === idx;
            const isFocused = focusedIndex === idx;
            return (
              <div key={award.title} role="listitem">
                <button
                  type="button"
                  onMouseEnter={() => handleCaptionEnter(idx)}
                  onMouseLeave={handleCaptionLeave}
                  onFocus={() => handleCaptionEnter(idx)}
                  onBlur={handleCaptionLeave}
                  onClick={() => handleCaptionClick(idx)}
                  aria-pressed={isFocused}
                  className="group relative flex w-full flex-col items-start gap-1 px-2 py-4 text-left transition-colors duration-200 focus-visible:outline-none sm:px-3"
                >
                  {/* Warm champagne-gold active top rule */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 -top-px h-[2px] bg-[#B89552] transition-opacity duration-200 ${
                      isHighlighted ? "opacity-100" : "opacity-0"
                    }`}
                  />

                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`text-[11px] tracking-[0.18em] uppercase tabular-nums transition-colors duration-200 ${
                        isHighlighted ? "text-[#8F6D2D]" : "text-[#7A7C84]"
                      }`}
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {award.year}
                    </span>
                    <span
                      className={`text-[10px] tracking-[0.16em] uppercase transition-opacity duration-200 ${
                        isFocused
                          ? "text-[#8F6D2D] opacity-100"
                          : isHighlighted
                            ? "text-[#7A7C84] opacity-100"
                            : "opacity-0"
                      }`}
                      style={{ fontFamily: FONT_MONO }}
                    >
                      {isFocused ? "Focused" : "Inspect"}
                    </span>
                  </div>

                  <p
                    className={`text-[14.5px] leading-snug tracking-[-0.01em] transition-colors duration-200 ${
                      isHighlighted ? "text-[#111215]" : "text-[#2E3036]"
                    }`}
                    style={{ fontFamily: FONT_SANS, fontWeight: 500 }}
                  >
                    {award.title}
                  </p>

                  <p
                    className={`text-[12px] leading-snug transition-colors duration-200 ${
                      isHighlighted ? "text-[#4D4F57]" : "text-[#7A7C84]"
                    }`}
                    style={{ fontFamily: FONT_SANS }}
                  >
                    {award.issuer}
                  </p>
                </button>
              </div>
            );
          })}
        </div>

        {/* Live polite caption readout for screen readers */}
        <p className="sr-only" aria-live="polite">
          {activeAward
            ? `${activeAward.year} · ${activeAward.title} · ${activeAward.issuer}`
            : "Four recognition medallions on display."}
        </p>
      </div>
    </section>
  );
}
