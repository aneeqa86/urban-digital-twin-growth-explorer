import type { AppConfig, ConfigIssue, ConfigResult, Locale, RawEnv } from "./schema.ts";

const ITEM_ID = /^[0-9a-f]{32}$/i;

function clean(value: string | undefined): string {
  return (value ?? "").trim();
}

export function isItemId(value: string): boolean {
  return ITEM_ID.test(value);
}

export function normalisePortalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    // Keep only origin + path (Enterprise portals live under /portal), drop trailing slash and /home.
    const path = url.pathname.replace(/\/home\/?$/i, "").replace(/\/+$/, "");
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

/**
 * Pure parser: validates raw env vars and returns either a typed config or the full list of
 * problems, so the startup screen can show every missing variable at once.
 */
export function parseConfig(env: RawEnv): ConfigResult {
  const issues: ConfigIssue[] = [];
  const warnings: ConfigIssue[] = [];

  const portalRaw = clean(env.VITE_PORTAL_URL);
  let portalUrl: string | null = null;
  if (!portalRaw) {
    issues.push({ variable: "VITE_PORTAL_URL", problem: "missing", hint: "e.g. https://<your-org>.maps.arcgis.com" });
  } else {
    portalUrl = normalisePortalUrl(portalRaw);
    if (!portalUrl) {
      issues.push({ variable: "VITE_PORTAL_URL", problem: "invalid", hint: "Must be an https:// URL" });
    }
  }

  const requiredId = (variable: keyof RawEnv, hint: string): string => {
    const value = clean(env[variable]);
    if (!value) issues.push({ variable, problem: "missing", hint });
    else if (!isItemId(value)) issues.push({ variable, problem: "invalid", hint: "Must be a 32-character item ID" });
    return value.toLowerCase();
  };

  const webSceneId = requiredId("VITE_WEBSCENE_ID", "Web scene item ID (written by scripts/publish_content.py)");
  const webMapId = requiredId("VITE_WEBMAP_ID", "Web map item ID for the 2D view");
  const zoningLayerId = requiredId("VITE_ZONING_LAYER_ID", "Zoning feature layer item ID");
  const districtsLayerId = requiredId("VITE_DISTRICTS_LAYER_ID", "District boundaries feature layer item ID");
  const growthTableId = requiredId("VITE_GROWTH_TABLE_ID", "Built-up statistics table item ID");
  const landCoverLayerId = requiredId("VITE_LANDCOVER_LAYER_ID", "Living Atlas land cover imagery item ID");

  let bimLayerId: string | null = clean(env.VITE_BIM_LAYER_ID) || null;
  if (bimLayerId && !isItemId(bimLayerId)) {
    warnings.push({ variable: "VITE_BIM_LAYER_ID", problem: "invalid", hint: "Ignored: not a 32-character item ID" });
    bimLayerId = null;
  }

  const apiKey = clean(env.VITE_ARCGIS_API_KEY) || null;
  if (!apiKey) {
    warnings.push({
      variable: "VITE_ARCGIS_API_KEY",
      problem: "missing",
      hint: "Running without an API key: only public items and keyless basemaps will load",
    });
  }

  const localeRaw = clean(env.VITE_DEFAULT_LOCALE).toLowerCase();
  let defaultLocale: Locale = "en";
  if (localeRaw === "ar" || localeRaw === "en") defaultLocale = localeRaw;
  else if (localeRaw) {
    warnings.push({ variable: "VITE_DEFAULT_LOCALE", problem: "invalid", hint: "Use en or ar; falling back to en" });
  }

  if (issues.length > 0 || !portalUrl) return { ok: false, issues };

  const config: AppConfig = {
    portalUrl,
    apiKey,
    webSceneId,
    webMapId,
    zoningLayerId,
    districtsLayerId,
    growthTableId,
    landCoverLayerId,
    bimLayerId: bimLayerId ? bimLayerId.toLowerCase() : null,
    defaultLocale,
  };
  return { ok: true, config, warnings };
}
