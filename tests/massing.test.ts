import { describe, expect, it } from "vitest";
import { fromLocal, type LngLat, type XY } from "../src/lib/geometry.ts";
import {
  buildingHeight,
  computeMassing,
  floorAreaRatio,
  grossFloorArea,
  normaliseFloors,
  normaliseFloorToFloor,
} from "../src/lib/massing.ts";

const ORIGIN: LngLat = [46.61, 24.79];
const rect = (x0: number, y0: number, w: number, h: number): LngLat[] =>
  ([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]] as XY[]).map((p) => fromLocal(p, ORIGIN));

describe("GFA, FAR and height", () => {
  it("computes GFA as footprint x floors", () => {
    expect(grossFloorArea(400, 10)).toBe(4000);
  });

  it("computes FAR as GFA / plot area", () => {
    expect(floorAreaRatio(4800, 2400)).toBe(2);
    expect(() => floorAreaRatio(100, 0)).toThrow(RangeError);
  });

  it("computes height as floors x floor-to-floor", () => {
    expect(buildingHeight(12, 3.5)).toBe(42);
  });

  it("clamps floor inputs to supported ranges", () => {
    expect(normaliseFloors(0)).toBe(1);
    expect(normaliseFloors(12.6)).toBe(13);
    expect(normaliseFloors(Number.NaN)).toBe(1);
    expect(normaliseFloorToFloor(1)).toBe(2.5);
    expect(normaliseFloorToFloor(Number.POSITIVE_INFINITY)).toBe(3.5);
  });
});

describe("computeMassing", () => {
  it("measures a 20 x 30 m footprint on a 60 x 40 m plot", () => {
    const m = computeMassing({ footprint: rect(10, 5, 20, 30), floors: 8, floorToFloor: 3.5, plot: rect(0, 0, 60, 40) });
    expect(m.footprintAreaM2).toBeCloseTo(600, 0);
    expect(m.gfaM2).toBeCloseTo(4800, 0);
    expect(m.plotAreaM2).toBeCloseTo(2400, 0);
    expect(m.far).toBeCloseTo(2, 2);
    expect(m.heightM).toBe(28);
    expect(m.withinPlot).toBe(true);
    expect(m.setbackM).toBeCloseTo(5, 1);
  });

  it("returns null FAR and setback without a plot", () => {
    const m = computeMassing({ footprint: rect(0, 0, 10, 10), floors: 3, floorToFloor: 3, plot: null });
    expect(m.far).toBeNull();
    expect(m.setbackM).toBeNull();
    expect(m.gfaM2).toBeCloseTo(300, 0);
  });

  it("flags a footprint that spills outside the plot with zero setback", () => {
    const m = computeMassing({ footprint: rect(50, 10, 20, 10), floors: 2, floorToFloor: 3, plot: rect(0, 0, 60, 40) });
    expect(m.withinPlot).toBe(false);
    expect(m.setbackM).toBe(0);
  });

  it("handles an incomplete footprint", () => {
    const m = computeMassing({ footprint: rect(0, 0, 10, 10).slice(0, 2), floors: 3, floorToFloor: 3, plot: rect(0, 0, 60, 40) });
    expect(m.footprintAreaM2).toBe(0);
    expect(m.setbackM).toBeNull();
  });
});
