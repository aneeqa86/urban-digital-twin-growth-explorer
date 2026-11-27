import "@arcgis/map-components/components/arcgis-layer-list";
import "@arcgis/map-components/components/arcgis-legend";
import "@esri/calcite-components/components/calcite-block";

import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import type { AppContext, PanelInstance } from "../app/context.ts";
import { h } from "../ui/dom.ts";

/** Layer list (driving both views) + legend. Visibility toggles mirror across 2D/3D by layer id. */
export default function layersPanel(ctx: AppContext): PanelInstance {
  const { localizer, t } = ctx;
  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.layers"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const notice = h(
    "calcite-notice",
    { open: true, kind: "warning", icon: "exclamation-mark-triangle", scale: "s", width: "full" },
    localizer.text(h("div", { slot: "message" }), () => t("notice.illustrativeZoning")),
  );

  const list = h("arcgis-layer-list", { referenceElement: ctx.views.sceneElement, visibilityAppearance: "checkbox" });
  const legend = h("arcgis-legend", { referenceElement: ctx.views.sceneElement });
  const listBlock = h("calcite-block", { expanded: true }, list);
  const legendBlock = h("calcite-block", { expanded: true, collapsible: true }, legend);
  localizer.prop(listBlock, "heading", () => t("layers.list"));
  localizer.prop(legendBlock, "heading", () => t("layers.legend"));

  panel.append(h("div", { class: "panel-pad" }, notice), listBlock, legendBlock);

  // Mirror visibility from the scene's layers to the 2D map's layer with the same id.
  const mapLayers = ctx.views.mapElement.map?.layers;
  ctx.views.sceneElement.map?.layers.forEach((layer) => {
    reactiveUtils.watch(
      () => layer.visible,
      (visible) => {
        const twin = mapLayers?.find((l) => l.id === layer.id);
        if (twin) twin.visible = visible;
      },
    );
  });

  return { element: panel };
}
