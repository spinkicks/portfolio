// Production benchmark server: `next build` (unless PERF_SERVE_SKIP_BUILD=1),
// then `next start --hostname 127.0.0.1 --port 8433`. Plain Node ESM, no
// dependencies. Forwards stdio and exit codes. Stops only the child process
// tree it started, by PID. Never deletes `.next`: the caller does that after
// the server stops.

import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NEXT_BIN = path.join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next");

function killTree(pid) {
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

const PERF_HOST = "127.0.0.1";
const PERF_PORT = 8433;

function portInUse(host, port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", (error) => {
      if (error && (error.code === "EADDRINUSE" || error.code === "EACCES")) resolve(true);
      else reject(error);
    });
    probe.once("listening", () => probe.close(() => resolve(false)));
    probe.listen(port, host);
  });
}

let child = null;

function stopChild() {
  if (child && child.exitCode === null && child.signalCode === null) {
    killTree(child.pid);
  }
}

function run(args) {
  return new Promise((resolve) => {
    child = spawn(process.execPath, [NEXT_BIN, ...args], {
      cwd: REPO_ROOT,
      stdio: "inherit",
      env: process.env,
      detached: process.platform !== "win32",
    });
    child.once("error", (error) => {
      console.error(`perf:serve: failed to start next ${args[0]}: ${error.message}`);
      resolve(1);
    });
    child.once("exit", (code, signal) => {
      child = null;
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

async function main() {
  process.on("exit", stopChild);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
    try {
      process.on(signal, () => {
        stopChild();
        process.exit(signal === "SIGINT" ? 130 : 143);
      });
    } catch {
      // Signal not supported on this platform.
    }
  }

  if (await portInUse(PERF_HOST, PERF_PORT)) {
    console.error(
      `perf:serve: port ${PERF_PORT} on ${PERF_HOST} is already in use by another process. ` +
        "It was not started by this script, so it is left alone. Stop it yourself, or reuse it."
    );
    return 1;
  }

  if (process.env.PERF_SERVE_SKIP_BUILD !== "1") {
    const buildCode = await run(["build"]);
    if (buildCode !== 0) return buildCode;
  }
  if (await portInUse(PERF_HOST, PERF_PORT)) {
    console.error(`perf:serve: port ${PERF_PORT} was taken during the build; not starting.`);
    return 1;
  }
  return await run(["start", "--hostname", PERF_HOST, "--port", String(PERF_PORT)]);
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
