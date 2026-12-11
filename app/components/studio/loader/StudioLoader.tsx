"use client";

import dynamic from "next/dynamic";
import { preload } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { identity } from "../studioData";
import { createRevealGate, startLoader, type LoaderHandle } from "./controller";
import { decideNoticeOnce } from "./accelNotice";
import { LOADER_PICTURES, PICTURE_SIZES } from "./pictures";
import "./loader.css";

const subscribeNone = () => () => {};
const getNoNotice = () => null;

// Only a visitor whose acceleration looks off ever loads this.
const LoaderNotice = dynamic(() => import("./LoaderNotice"), { ssr: false });

/**
 * The loading screen of Studio `v3` (stage 1). Rendered in the server HTML so
 * it paints with the page's CSS before any script runs; `startLoader`
 * (controller.ts) drives it after hydration. Mount it once, first, inside the
 * Studio root. `onRelease` fires when the expansion has ended; the parent then
 * unmounts the loader and lets the withheld Hero parts arrive.
 *
 * Decorative parts are `aria-hidden`; the notice (focusable buttons) sits
 * outside that group. The "Loading" and "Loaded" announcement is the parent's
 * live region, so it survives the unmount.
 */
export default function StudioLoader({ onRelease }: { onRelease: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [gate] = useState(createRevealGate);
  const onReleaseRef = useRef(onRelease);
  const handleRef = useRef<LoaderHandle | null>(null);
  // Decided on the client only (the server snapshot is null).
  const decided = useSyncExternalStore(subscribeNone, decideNoticeOnce, getNoNotice);
  const [dismissed, setDismissed] = useState(false);
  const notice = dismissed ? null : decided;

  useEffect(() => {
    onReleaseRef.current = onRelease;
  }, [onRelease]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    handleRef.current = startLoader({
      root,
      gate,
      onRelease: () => onReleaseRef.current(),
    });
    return () => {
      // Unmount runs the cleanup before paint in `useLayoutEffect` below for
      // the Hero; this one only covers an unmount that never revealed.
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, [gate]);

  // Cancel the loader's animations and put the Hero back in the same commit
  // that removes the loader, so no frame shows the loader's end state alone.
  useLayoutEffect(
    () => () => {
      handleRef.current?.dispose();
      handleRef.current = null;
    },
    []
  );

  const first = LOADER_PICTURES[0];
  // Picture 1 is fetched before any script runs (AVIF only; WebP-only browsers fetch it from the markup).
  preload(first.fallbackSrc, {
    as: "image",
    imageSrcSet: first.avifSrcSet,
    imageSizes: PICTURE_SIZES,
    type: "image/avif",
    fetchPriority: "high",
  });

  return (
    <div ref={rootRef} data-loader="" className="studio-loader" data-loader-phase="loading">
      <div aria-hidden="true">
        <div className="studio-loader-panel" data-loader-panel="top" />
        <div className="studio-loader-panel" data-loader-panel="bottom" />
        <div className="studio-loader-panel" data-loader-panel="left" />
        <div className="studio-loader-panel" data-loader-panel="right" />
        <div className="studio-loader-window">
          <div className="studio-loader-content">
            <picture className="studio-loader-pic" data-pic="0" data-on="true">
              <source type="image/avif" srcSet={first.avifSrcSet} sizes={PICTURE_SIZES} />
              <img
                src={first.fallbackSrc}
                srcSet={first.webpSrcSet}
                sizes={PICTURE_SIZES}
                alt=""
                decoding="async"
                fetchPriority="high"
                draggable={false}
              />
            </picture>
          </div>
        </div>
        <span className="studio-loader-text studio-loader-label" data-loader-fade="">
          {identity.name}
        </span>
        <span
          className="studio-loader-text studio-loader-count"
          data-loader-fade=""
          data-loader-counter=""
        >
          <span className="studio-loader-digits" data-counter="">
            00
          </span>
          {" / 60 fps"}
        </span>
      </div>
      {notice ? (
        <LoaderNotice
          kind={notice}
          gate={gate}
          onDismiss={() => setDismissed(true)}
        />
      ) : null}
      <noscript>
        {/* Without JavaScript the loader never shows and the static Hero stays. */}
        <style>{`.studio-loader{display:none!important}[data-loader-state="hold"] [data-loader-withhold]{opacity:1!important;visibility:visible!important}`}</style>
      </noscript>
    </div>
  );
}
