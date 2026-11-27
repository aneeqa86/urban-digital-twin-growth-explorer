import { describe, expect, it } from "vitest";
import {
  boundaryDistance,
  centroid,
  fromLocal,
  insetConvexPolygon,
  isConvex,
  openRing,
  pointInPolygon,
  polygonArea,
  polygonWithin,
  samplePolygon,
  segmentsCross,
  toLocal,
  type XY,
} from "../src/lib/geometry.ts";

const square: XY[] = [[0, 0], [10, 0], [10, 10], [0, 10]];

describe("geometry", () => {
  it("computes area and centroid for open and closed rings", () => {
    expect(polygonArea(square)).toBe(100);
    expect(polygonArea([...square, [0, 0]])).toBe(100);
    expect(centroid(square)).toEqual([5, 5]);
    expect(openRing([...square, [0, 0]])).toHaveLength(4);
  });

  it("round-trips the local projection near Riyadh", () => {
    const origin: [number, number] = [46.67, 24.71];
    const local = toLocal([46.68, 24.72], origin);
    expect(local[0]).toBeCloseTo(1010, -1);
    expect(local[1]).toBeCloseTo(1112, -1);
    const back = fromLocal(local, origin);
    expect(back[0]).toBeCloseTo(46.68, 10);
    expect(back[1]).toBeCloseTo(24.72, 10);
  });

  it("tests containment and crossings", () => {
    expect(pointInPolygon([5, 5], square)).toBe(true);
    expect(pointInPolygon([15, 5], square)).toBe(false);
    expect(segmentsCross([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    expect(segmentsCross([0, 0], [10, 0], [10, 0], [10, 10])).toBe(false);
    expect(polygonWithin([[2, 2], [4, 2], [4, 4]], square)).toBe(true);
    expect(polygonWithin([[2, 2], [14, 2], [4, 4]], square)).toBe(false);
  });

  it("measures the gap between nested boundaries", () => {
    expect(boundaryDistance([[3, 4], [6, 4], [6, 8], [3, 8]], square)).toBeCloseTo(2, 9);
    expect(boundaryDistance([[5, 5], [15, 5], [15, 6]], square)).toBe(0);
  });

  it("insets convex polygons by a setback and rejects impossible insets", () => {
    const inset = insetConvexPolygon(square, 2)!;
    expect(polygonArea(inset)).toBeCloseTo(36, 9);
    expect(boundaryDistance(inset, square)).toBeCloseTo(2, 9);
    expect(insetConvexPolygon([...square].reverse(), 2)).not.toBeNull();
    expect(insetConvexPolygon(square, 6)).toBeNull();
    expect(insetConvexPolygon([[0, 0], [10, 0], [5, 2], [10, 10], [0, 10]], 1)).toBeNull();
    expect(isConvex(square)).toBe(true);
  });

  it("samples points inside a polygon", () => {
    const pts = samplePolygon(square, 2);
    expect(pts).toHaveLength(25);
    expect(pts.every((p) => pointInPolygon(p, square))).toBe(true);
    expect(samplePolygon(square, 50)).toEqual([[5, 5]]);
  });
});
