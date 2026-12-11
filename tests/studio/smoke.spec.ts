import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";
import { isIgnoredRequest } from "../support/network";
import { versionMenuItem, versionTrigger } from "../support/views";
import { ZONE_IDS, zoneLocator } from "../support/zones";

/**
 * Known noisy console errors that are not failures. Each entry needs a reason.
 * Errors caused by requests matching `isIgnoredRequest` are filtered by URL and
 * do not belong here.
 */
const CONSOLE_ERROR_ALLOWLIST: Array<{ pattern: RegExp; reason: string }> = [];

type Collected = { consoleErrors: string[]; pageErrors: string[] };

function collectErrors(page: Page): Collected {
  const collected: Collected = { consoleErrors: [], pageErrors: [] };
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    const sourceUrl = message.location().url ?? "";
    if (sourceUrl && isIgnoredRequest(sourceUrl)) return;
    const text = message.text();
    if (CONSOLE_ERROR_ALLOWLIST.some((entry) => entry.pattern.test(text))) return;
    collected.consoleErrors.push(`${text}${sourceUrl ? ` (${sourceUrl})` : ""}`);
  });
  page.on("pageerror", (error) => {
    collected.pageErrors.push(`${error.name}: ${error.message}`);
  });
  return collected;
}

async function scrollThroughPage(page: Page, steps: number) {
  for (let step = 1; step <= steps; step += 1) {
    await page.evaluate(
      ({ step, steps }) => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo(0, Math.round((max * step) / steps));
      },
      { step, steps }
    );
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1_000);
}

async function runSmoke(page: Page, usesTouch: boolean) {
  test.setTimeout(120_000);
  const errors = collectErrors(page);

  await page.goto("/", { waitUntil: "commit" });

  // The loader unmounts when the site is ready and the reveal has ended (no time cap; headless software GL needs about 12 s).
  // After "commit" the document can still be empty: without this the wait below passes before the loader's markup arrives.
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("[data-loader]")).toHaveCount(0, { timeout: 45_000 });
  // The withheld Hero parts fade in over 0.5 s and the loader hands over 0.7 s after that.
  await page.waitForTimeout(1_200);

  // Six zones, attached, non-zero height, in document order.
  for (const id of ZONE_IDS) {
    const zone = zoneLocator(page, id);
    await expect(zone, `zone ${id}`).toHaveCount(1);
    const height = await zone.evaluate((el) => (el as HTMLElement).offsetHeight);
    expect(height, `zone ${id} height`).toBeGreaterThan(0);
  }
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-zone]")).map((el) => el.getAttribute("data-zone"))
  );
  expect(order).toEqual([...ZONE_IDS]);

  // The version trigger is visible in the Hero, and the menu offers v2 and v1 with v3 current.
  const trigger = versionTrigger(page);
  await expect(trigger).toBeVisible();
  const triggerInHero = await trigger.evaluate((el) =>
    Boolean(el.closest('[data-zone="hero"]'))
  );
  expect(triggerInHero, "version trigger sits inside the hero zone").toBe(true);
  if (usesTouch) {
    await trigger.tap();
  } else {
    await trigger.click();
  }
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(versionMenuItem(page, "v2")).toBeVisible();
  await expect(versionMenuItem(page, "v1")).toBeVisible();
  const current = page.getByRole("button", { name: "Current version v3 (Studio)", exact: true });
  await expect(current).toBeVisible();
  await expect(current).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  // Structural scroll (window.scrollTo, not the damper path) to the bottom and back.
  await scrollThroughPage(page, 20);

  expect(errors.pageErrors, "page errors").toEqual([]);
  expect(errors.consoleErrors, "console errors").toEqual([]);
}

test("studio loads, exposes six zones in order and scrolls without errors", async ({ page }) => {
  await runSmoke(page, false);
});

test("studio loads, exposes six zones in order and scrolls without errors @phone", async ({
  page,
}) => {
  await runSmoke(page, true);
});
