// Shared helpers for the scroll diagnosis scripts: launch Chrome (headless by default, headed with headed:true),
// connect over CDP with playwright-core, open a page at a fixed viewport and device pixel ratio.
// Not run directly. Imported by run.mjs, zonemap.mjs.
// Env: CHROME_PATH (default: the standard Windows install path), PERF_BASE_URL (default http://127.0.0.1:8433),
//      REPO (repo root, default = current directory) for resolving playwright-core.
// Start the site first with: npm run perf:serve (takes the machine lock, builds, serves on 8433). Stop it when done.
// Only the Chrome process it spawns is ever closed, by the PID it got at spawn.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
const REPO = process.env.REPO ?? process.cwd();
const require = createRequire(REPO + "/package.json");
export const { chromium } = require("playwright-core");
export const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const BASE = process.env.PERF_BASE_URL ?? "http://127.0.0.1:8433";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ profile, port = 9333, gpu = true, extra = [], headed = false }) {
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    ...(headed ? ["--no-first-run", "--no-default-browser-check", "--window-position=0,0", "--window-size=1456,960"] : ["--headless=new", "--no-first-run", "--no-default-browser-check",
    "--window-size=1440,844", "--hide-scrollbars=false",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--enable-precise-memory-info"]),
    ...(gpu && !headed ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-webgpu"] : []),
    ...extra, "about:blank",
  ];
  const proc = spawn(CHROME, args, { stdio: "ignore", windowsHide: true });
  const pid = proc.pid;
  let browser;
  for (let i = 0; i < 60; i++) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); break; } catch { await sleep(500); }
  }
  if (!browser) { try { process.kill(pid); } catch {} throw new Error("no connect"); }
  return { proc, pid, browser, async close() { try { await browser.close(); } catch {} await sleep(1500); try { proc.kill(); } catch {} } };
}

export async function newPage(browser, { w = 1440, h = 844, dsf = 2 } = {}) {
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dsf, mobile: false });
  return { page, cdp, ctx };
}
