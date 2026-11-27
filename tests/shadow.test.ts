import { describe, expect, it } from "vitest";
import type { XY } from "../src/lib/geometry.ts";
import { evaluateShadow, hourlyStrip, isShaded, rayBlockedByPrism, shadowStudy, type Prism } from "../src/lib/shadow.ts";
import { localTimeToDate, sunPosition, sunVector, type Vec3 } from "../src/lib/sun.ts";

const RIYADH = { lat: 24.7136, lon: 46.6753 };
const box = (x0: number, y0: number, w: number, h: number): XY[] => [
  [x0, y0],
  [x0 + w, y0],
  [x0 + w, y0 + h],
  [x0, y0 + h],
];

describe("sunPosition", () => {
  it("puts the June solstice noon sun almost overhead in Riyadh", () => {
    // Solar noon in Riyadh is about 08:55 UTC (12:00 local minus ~1h05 longitude/equation of time).
    let best = -90;
    for (let m = 8 * 60 + 30; m <= 9 * 60 + 20; m += 1) {
      best = Math.max(best, sunPosition(new Date(Date.UTC(2026, 5, 21, 0, m)), RIYADH.lat, RIYADH.lon).altitudeDeg);
    }
    expect(best).toBeCloseTo(90 - (RIYADH.lat - 23.44), 0);
  });

  it("gives a lower noon sun at the equinox, due south", () => {
    const noon = sunPosition(new Date(Date.UTC(2026, 2, 20, 8, 55)), RIYADH.lat, RIYADH.lon);
    expect(noon.altitudeDeg).toBeGreaterThan(64);
    expect(noon.altitudeDeg).toBeLessThan(66);
    expect(noon.azimuthDeg).toBeGreaterThan(170);
    expect(noon.azimuthDeg).toBeLessThan(190);
  });

  it("rises in the east and is below the horizon at midnight", () => {
    const morning = sunPosition(localTimeToDate("2026-03-20", 7, 3), RIYADH.lat, RIYADH.lon);
    expect(morning.azimuthDeg).toBeGreaterThan(80);
    expect(morning.azimuthDeg).toBeLessThan(100);
    expect(sunPosition(localTimeToDate("2026-03-20", 0, 3), RIYADH.lat, RIYADH.lon).altitudeDeg).toBeLessThan(0);
  });

  it("converts local time to UTC", () => {
    expect(localTimeToDate("2026-06-21", 12.5, 3).toISOString()).toBe("2026-06-21T09:30:00.000Z");
  });

  it("returns a unit sun vector pointing up when the sun is up", () => {
    const v = sunVector({ azimuthDeg: 90, altitudeDeg: 30 });
    expect(Math.hypot(...v)).toBeCloseTo(1, 9);
    expect(v[0]).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    expect(v[2]).toBeCloseTo(0.5, 9);
  });
});

describe("ray / prism blocking", () => {
  const tower: Prism = { footprint: box(0, 0, 10, 10), baseZ: 0, topZ: 30 };
  // Sun due east at 45°: shadows fall to the west, length = height.
  const eastSun = sunVector({ azimuthDeg: 90, altitudeDeg: 45 });

  it("shades a point west of the tower within the shadow length", () => {
    expect(rayBlockedByPrism([-20, 5], 0, eastSun, tower)).toBe(true);
    expect(rayBlockedByPrism([-29, 5], 0, eastSun, tower)).toBe(true);
  });

  it("does not shade beyond the shadow length or off to the side", () => {
    expect(rayBlockedByPrism([-31, 5], 0, eastSun, tower)).toBe(false);
    expect(rayBlockedByPrism([-5, 20], 0, eastSun, tower)).toBe(false);
    expect(rayBlockedByPrism([20, 5], 0, eastSun, tower)).toBe(false);
  });

  it("accounts for target height (a rooftop above the shadow tip is lit)", () => {
    expect(rayBlockedByPrism([-20, 5], 15, eastSun, tower)).toBe(false);
  });

  it("treats points inside the footprint as shaded and handles a vertical sun", () => {
    expect(rayBlockedByPrism([5, 5], 0, eastSun, tower)).toBe(true);
    const zenith: Vec3 = [0, 0, 1];
    expect(rayBlockedByPrism([5, 5], 0, zenith, tower)).toBe(true);
    expect(rayBlockedByPrism([-1, 5], 0, zenith, tower)).toBe(false);
  });

  it("never shades when the sun is below the horizon", () => {
    expect(rayBlockedByPrism([-20, 5], 0, [1, 0, -0.1], tower)).toBe(false);
  });

  it("handles concave footprints (ray through a notch)", () => {
    const u: Prism = {
      footprint: [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]],
      baseZ: 0,
      topZ: 5,
    };
    const lowEast = sunVector({ azimuthDeg: 90, altitudeDeg: 5 });
    // Ray at y=20 passes through both arms of the U.
    expect(isShaded([-10, 20], 0, lowEast, [u])).toBe(true);
    // Point standing in the notch, ray east hits the right arm.
    expect(isShaded([15, 20], 0, lowEast, [u])).toBe(true);
  });
});

describe("shadowStudy", () => {
  const base = {
    date: "2026-12-21",
    startHour: 8,
    endHour: 16,
    stepMinutes: 15,
    utcOffsetHours: 3,
    lat: RIYADH.lat,
    lon: RIYADH.lon,
    targetZ: 0,
  };

  it("reports zero shadow without obstacles and counts daylight hours", () => {
    const result = shadowStudy({ ...base, targetPoints: [[0, -50]], prisms: [] });
    expect(result.shadowHours).toBe(0);
    expect(result.daylightHours).toBeCloseTo(8, 5);
    expect(result.steps).toHaveLength(32);
  });

  it("shades a plot north of a tall tower in winter for most of the day", () => {
    const tower: Prism = { footprint: box(-15, -15, 30, 30), baseZ: 0, topZ: 120 };
    const result = shadowStudy({ ...base, targetPoints: [[0, 40], [5, 45], [-5, 45]], prisms: [tower] });
    expect(result.shadowHours).toBeGreaterThan(3);
    expect(evaluateShadow(result, 2).pass).toBe(false);
    expect(evaluateShadow(result, 8).pass).toBe(true);
  });

  it("does not shade a plot to the south of the tower", () => {
    const tower: Prism = { footprint: box(-15, -15, 30, 30), baseZ: 0, topZ: 120 };
    const result = shadowStudy({ ...base, targetPoints: [[0, -60]], prisms: [tower] });
    expect(result.shadowHours).toBe(0);
  });

  it("buckets steps into hours for the strip", () => {
    const tower: Prism = { footprint: box(-15, -15, 30, 30), baseZ: 0, topZ: 120 };
    const strip = hourlyStrip(shadowStudy({ ...base, targetPoints: [[0, 40]], prisms: [tower] }));
    expect(strip.map((b) => b.hour)).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    expect(strip.every((b) => b.shadedFraction !== null && b.shadedFraction >= 0 && b.shadedFraction <= 1)).toBe(true);
  });

  it("marks night steps as dark", () => {
    const strip = hourlyStrip(shadowStudy({ ...base, startHour: 0, endHour: 3, targetPoints: [[0, 0]], prisms: [] }));
    expect(strip.every((b) => b.shadedFraction === null)).toBe(true);
  });

  it("validates its inputs", () => {
    expect(() => shadowStudy({ ...base, stepMinutes: 0, targetPoints: [], prisms: [] })).toThrow(RangeError);
    expect(() => shadowStudy({ ...base, startHour: 12, endHour: 12, targetPoints: [], prisms: [] })).toThrow(RangeError);
  });
});
