import { boundaryDistance, polygonArea, polygonWithin, toLocal, type LngLat, type XY } from "./geometry.ts";

export interface MassingInput {
  /** Footprint ring in WGS84 lon/lat. */
  footprint: LngLat[];
  floors: number;
  /** Floor-to-floor height in metres. */
  floorToFloor: number;
  /** Plot (parcel) ring in WGS84 lon/lat, or null when no plot is chosen. */
  plot: LngLat[] | null;
}

export interface MassingMetrics {
  footprintAreaM2: number;
  plotAreaM2: number | null;
  gfaM2: number;
  /** GFA / plot area; null without a plot. */
  far: number | null;
  heightM: number;
  /** Minimum footprint-to-plot-boundary distance; null without a plot. */
  setbackM: number | null;
  /** Whether the footprint lies fully inside the plot; null without a plot. */
  withinPlot: boolean | null;
}

export const FLOOR_LIMITS = { min: 1, max: 200 } as const;
export const FLOOR_TO_FLOOR_LIMITS = { min: 2.5, max: 8 } as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normaliseFloors(value: number): number {
  return Number.isFinite(value) ? clamp(Math.round(value), FLOOR_LIMITS.min, FLOOR_LIMITS.max) : FLOOR_LIMITS.min;
}

export function normaliseFloorToFloor(value: number): number {
  return Number.isFinite(value) ? clamp(value, FLOOR_TO_FLOOR_LIMITS.min, FLOOR_TO_FLOOR_LIMITS.max) : 3.5;
}

export function grossFloorArea(footprintAreaM2: number, floors: number): number {
  return footprintAreaM2 * floors;
}

export function floorAreaRatio(gfaM2: number, plotAreaM2: number): number {
  if (plotAreaM2 <= 0) throw new RangeError("Plot area must be positive");
  return gfaM2 / plotAreaM2;
}

export function buildingHeight(floors: number, floorToFloor: number): number {
  return floors * floorToFloor;
}

/** Local origin for a set of rings: first vertex of the plot, or of the footprint. */
export function originFor(input: Pick<MassingInput, "footprint" | "plot">): LngLat {
  return (input.plot?.[0] ?? input.footprint[0]) || [0, 0];
}

export function computeMassing(input: MassingInput): MassingMetrics {
  const floors = normaliseFloors(input.floors);
  const f2f = normaliseFloorToFloor(input.floorToFloor);
  const origin = originFor(input);
  const footprint: XY[] = input.footprint.map((p) => toLocal(p, origin));
  const footprintAreaM2 = footprint.length >= 3 ? polygonArea(footprint) : 0;
  const gfaM2 = grossFloorArea(footprintAreaM2, floors);
  const heightM = buildingHeight(floors, f2f);

  if (!input.plot || input.plot.length < 3) {
    return { footprintAreaM2, plotAreaM2: null, gfaM2, far: null, heightM, setbackM: null, withinPlot: null };
  }
  const plot: XY[] = input.plot.map((p) => toLocal(p, origin));
  const plotAreaM2 = polygonArea(plot);
  const withinPlot = footprint.length >= 3 && polygonWithin(footprint, plot);
  const setbackM = footprint.length >= 3 ? (withinPlot ? boundaryDistance(footprint, plot) : 0) : null;
  return {
    footprintAreaM2,
    plotAreaM2,
    gfaM2,
    far: plotAreaM2 > 0 ? floorAreaRatio(gfaM2, plotAreaM2) : null,
    heightM,
    setbackM,
    withinPlot,
  };
}
