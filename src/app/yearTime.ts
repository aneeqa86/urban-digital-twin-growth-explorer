import TimeExtent from "@arcgis/core/time/TimeExtent.js";

import type { Views } from "./context.ts";

/** The whole calendar year (UTC), which selects that year's slice of the annual land cover. */
export const yearExtent = (year: number): TimeExtent =>
  new TimeExtent({ start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year, 11, 31, 23, 59, 59)) });

/** Shows one land-cover year in both views. */
export function applyYear(views: Views, year: number | null): void {
  if (year === null) return;
  views.scene.timeExtent = yearExtent(year);
  views.map.timeExtent = yearExtent(year);
}
