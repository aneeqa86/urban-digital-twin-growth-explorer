import type Polygon from "@arcgis/core/geometry/Polygon.js";
import { webMercatorToGeographic } from "@arcgis/core/geometry/support/webMercatorUtils.js";
import type { LngLat } from "../lib/geometry.ts";

/** Outer ring of a polygon (Web Mercator or WGS84) as an open lon/lat ring. */
export function polygonToRing(polygon: Polygon): LngLat[] {
  const geo = polygon.spatialReference?.isWebMercator ? (webMercatorToGeographic(polygon) as Polygon) : polygon;
  const ring = (geo.rings[0] ?? []).map(([x, y]) => [x, y] as LngLat);
  if (ring.length > 1) {
    const [a, b] = [ring[0]!, ring[ring.length - 1]!];
    if (a[0] === b[0] && a[1] === b[1]) ring.pop();
  }
  return ring;
}
