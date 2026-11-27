import Graphic from "@arcgis/core/Graphic.js";
import Polygon from "@arcgis/core/geometry/Polygon.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import ExtrudeSymbol3DLayer from "@arcgis/core/symbols/ExtrudeSymbol3DLayer.js";
import PolygonSymbol3D from "@arcgis/core/symbols/PolygonSymbol3D.js";
import SimpleFillSymbol from "@arcgis/core/symbols/SimpleFillSymbol.js";
import SolidEdges3D from "@arcgis/core/symbols/edges/SolidEdges3D.js";

import type { LngLat } from "../lib/geometry.ts";
import { buildingHeight, normaliseFloors, normaliseFloorToFloor } from "../lib/massing.ts";
import type { AppContext } from "./context.ts";

export type VolumeStatus = "pass" | "fail" | "incomplete";

const COLOURS: Record<VolumeStatus, [number, number, number, number]> = {
  pass: [46, 160, 90, 0.85],
  fail: [210, 70, 60, 0.85],
  incomplete: [120, 140, 160, 0.85],
};

export interface MassingVolume {
  layer3d: GraphicsLayer;
  layer2d: GraphicsLayer;
  setStatus(status: VolumeStatus): void;
  footprint(): LngLat[] | null;
  heightM(): number;
}

let instance: MassingVolume | null = null;

export function toPolygon(ring: LngLat[]): Polygon {
  return new Polygon({ rings: [[...ring, ring[0]!]], spatialReference: { wkid: 4326 } });
}

/**
 * Shared extruded volume for the current massing inputs (URL state). Both the massing and the
 * shadow tools use it, so the building casts shadows even if the massing panel was never opened.
 */
export function ensureMassingVolume(ctx: AppContext): MassingVolume {
  if (instance) return instance;
  const layer3d = new GraphicsLayer({ id: "massing-volume", listMode: "hide", elevationInfo: { mode: "on-the-ground" } });
  const layer2d = new GraphicsLayer({ id: "massing-volume-2d", listMode: "hide" });
  ctx.views.sceneElement.map?.add(layer3d);
  ctx.views.mapElement.map?.add(layer2d);
  let status: VolumeStatus = "incomplete";

  const render = () => {
    layer3d.removeAll();
    layer2d.removeAll();
    const m = ctx.store.get().massing;
    if (!m?.footprint || m.footprint.length < 3) return;
    const geometry = toPolygon(m.footprint);
    const height = buildingHeight(normaliseFloors(m.floors), normaliseFloorToFloor(m.floorToFloor));
    const colour = COLOURS[status];
    layer3d.add(
      new Graphic({
        geometry,
        symbol: new PolygonSymbol3D({
          symbolLayers: [
            new ExtrudeSymbol3DLayer({
              size: height,
              material: { color: colour },
              edges: new SolidEdges3D({ color: [20, 20, 20, 0.7], size: 1 }),
              castShadows: true,
            }),
          ],
        }),
        attributes: { height },
      }),
    );
    layer2d.add(
      new Graphic({
        geometry,
        symbol: new SimpleFillSymbol({ color: [...colour.slice(0, 3), 0.55] as [number, number, number, number], outline: { color: [20, 20, 20, 0.9], width: 1.5 } }),
      }),
    );
  };

  ctx.store.subscribe((state, prev) => {
    if (state.massing !== prev.massing) render();
  });
  render();

  instance = {
    layer3d,
    layer2d,
    setStatus(next) {
      if (next === status) return;
      status = next;
      render();
    },
    footprint: () => ctx.store.get().massing?.footprint ?? null,
    heightM: () => {
      const m = ctx.store.get().massing;
      return m ? buildingHeight(normaliseFloors(m.floors), normaliseFloorToFloor(m.floorToFloor)) : 0;
    },
  };
  return instance;
}
