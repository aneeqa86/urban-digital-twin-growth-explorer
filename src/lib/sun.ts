/**
 * Solar position from the NOAA solar calculator equations (accuracy about 0.01° for 1950 to 2050,
 * far finer than the hourly shadow analysis needs). Pure, unit-tested.
 */

const DEG = Math.PI / 180;

export interface SunPosition {
  /** Degrees clockwise from true north. */
  azimuthDeg: number;
  /** Degrees above the horizon (negative = below). Includes atmospheric refraction. */
  altitudeDeg: number;
}

/** Unit vector pointing at the sun in a local East-North-Up frame. */
export type Vec3 = [number, number, number];

function julianCentury(date: Date): number {
  const jd = date.getTime() / 86_400_000 + 2_440_587.5;
  return (jd - 2_451_545) / 36_525;
}

export function sunPosition(date: Date, latDeg: number, lonDeg: number): SunPosition {
  const t = julianCentury(date);
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(m * DEG) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m * DEG) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m * DEG) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * DEG);
  const decl = Math.asin(Math.sin(eps * DEG) * Math.sin(lambda * DEG));

  const y = Math.tan((eps / 2) * DEG) ** 2;
  const eqTimeMin =
    4 /
    DEG *
    (y * Math.sin(2 * l0 * DEG) -
      2 * e * Math.sin(m * DEG) +
      4 * e * y * Math.sin(m * DEG) * Math.cos(2 * l0 * DEG) -
      0.5 * y * y * Math.sin(4 * l0 * DEG) -
      1.25 * e * e * Math.sin(2 * m * DEG));

  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  let trueSolarTime = (utcMinutes + eqTimeMin + 4 * lonDeg) % 1440;
  if (trueSolarTime < 0) trueSolarTime += 1440;
  const hourAngle = trueSolarTime / 4 - 180;

  const lat = latDeg * DEG;
  const cosZenith = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle * DEG);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const elevation = 90 - zenith / DEG;

  let azimuth: number;
  const denom = Math.cos(lat) * Math.sin(zenith);
  if (Math.abs(denom) < 1e-9) {
    azimuth = latDeg > 0 ? 180 : 0;
  } else {
    const cosAz = (Math.sin(lat) * Math.cos(zenith) - Math.sin(decl)) / denom;
    const az = Math.acos(Math.min(1, Math.max(-1, cosAz))) / DEG;
    azimuth = hourAngle > 0 ? (az + 180) % 360 : (540 - az) % 360;
  }

  return { azimuthDeg: azimuth, altitudeDeg: elevation + refraction(elevation) };
}

/** Atmospheric refraction correction in degrees (NOAA approximation). */
function refraction(elevationDeg: number): number {
  if (elevationDeg > 85) return 0;
  const te = Math.tan(elevationDeg * DEG);
  let arcsec: number;
  if (elevationDeg > 5) arcsec = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
  else if (elevationDeg > -0.575)
    arcsec = 1735 + elevationDeg * (-518.2 + elevationDeg * (103.4 + elevationDeg * (-12.79 + elevationDeg * 0.711)));
  else arcsec = -20.774 / te;
  return arcsec / 3600;
}

export function sunVector({ azimuthDeg, altitudeDeg }: SunPosition): Vec3 {
  const az = azimuthDeg * DEG;
  const alt = altitudeDeg * DEG;
  return [Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)];
}

/** Builds a UTC Date from a local calendar date, local hour (fractional) and UTC offset in hours. */
export function localTimeToDate(isoDate: string, localHour: number, utcOffsetHours: number): Date {
  const [y, mo, d] = isoDate.split("-").map(Number) as [number, number, number];
  const ms = Date.UTC(y, mo - 1, d) + (localHour - utcOffsetHours) * 3_600_000;
  return new Date(Math.round(ms));
}
