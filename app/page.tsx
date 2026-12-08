"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import StudioSite from "./components/studio/StudioSite";

const loadMainSite = () => import("./components/MainSite");
const loadTerminalSite = () => import("./components/terminal/TerminalSite");

const MainSite = dynamic(loadMainSite, { ssr: false });
const TerminalSite = dynamic(loadTerminalSite, { ssr: false });

type PortfolioView = "studio" | "synthwave" | "terminal";

/**
 * Studio (90k particle portrait) is the default entry point. Synthwave and
 * Terminal are explicit alternate views loaded on demand.
 */
export default function Home() {
  const [view, setView] = useState<PortfolioView>("studio");
  const [loadingView, setLoadingView] = useState<"synthwave" | "terminal" | null>(
    null
  );

  const openSynthwave = useCallback(async () => {
    setLoadingView("synthwave");
    try {
      await loadMainSite();
      setView("synthwave");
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
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, []);

  const openStudio = useCallback(() => {
    setView("studio");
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
          <TerminalSite onSwitch={openSynthwave} onOpenStudio={openStudio} />
        </div>
      ) : view === "synthwave" ? (
        <div className="theme-wireframe">
          <MainSite onSwitch={openTerminal} onOpenStudio={openStudio} />
        </div>
      ) : (
        <div className="theme-studio">
          <StudioSite
            onToSynthwave={openSynthwave}
            onToTerminal={openTerminal}
          />
        </div>
      )}
    </>
  );
}
