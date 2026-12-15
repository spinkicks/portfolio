"use client";

import { useEffect, useRef } from "react";

const SECRET_TRACK_SRC = "/secret/back-from-the-dead.mp3";
const SECRET_TRACK_START_SEC = 1.5;
const SECRET_SEQUENCE_LEN = 5;
const SECRET_SEQUENCE_HASH = 0x3a142990;
const KEY_IDLE_RESET_MS = 1400;

export interface SecretAudioHandle {
  audio: HTMLAudioElement;
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  ensurePlaying: () => void;
  dispose: () => void;
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Starts the secret track synchronously inside the triggering keydown gesture
 * so browsers allow immediate playback while returning an AnalyserNode for
 * real-time beat reactivity. Never touches the network until invoked.
 */
export function startSecretAudio(): SecretAudioHandle {
  const audio = new Audio(SECRET_TRACK_SRC);
  audio.loop = true;
  audio.preload = "auto";
  audio.volume = 0.88;

  const seekToStart = () => {
    try {
      if (audio.currentTime < SECRET_TRACK_START_SEC) {
        audio.currentTime = SECRET_TRACK_START_SEC;
      }
    } catch {
      // wait for metadata if browser disallows pre-metadata seek
    }
  };
  audio.addEventListener("loadedmetadata", seekToStart, { once: true });
  seekToStart();

  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;

  const AudioCtx =
    typeof window !== "undefined"
      ? window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      : undefined;

  if (AudioCtx) {
    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.68;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      void ctx.resume().catch(() => {});
    } catch {
      ctx = null;
      analyser = null;
    }
  }

  const ensurePlaying = () => {
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  };

  ensurePlaying();

  const dispose = () => {
    try {
      audio.removeEventListener("loadedmetadata", seekToStart);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    } catch {
      // ignore teardown errors
    }
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
  };

  return { audio, ctx, analyser, ensurePlaying, dispose };
}

/**
 * Passive global key-sequence hook active only while `armed` is true.
 * Compares via FNV-1a so the trigger string does not sit in plain text.
 */
export function useSecretTrigger({
  armed,
  onTrigger,
}: {
  armed: boolean;
  onTrigger: () => void;
}): void {
  const onTriggerRef = useRef(onTrigger);

  useEffect(() => {
    onTriggerRef.current = onTrigger;
  }, [onTrigger]);

  useEffect(() => {
    if (!armed) return;

    let buffer = "";
    let lastKeyAt = 0;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (event.key.length !== 1) return;

      const ch = event.key.toLowerCase();
      if (ch < "a" || ch > "z") return;

      const now = performance.now();
      if (now - lastKeyAt > KEY_IDLE_RESET_MS) {
        buffer = "";
      }
      lastKeyAt = now;

      buffer = (buffer + ch).slice(-SECRET_SEQUENCE_LEN);
      if (
        buffer.length === SECRET_SEQUENCE_LEN &&
        fnv1a32(buffer) === SECRET_SEQUENCE_HASH
      ) {
        buffer = "";
        onTriggerRef.current();
      }
    };

    window.addEventListener("keydown", onKeyDown, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [armed]);
}
