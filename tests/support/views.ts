import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Portfolio views as the version switcher names them (app/components/VersionSwitcher.tsx):
 * v0 Original, v1 Terminal, v2 Synthwave, v3 Studio (the default on every fresh load).
 */
export type ViewId = "v0" | "v1" | "v2" | "v3";

const MENU_ITEM_NAME: Record<Exclude<ViewId, "v0">, string> = {
  v1: "Switch to v1 (Terminal)",
  v2: "Switch to v2 (Synthwave)",
  v3: "Switch to v3 (Studio)",
};

/**
 * The switcher's trigger button. Its accessible name depends on state:
 * closed "Switch portfolio version"; open and not on v0 "Switch to v0 (Original)";
 * open on v0 "Current version v0 (Original)".
 */
export function versionTrigger(page: Page): Locator {
  return page.getByRole("button", {
    name: /^(Switch portfolio version|Switch to v0 \(Original\)|Current version v0 \(Original\))$/,
  });
}

/** A menu item in the open switcher (`Switch to vN (Label)`). */
export function versionMenuItem(page: Page, view: Exclude<ViewId, "v0">): Locator {
  return page.getByRole("button", { name: MENU_ITEM_NAME[view], exact: true });
}

/** An element that exists only once the given view has rendered. */
export function viewMarker(page: Page, view: ViewId): Locator {
  switch (view) {
    case "v0":
      return page.locator(".v0-root").first();
    case "v1":
      return page.getByRole("textbox", { name: "Terminal command" });
    case "v2":
      return page.locator(".hero-marquee").first();
    case "v3":
      return page.locator('section[aria-label="Projects"]');
  }
}

/**
 * Open the switcher menu. Pointer hover opens it, and a click within 240 ms of the
 * hover-open is ignored by design, so a Playwright click (which hovers first)
 * leaves it open. Click menu items right after this: moving the pointer away closes it.
 */
export async function openVersionMenu(page: Page): Promise<void> {
  const trigger = versionTrigger(page);
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
}

/** Switch from whatever view is showing to `view` through the version switcher. */
export async function switchView(page: Page, view: ViewId): Promise<void> {
  await openVersionMenu(page);
  if (view === "v0") {
    // The trigger itself selects v0 when the menu is open. A keyboard activation
    // (event.detail === 0) is not subject to the 240 ms hover guard.
    await versionTrigger(page).press("Enter");
  } else {
    await versionMenuItem(page, view).click();
  }
  await expect(viewMarker(page, view)).toBeAttached({ timeout: 30_000 });
}

/**
 * Load the site and show `view`. Studio (v3) is the default after every load
 * (`useState("studio")` in app/page.tsx; the view is not persisted).
 */
export async function openView(page: Page, view: ViewId, baseUrl?: string): Promise<void> {
  // Turbopack can replace the first document while compiling a cold route on the
  // dev server. Waiting only for the response commit avoids treating that as a
  // failed navigation; the visible trigger below is the real readiness gate.
  const base = baseUrl ?? "/";
  const target =
    view === "v3"
      ? base
      : `${base}${base.includes("?") ? "&" : "?"}loader=skip`;
  await page.goto(target, { waitUntil: "commit" });
  await expect(versionTrigger(page)).toBeVisible({ timeout: 30_000 });
  if (view === "v3") {
    await expect(viewMarker(page, "v3")).toBeAttached({ timeout: 30_000 });
    return;
  }
  await switchView(page, view);
}
