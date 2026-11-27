import "@esri/calcite-components/components/calcite-block";
import "@esri/calcite-components/components/calcite-link";

import type { AppContext, PanelInstance } from "../app/context.ts";
import type { MessageKey } from "../i18n/index.ts";
import { h } from "../ui/dom.ts";

interface Source {
  name: MessageKey;
  detail: MessageKey;
  url: string;
}

const SOURCES: Source[] = [
  { name: "about.src.landcover", detail: "about.src.landcoverDetail", url: "https://livingatlas.arcgis.com/landcoverexplorer/" },
  { name: "about.src.districts", detail: "about.src.districtsDetail", url: "https://www.openstreetmap.org/copyright" },
  { name: "about.src.buildings", detail: "about.src.buildingsDetail", url: "https://www.openstreetmap.org/copyright" },
  { name: "about.src.zoning", detail: "about.src.zoningDetail", url: "https://github.com/aneeqa86/urban-digital-twin-growth-explorer/blob/main/DATA-SOURCES.md" },
  { name: "about.src.basemap", detail: "about.src.basemapDetail", url: "https://www.esri.com/en-us/legal/copyright-trademarks" },
];

export default function aboutPanel(ctx: AppContext): PanelInstance {
  const { localizer, t } = ctx;
  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.about"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const intro = localizer.text(h("p"), () => t("about.intro"));
  const illustrative = h(
    "calcite-notice",
    { open: true, kind: "warning", icon: "exclamation-mark-triangle", width: "full" },
    localizer.text(h("div", { slot: "title" }), () => t("notice.illustrativeTitle")),
    localizer.text(h("div", { slot: "message" }), () => t("about.illustrative")),
  );

  const sourceList = h("ul", { class: "source-list" });
  for (const s of SOURCES) {
    const link = h("calcite-link", { href: s.url, target: "_blank", rel: "noopener noreferrer" });
    localizer.text(link, () => t(s.name));
    sourceList.append(h("li", {}, link, localizer.text(h("div", { class: "muted" }), () => t(s.detail))));
  }
  const sourcesBlock = h("calcite-block", { expanded: true, collapsible: true }, sourceList);
  localizer.prop(sourcesBlock, "heading", () => t("about.sources"));

  const methodBlock = h(
    "calcite-block",
    { expanded: false, collapsible: true },
    localizer.text(h("p"), () => t("about.method")),
    localizer.text(h("p"), () => t("about.noise")),
  );
  localizer.prop(methodBlock, "heading", () => t("about.methodology"));

  const attribution = localizer.text(h("p", { class: "muted" }), () => t("about.attribution"));
  const repo = h("calcite-link", {
    href: "https://github.com/aneeqa86/urban-digital-twin-growth-explorer",
    target: "_blank",
    rel: "noopener noreferrer",
    iconStart: "code",
  });
  localizer.text(repo, () => t("about.source"));

  const warnings = ctx.warnings
    .filter((w) => w.variable === "VITE_BIM_LAYER_ID" || w.variable === "VITE_DEFAULT_LOCALE")
    .map((w) => h("li", {}, `${w.variable}: ${w.hint}`));

  panel.append(
    h(
      "div",
      { class: "panel-pad" },
      intro,
      illustrative,
      warnings.length ? h("ul", { class: "muted" }, ...warnings) : null,
    ),
    sourcesBlock,
    methodBlock,
    h("div", { class: "panel-pad" }, attribution, repo),
  );
  return { element: panel };
}
