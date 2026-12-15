"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import StudioSite from "./components/studio/StudioSite";
import {
  PETINA_LOOP_END_SEC,
  PETINA_START_SEC,
  PETINA_TRACK_SRC,
  startSecretAudio,
  useSecretTrigger,
  type SecretAudioHandle,
  type SecretId,
} from "./components/secret/useSecretTrigger";

const loadMainSite = () => import("./components/MainSite");
const loadTerminalSite = () => import("./components/terminal/TerminalSite");
const loadV0Site = () => import("./components/v0/V0Site");
const loadSecretStage = () => import("./components/secret/MlgGubbyStage");
const loadPetinaStage = () => import("./components/secret/PetinaStage");

const MainSite = dynamic(loadMainSite, { ssr: false });
const TerminalSite = dynamic(loadTerminalSite, { ssr: false });
const V0Site = dynamic(loadV0Site, { ssr: false });
const SecretStage = dynamic(loadSecretStage, { ssr: false });
const PetinaStage = dynamic(loadPetinaStage, { ssr: false });

type PortfolioView =
  | "studio"
  | "synthwave"
  | "terminal"
  | "v0"
  | "secret"
  | "petina";

function resetWindowScroll() {
  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
}

/**
 * Studio (90k particle portrait) is the default entry point. Synthwave,
 * Terminal, and historic v0 are explicit alternate views loaded on demand.
 */
export default function Home() {
  const [view, setView] = useState<PortfolioView>("studio");
  const [studioCurtainOpen, setStudioCurtainOpen] = useState(false);
  const [skipStudioLoader, setSkipStudioLoader] = useState(false);
  const [loadingView, setLoadingView] = useState<
    Exclude<PortfolioView, "studio" | "secret" | "petina"> | null
  >(null);
  const secretAudioRef = useRef<SecretAudioHandle | null>(null);

  const disposeSecretAudio = useCallback(() => {
    secretAudioRef.current?.dispose();
    secretAudioRef.current = null;
  }, []);

  useEffect(() => disposeSecretAudio, [disposeSecretAudio]);

  const openSynthwave = useCallback(async () => {
    disposeSecretAudio();
    setLoadingView("synthwave");
    try {
      await loadMainSite();
      setStudioCurtainOpen(false);
      setSkipStudioLoader(false);
      setView("synthwave");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, [disposeSecretAudio]);

  const openTerminal = useCallback(async () => {
    disposeSecretAudio();
    setLoadingView("terminal");
    try {
      await loadTerminalSite();
      setStudioCurtainOpen(false);
      setSkipStudioLoader(false);
      setView("terminal");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, [disposeSecretAudio]);

  const openV0 = useCallback(async () => {
    disposeSecretAudio();
    setLoadingView("v0");
    try {
      await loadV0Site();
      setStudioCurtainOpen(false);
      setSkipStudioLoader(false);
      setView("v0");
      resetWindowScroll();
    } catch {
      // Keep current view; do not leave an unhandled rejection.
    } finally {
      setLoadingView(null);
    }
  }, [disposeSecretAudio]);

  const openStudio = useCallback(() => {
    disposeSecretAudio();
    setStudioCurtainOpen(false);
    setSkipStudioLoader(false);
    setView("studio");
    resetWindowScroll();
  }, [disposeSecretAudio]);

  const exitSecretToHero = useCallback(() => {
    disposeSecretAudio();
    setSkipStudioLoader(true);
    setStudioCurtainOpen(true);
    setView("studio");
    resetWindowScroll();
  }, [disposeSecretAudio]);

  const handleStudioLoaderOpen = useCallback(() => {
    setStudioCurtainOpen(true);
  }, []);

  const openSecret = useCallback(
    (id: SecretId) => {
      disposeSecretAudio();
      if (id === "petina") {
        secretAudioRef.current = startSecretAudio({
          src: PETINA_TRACK_SRC,
          startSec: PETINA_START_SEC,
          loopStartSec: PETINA_START_SEC,
          loopEndSec: PETINA_LOOP_END_SEC,
        });
        setStudioCurtainOpen(false);
        setView("petina");
        resetWindowScroll();
        void loadPetinaStage();
        return;
      }

      secretAudioRef.current = startSecretAudio();
      setStudioCurtainOpen(false);
      setView("secret");
      resetWindowScroll();
      void loadSecretStage();
    },
    [disposeSecretAudio]
  );

  const getSecretAudio = useCallback(() => secretAudioRef.current, []);

  useSecretTrigger({
    armed: view === "studio" && studioCurtainOpen,
    onTrigger: openSecret,
  });

  return (
    <>
      {loadingView ? (
        <p className="sr-only" role="status">
          Loading {loadingView}
        </p>
      ) : null}
      {view === "secret" ? (
        <SecretStage getAudio={getSecretAudio} onExit={exitSecretToHero} />
      ) : view === "petina" ? (
        <PetinaStage getAudio={getSecretAudio} onExit={exitSecretToHero} />
      ) : view === "terminal" ? (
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
            onLoaderOpen={handleStudioLoaderOpen}
            skipLoader={skipStudioLoader}
          />
        </div>
      )}
    </>
  );
}
