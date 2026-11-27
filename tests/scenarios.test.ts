import { describe, expect, it } from "vitest";
import { fromLocal, type LngLat, type XY } from "../src/lib/geometry.ts";
import {
  deleteScenario,
  evaluateScenario,
  nextScenarioName,
  renameScenario,
  scenariosToGeoJSON,
  type Scenario,
} from "../src/lib/scenarios.ts";
import { rotationToHeading, headingToRotation, normaliseDegrees, viewpointChanged } from "../src/lib/viewpoint.ts";

const O: LngLat = [46.61, 24.79];
const rect = (x: number, y: number, w: number, h: number): LngLat[] =>
  ([[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as XY[]).map((p) => fromLocal(p, O));

const scenario = (id: string, name: string, floors: number): Scenario => ({
  id,
  name,
  footprint: rect(10, 10, 20, 20),
  floors,
  floorToFloor: 3.5,
  plotId: "P-1",
  plot: rect(0, 0, 60, 40),
  rule: { parcelId: "P-1", zoneCode: "R2", zoneName: "Apartments", maxFar: 2, maxHeightM: 20, minSetbackM: 3 },
  createdAt: "2026-11-27T00:00:00Z",
});

describe("scenarios", () => {
  it("evaluates compliance per scenario", () => {
    expect(evaluateScenario(scenario("a", "A", 5)).compliance.status).toBe("pass");
    // 400 m² x 13 floors = 5200 m² on 2400 m² -> FAR 2.17 > 2; height 45.5 m > 20 m.
    expect(evaluateScenario(scenario("b", "B", 13)).compliance.status).toBe("fail");
  });

  it("names, renames and deletes", () => {
    const list = [scenario("a", "Scenario 1", 5), scenario("b", "Scenario 3", 6)];
    expect(nextScenarioName(list, "Scenario")).toBe("Scenario 4");
    expect(renameScenario(list, "a", "  Tower option  ")[0]!.name).toBe("Tower option");
    expect(renameScenario(list, "a", "   ")[0]!.name).toBe("Scenario 1");
    expect(deleteScenario(list, "a").map((s) => s.id)).toEqual(["b"]);
  });

  it("exports valid GeoJSON with closed rings and results", () => {
    const fc = scenariosToGeoJSON([scenario("a", "A", 5), scenario("b", "B", 13)]) as {
      type: string;
      features: { geometry: { coordinates: LngLat[][] }; properties: Record<string, unknown> }[];
    };
    expect(fc.type).toBe("FeatureCollection");
    const ring = fc.features[0]!.geometry.coordinates[0]!;
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(fc.features[0]!.properties).toMatchObject({ name: "A", floors: 5, height_m: 17.5, compliance: "pass" });
    expect(fc.features[1]!.properties.failed_checks).toEqual(["far", "height"]);
    expect(fc.features[1]!.properties.zoning_notice).toBe("Illustrative data for demonstration");
  });
});

describe("viewpoint sync helpers", () => {
  it("converts between 2D rotation and 3D heading", () => {
    expect(rotationToHeading(0)).toBe(0);
    expect(rotationToHeading(90)).toBe(270);
    expect(headingToRotation(rotationToHeading(37))).toBeCloseTo(37, 9);
    expect(normaliseDegrees(-30)).toBe(330);
  });

  it("detects meaningful viewpoint changes only", () => {
    const a = { lon: 46.6, lat: 24.7, scale: 10000, heading: 359.99, tilt: 45 };
    expect(viewpointChanged(null, a)).toBe(true);
    expect(viewpointChanged(a, { ...a, heading: 0.01 })).toBe(false);
    expect(viewpointChanged(a, { ...a, scale: 10500 })).toBe(true);
    expect(viewpointChanged(a, { ...a, lon: 46.61 })).toBe(true);
  });
});
