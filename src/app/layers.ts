import Layer from "@arcgis/core/layers/Layer.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import PortalItem from "@arcgis/core/portal/PortalItem.js";
import type ImageryLayer from "@arcgis/core/layers/ImageryLayer.js";
import type BuildingSceneLayer from "@arcgis/core/layers/BuildingSceneLayer.js";
import type EsriMap from "@arcgis/core/Map.js";
import type WebMap from "@arcgis/core/WebMap.js";

import type { AppConfig } from "../config/index.ts";
import type { ResolvedLayers, Views } from "./context.ts";
import { alignSceneRenderer } from "./sceneSymbols.ts";

/** Finds a layer in a map by its portal item ID (layers are never matched by URL or title). */
function byItemId<T extends Layer>(map: EsriMap | null | undefined, itemId: string): T | null {
  if (!map) return null;
  const match = map.allLayers.find((layer) => (layer as Layer & { portalItem?: { id?: string } }).portalItem?.id === itemId);
  return (match as T | undefined) ?? null;
}

/** Loads a layer through the portal by item ID; used when a container map does not hold it. */
async function fromPortal<T extends Layer>(itemId: string): Promise<T | null> {
  try {
    const layer = await Layer.fromPortalItem({ portalItem: new PortalItem({ id: itemId }) });
    await layer.load();
    return layer as T;
  } catch {
    return null;
  }
}

async function ensureIn<T extends Layer>(map: EsriMap | null | undefined, itemId: string): Promise<T | null> {
  const existing = byItemId<T>(map, itemId);
  if (existing || !map) return existing;
  const layer = await fromPortal<T>(itemId);
  if (layer) map.add(layer);
  return layer;
}

async function growthTable(map: WebMap | null | undefined, itemId: string): Promise<FeatureLayer | null> {
  const table = map?.tables?.find((t) => (t as FeatureLayer).portalItem?.id === itemId) as FeatureLayer | undefined;
  const layer = table ?? new FeatureLayer({ portalItem: { id: itemId } });
  try {
    await layer.load();
    return layer;
  } catch {
    return null;
  }
}

export async function resolveLayers(views: Views, config: AppConfig): Promise<ResolvedLayers> {
  const sceneMap = views.sceneElement.map;
  const map2d = views.mapElement.map as WebMap | null | undefined;
  const [sceneLandCover, mapLandCover, sceneZoning, mapZoning, sceneDistricts, mapDistricts, growth, bim] = await Promise.all([
    ensureIn<ImageryLayer>(sceneMap, config.landCoverLayerId),
    ensureIn<ImageryLayer>(map2d, config.landCoverLayerId),
    ensureIn<FeatureLayer>(sceneMap, config.zoningLayerId),
    ensureIn<FeatureLayer>(map2d, config.zoningLayerId),
    ensureIn<FeatureLayer>(sceneMap, config.districtsLayerId),
    ensureIn<FeatureLayer>(map2d, config.districtsLayerId),
    growthTable(map2d, config.growthTableId),
    config.bimLayerId ? ensureIn<BuildingSceneLayer>(sceneMap, config.bimLayerId) : Promise.resolve(null),
  ]);
  await Promise.all([alignSceneRenderer(sceneZoning, mapZoning), alignSceneRenderer(sceneDistricts, mapDistricts)]);
  // Picking reads parcel_id from hit-test graphics, which only carry the layer's outFields
  // (otherwise just the object ID and the renderer field). The layer is small, so fetch all.
  for (const zoning of [sceneZoning, mapZoning]) if (zoning) zoning.outFields = ["*"];
  return {
    sceneLandCover,
    mapLandCover,
    sceneZoning,
    mapZoning,
    sceneDistricts,
    mapDistricts,
    growthTable: growth,
    bim: bim && bim.type === "building-scene" ? bim : null,
  };
}
