import type { MassingMetrics } from "./massing.ts";

export interface ZoningRule {
  parcelId: string;
  zoneCode: string;
  zoneName: string;
  maxFar: number;
  maxHeightM: number;
  minSetbackM: number;
}

export type CheckId = "plot" | "far" | "height" | "setback";

export interface ComplianceCheck {
  id: CheckId;
  pass: boolean;
  actual: number | null;
  limit: number | null;
  /** i18n key for the plain-language reason; params fill its placeholders. */
  reasonKey: string;
  params: Record<string, number | string>;
}

export interface ComplianceResult {
  status: "pass" | "fail" | "incomplete";
  checks: ComplianceCheck[];
}

/** Small tolerance so a value that rounds to the limit is not reported as a breach. */
const EPS = 1e-6;

export function parseZoningAttributes(attrs: Record<string, unknown>): ZoningRule | null {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
  const rule: ZoningRule = {
    parcelId: String(attrs["parcel_id"] ?? ""),
    zoneCode: String(attrs["zone_code"] ?? ""),
    zoneName: String(attrs["zone_name"] ?? ""),
    maxFar: num(attrs["max_far"]),
    maxHeightM: num(attrs["max_height_m"]),
    minSetbackM: num(attrs["min_setback_m"]),
  };
  if ([rule.maxFar, rule.maxHeightM, rule.minSetbackM].some(Number.isNaN)) return null;
  return rule;
}

export function checkCompliance(metrics: MassingMetrics, rule: ZoningRule | null): ComplianceResult {
  if (!rule || metrics.plotAreaM2 === null || metrics.footprintAreaM2 <= 0) {
    return { status: "incomplete", checks: [] };
  }
  const checks: ComplianceCheck[] = [];

  const within = metrics.withinPlot === true;
  checks.push({
    id: "plot",
    pass: within,
    actual: null,
    limit: null,
    reasonKey: within ? "compliance.plot.pass" : "compliance.plot.fail",
    params: { parcel: rule.parcelId },
  });

  const far = metrics.far ?? 0;
  const farPass = far <= rule.maxFar + EPS;
  checks.push({
    id: "far",
    pass: farPass,
    actual: far,
    limit: rule.maxFar,
    reasonKey: farPass ? "compliance.far.pass" : "compliance.far.fail",
    params: { actual: round(far, 2), limit: rule.maxFar, excessM2: Math.max(0, Math.round(metrics.gfaM2 - rule.maxFar * metrics.plotAreaM2)) },
  });

  const heightPass = metrics.heightM <= rule.maxHeightM + EPS;
  checks.push({
    id: "height",
    pass: heightPass,
    actual: metrics.heightM,
    limit: rule.maxHeightM,
    reasonKey: heightPass ? "compliance.height.pass" : "compliance.height.fail",
    params: { actual: round(metrics.heightM, 1), limit: rule.maxHeightM, over: round(Math.max(0, metrics.heightM - rule.maxHeightM), 1) },
  });

  const setback = metrics.setbackM ?? 0;
  const setbackPass = within && setback + EPS >= rule.minSetbackM;
  checks.push({
    id: "setback",
    pass: setbackPass,
    actual: within ? setback : null,
    limit: rule.minSetbackM,
    reasonKey: setbackPass ? "compliance.setback.pass" : within ? "compliance.setback.fail" : "compliance.setback.outside",
    params: { actual: round(setback, 1), limit: rule.minSetbackM },
  });

  return { status: checks.every((c) => c.pass) ? "pass" : "fail", checks };
}

/** Largest floor count that satisfies both FAR and height limits for the current footprint. */
export function maxCompliantFloors(footprintAreaM2: number, plotAreaM2: number, floorToFloor: number, rule: ZoningRule): number {
  if (footprintAreaM2 <= 0 || plotAreaM2 <= 0 || floorToFloor <= 0) return 0;
  const byFar = Math.floor((rule.maxFar * plotAreaM2) / footprintAreaM2 + EPS);
  const byHeight = Math.floor(rule.maxHeightM / floorToFloor + EPS);
  return Math.max(0, Math.min(byFar, byHeight));
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
