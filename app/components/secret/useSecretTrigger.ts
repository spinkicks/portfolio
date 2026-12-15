"use client";

import { useEffect, useRef } from "react";

export type SecretId = "gubby" | "petina";

export interface SecretTriggerTarget {
  id: SecretId;
  length: number;
  hash: number;
}

export const SECRET_TRIGGERS: readonly SecretTriggerTarget[] = [
  { id: "gubby", length: 5, hash: 0x3a142990 },
  { id: "petina", length: 6, hash: 0xd0b78160 },
];

export const PETINA_TRACK_SRC = "/secret/tommys-party.mp3";
export const PETINA_START_SEC = 52.0;
export const PETINA_LOOP_END_SEC = 357.8;

const DEFAULT_TRACK_SRC = "/secret/back-from-the-dead.mp3";
const DEFAULT_TRACK_START_SEC = 1.5;
const KEY_IDLE_RESET_MS = 1400;
const MAX_SEQUENCE_LEN = 6;

export interface SecretAudioOptions {
  src?: string;
  startSec?: number;
  loopStartSec?: number;
  loopEndSec?: number;
  volume?: number;
}

export interface SecretAudioHandle {
  audio: HTMLAudioElement;
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  ensurePlaying: () => void;
  togglePlay: () => boolean;
  toggleMute: () => boolean;
  isMuted: () => boolean;
  syncLoop: () => void;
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
 * Starts a secret track synchronously inside the triggering keydown gesture
 * so browsers allow immediate playback while returning an AnalyserNode for
 * real-time beat reactivity. Never touches the network until invoked.
 */
export function startSecretAudio(
  options: SecretAudioOptions = {}
): SecretAudioHandle {
  const src = options.src ?? DEFAULT_TRACK_SRC;
  const startSec = options.startSec ?? DEFAULT_TRACK_START_SEC;
  const loopStartSec = options.loopStartSec ?? 0;
  const loopEndSec = options.loopEndSec ?? 0;
  const targetVolume = options.volume ?? 0.88;
  const customLoop = loopStartSec > 0 || loopEndSec > 0;

  const audio = new Audio(src);
  audio.loop = !customLoop;
  audio.preload = "auto";
  audio.volume = targetVolume;

  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let gainNode: GainNode | null = null;
  let userMuted = false;
  let seekSettled = startSec <= 0;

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
      gainNode = ctx.createGain();
      // Hold output silent while seeking past 0:00 (e.g. 52.0s) so 0:00 never blips.
      gainNode.gain.value = seekSettled ? 1 : 0;
      source.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(ctx.destination);
      void ctx.resume().catch(() => {});
    } catch {
      ctx = null;
      analyser = null;
      gainNode = null;
    }
  }

  // Fallback mute while seeking when Web Audio is unavailable
  if (!gainNode && !seekSettled) {
    audio.muted = true;
  }

  const revealAudio = () => {
    if (seekSettled) return;
    seekSettled = true;
    if (gainNode && ctx) {
      const now = ctx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(userMuted ? 0 : 1, now + 0.025);
    } else {
      audio.muted = userMuted;
    }
  };

  const seekToStart = () => {
    try {
      if (audio.currentTime < startSec - 0.25) {
        audio.currentTime = startSec;
      } else {
        revealAudio();
      }
    } catch {
      // Wait for loadedmetadata if pre-metadata seek throws
    }
  };

  const onSeeked = () => {
    if (audio.currentTime >= startSec - 0.5) {
      revealAudio();
    }
  };

  const safetyTimer = window.setTimeout(revealAudio, 750);
  audio.addEventListener("loadedmetadata", seekToStart, { once: true });
  audio.addEventListener("seeked", onSeeked);
  seekToStart();

  const syncLoop = () => {
    if (!customLoop) return;
    if (loopEndSec > 0 && audio.currentTime >= loopEndSec) {
      try {
        audio.currentTime = loopStartSec;
      } catch {
        // ignore seek error before metadata
      }
    }
  };

  const onEnded = () => {
    if (!customLoop) return;
    try {
      audio.currentTime = loopStartSec;
      void audio.play().catch(() => {});
    } catch {
      // ignore replay errors
    }
  };

  if (customLoop) {
    audio.addEventListener("timeupdate", syncLoop);
    audio.addEventListener("ended", onEnded);
  }

  const ensurePlaying = () => {
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  };

  const togglePlay = (): boolean => {
    if (audio.paused) {
      ensurePlaying();
      return true;
    }
    audio.pause();
    return false;
  };

  const toggleMute = (): boolean => {
    userMuted = !userMuted;
    if (gainNode && ctx) {
      const now = ctx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(userMuted ? 0 : 1, now);
    } else {
      audio.muted = userMuted;
    }
    return userMuted;
  };

  const isMuted = (): boolean => userMuted;

  ensurePlaying();

  const dispose = () => {
    window.clearTimeout(safetyTimer);
    try {
      audio.removeEventListener("loadedmetadata", seekToStart);
      audio.removeEventListener("seeked", onSeeked);
      audio.removeEventListener("timeupdate", syncLoop);
      audio.removeEventListener("ended", onEnded);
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

  return {
    audio,
    ctx,
    analyser,
    ensurePlaying,
    togglePlay,
    toggleMute,
    isMuted,
    syncLoop,
    dispose,
  };
}

/**
 * Passive global key-sequence hook active only while `armed` is true.
 * Compares via FNV-1a so trigger strings do not sit in plain text.
 */
export function useSecretTrigger({
  armed,
  onTrigger,
}: {
  armed: boolean;
  onTrigger: (id: SecretId) => void;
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

      buffer = (buffer + ch).slice(-MAX_SEQUENCE_LEN);
      for (const target of SECRET_TRIGGERS) {
        if (buffer.length >= target.length) {
          const slice = buffer.slice(-target.length);
          if (fnv1a32(slice) === target.hash) {
            buffer = "";
            onTriggerRef.current(target.id);
            return;
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [armed]);
}
