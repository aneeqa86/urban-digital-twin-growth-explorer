/** Transformations for the built-up statistics table. Pure, unit-tested. */

export interface GrowthRow {
  districtId: string;
  nameEn: string;
  nameAr: string;
  year: number;
  builtKm2: number;
  areaKm2: number;
}

export interface DistrictChange {
  districtId: string;
  nameEn: string;
  nameAr: string;
  fromKm2: number;
  toKm2: number;
  changeKm2: number;
  /** Relative change in percent; null when the start value is zero. */
  changePct: number | null;
}

export interface GrowthSummary {
  year: number;
  firstYear: number;
  totalBuiltKm2: number;
  firstBuiltKm2: number;
  changeKm2: number;
  changePct: number | null;
  fastest: DistrictChange | null;
}

export function parseGrowthRow(attrs: Record<string, unknown>): GrowthRow | null {
  const year = Number(attrs["year"]);
  const built = Number(attrs["built_km2"]);
  const area = Number(attrs["area_km2"]);
  const id = attrs["district_id"];
  if (typeof id !== "string" || !Number.isInteger(year) || !Number.isFinite(built) || !Number.isFinite(area)) return null;
  return {
    districtId: id,
    nameEn: String(attrs["name_en"] ?? id),
    nameAr: String(attrs["name_ar"] ?? attrs["name_en"] ?? id),
    year,
    builtKm2: built,
    areaKm2: area,
  };
}

export function yearsOf(rows: readonly GrowthRow[]): number[] {
  return [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b);
}

export function districtsOf(rows: readonly GrowthRow[]): { districtId: string; nameEn: string; nameAr: string }[] {
  const seen = new Map<string, { districtId: string; nameEn: string; nameAr: string }>();
  for (const r of rows) if (!seen.has(r.districtId)) seen.set(r.districtId, { districtId: r.districtId, nameEn: r.nameEn, nameAr: r.nameAr });
  return [...seen.values()].sort((a, b) => a.nameEn.localeCompare(b.nameEn));
}

/** Built-up area per year, for one district or (when districtId is null) the whole city. */
export function seriesByYear(rows: readonly GrowthRow[], districtId: string | null): { year: number; builtKm2: number }[] {
  const totals = new Map<number, number>();
  for (const r of rows) {
    if (districtId !== null && r.districtId !== districtId) continue;
    totals.set(r.year, (totals.get(r.year) ?? 0) + r.builtKm2);
  }
  return [...totals.entries()].sort(([a], [b]) => a - b).map(([year, builtKm2]) => ({ year, builtKm2 }));
}

export function changeBetween(rows: readonly GrowthRow[], fromYear: number, toYear: number): DistrictChange[] {
  const from = new Map<string, GrowthRow>();
  const to = new Map<string, GrowthRow>();
  for (const r of rows) {
    if (r.year === fromYear) from.set(r.districtId, r);
    if (r.year === toYear) to.set(r.districtId, r);
  }
  const out: DistrictChange[] = [];
  for (const [id, a] of from) {
    const b = to.get(id);
    if (!b) continue;
    const changeKm2 = b.builtKm2 - a.builtKm2;
    out.push({
      districtId: id,
      nameEn: a.nameEn,
      nameAr: a.nameAr,
      fromKm2: a.builtKm2,
      toKm2: b.builtKm2,
      changeKm2,
      changePct: a.builtKm2 > 0 ? (changeKm2 / a.builtKm2) * 100 : null,
    });
  }
  return out.sort((x, y) => y.changeKm2 - x.changeKm2 || x.nameEn.localeCompare(y.nameEn));
}

export function topGrowing(rows: readonly GrowthRow[], fromYear: number, toYear: number, n: number): DistrictChange[] {
  return changeBetween(rows, fromYear, toYear).slice(0, Math.max(0, n));
}

export function summarise(rows: readonly GrowthRow[], year: number): GrowthSummary | null {
  const years = yearsOf(rows);
  if (years.length === 0 || !years.includes(year)) return null;
  const firstYear = years[0]!;
  const city = new Map(seriesByYear(rows, null).map((s) => [s.year, s.builtKm2]));
  const totalBuiltKm2 = city.get(year) ?? 0;
  const firstBuiltKm2 = city.get(firstYear) ?? 0;
  const changeKm2 = totalBuiltKm2 - firstBuiltKm2;
  return {
    year,
    firstYear,
    totalBuiltKm2,
    firstBuiltKm2,
    changeKm2,
    changePct: firstBuiltKm2 > 0 ? (changeKm2 / firstBuiltKm2) * 100 : null,
    fastest: year === firstYear ? null : (changeBetween(rows, firstYear, year)[0] ?? null),
  };
}

/** SQL-safe where clause for a district filter (IDs come from data, still escaped). */
export function districtWhere(districtId: string | null): string {
  return districtId === null ? "1=1" : `district_id = '${districtId.replace(/'/g, "''")}'`;
}
