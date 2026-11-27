import "@arcgis/map-components/components/arcgis-building-explorer";
import "@esri/calcite-components/components/calcite-block";

import type { AppContext, PanelInstance } from "../app/context.ts";
import { h } from "../ui/dom.ts";

/**
 * Building explorer for the optional BIM building scene layer (filter by level and discipline).
 * The action-bar entry only exists when VITE_BIM_LAYER_ID is set; this panel still handles a
 * configured ID that fails to load with an empty state instead of an error.
 */
export default async function bimPanel(ctx: AppContext): Promise<PanelInstance> {
  const { localizer, t, layers, views } = ctx;
  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.bim"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const bim = layers.bim;
  if (!bim) {
    panel.append(
      h(
        "div",
        { class: "panel-pad" },
        h(
          "calcite-notice",
          { open: true, kind: "warning", icon: "organization" },
          localizer.text(h("div", { slot: "title" }), () => t("bim.emptyTitle")),
          localizer.text(h("div", { slot: "message" }), () => t("bim.empty")),
        ),
      ),
    );
    return { element: panel };
  }

  await bim.load();
  const explorer = h("arcgis-building-explorer", {
    referenceElement: views.sceneElement,
    layers: [bim],
    hidePhases: false,
    hideLevels: false,
    hideDisciplines: false,
  });
  const zoom = h("calcite-button", { iconStart: "zoom-to-object", appearance: "outline", width: "full" });
  localizer.text(zoom, () => t("bim.zoom"));
  zoom.addEventListener("click", () => {
    if (bim.fullExtent) void views.scene.goTo(bim.fullExtent).catch(() => undefined);
  });
  const credit = localizer.text(h("p", { class: "muted" }), () => t("bim.credit"));
  panel.append(h("div", { class: "panel-pad" }, zoom, explorer, credit));

  return {
    element: panel,
    onOpen: () => {
      if (ctx.store.get().view === "2d") ctx.store.set({ view: "split" });
    },
  };
}
