"use client";

import React, { useEffect, useRef, useState } from "react";

export type PortfolioVersion = "v0" | "v1" | "v2" | "v3";

export interface VersionSwitcherProps {
  current: PortfolioVersion;
  onSelect: (version: PortfolioVersion) => void;
  className?: string;
}

const DROPDOWN_VERSIONS: ReadonlyArray<{ id: PortfolioVersion; label: string }> = [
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

  const isV0Current = current === "v0";

  return (
    <div
      className={`relative inline-block h-10 w-10 shrink-0 sm:h-9 sm:w-9 ${className}`}
    >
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
        className="absolute right-0 top-0 flex w-10 flex-col border border-black/15 bg-white/88 text-[#0A0B0F] shadow-[0_2px_10px_rgba(0,0,0,0.06)] backdrop-blur-sm sm:w-9"
      >
        <button
          type="button"
          data-version-trigger="true"
          aria-label={
            open
              ? isV0Current
                ? "Current version v0 (Original)"
                : "Switch to v0 (Original)"
              : "Switch portfolio version"
          }
          aria-expanded={open}
          aria-haspopup="menu"
          aria-current={open && isV0Current ? "true" : undefined}
          title={open ? "v0 — Original" : "Switch version"}
          onClick={(e) => {
            if (!open) {
              setOpen(true);
              return;
            }
            if (e.detail !== 0 && e.timeStamp - hoverOpenedAtRef.current < 240) {
              return;
            }
            setOpen(false);
            if (!isV0Current) {
              onSelect("v0");
            }
          }}
          className={`inline-flex min-h-10 w-full cursor-pointer items-center justify-center text-xs transition-colors sm:min-h-9 ${
            open
              ? isV0Current
                ? "bg-black/[0.07] font-semibold text-[#0A0B0F]"
                : "text-[#0A0B0F]/70 hover:bg-black/[0.04] hover:text-[#0A0B0F]"
              : "font-medium text-[#0A0B0F]/80 hover:text-[#0A0B0F]"
          }`}
        >
          <span className="inline-flex items-center justify-center">
            <span>v</span>
            <span
              aria-hidden={!open}
              className={`inline-block overflow-hidden transition-[max-width,opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                open
                  ? "max-w-[1ch] translate-x-0 opacity-100"
                  : "max-w-0 -translate-x-0.5 opacity-0"
              }`}
            >
              0
            </span>
          </span>
        </button>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            open
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="flex flex-col overflow-hidden">
            {DROPDOWN_VERSIONS.map(({ id, label }) => {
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
                    if (!isCurrent) {
                      onSelect(id);
                    }
                  }}
                  className={`inline-flex min-h-10 w-full cursor-pointer items-center justify-center border-t border-black/10 text-xs transition-colors sm:min-h-9 ${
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
      </div>
    </div>
  );
}

export default VersionSwitcher;
