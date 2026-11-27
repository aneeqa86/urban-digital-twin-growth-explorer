import { describe, expect, it } from "vitest";
import type { MassingMetrics } from "../src/lib/massing.ts";
import { checkCompliance, maxCompliantFloors, parseZoningAttributes, type ZoningRule } from "../src/lib/zoning.ts";

const rule: ZoningRule = {
  parcelId: "P-1A-1",
  zoneCode: "MU",
  zoneName: "Mixed use",
  maxFar: 3.5,
  maxHeightM: 45,
  minSetbackM: 3,
};

const metrics = (over: Partial<MassingMetrics> = {}): MassingMetrics => ({
  footprintAreaM2: 1000,
  plotAreaM2: 2400,
  gfaM2: 8000,
  far: 8000 / 2400,
  heightM: 35,
  setbackM: 4,
  withinPlot: true,
  ...over,
});

describe("checkCompliance", () => {
  it("passes when FAR, height, setback and plot containment are all within limits", () => {
    const result = checkCompliance(metrics(), rule);
    expect(result.status).toBe("pass");
    expect(result.checks.map((c) => [c.id, c.pass])).toEqual([
      ["plot", true],
      ["far", true],
      ["height", true],
      ["setback", true],
    ]);
  });

  it("fails FAR with the excess floor area in the reason params", () => {
    const result = checkCompliance(metrics({ gfaM2: 9600, far: 4 }), rule);
    const far = result.checks.find((c) => c.id === "far")!;
    expect(result.status).toBe("fail");
    expect(far.pass).toBe(false);
    expect(far.reasonKey).toBe("compliance.far.fail");
    expect(far.params.excessM2).toBe(1200);
  });

  it("fails height and reports how far over the limit it is", () => {
    const height = checkCompliance(metrics({ heightM: 52.5 }), rule).checks.find((c) => c.id === "height")!;
    expect(height.pass).toBe(false);
    expect(height.params.over).toBe(7.5);
  });

  it("treats a value exactly at the limit as compliant", () => {
    const result = checkCompliance(metrics({ heightM: 45, setbackM: 3, gfaM2: 8400, far: 3.5 }), rule);
    expect(result.status).toBe("pass");
  });

  it("fails setback and plot when the footprint leaves the plot", () => {
    const result = checkCompliance(metrics({ withinPlot: false, setbackM: 0 }), rule);
    const setback = result.checks.find((c) => c.id === "setback")!;
    expect(result.checks.find((c) => c.id === "plot")!.pass).toBe(false);
    expect(setback.reasonKey).toBe("compliance.setback.outside");
  });

  it("is incomplete without a rule, plot or footprint", () => {
    expect(checkCompliance(metrics(), null).status).toBe("incomplete");
    expect(checkCompliance(metrics({ plotAreaM2: null }), rule).status).toBe("incomplete");
    expect(checkCompliance(metrics({ footprintAreaM2: 0 }), rule).status).toBe("incomplete");
  });
});

describe("parseZoningAttributes", () => {
  it("reads the layer attributes", () => {
    expect(
      parseZoningAttributes({ parcel_id: "P", zone_code: "R1", zone_name: "Villa", max_far: 1.2, max_height_m: 12, min_setback_m: 4 }),
    ).toEqual({ parcelId: "P", zoneCode: "R1", zoneName: "Villa", maxFar: 1.2, maxHeightM: 12, minSetbackM: 4 });
  });

  it("rejects features with missing limits", () => {
    expect(parseZoningAttributes({ parcel_id: "P", max_far: 1.2 })).toBeNull();
  });
});

describe("maxCompliantFloors", () => {
  it("takes the stricter of the FAR and height limits", () => {
    // FAR: 3.5 * 2400 / 1000 = 8.4 -> 8 floors; height: 45 / 3.5 = 12.8 -> 12 floors.
    expect(maxCompliantFloors(1000, 2400, 3.5, rule)).toBe(8);
    // Small footprint: FAR allows 84, height allows 12.
    expect(maxCompliantFloors(100, 2400, 3.5, rule)).toBe(12);
    expect(maxCompliantFloors(0, 2400, 3.5, rule)).toBe(0);
  });
});
