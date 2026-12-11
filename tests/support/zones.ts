import type { Locator, Page } from "@playwright/test";

/** Studio v3 zone IDs, in document order (docs/perf/tasks/CONVENTIONS.md). */
export const ZONE_IDS = ["hero", "monolith", "featured", "gallery", "editorial", "footer"] as const;

export type ZoneId = (typeof ZONE_IDS)[number];

/** The root element of a zone, marked with `data-zone="<id>"`. */
export function zoneLocator(page: Page, id: ZoneId): Locator {
  return page.locator(`[data-zone="${id}"]`);
}
