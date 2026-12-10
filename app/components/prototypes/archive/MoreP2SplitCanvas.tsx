"use client";

import { useState } from "react";
import {
  archiveWorks,
  type ProtoProject,
} from "../../studio/studioData";

const FONT_SERIF = "var(--font-cormorant), Georgia, serif";
const FONT_SANS = "var(--font-geist-sans), system-ui, sans-serif";

function ImageEaselSlide({ project }: { project: ProtoProject }) {
  const frame = (
    <div className="w-fit max-w-full rounded-[4px] border border-black/[0.08] bg-[#F7F5F0] p-2.5 shadow-[0_24px_60px_-18px_rgba(17,18,21,0.13),0_4px_14px_-4px_rgba(17,18,21,0.05)] transition-[border-color,box-shadow] duration-[240ms] sm:p-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={project.image}
        alt={project.name}
        draggable={false}
        loading="eager"
        decoding="async"
        className="block h-auto w-auto max-h-[420px] max-w-full rounded-[2px] ring-1 ring-black/[0.06]"
      />
    </div>
  );

  return (
    <figure className="flex w-full flex-col items-center">
      {project.href ? (
        <a
          href={project.href}
          target="_blank"
          rel="noreferrer"
          tabIndex={-1}
          aria-label={`Open ${project.name}`}
          className="block w-fit max-w-full"
        >
          {frame}
        </a>
      ) : (
        frame
      )}
      <figcaption
        className="mt-5 max-w-[54ch] text-center text-[14.5px] leading-[1.6] text-[#4E5058]"
        style={{ fontFamily: FONT_SANS }}
      >
        {project.line}
      </figcaption>
    </figure>
  );
}

function TypographicPlateSlide({ project }: { project: ProtoProject }) {
  const plate = (
    <div className="relative flex min-h-[364px] w-full max-w-[620px] flex-col justify-between rounded-[3px] border border-black/[0.09] bg-[#F7F5F0] p-8 text-left shadow-[0_24px_60px_-18px_rgba(17,18,21,0.11),0_4px_14px_-4px_rgba(17,18,21,0.04)] sm:min-h-[396px] sm:p-11">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-3 rounded-[2px] border border-black/[0.06]"
      />

      <div aria-hidden="true" className="relative z-10 flex items-center gap-3">
        <span className="h-2 w-px bg-black/25" />
        <span className="h-px flex-1 bg-black/[0.12]" />
        <span className="h-2 w-px bg-black/25" />
      </div>

      <div className="relative z-10 my-auto py-9">
        <h3
          className="text-[clamp(2.25rem,3.6vw,3.35rem)] leading-[1.03] tracking-[-0.02em] text-[#111215]"
          style={{
            fontFamily: FONT_SERIF,
            fontWeight: 500,
            fontStyle: "normal",
          }}
        >
          {project.name}
        </h3>

        <div
          aria-hidden="true"
          className="my-6 h-px w-14 bg-[#111215]/25"
        />

        <p
          className="max-w-[44ch] text-[15.5px] leading-[1.65] text-[#45474F]"
          style={{ fontFamily: FONT_SANS }}
        >
          {project.line}
        </p>
      </div>

      <div aria-hidden="true" className="relative z-10 flex items-center gap-3">
        <span className="h-2 w-px bg-black/25" />
        <span className="h-px flex-1 bg-black/[0.12]" />
        <span className="h-2 w-px bg-black/25" />
      </div>
    </div>
  );

  if (project.href) {
    return (
      <a
        href={project.href}
        target="_blank"
        rel="noreferrer"
        tabIndex={-1}
        aria-label={`Open ${project.name}`}
        className="flex w-full justify-center"
      >
        {plate}
      </a>
    );
  }

  return <div className="flex w-full justify-center">{plate}</div>;
}

export default function MoreP2SplitCanvas() {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <section
      aria-label="Additional Projects Showcase"
      className="flex min-h-screen w-full items-center bg-white text-[#111215]"
    >
      <div className="mx-auto w-full max-w-[1320px] bg-white px-6 py-24 md:px-14">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-16 lg:gap-20">
          {/* Left Column (~40%): Pure upright Cormorant serif title index */}
          <div className="flex flex-col justify-center">
            <ul className="w-full border-t border-black/10">
              {archiveWorks.map((project, index) => {
                const isActive = index === activeIndex;
                const rowClasses =
                  "group relative flex w-full items-center justify-between gap-4 border-b border-black/10 py-3.5 text-left transition-colors duration-[240ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111215]";

                const inner = (
                  <>
                    <span
                      className={`block truncate text-[26px] leading-[1.15] tracking-[-0.015em] transition-[color,transform] duration-[240ms] ease-out sm:text-[29px] ${
                        isActive
                          ? "translate-x-1.5 text-[#111215]"
                          : "translate-x-0 text-[#686A72] group-hover:text-[#111215]"
                      }`}
                      style={{
                        fontFamily: FONT_SERIF,
                        fontWeight: 500,
                        fontStyle: "normal",
                      }}
                    >
                      {project.name}
                    </span>

                    {project.href && (
                      <span
                        aria-hidden="true"
                        className={`shrink-0 text-[15px] leading-none transition-[color,transform] duration-[240ms] ease-out ${
                          isActive
                            ? "translate-x-0.5 -translate-y-0.5 text-[#111215]"
                            : "text-[#111215]/30 group-hover:text-[#111215]/75"
                        }`}
                        style={{ fontFamily: FONT_SANS }}
                      >
                        ↗
                      </span>
                    )}

                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left bg-[#111215]/75 transition-transform duration-[240ms] ease-out ${
                        isActive ? "scale-x-100" : "scale-x-0"
                      }`}
                    />
                  </>
                );

                return (
                  <li key={project.name} data-project-row={project.name}>
                    {project.href ? (
                      <a
                        href={project.href}
                        target="_blank"
                        rel="noreferrer"
                        onMouseEnter={() => setActiveIndex(index)}
                        onFocus={() => setActiveIndex(index)}
                        className={rowClasses}
                      >
                        {inner}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIndex(index)}
                        onFocus={() => setActiveIndex(index)}
                        onClick={() => setActiveIndex(index)}
                        aria-pressed={isActive}
                        className={rowClasses}
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right Column (~60%): Sticky vertically centered museum easel */}
          <div className="relative order-first md:order-none">
            <div className="md:sticky md:top-[max(3rem,calc(50vh-260px))]">
              <div
                aria-live="polite"
                className="relative grid min-h-[460px] w-full items-center justify-items-center md:min-h-[520px]"
              >
                {archiveWorks.map((project, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <div
                      key={project.name}
                      aria-hidden={!isActive}
                      data-easel-slide={project.name}
                      data-active={isActive ? "true" : "false"}
                      className={`col-start-1 row-start-1 flex w-full items-center justify-center transition-[opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${
                        isActive
                          ? "pointer-events-auto z-10 translate-y-0 scale-100 opacity-100"
                          : "pointer-events-none z-0 translate-y-[4px] scale-[0.992] opacity-0"
                      }`}
                    >
                      {project.image ? (
                        <ImageEaselSlide project={project} />
                      ) : (
                        <TypographicPlateSlide project={project} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
