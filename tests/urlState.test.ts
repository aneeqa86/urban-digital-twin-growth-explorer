import { describe, expect, it } from "vitest";
import {
  decodeFootprint,
  decodeUrlState,
  defaultUrlState,
  encodeFootprint,
  encodeUrlState,
  type UrlState,
} from "../src/state/urlState.ts";

const defaults = defaultUrlState("en");

const full: UrlState = {
  view: "3d",
  viewpoint: { lon: 46.67531, lat: 24.71362, scale: 25000, heading: 45.5, tilt: 62.3 },
  year: 2024,
  compare: [2017, 2025],
  district: "osm-r123456",
  panel: "massing",
  analysisTool: "slice",
  massing: {
    floors: 14,
    floorToFloor: 3.75,
    footprint: [
      [46.61, 24.79],
      [46.6105, 24.79],
      [46.6105, 24.7905],
    ],
    plotId: "P-3C-1",
  },
  hiddenLayers: ["zoning", "districts"],
  lang: "ar",
};

describe("URL state", () => {
  it("round-trips a full state", () => {
    const decoded = decodeUrlState(encodeUrlState(full, defaults), defaults);
    expect(decoded).toEqual({ ...full, hiddenLayers: ["districts", "zoning"] });
  });

  it("encodes the defaults as an empty query", () => {
    expect(encodeUrlState(defaults, defaults)).toBe("");
    expect(decodeUrlState("", defaults)).toEqual(defaults);
  });

  it("accepts a leading question mark", () => {
    expect(decodeUrlState("?view=2d&lang=ar", defaults)).toMatchObject({ view: "2d", lang: "ar" });
  });

  it("drops malformed and hostile values", () => {
    const decoded = decodeUrlState(
      "view=4d&vp=1,2,x,4,5&year=12&cmp=2020,2020&d=<script>&panel=admin&tool=nuke&hide=ok,bad%20id&lang=fr",
      defaults,
    );
    expect(decoded).toEqual({ ...defaults, hiddenLayers: ["ok"] });
  });

  it("clamps viewpoint tilt and normalises heading", () => {
    const decoded = decodeUrlState("vp=46.6,24.7,10000,-90,120", defaults);
    expect(decoded.viewpoint).toEqual({ lon: 46.6, lat: 24.7, scale: 10000, heading: 270, tilt: 90 });
  });

  it("orders compare years and falls back for out-of-range massing inputs", () => {
    const decoded = decodeUrlState("cmp=2025,2017&fl=999&fh=0.5", defaults);
    expect(decoded.compare).toEqual([2017, 2025]);
    expect(decoded.massing).toEqual({ floors: 10, floorToFloor: 3.5, footprint: null, plotId: null });
  });
});

describe("footprint encoding", () => {
  it("round-trips to 6 decimals", () => {
    const ring: [number, number][] = [
      [46.1234567, 24.7654321],
      [46.2, 24.8],
      [46.3, 24.7],
    ];
    expect(decodeFootprint(encodeFootprint(ring))).toEqual([
      [46.123457, 24.765432],
      [46.2, 24.8],
      [46.3, 24.7],
    ]);
  });

  it("rejects too few or invalid points", () => {
    expect(decodeFootprint("1,2;3,4")).toBeNull();
    expect(decodeFootprint("1,2;3,4;500,1")).toBeNull();
    expect(decodeFootprint("1,2;3;5,6")).toBeNull();
  });
});
