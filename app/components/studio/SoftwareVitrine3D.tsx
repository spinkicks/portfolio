"use client";

import Image from "next/image";
import React, { useEffect, useRef } from "react";
import { loopProbe } from "./core/perfProbe";
import { frameDt, isFrozen, nullAttr } from "./core/testHooks";

export type SoftwareVitrineController = {
  setTargetAngle: (rad: number) => void;
  setPointer: (nx: number, ny: number) => void;
  setDrag: (dragging: boolean, deltaX?: number) => void;
  setVisibility: (inView: boolean) => void;
};

type ChamberSpec = {
  id: number;
  lines: readonly [string, string];
  faceTransform: string;
  skyGrad: string;
  mossGrad: string;
  cloudOffset: string;
};

const CHAMBERS: readonly ChamberSpec[] = [
  {
    id: 0,
    lines: ["UT Austin", "CS '28"],
    faceTransform: "rotateY(0deg) translateZ(var(--sv-half-d))",
    skyGrad:
      "linear-gradient(180deg, #6293BE 0%, #9DC2DD 42%, #DAE7DC 68%, #284628 84%, #102014 100%)",
    mossGrad:
      "linear-gradient(180deg, rgba(4,14,7,0) 54%, rgba(4,14,7,0.48) 76%, rgba(4,14,7,0.82) 100%)",
    cloudOffset: "-8%",
  },
  {
    id: 1,
    lines: ["Developer", "with Agency"],
    faceTransform: "rotateY(90deg) translateZ(var(--sv-half-d))",
    skyGrad:
      "linear-gradient(180deg, #5B8BB4 0%, #9BBFD7 44%, #DCE7DA 68%, #274429 84%, #0E1E14 100%)",
    mossGrad:
      "linear-gradient(180deg, rgba(4,14,7,0) 54%, rgba(4,14,7,0.48) 76%, rgba(4,14,7,0.82) 100%)",
    cloudOffset: "4%",
  },
  {
    id: 2,
    lines: ["5× Hackathon", "Wins"],
    faceTransform: "rotateY(180deg) translateZ(var(--sv-half-d))",
    skyGrad:
      "linear-gradient(180deg, #6495BD 0%, #A4C8DE 44%, #E0EADC 68%, #294626 84%, #112113 100%)",
    mossGrad:
      "linear-gradient(180deg, rgba(4,14,7,0) 54%, rgba(4,14,7,0.48) 76%, rgba(4,14,7,0.82) 100%)",
    cloudOffset: "-14%",
  },
  {
    id: 3,
    lines: ["Eagle", "Scout"],
    faceTransform: "rotateY(270deg) translateZ(var(--sv-half-d))",
    skyGrad:
      "linear-gradient(180deg, #598AB3 0%, #97BDD8 44%, #D9E5D8 68%, #244026 84%, #0D1C12 100%)",
    mossGrad:
      "linear-gradient(180deg, rgba(4,14,7,0) 54%, rgba(4,14,7,0.48) 76%, rgba(4,14,7,0.82) 100%)",
    cloudOffset: "8%",
  },
];

function ChamberMotif({ id }: { id: number }) {
  if (id === 0) {
    // UT Austin Tower + oak canopy silhouette
    return (
      <svg
        viewBox="0 0 220 200"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[12%] bottom-[24%] h-[44%] w-[76%] opacity-90"
      >
        <path
          d="M92 175 L92 66 L102 66 L102 44 L107 34 L113 34 L118 44 L118 66 L128 66 L128 175 Z"
          fill="#EDE7D8"
          stroke="#4F584A"
          strokeWidth="1.5"
        />
        <rect x="103" y="76" width="5" height="12" rx="1" fill="#465645" opacity="0.65" />
        <rect x="112" y="76" width="5" height="12" rx="1" fill="#465645" opacity="0.65" />
        <ellipse cx="58" cy="148" rx="38" ry="26" fill="#2A4C2B" />
        <ellipse cx="164" cy="146" rx="40" ry="28" fill="#234325" />
        <ellipse cx="110" cy="166" rx="76" ry="22" fill="#1C391E" />
      </svg>
    );
  }
  if (id === 1) {
    // Architectural drafting monument & meadow ridge
    return (
      <svg
        viewBox="0 0 220 200"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[12%] bottom-[24%] h-[44%] w-[76%] opacity-90"
      >
        <polygon points="110,32 138,142 82,142" fill="#E6ECF0" opacity="0.88" />
        <polygon points="110,32 138,142 110,142" fill="#BDCBD6" opacity="0.72" />
        <path d="M18 168 Q75 128 135 152 Q178 140 208 170 L208 188 L18 188 Z" fill="#284A2A" />
        <circle cx="110" cy="76" r="14" fill="none" stroke="#365768" strokeWidth="1.4" opacity="0.65" />
      </svg>
    );
  }
  if (id === 2) {
    // Five-star competition crown over sage pines
    return (
      <svg
        viewBox="0 0 220 200"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[12%] bottom-[24%] h-[44%] w-[76%] opacity-90"
      >
        <path
          d="M110 46 L116 64 L135 64 L120 75 L126 93 L110 82 L94 93 L100 75 L85 64 L104 64 Z"
          fill="#EFF3EA"
          stroke="#486353"
          strokeWidth="1.4"
        />
        <path
          d="M66 112 C62 84, 78 62, 96 50 M154 112 C158 84, 142 62, 124 50"
          fill="none"
          stroke="#35583B"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path d="M22 172 Q110 132 200 172 L200 188 L22 188 Z" fill="#224124" />
      </svg>
    );
  }
  // Alpine peak & evergreen pines
  return (
    <svg
      viewBox="0 0 220 200"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-[12%] bottom-[24%] h-[44%] w-[76%] opacity-90"
    >
      <polygon points="40,164 110,44 182,164" fill="#CBD9DC" />
      <polygon points="110,44 134,86 118,80 105,92 94,82" fill="#F8FAF8" />
      <polygon points="56,168 72,118 88,168" fill="#1F3E24" />
      <polygon points="132,168 150,114 168,168" fill="#1B3720" />
      <path d="M20 174 Q110 144 202 174 L202 190 L20 190 Z" fill="#1A331C" />
    </svg>
  );
}

export default function SoftwareVitrine3D({
  controllerRef,
}: {
  controllerRef: React.MutableRefObject<SoftwareVitrineController | null>;
}) {
  const prismRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const state = {
      targetAngleY: -0.28,
      currentAngleY: -0.28,
      dragOffsetY: 0,
      dragVelY: 0,
      dragging: false,
      pointerX: 0,
      pointerY: 0,
      smoothPtrX: 0,
      smoothPtrY: 0,
      inView: false,
      rafId: 0,
      prevTime: 0,
      disposed: false,
    };

    const applyTransform = () => {
      const prism = prismRef.current;
      if (!prism) return;
      const viewY = state.currentAngleY + state.smoothPtrX * 0.14;
      const rotX = 0.035 + state.smoothPtrY * 0.08;
      const rotZ = -state.smoothPtrX * 0.022;
      const degY = (viewY * 180) / Math.PI;
      const degX = (-rotX * 180) / Math.PI;
      const degZ = (rotZ * 180) / Math.PI;
      prism.style.transform = `rotateX(${degX.toFixed(2)}deg) rotateZ(${degZ.toFixed(2)}deg) rotateY(${degY.toFixed(2)}deg)`;
    };

    const tickProbe = loopProbe({ id: "terrarium:tick", layer: "terrarium" });
    const stopLoop = () => {
      if (state.rafId) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
      tickProbe.setActive(false);
    };

    const tick = (now: number) => {
      const t0 = tickProbe.begin();
      state.rafId = 0;
      if (state.disposed || !state.inView || document.hidden) {
        tickProbe.setActive(false);
        tickProbe.end(t0, false);
        return;
      }

      const dt = frameDt(
        state.prevTime > 0
          ? Math.max(0.004, Math.min((now - state.prevTime) * 0.001, 0.05))
          : 0.016
      );
      // `?freeze` (P0-05): springs snap to their targets.
      const frozen = isFrozen();
      state.prevTime = now;

      if (!state.dragging) {
        state.dragOffsetY += state.dragVelY;
        state.dragVelY *= Math.exp(-dt * 6.5);
        state.dragOffsetY *= Math.exp(-dt * 2.2);
      }

      const desiredY = state.targetAngleY + state.dragOffsetY;
      const follow = frozen ? 1 : 1 - Math.exp(-dt * 10.5);
      state.currentAngleY += (desiredY - state.currentAngleY) * follow;

      const ptrFollow = frozen ? 1 : 1 - Math.exp(-dt * 7.5);
      state.smoothPtrX += (state.pointerX - state.smoothPtrX) * ptrFollow;
      state.smoothPtrY += (state.pointerY - state.smoothPtrY) * ptrFollow;

      applyTransform();

      const settled =
        !state.dragging &&
        Math.abs(desiredY - state.currentAngleY) < 0.002 &&
        Math.abs(state.dragVelY) < 0.002 &&
        Math.abs(state.pointerX - state.smoothPtrX) < 0.004 &&
        Math.abs(state.pointerY - state.smoothPtrY) < 0.004;

      if (!settled) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        tickProbe.setActive(false);
      }
      tickProbe.end(t0, true);
    };

    const wakeLoop = () => {
      if (state.disposed || !state.inView || document.hidden || state.rafId) return;
      state.prevTime = performance.now();
      state.rafId = window.requestAnimationFrame(tick);
      tickProbe.setActive(true);
    };

    applyTransform();

    controllerRef.current = {
      setTargetAngle(rad: number) {
        state.targetAngleY = rad;
        wakeLoop();
      },
      setPointer(nx: number, ny: number) {
        state.pointerX = nx;
        state.pointerY = ny;
        wakeLoop();
      },
      setDrag(dragging: boolean, deltaX?: number) {
        state.dragging = dragging;
        if (dragging && typeof deltaX === "number") {
          state.dragOffsetY += deltaX * 0.0095;
          state.dragVelY = deltaX * 0.008;
        } else if (dragging) {
          state.dragVelY = 0;
        }
        wakeLoop();
      },
      setVisibility(inView: boolean) {
        state.inView = inView;
        if (inView) {
          applyTransform();
          wakeLoop();
        } else {
          stopLoop();
        }
      },
    };

    return () => {
      state.disposed = true;
      stopLoop();
      controllerRef.current = null;
    };
  }, [controllerRef]);

  return (
    <div
      aria-label="Interactive spinning 3D optical crystal botanical terrarium"
      data-perf-null={nullAttr("terrarium")}
      className="relative z-20 flex h-[min(86svh,780px)] w-[min(94vw,780px)] items-center justify-center select-none"
      style={
        {
          perspective: "1350px",
          perspectiveOrigin: "50% 50%",
          "--sv-face-w": "min(56vw, 310px)",
          "--sv-face-h": "min(68svh, 500px)",
          "--sv-half-d": "calc(var(--sv-face-w) / 2)",
        } as React.CSSProperties
      }
    >
      <div
        ref={prismRef}
        className="relative"
        style={{
          width: "var(--sv-face-w)",
          height: "var(--sv-face-h)",
          transformStyle: "preserve-3d",
          transform: "rotateX(-2deg) rotateY(-16deg)",
        }}
      >
        {CHAMBERS.map((chamber) => (
          <div
            key={chamber.id}
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[6px]"
            style={{
              transform: chamber.faceTransform,
              backfaceVisibility: "hidden",
              border: "1px solid rgba(226, 246, 242, 0.48)",
              boxShadow:
                "inset 0 0 0 1px rgba(255,255,255,0.22), 0 18px 40px rgba(2,10,12,0.34)",
              backgroundImage: chamber.skyGrad,
            }}
          >
            {/* Soft sunlit cloud cutouts */}
            <Image
              src="/monolith/cloud-puff-a.webp"
              alt=""
              width={280}
              height={160}
              quality={75}
              draggable={false}
              className="pointer-events-none absolute top-[9%] h-auto w-[78%] opacity-90 select-none"
              style={{ left: chamber.cloudOffset }}
            />
            <Image
              src="/monolith/cloud-puff-b.webp"
              alt=""
              width={240}
              height={140}
              quality={75}
              draggable={false}
              className="pointer-events-none absolute right-[-6%] top-[20%] h-auto w-[64%] opacity-80 select-none"
            />

            {/* Minimal botanical crest & alpine silhouette */}
            <ChamberMotif id={chamber.id} />

            {/* Dark emerald moss floor contrast vignette */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{ backgroundImage: chamber.mossGrad }}
            />

            {/* Subtle optical crystal glass diagonal sheen */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 36%, rgba(210,245,240,0.08) 100%)",
              }}
            />

            {/* Upright Harvey serif label anchored cleanly at lower chamber edge */}
            <div className="pointer-events-none absolute inset-x-4 bottom-6 text-center">
              <div
                className="text-[clamp(1.65rem,4.6vw,2.35rem)] leading-[0.98] tracking-[-0.02em] text-white"
                style={{
                  fontFamily:
                    "var(--font-harvey), var(--font-cormorant), Georgia, serif",
                  fontWeight: 400,
                  fontStyle: "normal",
                  textShadow: "0 2px 12px rgba(3, 12, 6, 0.85)",
                }}
              >
                <div>{chamber.lines[0]}</div>
                <div>{chamber.lines[1]}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
