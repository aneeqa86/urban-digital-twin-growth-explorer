import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { findViolations, scanRepository } from "../scripts/check-portability.mjs";

// Fixtures are assembled at runtime so this file itself never contains a literal ID or host.
const fakeId = "0123456789abcdef".repeat(2);
const fakeHost = ["acme", "maps", "arcgis", "com"].join(".");
const fakeService = ["services7", "arcgis", "com"].join(".");
const fakeKey = "AAPK" + "x".repeat(40);

describe("portability scanner", () => {
  it("flags org hostnames, service URLs, item IDs and API keys", () => {
    const text = [`url = "https://${fakeHost}"`, `s = "https://${fakeService}/x/FeatureServer"`, `id=${fakeId}`, `k=${fakeKey}`].join("\n");
    const rules = findViolations(text).map((v) => v.rule);
    expect(rules).toContain("org hostname");
    expect(rules).toContain("hosted service URL");
    expect(rules).toContain("32-character item ID");
    expect(rules).toContain("API key");
  });

  it("ignores generic Esri hosts and short hex strings", () => {
    const text = `https://js.arcgis.com/5.2/ https://www.arcgis.com/home color=#ff00aa sha=${"ab12".repeat(4)}`;
    expect(findViolations(text)).toEqual([]);
  });

  it("finds no violations in the repository source", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    expect(scanRepository(root)).toEqual([]);
  });
});
