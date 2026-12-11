// `npm run gates [-- "<command>" "<command>" ...]`
//
// Takes the machine-wide lock, then runs in order, stopping at the first
// failure:
//   1. npm run build
//   2. the production server on 127.0.0.1:8433 (serve.mjs, PERF_SERVE_SKIP_BUILD=1)
//   3. npm run test:studio
//   4. npm run test:visual
//   5. every extra command passed after `--`, one shell command per argument
// then stops the server it started (by PID), deletes `.next` and releases the
// lock. The exit code is the first failing step's.
//
// Steps whose script is defined in package.json but whose implementation file
// has not landed yet (Phase 0 tasks run in parallel) are skipped with a note.
// Children inherit PORTFOLIO_MACHINE_LOCK_HELD=1 so they do not wait on the
// lock this process holds.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { acquire, release, LOCK_HELD_ENV } from "./machine-lock.mjs";
import { REPO_ROOT, killTree } from "./process-utils.mjs";

const SERVER_URL = "http://127.0.0.1:8433";
const SERVER_READY_TIMEOUT_MS = 180_000;

/** npm script -> file that must exist for the script to work. */
const SCRIPT_REQUIRES = {
  "test:visual": "tests/visual/stills.spec.ts",
  "test:visual:update": "tests/visual/update.mjs",
  "test:unit": "playwright.unit.config.ts",
  "perf:bench": "tests/perf/run.mjs",
  "perf:compare": "tests/perf/run.mjs",
  "perf:floor": "tests/perf/run.mjs",
  "perf:baseline:update": "tests/perf/run.mjs",
  "perf:budget": "tests/guards/budget.mjs",
};

const childEnv = { ...process.env, [LOCK_HELD_ENV]: "1" };
let server = null;

function log(message) {
  console.log(`\n[gates] ${message}`);
}

/** Missing implementation file for `npm run <script> ...`, or null. */
function missingRequirement(command) {
  const match = /^\s*npm(?:\.cmd)?\s+run(?:-script)?\s+([^\s]+)/.exec(command);
  if (!match) return null;
  const required = SCRIPT_REQUIRES[match[1]];
  if (!required) return null;
  return fs.existsSync(path.join(REPO_ROOT, required)) ? null : required;
}

function runShell(command, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: REPO_ROOT,
      stdio: "inherit",
      shell: true,
      env: { ...childEnv, ...extraEnv },
    });
    child.once("error", (error) => {
      console.error(`[gates] failed to start "${command}": ${error.message}`);
      resolve(1);
    });
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function isServerUp() {
  try {
    const response = await fetch(SERVER_URL, { redirect: "manual" });
    await response.arrayBuffer().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  if (await isServerUp()) {
    console.error(
      `[gates] ${SERVER_URL} already answers. Another process holds port 8433; it was not started by gates and is left alone.`
    );
    return 1;
  }
  let exited = null;
  server = spawn(process.execPath, [path.join(REPO_ROOT, "tests", "perf", "serve.mjs")], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: { ...childEnv, PERF_SERVE_SKIP_BUILD: "1" },
    detached: process.platform !== "win32",
  });
  server.once("exit", (code) => {
    exited = code ?? 1;
  });
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited !== null) {
      console.error(`[gates] the server exited early with code ${exited}`);
      server = null;
      return exited || 1;
    }
    if (await isServerUp()) return 0;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.error(`[gates] the server did not answer within ${SERVER_READY_TIMEOUT_MS / 1000} s`);
  return 1;
}

async function stopServer() {
  const child = server;
  server = null;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise((resolve) => child.once("exit", resolve));
  killTree(child.pid);
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 10_000))]);
}

async function deleteNextDir() {
  const target = path.join(REPO_ROOT, ".next");
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
      return true;
    } catch (error) {
      // Windows keeps handles open briefly after the server dies.
      if (attempt === 10) {
        console.error(`[gates] could not delete .next: ${error.message}`);
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  return false;
}

async function main() {
  let extras = process.argv.slice(2);
  if (extras[0] === "--") extras = extras.slice(1);

  process.on("exit", () => {
    if (server && server.exitCode === null) killTree(server.pid);
  });

  await acquire({ label: `gates ${path.basename(REPO_ROOT)}` });
  let exitCode = 0;
  try {
    const steps = [
      { name: "build", run: () => runShell("npm run build") },
      { name: "start production server", run: startServer },
      { name: "test:studio", command: "npm run test:studio" },
      { name: "test:visual", command: "npm run test:visual" },
      ...extras.map((command) => ({ name: command, command })),
    ];
    for (const step of steps) {
      const missing = step.command ? missingRequirement(step.command) : null;
      if (missing) {
        log(`skip "${step.name}": ${missing} does not exist yet (its task has not landed)`);
        continue;
      }
      log(`step "${step.name}"`);
      const code = step.run ? await step.run() : await runShell(step.command);
      if (code !== 0) {
        log(`step "${step.name}" failed with exit code ${code}`);
        exitCode = code;
        break;
      }
    }
  } finally {
    await stopServer();
    const deleted = await deleteNextDir();
    if (!deleted && exitCode === 0) exitCode = 1;
    release();
    log(exitCode === 0 ? "all gates passed" : `gates failed (exit ${exitCode})`);
  }
  return exitCode;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    release();
    process.exit(1);
  }
);
