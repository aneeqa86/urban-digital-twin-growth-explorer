/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PORTAL_URL?: string;
  readonly VITE_ARCGIS_API_KEY?: string;
  readonly VITE_WEBSCENE_ID?: string;
  readonly VITE_WEBMAP_ID?: string;
  readonly VITE_ZONING_LAYER_ID?: string;
  readonly VITE_DISTRICTS_LAYER_ID?: string;
  readonly VITE_GROWTH_TABLE_ID?: string;
  readonly VITE_LANDCOVER_LAYER_ID?: string;
  readonly VITE_BIM_LAYER_ID?: string;
  readonly VITE_DEFAULT_LOCALE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
