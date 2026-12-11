// Machine-wide lock for builds, the benchmark server (port 8433), visual tests
// and timing runs. One lock file in the OS temp directory, so every git
// worktree on this machine sees the same file. Plain Node ESM, no dependencies.
//
//   import { acquire, release } from "./machine-lock.mjs";
//   await acquire({ label: "gates" });
//   try { ... } finally { release(); }
//
// Scripts started by `gates.mjs` inherit PORTFOLIO_MACHINE_LOCK_HELD=1 and must
// not take the lock again (see `acquireUnlessHeld`).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const LOCK_FILE_NAME = "portfolio-perf-machine.lock";
export const LOCK_PATH = path.join(os.tmpdir(), LOCK_FILE_NAME);
export const LOCK_HELD_ENV = "PORTFOLIO_MACHINE_LOCK_HELD";

const DEFAULT_WAIT_MS = 6 * 60 * 60 * 1000;
const DEFAULT_POLL_MS = 5_000;
const DEFAULT_REPORT_MS = 60_000;

/** Locks this process holds, keyed by lock path. */
const held = new Map();
let handlersInstalled = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True if a process with this PID exists. EPERM means it exists but is not ours. */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === "EPERM";
  }
}

/** Parsed lock file contents, or null if the file is missing or unreadable. */
export function readLock(lockPath = LOCK_PATH) {
  let raw;
  try {
    raw = fs.readFileSync(lockPath, "utf8");
  } catch {
    return null;
  }
  try {
    return { ...JSON.parse(raw), raw };
  } catch {
    // A half-written file from a writer that died mid-write: treat as stale.
    return { pid: 0, raw };
  }
}

function describe(info) {
  const since = info.startedAt ? `since ${info.startedAt}` : "start time unknown";
  return `pid ${info.pid}, label "${info.label ?? "?"}", worktree ${info.worktree ?? "?"}, ${since}`;
}

function installHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  process.on("exit", () => releaseAll());
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
    try {
      process.on(signal, () => {
        releaseAll();
        process.exit(signal === "SIGINT" ? 130 : 143);
      });
    } catch {
      // Signal not supported on this platform.
    }
  }
}

function tryCreate(lockPath, record) {
  try {
    fs.writeFileSync(lockPath, record, { flag: "wx" });
    return true;
  } catch (error) {
    if (error && error.code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Take the machine lock. Resolves once held; rejects after `waitMs`.
 * Options other than `label` and `waitMs` exist for the unit tests.
 */
export async function acquire({
  label = "unnamed",
  waitMs = DEFAULT_WAIT_MS,
  lockPath = LOCK_PATH,
  pollMs = DEFAULT_POLL_MS,
  reportMs = DEFAULT_REPORT_MS,
  log = (message) => console.log(message),
} = {}) {
  if (held.has(lockPath)) {
    throw new Error(`machine-lock: this process already holds ${lockPath}`);
  }
  const token = crypto.randomBytes(8).toString("hex");
  const record = JSON.stringify(
    {
      pid: process.pid,
      worktree: process.cwd(),
      label,
      startedAt: new Date().toISOString(),
      token,
    },
    null,
    2
  );

  const deadline = Date.now() + waitMs;
  let lastReport = 0;
  for (;;) {
    if (tryCreate(lockPath, record)) {
      held.set(lockPath, token);
      installHandlers();
      return { lockPath, token, label };
    }

    const current = readLock(lockPath);
    if (current === null) continue; // Released between our create and read: retry now.

    if (!isPidAlive(current.pid)) {
      // Stale: the owner died without releasing. Remove only the file we read,
      // so a lock created by someone else in the meantime survives.
      const again = readLock(lockPath);
      if (again && again.raw === current.raw) {
        try {
          fs.unlinkSync(lockPath);
          log(`machine-lock: removed stale lock (${describe(current)})`);
        } catch (error) {
          if (!error || error.code !== "ENOENT") throw error;
        }
      }
      continue;
    }

    const now = Date.now();
    if (now >= deadline) {
      throw new Error(
        `machine-lock: timed out after ${Math.round(waitMs / 1000)} s waiting for ${lockPath} (${describe(current)})`
      );
    }
    if (now - lastReport >= reportMs) {
      lastReport = now;
      log(`machine-lock: "${label}" waiting; held by ${describe(current)}`);
    }
    await sleep(Math.min(pollMs, Math.max(1, deadline - now)));
  }
}

/**
 * Release the lock if this process owns it. Returns true if a file was removed.
 * A lock owned by another process is never touched.
 */
export function release({ lockPath = LOCK_PATH } = {}) {
  const token = held.get(lockPath);
  if (!token) return false;
  held.delete(lockPath);
  const current = readLock(lockPath);
  if (!current || current.pid !== process.pid || current.token !== token) return false;
  try {
    fs.unlinkSync(lockPath);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") return false;
    throw error;
  }
}

function releaseAll() {
  for (const lockPath of [...held.keys()]) {
    try {
      release({ lockPath });
    } catch {
      // Best effort during shutdown.
    }
  }
}

/** True when a parent (gates.mjs) already holds the lock for this process tree. */
export function lockHeldByParent() {
  return process.env[LOCK_HELD_ENV] === "1";
}

/**
 * For scripts that start the server or a headed browser on their own:
 * take the lock unless running under `gates`. Returns true if this call took it.
 */
export async function acquireUnlessHeld(label, options = {}) {
  if (lockHeldByParent()) return false;
  await acquire({ label, ...options });
  return true;
}
