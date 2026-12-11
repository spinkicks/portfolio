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
  const isDarkSurface = current !== "v3";
  const focusOutlineClass = isDarkSurface
    ? "focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/60"
    : "focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[#0A0B0F]/60";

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
        className={`absolute right-0 top-0 flex w-10 flex-col bg-transparent sm:w-9 ${
          isDarkSurface ? "text-white" : "text-[#0A0B0F]"
        }`}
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
          className={`inline-flex min-h-10 w-full cursor-pointer items-center justify-center bg-transparent text-xs transition-colors sm:min-h-9 ${focusOutlineClass} ${
            open
              ? isV0Current
                ? isDarkSurface
                  ? "font-semibold text-white"
                  : "font-semibold text-[#0A0B0F]"
                : isDarkSurface
                  ? "text-white/55 hover:text-white"
                  : "text-[#0A0B0F]/55 hover:text-[#0A0B0F]"
              : isDarkSurface
                ? "font-medium text-white/80 hover:text-white"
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
                  className={`inline-flex min-h-9 w-full cursor-pointer items-center justify-center bg-transparent text-xs transition-colors sm:min-h-8 ${focusOutlineClass} ${
                    isCurrent
                      ? isDarkSurface
                        ? "font-semibold text-white"
                        : "font-semibold text-[#0A0B0F]"
                      : isDarkSurface
                        ? "text-white/55 hover:text-white"
                        : "text-[#0A0B0F]/55 hover:text-[#0A0B0F]"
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
