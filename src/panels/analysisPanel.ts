import "@esri/calcite-components/components/calcite-list";
import "@esri/calcite-components/components/calcite-list-item";

import type { AppContext, PanelInstance } from "../app/context.ts";
import type { MessageKey } from "../i18n/index.ts";
import type { AnalysisTool } from "../state/urlState.ts";
import { clear, h } from "../ui/dom.ts";

interface Mounted {
  element?: HTMLElement;
  dispose(): void;
}

interface ToolDef {
  id: AnalysisTool;
  icon: string;
  label: MessageKey;
  hint: MessageKey;
  /** Lazily loads the component (or analysis class) and mounts it. */
  mount(ctx: AppContext, host: HTMLElement): Promise<Mounted>;
}

/** Mounts a map component bound to the 3D view, loading its module on demand. */
async function component(host: HTMLElement, tag: string, load: () => Promise<unknown>, props: Record<string, unknown>): Promise<Mounted> {
  await load();
  const el = document.createElement(tag) as HTMLElement & Record<string, unknown>;
  Object.assign(el, props);
  host.append(el);
  return {
    element: el,
    dispose: () => {
      const destroy = (el as { destroy?: () => Promise<void> }).destroy;
      el.remove();
      void destroy?.call(el);
    },
  };
}

const TOOLS: ToolDef[] = [
  {
    id: "shadowcast",
    icon: "brightness",
    label: "analysis.shadowcast",
    hint: "analysis.shadowcastHint",
    mount: (ctx, host) =>
      component(host, "arcgis-shadow-cast", () => import("@arcgis/map-components/components/arcgis-shadow-cast"), {
        referenceElement: ctx.views.sceneElement,
      }),
  },
  {
    id: "viewshed",
    icon: "view-visible",
    label: "analysis.viewshed",
    hint: "analysis.viewshedHint",
    // No viewshed component exists in 5.x, so this uses the ViewshedAnalysis class directly.
    mount: async (ctx, host) => {
      const { default: ViewshedAnalysis } = await import("@arcgis/core/analysis/ViewshedAnalysis.js");
      const analysis = new ViewshedAnalysis();
      ctx.views.scene.analyses.add(analysis);
      const analysisView = await ctx.views.scene.whenAnalysisView(analysis);
      analysisView.interactive = true;
      let abort = new AbortController();
      const start = h("calcite-button", { iconStart: "plus", width: "full" }, ctx.t("analysis.viewshedAdd"));
      const clearBtn = h("calcite-button", { iconStart: "trash", appearance: "outline", width: "full" }, ctx.t("analysis.clear"));
      start.addEventListener("click", () => {
        abort.abort();
        abort = new AbortController();
        analysisView.createViewsheds({ signal: abort.signal }).catch(() => undefined);
      });
      clearBtn.addEventListener("click", () => {
        abort.abort();
        analysis.viewsheds.removeAll();
      });
      const wrap = h("div", { class: "actions-row" }, start, clearBtn);
      host.append(wrap);
      return {
        element: wrap,
        dispose: () => {
          abort.abort();
          ctx.views.scene.analyses.remove(analysis);
          analysis.destroy();
          wrap.remove();
        },
      };
    },
  },
  {
    id: "lineofsight",
    icon: "line-of-sight",
    label: "analysis.lineofsight",
    hint: "analysis.lineofsightHint",
    mount: (ctx, host) =>
      component(host, "arcgis-line-of-sight", () => import("@arcgis/map-components/components/arcgis-line-of-sight"), {
        referenceElement: ctx.views.sceneElement,
      }),
  },
  {
    id: "slice",
    icon: "slice",
    label: "analysis.slice",
    hint: "analysis.sliceHint",
    mount: (ctx, host) =>
      component(host, "arcgis-slice", () => import("@arcgis/map-components/components/arcgis-slice"), {
        referenceElement: ctx.views.sceneElement,
        tiltEnabled: true,
      }),
  },
  {
    id: "profile",
    icon: "altitude",
    label: "analysis.profile",
    hint: "analysis.profileHint",
    mount: (ctx, host) =>
      component(host, "arcgis-elevation-profile", () => import("@arcgis/map-components/components/arcgis-elevation-profile"), {
        referenceElement: ctx.views.sceneElement,
        distanceUnit: "metric",
        elevationUnit: "metric",
      }),
  },
  {
    id: "distance",
    icon: "measure-line",
    label: "analysis.distance",
    hint: "analysis.distanceHint",
    mount: (ctx, host) =>
      component(host, "arcgis-direct-line-measurement-3d", () => import("@arcgis/map-components/components/arcgis-direct-line-measurement-3d"), {
        referenceElement: ctx.views.sceneElement,
        unit: "metric",
      }),
  },
  {
    id: "area",
    icon: "measure-area",
    label: "analysis.area",
    hint: "analysis.areaHint",
    mount: (ctx, host) =>
      component(host, "arcgis-area-measurement-3d", () => import("@arcgis/map-components/components/arcgis-area-measurement-3d"), {
        referenceElement: ctx.views.sceneElement,
        unit: "metric",
      }),
  },
];

export default function analysisPanel(ctx: AppContext): PanelInstance {
  const { localizer, t, store } = ctx;
  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.analysis"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const list = h("calcite-list", { selectionMode: "single-persist", selectionAppearance: "border" });
  localizer.prop(list, "label", () => t("analysis.choose"));
  const items = new Map<AnalysisTool, HTMLCalciteListItemElement>();
  for (const tool of TOOLS) {
    const item = h("calcite-list-item", { value: tool.id, selected: store.get().analysisTool === tool.id });
    item.append(h("calcite-icon", { icon: tool.icon, slot: "content-start", scale: "s" }));
    localizer.bind(() => {
      item.label = t(tool.label);
      item.description = t(tool.hint);
    });
    items.set(tool.id, item);
    list.append(item);
  }
  list.addEventListener("calciteListChange", () => {
    const selected = list.selectedItems[0]?.value as AnalysisTool | undefined;
    store.set({ analysisTool: selected ?? null });
  });

  const host = h("div", { class: "panel-pad", "attr:aria-live": "polite" });
  const note = localizer.text(h("p", { class: "muted" }), () => t("analysis.note"));
  panel.append(list, host, h("div", { class: "panel-pad" }, note));

  let mounted: Mounted | null = null;
  let mountedId: AnalysisTool | null = null;
  let token = 0;

  const activate = async (id: AnalysisTool | null) => {
    if (id === mountedId) return;
    const my = ++token;
    mounted?.dispose();
    mounted = null;
    mountedId = null;
    clear(host);
    items.forEach((item, key) => (item.selected = key === id));
    const tool = TOOLS.find((x) => x.id === id);
    if (!tool) return;
    if (store.get().view === "2d") store.set({ view: "split" });
    const loader = h("calcite-loader", { label: t("status.loading"), scale: "s", inline: true });
    host.append(loader);
    try {
      const result = await tool.mount(ctx, host);
      if (my !== token) {
        result.dispose();
        return;
      }
      mounted = result;
      mountedId = tool.id;
    } catch (error) {
      ctx.notify("danger", t("error.panelTitle"), String((error as Error).message));
    } finally {
      loader.remove();
    }
  };

  store.subscribe((state, prev) => {
    if (state.analysisTool !== prev.analysisTool && state.panel === "analysis") void activate(state.analysisTool);
  });

  return {
    element: panel,
    onOpen: () => void activate(store.get().analysisTool),
    onClose: () => {
      token++;
      mounted?.dispose();
      mounted = null;
      mountedId = null;
      clear(host);
    },
  };
}
