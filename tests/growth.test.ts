import { describe, expect, it } from "vitest";
import {
  changeBetween,
  districtsOf,
  districtWhere,
  parseGrowthRow,
  seriesByYear,
  summarise,
  topGrowing,
  yearsOf,
  type GrowthRow,
} from "../src/lib/growth.ts";

const row = (districtId: string, year: number, builtKm2: number): GrowthRow => ({
  districtId,
  nameEn: districtId.toUpperCase(),
  nameAr: districtId,
  year,
  builtKm2,
  areaKm2: 10,
});

const rows: GrowthRow[] = [
  row("a", 2017, 2),
  row("a", 2020, 3),
  row("a", 2025, 4),
  row("b", 2017, 5),
  row("b", 2020, 5.5),
  row("b", 2025, 6),
  row("c", 2017, 0),
  row("c", 2020, 1),
  row("c", 2025, 3.5),
];

describe("growth transforms", () => {
  it("parses table attributes and rejects bad rows", () => {
    expect(parseGrowthRow({ district_id: "x", name_en: "X", name_ar: "س", year: 2020, built_km2: 1.5, area_km2: 4 })).toEqual({
      districtId: "x",
      nameEn: "X",
      nameAr: "س",
      year: 2020,
      builtKm2: 1.5,
      areaKm2: 4,
    });
    expect(parseGrowthRow({ district_id: "x", year: "n/a", built_km2: 1, area_km2: 1 })).toBeNull();
    expect(parseGrowthRow({ year: 2020, built_km2: 1, area_km2: 1 })).toBeNull();
  });

  it("lists years and districts", () => {
    expect(yearsOf(rows)).toEqual([2017, 2020, 2025]);
    expect(districtsOf(rows).map((d) => d.districtId)).toEqual(["a", "b", "c"]);
  });

  it("builds city and district series", () => {
    expect(seriesByYear(rows, null)).toEqual([
      { year: 2017, builtKm2: 7 },
      { year: 2020, builtKm2: 9.5 },
      { year: 2025, builtKm2: 13.5 },
    ]);
    expect(seriesByYear(rows, "b").map((s) => s.builtKm2)).toEqual([5, 5.5, 6]);
  });

  it("ranks change between two years and handles zero baselines", () => {
    const change = changeBetween(rows, 2017, 2025);
    expect(change.map((c) => c.districtId)).toEqual(["c", "a", "b"]);
    expect(change[0]!.changePct).toBeNull();
    expect(change[1]!.changePct).toBe(100);
    expect(topGrowing(rows, 2017, 2025, 2).map((c) => c.districtId)).toEqual(["c", "a"]);
  });

  it("summarises the city for a year", () => {
    const s = summarise(rows, 2025)!;
    expect(s.totalBuiltKm2).toBe(13.5);
    expect(s.changeKm2).toBe(6.5);
    expect(s.changePct).toBeCloseTo(92.857, 2);
    expect(s.fastest?.districtId).toBe("c");
    expect(summarise(rows, 2017)!.fastest).toBeNull();
    expect(summarise(rows, 1999)).toBeNull();
  });

  it("escapes district filters", () => {
    expect(districtWhere(null)).toBe("1=1");
    expect(districtWhere("o'neil")).toBe("district_id = 'o''neil'");
  });
});
