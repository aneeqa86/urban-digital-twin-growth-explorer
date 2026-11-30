import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type Renderer from "@arcgis/core/renderers/Renderer.js";
import type SimpleRenderer from "@arcgis/core/renderers/SimpleRenderer.js";
import type UniqueValueRenderer from "@arcgis/core/renderers/UniqueValueRenderer.js";
import PolygonSymbol3D from "@arcgis/core/symbols/PolygonSymbol3D.js";
import type SimpleFillSymbol from "@arcgis/core/symbols/SimpleFillSymbol.js";
import type Symbol from "@arcgis/core/symbols/Symbol.js";

/** Converts a 2D simple-fill symbol to a draped 3D polygon symbol with the same fill and outline. */
function fillTo3D(symbol: Symbol | null | undefined): PolygonSymbol3D | null {
  if (!symbol || symbol.type !== "simple-fill") return null;
  const fill = symbol as SimpleFillSymbol;
  return new PolygonSymbol3D({
    symbolLayers: [
      {
        type: "fill",
        material: { color: fill.color?.clone() ?? [0, 0, 0, 0] },
        outline: fill.outline ? { color: fill.outline.color?.clone(), size: fill.outline.width } : undefined,
      },
    ],
  });
}

/** A copy of a 2D renderer with every simple-fill symbol replaced by its 3D equivalent, or null if unsupported. */
export function sceneRendererFrom(renderer: Renderer | null | undefined): Renderer | null {
  if (!renderer) return null;
  if (renderer.type === "simple") {
    const copy = (renderer as SimpleRenderer).clone();
    const symbol = fillTo3D(copy.symbol);
    if (!symbol) return null;
    copy.symbol = symbol;
    return copy;
  }
  if (renderer.type === "unique-value") {
    const copy = (renderer as UniqueValueRenderer).clone();
    copy.uniqueValueInfos?.forEach((info) => (info.symbol = fillTo3D(info.symbol)));
    copy.defaultSymbol = fillTo3D(copy.defaultSymbol);
    return copy;
  }
  return null;
}

/**
 * Web scenes cannot hold 2D fill symbols (`esriSFS`): the SDK drops them, so districts fall back to an
 * opaque default fill and zoning parcels do not draw at all. The web map's renderers are valid, so the
 * scene layers take a 3D copy of them. This keeps both views styled from one source.
 */
export async function alignSceneRenderer(sceneLayer: FeatureLayer | null, mapLayer: FeatureLayer | null): Promise<void> {
  if (!sceneLayer || !mapLayer) return;
  try {
    await mapLayer.load();
    const renderer = sceneRendererFrom(mapLayer.renderer);
    if (renderer) sceneLayer.renderer = renderer as FeatureLayer["renderer"];
  } catch {
    // Keep whatever the web scene provides.
  }
}
