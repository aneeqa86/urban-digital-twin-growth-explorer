/** Planar geometry in a local metric frame. Pure functions, unit-tested, no SDK imports. */

export type LngLat = [number, number];
export type XY = [number, number];

const EARTH_RADIUS_M = 6_371_008.8;
const DEG = Math.PI / 180;

/** Equirectangular projection around an origin. Error is below 0.1% within a few kilometres. */
export function toLocal([lon, lat]: LngLat, [lon0, lat0]: LngLat): XY {
  return [(lon - lon0) * DEG * EARTH_RADIUS_M * Math.cos(lat0 * DEG), (lat - lat0) * DEG * EARTH_RADIUS_M];
}

export function fromLocal([x, y]: XY, [lon0, lat0]: LngLat): LngLat {
  return [lon0 + x / (EARTH_RADIUS_M * Math.cos(lat0 * DEG)) / DEG, lat0 + y / EARTH_RADIUS_M / DEG];
}

/** Drops a duplicated closing vertex so rings can be handled uniformly. */
export function openRing<T extends XY | LngLat>(ring: readonly T[]): T[] {
  if (ring.length > 1) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
  }
  return ring.slice();
}

export function signedArea(ring: readonly XY[]): number {
  const pts = openRing(ring);
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[(i + 1) % pts.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function polygonArea(ring: readonly XY[]): number {
  return Math.abs(signedArea(ring));
}

export function centroid(ring: readonly XY[]): XY {
  const pts = openRing(ring);
  const a = signedArea(pts);
  if (Math.abs(a) < 1e-9) {
    const sx = pts.reduce((s, p) => s + p[0], 0);
    const sy = pts.reduce((s, p) => s + p[1], 0);
    return [sx / pts.length, sy / pts.length];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[(i + 1) % pts.length]!;
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export function pointInPolygon([x, y]: XY, ring: readonly XY[]): boolean {
  const pts = openRing(ring);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distancePointToSegment([px, py]: XY, [ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function orientation(a: XY, b: XY, c: XY): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Proper intersection (crossing) between two segments; touching endpoints do not count. */
export function segmentsCross(a: XY, b: XY, c: XY, d: XY): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function edges(ring: readonly XY[]): [XY, XY][] {
  const pts = openRing(ring);
  return pts.map((p, i) => [p, pts[(i + 1) % pts.length]!] as [XY, XY]);
}

/** True when every vertex of `inner` lies inside `outer` and no edges cross. */
export function polygonWithin(inner: readonly XY[], outer: readonly XY[]): boolean {
  if (!openRing(inner).every((p) => pointInPolygon(p, outer))) return false;
  const outerEdges = edges(outer);
  return edges(inner).every(([a, b]) => outerEdges.every(([c, d]) => !segmentsCross(a, b, c, d)));
}

/** Minimum distance between the boundaries of two polygons (0 if they cross). */
export function boundaryDistance(a: readonly XY[], b: readonly XY[]): number {
  const ea = edges(a);
  const eb = edges(b);
  let min = Infinity;
  for (const [p, q] of ea) {
    for (const [r, s] of eb) {
      if (segmentsCross(p, q, r, s)) return 0;
      min = Math.min(min, distancePointToSegment(p, r, s), distancePointToSegment(q, r, s));
      min = Math.min(min, distancePointToSegment(r, p, q), distancePointToSegment(s, p, q));
    }
  }
  return min;
}

function lineIntersection(p1: XY, d1: XY, p2: XY, d2: XY): XY | null {
  const denom = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / denom;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

export function isConvex(ring: readonly XY[]): boolean {
  const pts = openRing(ring);
  if (pts.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const o = orientation(pts[i]!, pts[(i + 1) % pts.length]!, pts[(i + 2) % pts.length]!);
    if (Math.abs(o) < 1e-12) continue;
    if (sign === 0) sign = Math.sign(o);
    else if (Math.sign(o) !== sign) return false;
  }
  return sign !== 0;
}

/**
 * Offsets a convex polygon inwards by `distance` (each edge moves parallel). Returns null for
 * non-convex input or when the inset collapses (setback larger than the plot allows).
 */
export function insetConvexPolygon(ring: readonly XY[], distance: number): XY[] | null {
  let pts = openRing(ring);
  if (!isConvex(pts)) return null;
  if (signedArea(pts) < 0) pts = pts.reverse();
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    return { p: [a[0] + nx * distance, a[1] + ny * distance] as XY, d: [b[0] - a[0], b[1] - a[1]] as XY };
  });
  const out: XY[] = [];
  for (let i = 0; i < lines.length; i++) {
    const prev = lines[(i - 1 + lines.length) % lines.length]!;
    const cur = lines[i]!;
    const p = lineIntersection(prev.p, prev.d, cur.p, cur.d);
    if (!p) return null;
    out.push(p);
  }
  // Each inset edge lies on the offset line of the same original edge; if any edge flipped
  // direction, the setback swallowed that side and the inset is degenerate.
  for (let i = 0; i < out.length; i++) {
    const a = out[i]!;
    const b = out[(i + 1) % out.length]!;
    const d = lines[i]!.d;
    if ((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1] <= 0) return null;
  }
  if (signedArea(out) <= 0 || !polygonWithin(out, pts)) return null;
  return out;
}

/** Regular grid of sample points inside a polygon (always includes the centroid when inside). */
export function samplePolygon(ring: readonly XY[], spacing: number): XY[] {
  const pts = openRing(ring);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out: XY[] = [];
  for (let x = minX + spacing / 2; x < maxX; x += spacing) {
    for (let y = minY + spacing / 2; y < maxY; y += spacing) {
      if (pointInPolygon([x, y], pts)) out.push([x, y]);
    }
  }
  const c = centroid(pts);
  if (out.length === 0 && pointInPolygon(c, pts)) out.push(c);
  return out;
}
