"use client";

import React, { useEffect, useRef, useState } from "react";

export type PortfolioVersion = "v0" | "v1" | "v2" | "v3";

export interface VersionSwitcherProps {
  current: PortfolioVersion;
  onSelect: (version: PortfolioVersion) => void;
  className?: string;
}

const VERSIONS: ReadonlyArray<{ id: PortfolioVersion; label: string }> = [
  { id: "v0", label: "Original" },
  { id: "v1", label: "Terminal" },
  { id: "v2", label: "Synthwave" },
  { id: "v3", label: "Studio" },
];

export function VersionSwitcher({
  current,
  onSelect,
  className = "",
}: VersionSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoverOpenedAtRef = useRef<number>(0);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const root = containerRef.current;
      if (root && !root.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch" && !open) {
          hoverOpenedAtRef.current = e.timeStamp;
          setOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch") setOpen(false);
      }}
      style={{
        fontFamily:
          'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
      }}
      className={`inline-flex items-stretch border border-black/15 bg-white/90 text-[#0A0B0F] shadow-[0_1px_4px_rgba(0,0,0,0.06)] backdrop-blur-sm ${className}`}
    >
      <div
        className={`grid transition-[grid-template-columns,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          open
            ? "grid-cols-[1fr] opacity-100"
            : "pointer-events-none grid-cols-[0fr] opacity-0"
        }`}
      >
        <div
          className={`flex items-stretch overflow-hidden ${
            open ? "border-r border-black/12" : ""
          }`}
        >
          {VERSIONS.map(({ id, label }) => {
            const isCurrent = id === current;
            return (
              <button
                key={id}
                type="button"
                tabIndex={open ? 0 : -1}
                aria-current={isCurrent ? "true" : undefined}
                aria-label={
                  isCurrent
                    ? `Current version ${id} (${label})`
                    : `Switch to ${id} (${label})`
                }
                title={`${id} — ${label}`}
                onClick={() => {
                  setOpen(false);
                  if (id !== current) {
                    onSelect(id);
                  }
                }}
                className={`inline-flex min-h-10 min-w-9 cursor-pointer items-center justify-center px-2.5 text-xs transition-colors sm:min-h-9 ${
                  isCurrent
                    ? "bg-black/[0.07] font-semibold text-[#0A0B0F]"
                    : "text-[#0A0B0F]/65 hover:bg-black/[0.04] hover:text-[#0A0B0F]"
                }`}
              >
                {id}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        aria-label="Switch portfolio version"
        aria-expanded={open}
        aria-haspopup="menu"
        title="Switch version"
        onClick={(e) => {
          setOpen((prev) => {
            if (prev && e.detail !== 0 && e.timeStamp - hoverOpenedAtRef.current < 450) {
              return true;
            }
            return !prev;
          });
        }}
        className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center px-3 text-xs font-medium text-[#0A0B0F]/80 transition-colors hover:text-[#0A0B0F] sm:min-h-9 sm:min-w-9"
      >
        v
      </button>
    </div>
  );
}

export default VersionSwitcher;
