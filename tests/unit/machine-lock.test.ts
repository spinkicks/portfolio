import { expect, test } from "@playwright/test";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Runs in the P0-09 unit project (`npm run test:unit`). Every case uses its own
// lock file in the OS temp directory, never the real machine lock.

const LOCK_MODULE = path.resolve(__dirname, "..", "perf", "machine-lock.mjs");
const LOCK_URL = pathToFileURL(LOCK_MODULE).href;

type LockModule = {
  acquire(options: {
    label?: string;
    waitMs?: number;
    lockPath?: string;
    pollMs?: number;
    reportMs?: number;
    log?: (message: string) => void;
  }): Promise<{ lockPath: string; token: string; label: string }>;
  release(options?: { lockPath?: string }): boolean;
  readLock(lockPath?: string): { pid: number; label?: string; worktree?: string; startedAt?: string } | null;
  LOCK_PATH: string;
  LOCK_FILE_NAME: string;
};

const loadLock = () => import(LOCK_URL) as Promise<LockModule>;

function tempLockPath() {
  return path.join(os.tmpdir(), `portfolio-perf-machine-test-${crypto.randomBytes(6).toString("hex")}.lock`);
}

/** A separate Node process that takes the lock and holds it until told to release. */
function spawnHolder(lockPath: string): Promise<ChildProcessWithoutNullStreams> {
  const script = `
    const lock = await import(${JSON.stringify(LOCK_URL)});
    await lock.acquire({ label: "unit-test holder", lockPath: ${JSON.stringify(lockPath)}, pollMs: 25, waitMs: 10000, log: () => {} });
    process.stdout.write("ACQUIRED\\n");
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      if (chunk.includes("release")) {
        lock.release({ lockPath: ${JSON.stringify(lockPath)} });
        process.stdout.write("RELEASED\\n");
      }
    });
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "pipe" });
  return new Promise((resolve, reject) => {
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
      if (out.includes("ACQUIRED")) resolve(child);
    });
    child.once("exit", (code) => reject(new Error(`holder exited early (${code})`)));
    child.once("error", reject);
  });
}

function waitForOutput(child: ChildProcessWithoutNullStreams, marker: string) {
  return new Promise<void>((resolve) => {
    const onData = (chunk: string) => {
      if (chunk.includes(marker)) {
        child.stdout.off("data", onData);
        resolve();
      }
    };
    child.stdout.on("data", onData);
  });
}

function stopHolder(child: ChildProcessWithoutNullStreams) {
  return new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill();
  });
}

/** PID of a process that has already exited. */
function deadPid(): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", () => resolve(child.pid!));
  });
}

test.describe("machine lock", () => {
  test("uses one file in the OS temp directory", async () => {
    const lock = await loadLock();
    expect(lock.LOCK_PATH).toBe(path.join(os.tmpdir(), "portfolio-perf-machine.lock"));
  });

  test("acquire is exclusive while the owner is alive", async () => {
    const lock = await loadLock();
    const lockPath = tempLockPath();
    const holder = await spawnHolder(lockPath);
    try {
      expect(lock.readLock(lockPath)?.pid).toBe(holder.pid);
      expect(lock.readLock(lockPath)?.label).toBe("unit-test holder");
      await expect(
        lock.acquire({ label: "contender", lockPath, waitMs: 400, pollMs: 25, log: () => {} })
      ).rejects.toThrow(/timed out/);
      expect(lock.readLock(lockPath)?.pid).toBe(holder.pid);
    } finally {
      await stopHolder(holder);
      fs.rmSync(lockPath, { force: true });
    }
  });

  test("a waiter takes the lock after the owner releases it", async () => {
    const lock = await loadLock();
    const lockPath = tempLockPath();
    const holder = await spawnHolder(lockPath);
    try {
      const waiting = lock.acquire({ label: "waiter", lockPath, waitMs: 10_000, pollMs: 25, log: () => {} });
      let settled = false;
      void waiting.then(() => (settled = true), () => (settled = true));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(settled, "waiter must block while the holder lives").toBe(false);

      const released = waitForOutput(holder, "RELEASED");
      holder.stdin.write("release\n");
      await released;
      await waiting;
      expect(lock.readLock(lockPath)?.pid).toBe(process.pid);
      expect(lock.release({ lockPath })).toBe(true);
      expect(fs.existsSync(lockPath)).toBe(false);
    } finally {
      lock.release({ lockPath });
      await stopHolder(holder);
      fs.rmSync(lockPath, { force: true });
    }
  });

  test("a lock left by a dead process is taken over", async () => {
    const lock = await loadLock();
    const lockPath = tempLockPath();
    const pid = await deadPid();
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid, worktree: "elsewhere", label: "crashed run", startedAt: new Date(0).toISOString(), token: "x" })
    );
    const messages: string[] = [];
    try {
      await lock.acquire({ label: "survivor", lockPath, waitMs: 2_000, pollMs: 25, log: (m) => messages.push(m) });
      expect(lock.readLock(lockPath)?.pid).toBe(process.pid);
      expect(messages.join("\n")).toMatch(/stale/);
    } finally {
      lock.release({ lockPath });
      fs.rmSync(lockPath, { force: true });
    }
  });

  test("release removes the lock only for its owner", async () => {
    const lock = await loadLock();
    const lockPath = tempLockPath();
    const holder = await spawnHolder(lockPath);
    try {
      // Not ours: release is a no-op and the holder's file stays.
      expect(lock.release({ lockPath })).toBe(false);
      expect(lock.readLock(lockPath)?.pid).toBe(holder.pid);
    } finally {
      await stopHolder(holder);
      fs.rmSync(lockPath, { force: true });
    }

    // Ours, but the file was replaced by another owner: release leaves it alone.
    await lock.acquire({ label: "owner", lockPath, waitMs: 1_000, pollMs: 25, log: () => {} });
    const foreign = JSON.stringify({ pid: process.ppid, label: "someone else", token: "other" });
    fs.writeFileSync(lockPath, foreign);
    try {
      expect(lock.release({ lockPath })).toBe(false);
      expect(fs.readFileSync(lockPath, "utf8")).toBe(foreign);
    } finally {
      fs.rmSync(lockPath, { force: true });
    }
  });
});
