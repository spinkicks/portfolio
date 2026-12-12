// Shared helpers for the scroll diagnosis scripts: launch Chrome (headless by default, headed with headed:true),
// connect over CDP with playwright-core, open a page at a fixed viewport and device pixel ratio.
// Not run directly. Imported by run.mjs, zonemap.mjs.
// Env: CHROME_PATH (default: the standard Windows install path), PERF_BASE_URL (default http://127.0.0.1:8433),
//      REPO (repo root, default = current directory) for resolving playwright-core.
// Start the site first with: npm run perf:serve (takes the machine lock, builds, serves on 8433). Stop it when done.
// Only the Chrome process it spawns is ever closed, by the PID it got at spawn.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
const REPO = process.env.REPO ?? process.cwd();
const require = createRequire(REPO + "/package.json");
export const { chromium } = require("playwright-core");
export const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const BASE = process.env.PERF_BASE_URL ?? "http://127.0.0.1:8433";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Windows: Chrome's child processes outlive `proc.kill()` and keep the debugging port busy, so the next launch cannot connect. Ends the tree of the one PID this run started. */
function killTree(pid) {
  if (process.platform !== "win32" || !pid) return;
  try { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
}

/** True when nothing accepts connections on the debugging port (a Chrome that just closed can hold it for a while). */
function portIsFree(port) {
  return new Promise((resolve) => {
    const c = net.connect(port, "127.0.0.1");
    c.on("connect", () => { c.destroy(); resolve(false); });
    c.on("error", () => resolve(true));
  });
}

export async function launch({ profile, port = 9333, gpu = true, extra = [], headed = false }) {
  fs.mkdirSync(profile, { recursive: true });
  for (let i = 0; i < 90 && !(await portIsFree(port)); i++) await sleep(1000);
  const args = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    ...(headed ? ["--no-first-run", "--no-default-browser-check", "--window-position=0,0", "--window-size=1456,960"] : ["--headless=new", "--no-first-run", "--no-default-browser-check",
    "--window-size=1440,844", "--hide-scrollbars=false",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--enable-precise-memory-info"]),
    ...(gpu && !headed ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-webgpu"] : []),
    ...extra, "about:blank",
  ];
  let proc, pid, browser;
  // A Chrome started right after another closed sometimes listens but never answers: give it 15 s, then start it again.
  for (let attempt = 0; attempt < 3 && !browser; attempt++) {
    proc = spawn(CHROME, args, { stdio: "ignore", windowsHide: true });
    pid = proc.pid;
    for (let i = 0; i < 30 && !browser; i++) {
      try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }); } catch { await sleep(500); }
    }
    if (!browser) { try { proc.kill(); } catch {} killTree(pid); for (let i = 0; i < 30 && !(await portIsFree(port)); i++) await sleep(1000); }
  }
  if (!browser) throw new Error("no connect");
  return { proc, pid, browser, async close() { try { await browser.close(); } catch {} await sleep(1500); try { proc.kill(); } catch {} killTree(pid); } };
}

export async function newPage(browser, { w = 1440, h = 844, dsf = 2 } = {}) {
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dsf, mobile: false });
  return { page, cdp, ctx };
}
