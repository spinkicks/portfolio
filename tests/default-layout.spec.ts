import { expect, test } from "@playwright/test";
import { openView, switchView, versionTrigger, viewMarker } from "./support/views";

const baseUrl = process.env.PORTFOLIO_URL ?? "http://127.0.0.1:8422";

/** Unique Terminal masthead copy; not present in the synthwave layout. */
const TERMINAL_MASTHEAD = "visitor@spinkicks:~$";

test("fresh visits default to studio and other views require an explicit switch", async ({
  browser,
}) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${baseUrl}?loader=skip`, { waitUntil: "commit" });
    await expect(versionTrigger(page)).toBeVisible({ timeout: 30_000 });
    await expect(viewMarker(page, "v3")).toBeAttached();
    await context.close();
  }

  const context = await browser.newContext();
  const page = await context.newPage();
  await openView(page, "v1", baseUrl);
  await expect(page.getByRole("banner").getByText(TERMINAL_MASTHEAD)).toBeVisible();

  // The view is not persisted (`useState("studio")` in app/page.tsx).
  await page.reload({ waitUntil: "commit" });
  await expect(versionTrigger(page)).toBeVisible({ timeout: 30_000 });
  await expect(viewMarker(page, "v3")).toBeAttached();
  await expect(page.getByRole("banner").getByText(TERMINAL_MASTHEAD)).toHaveCount(0);
  await context.close();
});

test("terminal layout and rain shader stay idle until the visitor switches", async ({
  page,
}) => {
  const matrixRainRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/shaders/matrix-rain/")) {
      matrixRainRequests.push(request.url());
    }
  });

  await page.goto(baseUrl, { waitUntil: "load" });
  await expect(versionTrigger(page)).toBeVisible({ timeout: 30_000 });
  expect(matrixRainRequests).toEqual([]);

  await switchView(page, "v1");
  await expect(page.getByRole("banner").getByText(TERMINAL_MASTHEAD)).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);

  await switchView(page, "v2");
  await expect(viewMarker(page, "v2")).toBeVisible();
});

test("synthwave hero uses location without repeating the role", async ({ page }) => {
  await openView(page, "v2", baseUrl);
  const hero = page.locator(".hero-marquee");

  await expect(hero.getByText("Austin, TX", { exact: true })).toBeVisible();
  await expect(
    hero.getByText("Software Engineer · Applied AI · Austin, TX", { exact: true })
  ).toHaveCount(0);
});
