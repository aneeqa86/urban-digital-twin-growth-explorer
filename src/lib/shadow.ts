import { openRing, pointInPolygon, type XY } from "./geometry.ts";
import { localTimeToDate, sunPosition, sunVector, type Vec3 } from "./sun.ts";

/** An extruded volume in a local metric frame (x east, y north, z up). */
export interface Prism {
  footprint: XY[];
  baseZ: number;
  topZ: number;
}

const EPS = 1e-9;

/** Parameters t >= 0 where the 2D ray origin + t * dir crosses polygon edges. */
function crossings(origin: XY, dir: XY, ring: readonly XY[]): number[] {
  const pts = openRing(ring);
  const ts: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[(i + 1) % pts.length]!;
    const ex = bx - ax;
    const ey = by - ay;
    const denom = dir[0] * ey - dir[1] * ex;
    if (Math.abs(denom) < EPS) continue; // parallel
    const wx = ax - origin[0];
    const wy = ay - origin[1];
    const t = (wx * ey - wy * ex) / denom;
    const u = (wx * dir[1] - wy * dir[0]) / denom;
    if (t >= 0 && u >= 0 && u < 1) ts.push(t);
  }
  return ts.sort((a, b) => a - b);
}

/**
 * Whether the ray from (point, z) towards the sun is blocked by the prism.
 * The ray rises monotonically, so within each 2D "inside" interval [t0, t1] it is blocked when
 * it is still below the roof at t0 and has reached the base by t1.
 */
export function rayBlockedByPrism(point: XY, z: number, sun: Vec3, prism: Prism): boolean {
  const [e, n, u] = sun;
  if (u <= 0) return false;
  const horizontal = Math.hypot(e, n);
  const inside = pointInPolygon(point, prism.footprint);
  if (horizontal < 1e-6) return inside && z < prism.topZ && z >= prism.baseZ - EPS;
  const dir: XY = [e / horizontal, n / horizontal];
  const slope = u / horizontal;
  const ts = crossings(point, dir, prism.footprint);
  // Alternating entry/exit parameters: [in, out, in, out, ...]. A point inside starts "in" at t = 0.
  const bounds = inside ? [0, ...ts] : ts;
  for (let i = 0; i + 1 < bounds.length; i += 2) {
    const t0 = bounds[i]!;
    const t1 = bounds[i + 1]!;
    const zIn = z + t0 * slope;
    const zOut = z + t1 * slope;
    if (zIn < prism.topZ && zOut >= prism.baseZ) return true;
  }
  return false;
}

export function isShaded(point: XY, z: number, sun: Vec3, prisms: readonly Prism[]): boolean {
  return prisms.some((p) => rayBlockedByPrism(point, z, sun, p));
}

export interface ShadowStudyInput {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  startHour: number;
  endHour: number;
  stepMinutes: number;
  utcOffsetHours: number;
  /** Geographic location of the local frame origin. */
  lat: number;
  lon: number;
  /** Sample points on the target (local metres) and their height above ground. */
  targetPoints: XY[];
  targetZ: number;
  prisms: Prism[];
}

export interface ShadowStep {
  localHour: number;
  sunAltitudeDeg: number;
  sunAzimuthDeg: number;
  /** Share of target points in shadow, 0..1 (0 when the sun is below the horizon). */
  shadedFraction: number;
  daylight: boolean;
}

export interface ShadowStudyResult {
  steps: ShadowStep[];
  /** Area-weighted hours of shadow on the target during daylight. */
  shadowHours: number;
  daylightHours: number;
}

export function shadowStudy(input: ShadowStudyInput): ShadowStudyResult {
  if (input.stepMinutes <= 0) throw new RangeError("stepMinutes must be positive");
  if (input.endHour <= input.startHour) throw new RangeError("endHour must be after startHour");
  const stepHours = input.stepMinutes / 60;
  const steps: ShadowStep[] = [];
  let shadowHours = 0;
  let daylightHours = 0;
  // Midpoint sampling: each step represents [h, h + step).
  for (let h = input.startHour; h < input.endHour - EPS; h += stepHours) {
    const width = Math.min(stepHours, input.endHour - h);
    const mid = h + width / 2;
    const pos = sunPosition(localTimeToDate(input.date, mid, input.utcOffsetHours), input.lat, input.lon);
    const daylight = pos.altitudeDeg > 0;
    let fraction = 0;
    if (daylight && input.targetPoints.length > 0) {
      const sun = sunVector(pos);
      const shaded = input.targetPoints.filter((p) => isShaded(p, input.targetZ, sun, input.prisms)).length;
      fraction = shaded / input.targetPoints.length;
      daylightHours += width;
      shadowHours += fraction * width;
    }
    steps.push({ localHour: h, sunAltitudeDeg: pos.altitudeDeg, sunAzimuthDeg: pos.azimuthDeg, shadedFraction: fraction, daylight });
  }
  return { steps, shadowHours, daylightHours };
}

export interface HourBucket {
  hour: number;
  /** Mean shaded fraction during daylight in this clock hour; null when fully dark. */
  shadedFraction: number | null;
}

/** Collapses steps into clock hours for the hour-by-hour strip. */
export function hourlyStrip(result: ShadowStudyResult): HourBucket[] {
  const buckets = new Map<number, { sum: number; n: number }>();
  for (const step of result.steps) {
    const hour = Math.floor(step.localHour + EPS);
    const bucket = buckets.get(hour) ?? { sum: 0, n: 0 };
    if (step.daylight) {
      bucket.sum += step.shadedFraction;
      bucket.n += 1;
    }
    buckets.set(hour, bucket);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([hour, { sum, n }]) => ({ hour, shadedFraction: n ? sum / n : null }));
}

export interface ShadowCompliance {
  pass: boolean;
  shadowHours: number;
  maxHours: number;
}

export function evaluateShadow(result: ShadowStudyResult, maxHours: number): ShadowCompliance {
  return { pass: result.shadowHours <= maxHours + 1e-9, shadowHours: result.shadowHours, maxHours };
}
