import { describe, expect, it } from "vitest";
import { normalisePortalUrl, parseConfig } from "../src/config/parse.ts";

const id = (c: string) => c.repeat(32);
const complete = {
  VITE_PORTAL_URL: "https://example.maps.test/",
  VITE_WEBSCENE_ID: id("a"),
  VITE_WEBMAP_ID: id("b"),
  VITE_ZONING_LAYER_ID: id("c"),
  VITE_DISTRICTS_LAYER_ID: id("d"),
  VITE_GROWTH_TABLE_ID: id("e"),
  VITE_LANDCOVER_LAYER_ID: id("f"),
  VITE_ARCGIS_API_KEY: "test-key",
};

describe("parseConfig", () => {
  it("accepts a complete env and normalises values", () => {
    const result = parseConfig({ ...complete, VITE_WEBSCENE_ID: id("A") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.portalUrl).toBe("https://example.maps.test");
    expect(result.config.webSceneId).toBe(id("a"));
    expect(result.config.bimLayerId).toBeNull();
    expect(result.config.defaultLocale).toBe("en");
    expect(result.warnings).toEqual([]);
  });

  it("reports every missing required variable at once", () => {
    const result = parseConfig({});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const vars = result.issues.map((i) => i.variable);
    expect(vars).toEqual([
      "VITE_PORTAL_URL",
      "VITE_WEBSCENE_ID",
      "VITE_WEBMAP_ID",
      "VITE_ZONING_LAYER_ID",
      "VITE_DISTRICTS_LAYER_ID",
      "VITE_GROWTH_TABLE_ID",
      "VITE_LANDCOVER_LAYER_ID",
    ]);
    expect(result.issues.every((i) => i.problem === "missing")).toBe(true);
  });

  it("rejects malformed item IDs and non-https portals", () => {
    const result = parseConfig({ ...complete, VITE_PORTAL_URL: "http://insecure.test", VITE_WEBMAP_ID: "abc" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      expect.objectContaining({ variable: "VITE_PORTAL_URL", problem: "invalid" }),
      expect.objectContaining({ variable: "VITE_WEBMAP_ID", problem: "invalid" }),
    ]);
  });

  it("treats BIM and API key as optional, with warnings", () => {
    const result = parseConfig({ ...complete, VITE_ARCGIS_API_KEY: " ", VITE_BIM_LAYER_ID: "not-an-id" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.apiKey).toBeNull();
    expect(result.config.bimLayerId).toBeNull();
    expect(result.warnings.map((w) => w.variable)).toEqual(["VITE_BIM_LAYER_ID", "VITE_ARCGIS_API_KEY"]);
  });

  it("accepts a valid BIM layer and Arabic default locale", () => {
    const result = parseConfig({ ...complete, VITE_BIM_LAYER_ID: id("9"), VITE_DEFAULT_LOCALE: "AR" });
    expect(result.ok && result.config.bimLayerId).toBe(id("9"));
    expect(result.ok && result.config.defaultLocale).toBe("ar");
  });
});

describe("normalisePortalUrl", () => {
  it("strips /home and trailing slashes but keeps Enterprise paths", () => {
    expect(normalisePortalUrl("https://org.test/home/")).toBe("https://org.test");
    expect(normalisePortalUrl("https://gis.example.test/portal/")).toBe("https://gis.example.test/portal");
    expect(normalisePortalUrl("not a url")).toBeNull();
  });
});
