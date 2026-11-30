import "@esri/calcite-components/components/calcite-shell";
import "@esri/calcite-components/components/calcite-shell-panel";
import "@esri/calcite-components/components/calcite-navigation";
import "@esri/calcite-components/components/calcite-navigation-logo";
import "@esri/calcite-components/components/calcite-action-bar";
import "@esri/calcite-components/components/calcite-action";
import "@esri/calcite-components/components/calcite-panel";
import "@esri/calcite-components/components/calcite-button";
import "@esri/calcite-components/components/calcite-segmented-control";
import "@esri/calcite-components/components/calcite-segmented-control-item";
import "@esri/calcite-components/components/calcite-alert";
import "@esri/calcite-components/components/calcite-loader";
import "@esri/calcite-components/components/calcite-notice";
import "@esri/calcite-components/components/calcite-tooltip";

import esriConfig from "@arcgis/core/config.js";
import { setLocale } from "@arcgis/core/intl.js";

import type { AppConfig, ConfigIssue } from "../config/index.ts";
import { createI18n, INTL_LOCALE, isRtl, type I18n, type MessageKey } from "../i18n/index.ts";
import { createStore } from "../state/store.ts";
import { decodeUrlState, defaultUrlState, type Locale, type PanelId } from "../state/urlState.ts";
import { h, Localizer } from "../ui/dom.ts";
import type { AppContext, NoticeKind, PanelFactory, PanelInstance } from "./context.ts";

interface PanelDef {
  id: PanelId;
  icon: string;
  label: MessageKey;
  load: () => Promise<{ default: PanelFactory }>;
}

const PANELS: PanelDef[] = [
  { id: "layers", icon: "layers", label: "panel.layers", load: () => import("../panels/layersPanel.ts") },
  { id: "growth", icon: "graph-time-series", label: "panel.growth", load: () => import("../panels/growthPanel.ts") },
  { id: "massing", icon: "urban-model", label: "panel.massing", load: () => import("../panels/massingPanel.ts") },
  { id: "shadow", icon: "brightness", label: "panel.shadow", load: () => import("../panels/shadowPanel.ts") },
  { id: "analysis", icon: "measure", label: "panel.analysis", load: () => import("../panels/analysisPanel.ts") },
  { id: "bim", icon: "organization", label: "panel.bim", load: () => import("../panels/bimPanel.ts") },
  { id: "about", icon: "information", label: "panel.about", load: () => import("../panels/aboutPanel.ts") },
];

function applyDocumentLocale(locale: Locale, i18n: I18n): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = isRtl(locale) ? "rtl" : "ltr";
  document.title = i18n.t("app.title");
  const skip = document.querySelector<HTMLAnchorElement>(".skip-link");
  if (skip) skip.textContent = i18n.t("a11y.skipToMap");
  setLocale(INTL_LOCALE[locale].split("-u-")[0]!);
}

export async function startApp(root: HTMLElement, config: AppConfig, warnings: ConfigIssue[]): Promise<void> {
  esriConfig.portalUrl = config.portalUrl;
  if (config.apiKey) esriConfig.apiKey = config.apiKey;

  const defaults = defaultUrlState(config.defaultLocale);
  const initial = decodeUrlState(location.search, defaults);
  if (initial.panel === "bim" && !config.bimLayerId) initial.panel = null;
  const store = createStore(initial);
  let i18n = createI18n(initial.lang);
  const localizer = new Localizer();
  applyDocumentLocale(initial.lang, i18n);

  // ---- Shell -------------------------------------------------------------------------------
  const alerts = h("div", { class: "alerts" });
  const viewModeControl = h("calcite-segmented-control", { scale: "s", class: "view-mode" });
  const viewModes = (["split", "3d", "2d"] as const).map((mode) =>
    h("calcite-segmented-control-item", { value: mode, checked: initial.view === mode }),
  );
  viewModes.forEach((item, i) =>
    localizer.text(item, () => i18n.t((["view.split", "view.3d", "view.2d"] as const)[i]!)),
  );
  viewModeControl.append(...viewModes);
  localizer.bind(() => viewModeControl.setAttribute("aria-label", i18n.t("view.mode")));
  viewModeControl.addEventListener("calciteSegmentedControlChange", () => {
    store.set({ view: viewModeControl.value as "split" | "3d" | "2d" });
  });

  const langButton = h("calcite-button", {
    kind: "neutral",
    appearance: "transparent",
    iconStart: "language",
    "attr:lang": initial.lang === "en" ? "ar" : "en",
  });
  localizer.bind(() => {
    langButton.textContent = i18n.t("lang.switch");
    langButton.setAttribute("lang", i18n.locale === "en" ? "ar" : "en");
    langButton.label = i18n.t("lang.switchLabel");
  });
  langButton.addEventListener("click", () => store.set({ lang: store.get().lang === "en" ? "ar" : "en" }));

  const shareButton = h("calcite-button", { kind: "brand", iconStart: "link", scale: "m" });
  localizer.text(shareButton, () => i18n.t("share.button"));

  const logo = h("calcite-navigation-logo", { slot: "logo", headingLevel: 1, icon: "urban-model" });
  localizer.bind(() => {
    logo.heading = i18n.t("app.title");
    logo.description = i18n.t("app.subtitle");
  });

  const nav = h(
    "calcite-navigation",
    { slot: "header" },
    logo,
    h("div", { slot: "content-end", class: "header-actions" }, viewModeControl, langButton, shareButton),
  );

  const actionBar = h("calcite-action-bar", { slot: "action-bar", expandDisabled: false, layout: "vertical" });
  const shellPanel = h("calcite-shell-panel", {
    slot: "panel-start",
    position: "start",
    collapsed: true,
    widthScale: "m",
    resizable: true,
    displayMode: "dock",
  });
  shellPanel.append(actionBar);

  const viewsHost = h("main", { id: "views", tabIndex: -1, class: "views", "attr:data-mode": initial.view });
  localizer.prop(viewsHost, "ariaLabel", () => i18n.t("views.label"));
  const loader = h("calcite-loader", { class: "views-loader", label: "", scale: "l" });
  localizer.prop(loader, "label", () => i18n.t("status.loading"));
  viewsHost.append(loader);

  const shell = h("calcite-shell", {}, nav, shellPanel, viewsHost, h("div", { slot: "alerts" }, alerts));
  root.replaceChildren(shell);

  const narrow = matchMedia("(max-width: 768px)");
  const applyNarrow = () => {
    shellPanel.displayMode = narrow.matches ? "float-content" : "dock";
    if (narrow.matches && store.get().view === "split") viewsHost.dataset["stack"] = "true";
    else delete viewsHost.dataset["stack"];
  };
  narrow.addEventListener("change", applyNarrow);
  applyNarrow();

  // ---- Notices -----------------------------------------------------------------------------
  const notify = (kind: NoticeKind, title: string, message?: string) => {
    const alert = h(
      "calcite-alert",
      { kind, open: true, autoClose: kind !== "danger", autoCloseDuration: "medium", label: title, icon: true },
      h("div", { slot: "title" }, title),
      message ? h("div", { slot: "message" }, message) : null,
    );
    alert.addEventListener("calciteAlertClose", () => alert.remove());
    alerts.append(alert);
  };

  // ---- Views + layers ----------------------------------------------------------------------
  // The SDK view engines are a separate chunk so the shell above paints first.
  const [{ createViews }, { resolveLayers }, { startUrlSync }] = await Promise.all([
    import("./views.ts"),
    import("./layers.ts"),
    import("./urlSync.ts"),
  ]);
  let views;
  try {
    views = await createViews(viewsHost, config, store);
  } catch (error) {
    loader.remove();
    viewsHost.append(
      h(
        "calcite-notice",
        { open: true, kind: "danger", icon: "exclamation-mark-triangle", class: "views-error" },
        h("div", { slot: "title" }, i18n.t("error.viewTitle")),
        h("div", { slot: "message" }, i18n.t("error.viewMessage", { detail: String((error as Error)?.message ?? error) })),
      ),
    );
    return;
  }
  loader.remove();
  viewsHost.dataset["ready"] = "true";
  const layers = await resolveLayers(views, config);
  // The land-cover year from the URL applies whether or not the growth panel is open.
  const { applyYear } = await import("./yearTime.ts");
  applyYear(views, store.get().year);
  store.subscribe((state, prev) => {
    if (state.year !== prev.year) applyYear(views, state.year);
  });

  // ---- Context + panels --------------------------------------------------------------------
  const instances = new Map<PanelId, PanelInstance>();
  const panelHosts = new Map<PanelId, HTMLElement>();
  const actions = new Map<PanelId, HTMLCalciteActionElement>();

  const ctx: AppContext = {
    config,
    warnings,
    store,
    localizer,
    i18n: () => i18n,
    t: (key, params) => i18n.t(key, params),
    views,
    layers,
    notify,
    openPanel: (id) => store.set({ panel: id, analysisTool: id === "analysis" ? store.get().analysisTool : null }),
  };

  for (const def of PANELS) {
    if (def.id === "bim" && !config.bimLayerId) continue;
    const action = h("calcite-action", { icon: def.icon, scale: "m", "attr:data-panel": def.id });
    localizer.bind(() => {
      action.text = i18n.t(def.label);
      action.label = i18n.t(def.label);
    });
    action.addEventListener("click", () => ctx.openPanel(store.get().panel === def.id ? null : def.id));
    actionBar.append(action);
    actions.set(def.id, action);
    const host = h("div", { class: "panel-host", hidden: true });
    panelHosts.set(def.id, host);
    shellPanel.append(host);
  }

  let openId: PanelId | null = null;
  const showPanel = async (id: PanelId | null) => {
    if (id === openId) return;
    const previous = openId ? instances.get(openId) : undefined;
    if (openId) panelHosts.get(openId)!.hidden = true;
    previous?.onClose?.();
    actions.forEach((a, key) => (a.active = key === id));
    openId = id;
    shellPanel.collapsed = id === null;
    if (!id) return;
    const host = panelHosts.get(id);
    const def = PANELS.find((p) => p.id === id);
    if (!host || !def) return;
    host.hidden = false;
    let instance = instances.get(id);
    if (!instance) {
      const busy = h("calcite-loader", { label: i18n.t("status.loading"), scale: "m" });
      host.replaceChildren(busy);
      try {
        const module = await def.load();
        instance = await module.default(ctx);
        instances.set(id, instance);
        host.replaceChildren(instance.element);
      } catch (error) {
        host.replaceChildren(
          h(
            "calcite-notice",
            { open: true, kind: "danger", icon: "exclamation-mark-triangle" },
            h("div", { slot: "title" }, i18n.t("error.panelTitle")),
            h("div", { slot: "message" }, String((error as Error)?.message ?? error)),
          ),
        );
        return;
      }
    }
    if (openId === id) instance.onOpen?.();
  };

  shareButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      notify("success", i18n.t("share.copied"), i18n.t("share.copiedDetail"));
    } catch {
      notify("warning", i18n.t("share.copyFailed"), location.href);
    }
  });

  store.subscribe((state, prev) => {
    if (state.panel !== prev.panel) void showPanel(state.panel);
    if (state.view !== prev.view) {
      viewsHost.dataset["mode"] = state.view;
      viewModeControl.value = state.view;
      applyNarrow();
    }
    if (state.lang !== prev.lang) {
      i18n = createI18n(state.lang);
      applyDocumentLocale(state.lang, i18n);
      localizer.refresh();
      instances.forEach((p) => p.onLocaleChange?.());
    }
  });

  startUrlSync(ctx, defaults);
  if (initial.panel) await showPanel(initial.panel);

  if (import.meta.env.DEV && warnings.some((w) => w.variable === "VITE_ARCGIS_API_KEY")) {
    // Development hint only; public content still loads without a key.
    notify("info", i18n.t("warn.noApiKeyTitle"), i18n.t("warn.noApiKey"));
  }
}
