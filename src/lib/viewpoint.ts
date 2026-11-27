/** Helpers for keeping the 2D map and 3D scene viewpoints in sync. Pure, unit-tested. */

export function normaliseDegrees(value: number): number {
  const v = value % 360;
  return v < 0 ? v + 360 : v;
}

/** MapView rotation is counter-clockwise; SceneView camera heading is clockwise from north. */
export function rotationToHeading(rotation: number): number {
  return normaliseDegrees(360 - rotation);
}

export function headingToRotation(heading: number): number {
  return normaliseDegrees(360 - heading);
}

export interface SyncViewpoint {
  lon: number;
  lat: number;
  scale: number;
  heading: number;
  tilt: number;
}

/** True when two viewpoints differ enough to be worth propagating (avoids sync feedback loops). */
export function viewpointChanged(a: SyncViewpoint | null, b: SyncViewpoint, tolerance = 1e-6): boolean {
  if (!a) return true;
  return (
    Math.abs(a.lon - b.lon) > tolerance ||
    Math.abs(a.lat - b.lat) > tolerance ||
    Math.abs(a.scale - b.scale) / Math.max(1, b.scale) > 1e-4 ||
    Math.abs(normaliseDegrees(a.heading - b.heading + 180) - 180) > 0.05 ||
    Math.abs(a.tilt - b.tilt) > 0.05
  );
}
