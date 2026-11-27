import "@arcgis/map-components/components/arcgis-scene";
import "@arcgis/map-components/components/arcgis-map";
import "@arcgis/map-components/components/arcgis-zoom";
import "@arcgis/map-components/components/arcgis-navigation-toggle";
import "@arcgis/map-components/components/arcgis-compass";
import "@arcgis/map-components/components/arcgis-home";
import "@arcgis/map-components/components/arcgis-scale-bar";

import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import Point from "@arcgis/core/geometry/Point.js";
import type MapView from "@arcgis/core/views/MapView.js";
import type SceneView from "@arcgis/core/views/SceneView.js";

import type { AppConfig } from "../config/index.ts";
import { rotationToHeading } from "../lib/viewpoint.ts";
import type { Store } from "../state/store.ts";
import type { UrlState, UrlViewpoint } from "../state/urlState.ts";
import { h, prefersReducedMotion } from "../ui/dom.ts";
import type { Views } from "./context.ts";

export async function createViews(host: HTMLElement, config: AppConfig, store: Store<UrlState>): Promise<Views> {
  const sceneElement = h("arcgis-scene", {
    id: "scene-view",
    itemId: config.webSceneId,
    qualityProfile: "medium",
    popupComponentEnabled: true,
    class: "view view-3d",
  });
  sceneElement.append(
    h("arcgis-zoom", { slot: "top-left" }),
    h("arcgis-navigation-toggle", { slot: "top-left" }),
    h("arcgis-compass", { slot: "top-left" }),
    h("arcgis-home", { slot: "top-left" }),
  );

  const mapElement = h("arcgis-map", {
    id: "map-view",
    itemId: config.webMapId,
    popupComponentEnabled: true,
    class: "view view-2d",
  });
  mapElement.append(h("arcgis-zoom", { slot: "top-left" }), h("arcgis-home", { slot: "top-left" }), h("arcgis-scale-bar", { slot: "bottom-left", unit: "metric" }));

  host.append(sceneElement, mapElement);
  await Promise.all([sceneElement.viewOnReady(), mapElement.viewOnReady()]);

  const scene = sceneElement.view;
  const map = mapElement.view;
  if (prefersReducedMotion()) {
    // Respect reduced motion: no animated camera transitions in either view.
    sceneElement.animationsDisabled = true;
    mapElement.animationsDisabled = true;
  }

  const initial = store.get().viewpoint;
  if (initial) await applyViewpoint(scene, initial);
  map.viewpoint = scene.viewpoint.clone();
  syncViewpoints(scene, map, store);
  return { sceneElement, mapElement, scene, map };
}

export async function applyViewpoint(scene: SceneView, vp: UrlViewpoint): Promise<void> {
  try {
    await scene.goTo(
      { center: new Point({ longitude: vp.lon, latitude: vp.lat }), scale: vp.scale, heading: vp.heading, tilt: vp.tilt },
      { animate: false },
    );
  } catch {
    // A malformed or unreachable viewpoint keeps the web scene's own initial view.
  }
}

/** Reads the shareable viewpoint from whichever view is primary in the current mode. */
export function currentViewpoint(views: Views, mode: UrlState["view"]): UrlViewpoint | null {
  const view = mode === "2d" ? views.map : views.scene;
  const center = view.center;
  if (!center || center.longitude == null || center.latitude == null) return null;
  return {
    lon: center.longitude,
    lat: center.latitude,
    scale: view.scale,
    heading: mode === "2d" ? rotationToHeading(views.map.rotation) : views.scene.camera.heading,
    tilt: mode === "2d" ? 0 : views.scene.camera.tilt,
  };
}

/**
 * Two-way viewpoint sync. Whichever view the user is interacting with drives the other:
 * 3D -> 2D copies the viewpoint (the SDK projects the camera to a 2D extent and rotation);
 * 2D -> 3D keeps the scene's current tilt so the 3D perspective is not flattened.
 */
function syncViewpoints(scene: SceneView, map: MapView, store: Store<UrlState>): void {
  let active: "scene" | "map" | null = null;

  const visible = () => store.get().view === "split";

  reactiveUtils.watch(
    () => [scene.interacting, scene.animation] as const,
    ([interacting, animation]) => {
      if (interacting || animation) active = "scene";
    },
  );
  reactiveUtils.watch(
    () => [map.interacting, map.animation] as const,
    ([interacting, animation]) => {
      if (interacting || animation) active = "map";
    },
  );

  reactiveUtils.watch(
    () => scene.viewpoint,
    (vp) => {
      if (active !== "scene" || !vp || !visible()) return;
      map.viewpoint = vp.clone();
    },
  );

  reactiveUtils.watch(
    () => map.viewpoint,
    (vp) => {
      if (active !== "map" || !vp || !visible()) return;
      const center = map.center;
      if (!center) return;
      void scene
        .goTo({ center, scale: map.scale, heading: rotationToHeading(map.rotation), tilt: scene.camera.tilt }, { animate: false })
        .catch(() => undefined);
    },
  );

  // When switching from a single view back to split, align the hidden view first.
  store.subscribe((state, prev) => {
    if (state.view === prev.view) return;
    if (prev.view === "2d") {
      void scene.goTo({ center: map.center, scale: map.scale, heading: rotationToHeading(map.rotation) }, { animate: false }).catch(() => undefined);
    } else if (prev.view === "3d") {
      map.viewpoint = scene.viewpoint.clone();
    }
  });
}
