import { parseConfig } from "./parse.ts";
import type { ConfigResult, RawEnv } from "./schema.ts";

export type { AppConfig, ConfigIssue, ConfigResult, Locale } from "./schema.ts";
export { parseConfig } from "./parse.ts";

/** Reads and validates the Vite env once at startup. */
export function loadConfig(): ConfigResult {
  const env = import.meta.env as unknown as RawEnv;
  return parseConfig({
    VITE_PORTAL_URL: env.VITE_PORTAL_URL,
    VITE_ARCGIS_API_KEY: env.VITE_ARCGIS_API_KEY,
    VITE_WEBSCENE_ID: env.VITE_WEBSCENE_ID,
    VITE_WEBMAP_ID: env.VITE_WEBMAP_ID,
    VITE_ZONING_LAYER_ID: env.VITE_ZONING_LAYER_ID,
    VITE_DISTRICTS_LAYER_ID: env.VITE_DISTRICTS_LAYER_ID,
    VITE_GROWTH_TABLE_ID: env.VITE_GROWTH_TABLE_ID,
    VITE_LANDCOVER_LAYER_ID: env.VITE_LANDCOVER_LAYER_ID,
    VITE_BIM_LAYER_ID: env.VITE_BIM_LAYER_ID,
    VITE_DEFAULT_LOCALE: env.VITE_DEFAULT_LOCALE,
  });
}
