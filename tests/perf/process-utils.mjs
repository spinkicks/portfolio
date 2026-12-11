// Small process helpers shared by serve.mjs and gates.mjs. Plain Node ESM.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Repository root (this file lives in tests/perf/). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The Next.js CLI entry, run with the current Node binary (no shell, real PID). */
export const NEXT_BIN = path.join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next");

/**
 * Stop a process this script started, and its descendants, by PID.
 * Windows: `taskkill /PID <pid> /T /F` (the tree rooted at that PID only).
 * POSIX: the child was spawned `detached`, so its process group is signalled.
 */
export function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
}
