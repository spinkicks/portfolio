"use client";

import { useEffect, useMemo, useState } from "react";

const WORD_BANK = [
  "program",
  "follow",
  "general",
  "child",
  "present",
  "then",
  "year",
  "right",
  "through",
  "just",
  "also",
  "it",
  "take",
  "set",
  "more",
  "course",
  "say",
  "who",
  "these",
  "house",
  "since",
  "during",
  "order",
  "head",
  "some",
  "want",
  "time",
  "one",
  "hand",
  "between",
  "be",
  "well",
  "show",
  "own",
  "into",
  "we",
  "with",
  "little",
  "late",
  "way",
  "help",
  "right",
  "most",
  "first",
  "stand",
  "public",
  "possible",
  "point",
  "down",
  "of",
  "around",
  "time",
  "man",
  "possible",
  "from",
  "point",
];

function shuffle<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickWords(count: number) {
  return shuffle(WORD_BANK).slice(0, count);
}

function computeWpm(chars: number, startMs: number, endMs: number) {
  const seconds = Math.max(0.001, (endMs - startMs) / 1000);
  return Math.round(((chars / 5) * (60 / seconds) + Number.EPSILON) * 10) / 10;
}

export default function V0TypingTest() {
  const [promptWords, setPromptWords] = useState<string[]>(() => pickWords(10));
  const prompt = useMemo(() => promptWords.join(" "), [promptWords]);
  const targetWords = promptWords.length;
  const [input, setInput] = useState("");
  const [startTime, setStartTime] = useState<number | null>(null);
  const [finishTime, setFinishTime] = useState<number | null>(null);
  const [finishChars, setFinishChars] = useState<number | null>(null);
  const [bestWpm, setBestWpm] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!startTime || finishTime) return;
    const id = window.setInterval(() => setNow(Date.now()), 150);
    return () => window.clearInterval(id);
  }, [startTime, finishTime]);

  const normalizedTarget = useMemo(
    () => prompt.trim().replace(/\s+/g, " "),
    [prompt]
  );

  const normalizedInput = useMemo(
    () => input.trim().replace(/\s+/g, " "),
    [input]
  );

  const wordsTyped =
    normalizedInput.length > 0 ? normalizedInput.split(" ").length : 0;

  const elapsedMs = startTime
    ? Math.max(0, (finishTime ?? now) - startTime)
    : 0;
  const elapsedSeconds = elapsedMs / 1000;
  const charactersTyped = input.length;
  const charactersForFinal = finishChars ?? charactersTyped;

  const liveWpm =
    startTime && elapsedSeconds > 0
      ? Math.round(
          ((charactersTyped / 5) * (60 / elapsedSeconds) + Number.EPSILON) * 10
        ) / 10
      : 0;

  const finalWpm =
    finishTime && startTime
      ? computeWpm(charactersForFinal, startTime, finishTime)
      : null;

  const isComplete =
    normalizedInput.length > 0 &&
    normalizedInput === normalizedTarget &&
    normalizedTarget.split(" ").length === targetWords;

  const handleChange = (value: string) => {
    let activeStart = startTime;
    if (!activeStart && value.trim().length > 0) {
      activeStart = Date.now();
      setStartTime(activeStart);
      setNow(activeStart);
    }

    const nextNormalized = value.trim().replace(/\s+/g, " ");
    const nextComplete =
      nextNormalized.length > 0 &&
      nextNormalized === normalizedTarget &&
      normalizedTarget.split(" ").length === targetWords;

    if (nextComplete && activeStart) {
      const completedAt = Date.now();
      const chars = value.length;
      setFinishTime(completedAt);
      setFinishChars(chars);
      if (chars > 0) {
        const wpmScore = computeWpm(chars, activeStart, completedAt);
        setBestWpm((prev) => (prev !== null ? Math.max(prev, wpmScore) : wpmScore));
      }
    } else if (finishTime) {
      setFinishTime(null);
      setFinishChars(null);
    }

    setInput(value);
  };

  const handleManualFinish = () => {
    if (!startTime) return;
    const completedAt = Date.now();
    setFinishTime(completedAt);
    setFinishChars(charactersTyped);
    if (charactersTyped > 0) {
      const wpmScore = computeWpm(charactersTyped, startTime, completedAt);
      setBestWpm((prev) => (prev !== null ? Math.max(prev, wpmScore) : wpmScore));
    }
  };

  const handleReset = () => {
    setInput("");
    setStartTime(null);
    setFinishTime(null);
    setFinishChars(null);
    setNow(0);
    setPromptWords(pickWords(10));
  };

  return (
    <section className="glass-card card-hover space-y-4 rounded-xl p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="glow-cyan font-mono text-3xl text-cyan-200">
            Beat my <span className="font-mono text-cyan-700">200 WPM</span>
          </h3>
          <p className="font-mono text-sm text-zinc-400">
            Type this with 100% accuracy, and it will auto-submit.
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-2xl text-cyan-700">Target: 200 wpm</p>
          {bestWpm !== null && (
            <p className="font-mono text-sm text-emerald-300">
              Best: {bestWpm.toFixed(1)} wpm
            </p>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-cyan-800/40 bg-gradient-to-r from-cyan-900/40 via-black to-purple-900/30 p-4">
        <p className="font-mono text-lg text-zinc-400">{prompt}</p>
      </div>

      <div className="space-y-3">
        <textarea
          value={input}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="Type the words above..."
          className="min-h-[120px] w-full resize-none rounded-lg border border-cyan-700/50 bg-black/80 p-4 font-mono text-lg text-cyan-50 outline-none placeholder:text-cyan-300/60 focus:border-cyan-400"
        />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm text-zinc-400">Live</span>
            <span className="font-mono text-3xl text-cyan-200">
              {liveWpm.toFixed(1)}
            </span>
            <span className="text-sm text-zinc-500">wpm</span>
          </div>
          {finalWpm !== null && (
            <div className="flex items-baseline gap-2 text-emerald-300">
              <span className="text-sm text-zinc-400">Final</span>
              <span className="font-mono text-2xl">{finalWpm.toFixed(1)}</span>
              <span className="text-sm text-zinc-500">wpm</span>
            </div>
          )}
          <div className="font-mono text-sm text-zinc-400">
            Words: {wordsTyped}/{targetWords}
          </div>
          {isComplete ? (
            <span className="font-mono text-sm text-emerald-300">
              Perfect! Logged the score.
            </span>
          ) : (
            <span className="font-mono text-sm text-cyan-700">
              Type accurately. Everything counts.
            </span>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={handleReset}
          className="btn-glow rounded-lg border border-cyan-400/40 bg-cyan-700/50 px-4 py-2 text-cyan-50 transition hover:border-cyan-200"
        >
          Reset
        </button>
        {!isComplete && (
          <button
            type="button"
            onClick={handleManualFinish}
            disabled={!startTime}
            className="btn-glow rounded-lg border border-purple-400/40 bg-purple-700/50 px-4 py-2 text-purple-50 transition hover:border-purple-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            I&apos;m Done
          </button>
        )}
      </div>
    </section>
  );
}
