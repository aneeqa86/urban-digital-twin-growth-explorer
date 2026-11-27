/**
 * Typed application configuration. Every org-specific value (portal URL, item IDs, API key)
 * enters the app here, from Vite env vars, and nowhere else. See docs/MOVE-TO-ANOTHER-ORG.md.
 */

export type Locale = "en" | "ar";

export interface AppConfig {
  /** Portal (ArcGIS Online org or Enterprise) base URL, without trailing slash. */
  portalUrl: string;
  /** Referrer-restricted API key. Optional when every item is public. */
  apiKey: string | null;
  /** The web scene that holds the 3D content (the container that moves between orgs). */
  webSceneId: string;
  /** The web map used by the linked 2D view. */
  webMapId: string;
  /** Hosted feature layer: illustrative zoning parcels. */
  zoningLayerId: string;
  /** Hosted feature layer: district (sub-municipality) boundaries. */
  districtsLayerId: string;
  /** Hosted table: built-up area per district per year. */
  growthTableId: string;
  /** Living Atlas imagery layer: annual land cover time series. */
  landCoverLayerId: string;
  /** Optional building scene layer (BIM). Empty means the BIM panel is hidden. */
  bimLayerId: string | null;
  defaultLocale: Locale;
}

/** Raw env shape (subset of import.meta.env). All values arrive as strings or undefined. */
export interface RawEnv {
  VITE_PORTAL_URL?: string;
  VITE_ARCGIS_API_KEY?: string;
  VITE_WEBSCENE_ID?: string;
  VITE_WEBMAP_ID?: string;
  VITE_ZONING_LAYER_ID?: string;
  VITE_DISTRICTS_LAYER_ID?: string;
  VITE_GROWTH_TABLE_ID?: string;
  VITE_LANDCOVER_LAYER_ID?: string;
  VITE_BIM_LAYER_ID?: string;
  VITE_DEFAULT_LOCALE?: string;
}

export interface ConfigIssue {
  variable: keyof RawEnv;
  problem: "missing" | "invalid";
  hint: string;
}

export type ConfigResult = { ok: true; config: AppConfig; warnings: ConfigIssue[] } | { ok: false; issues: ConfigIssue[] };
