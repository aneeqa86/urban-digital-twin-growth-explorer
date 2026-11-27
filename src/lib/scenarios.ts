import type { LngLat } from "./geometry.ts";
import { computeMassing, type MassingMetrics } from "./massing.ts";
import { checkCompliance, type ComplianceResult, type ZoningRule } from "./zoning.ts";

export interface Scenario {
  id: string;
  name: string;
  footprint: LngLat[];
  floors: number;
  floorToFloor: number;
  plotId: string | null;
  plot: LngLat[] | null;
  rule: ZoningRule | null;
  createdAt: string;
}

export interface EvaluatedScenario extends Scenario {
  metrics: MassingMetrics;
  compliance: ComplianceResult;
}

export function evaluateScenario(s: Scenario): EvaluatedScenario {
  const metrics = computeMassing({ footprint: s.footprint, floors: s.floors, floorToFloor: s.floorToFloor, plot: s.plot });
  return { ...s, metrics, compliance: checkCompliance(metrics, s.rule) };
}

export function nextScenarioName(existing: readonly Pick<Scenario, "name">[], base: string): string {
  const names = new Set(existing.map((s) => s.name));
  for (let i = existing.length + 1; ; i++) {
    const candidate = `${base} ${i}`;
    if (!names.has(candidate)) return candidate;
  }
}

export function renameScenario<T extends Scenario>(list: readonly T[], id: string, name: string): T[] {
  const clean = name.trim().slice(0, 60);
  return list.map((s) => (s.id === id && clean ? { ...s, name: clean } : s));
}

export function deleteScenario<T extends Scenario>(list: readonly T[], id: string): T[] {
  return list.filter((s) => s.id !== id);
}

function closeRing(ring: LngLat[]): LngLat[] {
  if (ring.length === 0) return ring;
  const [first, last] = [ring[0]!, ring[ring.length - 1]!];
  return first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
}

const round = (v: number | null, d: number) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

/** RFC 7946 FeatureCollection: one footprint polygon per scenario with its inputs and results. */
export function scenariosToGeoJSON(list: readonly Scenario[]): object {
  return {
    type: "FeatureCollection",
    features: list.map((s) => {
      const e = evaluateScenario(s);
      return {
        type: "Feature",
        id: s.id,
        geometry: { type: "Polygon", coordinates: [closeRing(s.footprint)] },
        properties: {
          name: s.name,
          floors: s.floors,
          floor_to_floor_m: s.floorToFloor,
          height_m: round(e.metrics.heightM, 2),
          footprint_area_m2: round(e.metrics.footprintAreaM2, 1),
          gfa_m2: round(e.metrics.gfaM2, 1),
          plot_id: s.plotId,
          plot_area_m2: round(e.metrics.plotAreaM2, 1),
          far: round(e.metrics.far, 3),
          setback_m: round(e.metrics.setbackM, 2),
          zone_code: s.rule?.zoneCode ?? null,
          compliance: e.compliance.status,
          failed_checks: e.compliance.checks.filter((c) => !c.pass).map((c) => c.id),
          zoning_notice: s.rule ? "Illustrative data for demonstration" : null,
          created_at: s.createdAt,
        },
      };
    }),
  };
}
