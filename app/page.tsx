"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import StudioSite from "./components/studio/StudioSite";

const loadMainSite = () => import("./components/MainSite");
const loadTerminalSite = () => import("./components/terminal/TerminalSite");
const loadV0Site = () => import("./components/v0/V0Site");

const MainSite = dynamic(loadMainSite, { ssr: false });
const TerminalSite = dynamic(loadTerminalSite, { ssr: false });
const V0Site = dynamic(loadV0Site, { ssr: false });

type PortfolioView = "studio" | "synthwave" | "terminal" | "v0";

function resetWindowScroll() {
  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
}

/**
 * Studio (90k particle portrait) is the default entry point. Synthwave,
 * Terminal, and historic v0 are explicit alternate views loaded on demand.
 */
export default function Home() {
  const [view, setView] = useState<PortfolioView>("studio");
  const [loadingView, setLoadingView] = useState<
    Exclude<PortfolioView, "studio"> | null
  >(null);

  const openSynthwave = useCallback(async () => {
    setLoadingView("synthwave");
    try {
      await loadMainSite();
      setView("synthwave");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, []);

  const openTerminal = useCallback(async () => {
    setLoadingView("terminal");
    try {
      await loadTerminalSite();
      setView("terminal");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, []);

  const openV0 = useCallback(async () => {
    setLoadingView("v0");
    try {
      await loadV0Site();
      setView("v0");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, []);

  const openStudio = useCallback(() => {
    setView("studio");
    resetWindowScroll();
  }, []);

  return (
    <>
      {loadingView ? (
        <p className="sr-only" role="status">
          Loading {loadingView}
        </p>
      ) : null}
      {view === "terminal" ? (
        <div className="theme-terminal">
          <TerminalSite
            onSwitch={openSynthwave}
            onOpenStudio={openStudio}
            onOpenV0={openV0}
          />
        </div>
      ) : view === "synthwave" ? (
        <div className="theme-wireframe">
          <MainSite
            onSwitch={openTerminal}
            onOpenStudio={openStudio}
            onOpenV0={openV0}
          />
        </div>
      ) : view === "v0" ? (
        <V0Site
          onToStudio={openStudio}
          onToSynthwave={openSynthwave}
          onToTerminal={openTerminal}
        />
      ) : (
        <div className="theme-studio">
          <StudioSite
            onToSynthwave={openSynthwave}
            onToTerminal={openTerminal}
            onToV0={openV0}
          />
        </div>
      )}
    </>
  );
}
