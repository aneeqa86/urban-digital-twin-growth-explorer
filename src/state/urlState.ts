/**
 * Shareable URL state. encode/decode are pure and unit-tested; anything malformed in a URL is
 * dropped, never trusted, so a hand-edited link cannot break the app.
 */
import type { LngLat } from "../lib/geometry.ts";
import { FLOOR_LIMITS, FLOOR_TO_FLOOR_LIMITS } from "../lib/massing.ts";

export type ViewMode = "split" | "3d" | "2d";
export type Locale = "en" | "ar";
export const PANEL_IDS = ["layers", "growth", "massing", "shadow", "analysis", "bim", "about"] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export const ANALYSIS_TOOLS = [
  "shadowcast",
  "viewshed",
  "lineofsight",
  "slice",
  "profile",
  "distance",
  "area",
] as const;
export type AnalysisTool = (typeof ANALYSIS_TOOLS)[number];

export interface UrlViewpoint {
  lon: number;
  lat: number;
  scale: number;
  heading: number;
  tilt: number;
}

export interface MassingUrlState {
  floors: number;
  floorToFloor: number;
  footprint: LngLat[] | null;
  plotId: string | null;
}

export interface UrlState {
  view: ViewMode;
  viewpoint: UrlViewpoint | null;
  year: number | null;
  compare: [number, number] | null;
  district: string | null;
  panel: PanelId | null;
  analysisTool: AnalysisTool | null;
  massing: MassingUrlState | null;
  hiddenLayers: string[];
  lang: Locale;
}

export function defaultUrlState(lang: Locale): UrlState {
  return {
    view: "split",
    viewpoint: null,
    year: null,
    compare: null,
    district: null,
    panel: null,
    analysisTool: null,
    massing: null,
    hiddenLayers: [],
    lang,
  };
}

const r = (v: number, d: number) => Number(v.toFixed(d)).toString();
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const isYear = (n: number) => Number.isInteger(n) && n >= 1900 && n <= 2100;

export function encodeFootprint(ring: readonly LngLat[]): string {
  return ring.map(([lon, lat]) => `${r(lon, 6)},${r(lat, 6)}`).join(";");
}

export function decodeFootprint(value: string): LngLat[] | null {
  const points = value.split(";").map((pair) => pair.split(",").map(Number));
  if (points.length < 3 || points.length > 100) return null;
  const ok = points.every(
    (p) => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]!) <= 180 && Math.abs(p[1]!) <= 90,
  );
  return ok ? (points as LngLat[]) : null;
}

export function encodeUrlState(state: UrlState, defaults: UrlState): string {
  const p = new URLSearchParams();
  if (state.view !== defaults.view) p.set("view", state.view);
  if (state.viewpoint) {
    const v = state.viewpoint;
    p.set("vp", [r(v.lon, 5), r(v.lat, 5), Math.round(v.scale), r(v.heading, 1), r(v.tilt, 1)].join(","));
  }
  if (state.year !== null) p.set("year", String(state.year));
  if (state.compare) p.set("cmp", state.compare.join(","));
  if (state.district) p.set("d", state.district);
  if (state.panel) p.set("panel", state.panel);
  if (state.analysisTool) p.set("tool", state.analysisTool);
  if (state.massing) {
    const m = state.massing;
    p.set("fl", String(m.floors));
    p.set("fh", r(m.floorToFloor, 2));
    if (m.footprint) p.set("fp", encodeFootprint(m.footprint));
    if (m.plotId) p.set("plot", m.plotId);
  }
  if (state.hiddenLayers.length) p.set("hide", [...state.hiddenLayers].sort().join(","));
  if (state.lang !== defaults.lang) p.set("lang", state.lang);
  return p.toString();
}

export function decodeUrlState(search: string, defaults: UrlState): UrlState {
  const p = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const state: UrlState = { ...defaults, hiddenLayers: [...defaults.hiddenLayers] };

  const view = p.get("view");
  if (view === "split" || view === "3d" || view === "2d") state.view = view;

  const vp = p.get("vp")?.split(",").map(Number);
  if (vp && vp.length === 5 && vp.every(Number.isFinite)) {
    const [lon, lat, scale, heading, tilt] = vp as [number, number, number, number, number];
    if (Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && scale > 0) {
      state.viewpoint = { lon, lat, scale, heading: ((heading % 360) + 360) % 360, tilt: Math.min(90, Math.max(0, tilt)) };
    }
  }

  const year = Number(p.get("year"));
  if (p.has("year") && isYear(year)) state.year = year;

  const cmp = p.get("cmp")?.split(",").map(Number);
  if (cmp && cmp.length === 2 && cmp.every(isYear) && cmp[0] !== cmp[1]) {
    state.compare = [Math.min(cmp[0]!, cmp[1]!), Math.max(cmp[0]!, cmp[1]!)];
  }

  const district = p.get("d");
  if (district && ID_PATTERN.test(district)) state.district = district;

  const panel = p.get("panel");
  if (panel && (PANEL_IDS as readonly string[]).includes(panel)) state.panel = panel as PanelId;

  const tool = p.get("tool");
  if (tool && (ANALYSIS_TOOLS as readonly string[]).includes(tool)) state.analysisTool = tool as AnalysisTool;

  if (p.has("fl") || p.has("fp")) {
    const floors = Math.round(Number(p.get("fl")));
    const f2f = Number(p.get("fh"));
    const plot = p.get("plot");
    state.massing = {
      floors: Number.isFinite(floors) && floors >= FLOOR_LIMITS.min && floors <= FLOOR_LIMITS.max ? floors : 10,
      floorToFloor:
        Number.isFinite(f2f) && f2f >= FLOOR_TO_FLOOR_LIMITS.min && f2f <= FLOOR_TO_FLOOR_LIMITS.max ? f2f : 3.5,
      footprint: p.has("fp") ? decodeFootprint(p.get("fp")!) : null,
      plotId: plot && ID_PATTERN.test(plot) ? plot : null,
    };
  }

  const hide = p.get("hide");
  if (hide) state.hiddenLayers = hide.split(",").filter((id) => ID_PATTERN.test(id)).slice(0, 20);

  const lang = p.get("lang");
  if (lang === "en" || lang === "ar") state.lang = lang;

  return state;
}
