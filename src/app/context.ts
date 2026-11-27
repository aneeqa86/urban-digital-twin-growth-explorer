import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type ImageryLayer from "@arcgis/core/layers/ImageryLayer.js";
import type BuildingSceneLayer from "@arcgis/core/layers/BuildingSceneLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type SceneView from "@arcgis/core/views/SceneView.js";
import type { AppConfig, ConfigIssue } from "../config/index.ts";
import type { I18n, MessageKey } from "../i18n/index.ts";
import type { Store } from "../state/store.ts";
import type { PanelId, UrlState } from "../state/urlState.ts";
import type { Localizer } from "../ui/dom.ts";

export interface ResolvedLayers {
  sceneLandCover: ImageryLayer | null;
  mapLandCover: ImageryLayer | null;
  sceneZoning: FeatureLayer | null;
  mapZoning: FeatureLayer | null;
  sceneDistricts: FeatureLayer | null;
  mapDistricts: FeatureLayer | null;
  growthTable: FeatureLayer | null;
  bim: BuildingSceneLayer | null;
}

export interface Views {
  sceneElement: HTMLArcgisSceneElement;
  mapElement: HTMLArcgisMapElement;
  scene: SceneView;
  map: MapView;
}

export type NoticeKind = "success" | "danger" | "warning" | "info";

export interface AppContext {
  config: AppConfig;
  warnings: ConfigIssue[];
  store: Store<UrlState>;
  localizer: Localizer;
  i18n(): I18n;
  t(key: MessageKey, params?: Record<string, string | number>): string;
  views: Views;
  layers: ResolvedLayers;
  notify(kind: NoticeKind, title: string, message?: string): void;
  openPanel(id: PanelId | null): void;
}

export interface PanelInstance {
  element: HTMLElement;
  onOpen?(): void;
  onClose?(): void;
  onLocaleChange?(): void;
}

export type PanelFactory = (ctx: AppContext) => Promise<PanelInstance> | PanelInstance;
