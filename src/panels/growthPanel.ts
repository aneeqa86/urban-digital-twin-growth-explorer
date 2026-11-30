import "@arcgis/map-components/components/arcgis-time-bar";
import "@arcgis/map-components/components/arcgis-time-bar-slider";
import "@arcgis/map-components/components/arcgis-swipe";
import "@arcgis/charts-components/components/arcgis-chart";
import "@esri/calcite-components/components/calcite-block";
import "@esri/calcite-components/components/calcite-combobox";
import "@esri/calcite-components/components/calcite-combobox-item";
import "@esri/calcite-components/components/calcite-label";
import "@esri/calcite-components/components/calcite-select";
import "@esri/calcite-components/components/calcite-option";
import "@esri/calcite-components/components/calcite-switch";

import { createModel } from "@arcgis/charts-components";
import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import Graphic from "@arcgis/core/Graphic.js";
import Point from "@arcgis/core/geometry/Point.js";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type ImageryLayer from "@arcgis/core/layers/ImageryLayer.js";
import RasterFunction from "@arcgis/core/layers/support/RasterFunction.js";
import TimeExtent from "@arcgis/core/time/TimeExtent.js";

import type { AppContext, PanelInstance } from "../app/context.ts";
import {
  changeBetween,
  districtsOf,
  districtWhere,
  parseGrowthRow,
  summarise,
  yearsOf,
  type DistrictChange,
  type GrowthRow,
} from "../lib/growth.ts";
import { clear, h } from "../ui/dom.ts";

const BUILT_UP_FUNCTION = "Isolate Built Areas for Visualization and Analysis";
const CARTOGRAPHIC_FUNCTION = "Cartographic Renderer for Visualization and Analysis";
/** Districts with a tiny baseline make % change meaningless; they are excluded from the % ranking. */
const MIN_BASELINE_KM2 = 0.5;

const midYear = (year: number) => new Date(Date.UTC(year, 6, 1));
const yearExtent = (year: number) =>
  new TimeExtent({ start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year, 11, 31, 23, 59, 59)) });

async function loadRows(layer: FeatureLayer): Promise<GrowthRow[]> {
  const result = await layer.queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: false, num: 5000 });
  return result.features.map((f) => parseGrowthRow(f.attributes as Record<string, unknown>)).filter((r): r is GrowthRow => r !== null);
}

/** Client-side layer feeding the computed (difference) charts; geometry is unused. */
function changeLayer(rows: { name: string; value: number }[], title: string): FeatureLayer {
  return new FeatureLayer({
    title,
    source: rows.map(
      (r, i) => new Graphic({ geometry: new Point({ x: 0, y: 0 }), attributes: { oid: i + 1, name: r.name, value: r.value } }),
    ),
    fields: [
      { name: "oid", type: "oid" },
      { name: "name", type: "string", alias: title },
      { name: "value", type: "double", alias: title },
    ],
    objectIdField: "oid",
    geometryType: "point",
    spatialReference: { wkid: 4326 },
  });
}

export default async function growthPanel(ctx: AppContext): Promise<PanelInstance> {
  const { localizer, t, store, layers, views } = ctx;
  const i18n = () => ctx.i18n();
  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.growth"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const content = h("div", { class: "panel-pad" });
  panel.append(content);

  if (!layers.growthTable || !layers.sceneLandCover) {
    content.append(
      h(
        "calcite-notice",
        { open: true, kind: "warning", icon: "exclamation-mark-triangle" },
        localizer.text(h("div", { slot: "title" }), () => t("growth.unavailableTitle")),
        localizer.text(h("div", { slot: "message" }), () => t("growth.unavailable")),
      ),
    );
    return { element: panel };
  }

  const loading = h("calcite-loader", { label: t("status.loading"), scale: "m" });
  content.append(loading);
  let rows: GrowthRow[];
  try {
    rows = await loadRows(layers.growthTable);
  } catch (error) {
    loading.remove();
    content.append(
      h(
        "calcite-notice",
        { open: true, kind: "danger", icon: "exclamation-mark-triangle" },
        h("div", { slot: "title" }, t("growth.loadFailed")),
        h("div", { slot: "message" }, String((error as Error).message)),
      ),
    );
    return { element: panel };
  }
  loading.remove();

  const years = yearsOf(rows);
  const districts = districtsOf(rows);
  const firstYear = years[0]!;
  const lastYear = years[years.length - 1]!;
  if (store.get().year === null || !years.includes(store.get().year!)) store.set({ year: lastYear });
  const compare = (): [number, number] => store.get().compare ?? [firstYear, lastYear];
  const districtName = (d: { nameEn: string; nameAr: string }) => (i18n().locale === "ar" ? d.nameAr : d.nameEn);

  // ---- Year: time bar driving both views ------------------------------------------------------
  const yearHeading = h("div", { class: "status-banner", "attr:aria-live": "polite" });
  const timeBar = h("arcgis-time-bar", {
    referenceElement: views.sceneElement,
    mode: "instant",
    format: "date",
    timeZone: "UTC",
    loop: true,
    playRate: 1500,
    showPlay: true,
    showNext: true,
    showPrevious: true,
    loadPersistedSettingsDisabled: true,
    savePersistedSettingsDisabled: true,
    fullTimeExtent: new TimeExtent({ start: midYear(firstYear), end: midYear(lastYear) }),
    stops: { dates: years.map(midYear) },
    timeExtent: new TimeExtent({ start: midYear(store.get().year!), end: midYear(store.get().year!) }),
  });
  timeBar.append(h("arcgis-time-bar-slider", { slot: "time-extent", showTicks: true, popoverDisplay: "auto" }));
  localizer.prop(timeBar, "label", () => t("growth.timeBar"));

  reactiveUtils.watch(
    () => timeBar.timeExtent,
    (extent) => {
      const start = extent?.start;
      if (!start) return;
      const year = start.getUTCFullYear();
      views.map.timeExtent = yearExtent(year);
      if (store.get().year !== year) store.set({ year });
    },
  );
  views.scene.timeExtent = yearExtent(store.get().year!);
  views.map.timeExtent = yearExtent(store.get().year!);

  // ---- Built-up raster function ------------------------------------------------------------
  const landCovers = [layers.sceneLandCover, layers.mapLandCover].filter((l): l is ImageryLayer => l !== null);
  const builtSwitch = h("calcite-switch", {});
  const builtLabel = h("calcite-label", { layout: "inline-space-between" }, h("span"), builtSwitch);
  localizer.text(builtLabel.firstElementChild!, () => t("growth.builtOnly"));
  builtSwitch.addEventListener("calciteSwitchChange", () => {
    for (const layer of landCovers) {
      layer.rasterFunction = new RasterFunction({ functionName: builtSwitch.checked ? BUILT_UP_FUNCTION : CARTOGRAPHIC_FUNCTION });
    }
    for (const layer of swipeLayers) {
      layer.rasterFunction = new RasterFunction({ functionName: builtSwitch.checked ? BUILT_UP_FUNCTION : CARTOGRAPHIC_FUNCTION });
    }
  });

  // ---- District picker ---------------------------------------------------------------------
  const districtPicker = h("calcite-combobox", { selectionMode: "single", clearDisabled: false, maxItems: 8, scale: "m" });
  const allItem = h("calcite-combobox-item", { value: "__all__" });
  localizer.prop(allItem, "heading", () => t("growth.allDistricts"));
  districtPicker.append(allItem);
  const districtItems = districts.map((d) => h("calcite-combobox-item", { value: d.districtId, selected: store.get().district === d.districtId }));
  districtPicker.append(...districtItems);
  localizer.bind(() => {
    districts.forEach((d, i) => {
      districtItems[i]!.heading = districtName(d);
      districtItems[i]!.label = districtName(d);
    });
    districtPicker.label = t("growth.district");
    districtPicker.placeholder = t("growth.allDistricts");
  });
  districtPicker.addEventListener("calciteComboboxChange", () => {
    const value = (districtPicker.value as string | string[] | undefined) ?? "";
    const id = Array.isArray(value) ? value[0] : value;
    store.set({ district: id && id !== "__all__" ? id : null });
  });
  const districtLabel = h("calcite-label", {}, h("span"), districtPicker);
  localizer.text(districtLabel.firstElementChild!, () => t("growth.district"));

  // ---- Stat cards --------------------------------------------------------------------------
  const stats = h("div", { class: "stat-grid", role: "group" });
  localizer.prop(stats, "ariaLabel", () => t("growth.summary"));
  const card = (label: string, value: string, detail: string) =>
    h("div", { class: "stat-card" }, h("div", { class: "label" }, label), h("div", { class: "value" }, value), h("div", { class: "detail" }, detail));

  const renderStats = () => {
    clear(stats);
    const year = store.get().year ?? lastYear;
    const s = summarise(rows, year);
    if (!s) return;
    const n = i18n();
    stats.append(
      card(t("growth.totalBuilt", { year: n.year(year) }), `${n.number(s.totalBuiltKm2, 0)} ${t("unit.km2")}`, t("growth.acrossDistricts", { count: n.number(districts.length, 0) })),
      card(
        t("growth.changeSince", { year: n.year(s.firstYear) }),
        `${s.changeKm2 >= 0 ? "+" : ""}${n.number(s.changeKm2, 0)} ${t("unit.km2")}`,
        s.changePct === null ? "" : n.percent(s.changePct),
      ),
      card(
        t("growth.fastest"),
        s.fastest ? districtName(s.fastest) : t("growth.none"),
        s.fastest ? `+${n.number(s.fastest.changeKm2, 1)} ${t("unit.km2")} (${n.year(s.firstYear)}–${n.year(year)})` : t("growth.pickLaterYear"),
      ),
    );
  };

  // ---- Compare years (shared by swipe and change chart) -------------------------------------
  const yearSelect = (index: 0 | 1) => {
    const select = h("calcite-select", { scale: "s" });
    for (const y of years) select.append(h("calcite-option", { value: String(y), selected: compare()[index] === y }, String(y)));
    select.addEventListener("calciteSelectChange", () => {
      const pair = compare();
      pair[index] = Number(select.value);
      if (pair[0] === pair[1]) return;
      store.set({ compare: [Math.min(...pair), Math.max(...pair)] as [number, number] });
    });
    return select;
  };
  const fromSelect = yearSelect(0);
  const toSelect = yearSelect(1);
  const fromLabel = h("calcite-label", {}, h("span"), fromSelect);
  const toLabel = h("calcite-label", {}, h("span"), toSelect);
  localizer.text(fromLabel.firstElementChild!, () => t("growth.compareFrom"));
  localizer.text(toLabel.firstElementChild!, () => t("growth.compareTo"));
  localizer.bind(() => {
    fromSelect.label = t("growth.compareFrom");
    toSelect.label = t("growth.compareTo");
  });

  // ---- Swipe (2D before/after) -------------------------------------------------------------
  let swipe: HTMLArcgisSwipeElement | null = null;
  let swipeLayers: ImageryLayer[] = [];
  const swipeSwitch = h("calcite-switch", { checked: false });
  const swipeLabel = h("calcite-label", { layout: "inline-space-between" }, h("span"), swipeSwitch);
  localizer.text(swipeLabel.firstElementChild!, () => t("growth.swipe"));

  const removeSwipe = () => {
    swipe?.remove();
    swipe = null;
    views.mapElement.map?.removeMany(swipeLayers);
    swipeLayers.forEach((l) => l.destroy());
    swipeLayers = [];
    if (layers.mapLandCover) layers.mapLandCover.visible = true;
  };
  const buildSwipe = () => {
    removeSwipe();
    const base = layers.mapLandCover;
    if (!base || !views.mapElement.map) return;
    const [a, b] = compare();
    swipeLayers = [a, b].map((year) => {
      const layer = base.clone();
      layer.id = `landcover-swipe-${year}`;
      layer.title = `${base.title} ${year}`;
      layer.useViewTime = false;
      layer.timeExtent = yearExtent(year);
      layer.listMode = "hide";
      return layer;
    });
    // Directly above the land cover they replace, so districts and zoning stay drawn on top.
    const index = views.mapElement.map.layers.indexOf(base);
    views.mapElement.map.addMany(swipeLayers, index >= 0 ? index + 1 : undefined);
    base.visible = false;
    swipe = h("arcgis-swipe", {
      referenceElement: views.mapElement,
      startLayers: [swipeLayers[0]!],
      endLayers: [swipeLayers[1]!],
      swipePosition: 50,
      direction: "horizontal",
    });
    localizer.prop(swipe, "label", () => t("growth.swipeLabel", { from: i18n().year(a), to: i18n().year(b) }));
    views.mapElement.append(swipe);
    if (store.get().view === "3d") store.set({ view: "split" });
  };
  swipeSwitch.addEventListener("calciteSwitchChange", () => (swipeSwitch.checked ? buildSwipe() : removeSwipe()));

  // ---- Charts ------------------------------------------------------------------------------
  const lineChart = h("arcgis-chart", { class: "chart" });
  const changeChart = h("arcgis-chart", { class: "chart chart-bars" });
  const pctChart = h("arcgis-chart", { class: "chart chart-bars" });

  const renderLine = async () => {
    const layer = layers.growthTable!;
    const model = await createModel({ layer, chartType: "lineChart" });
    model.xAxisField = "year";
    model.numericFields = ["built_km2"];
    model.aggregationType = "sum";
    const district = store.get().district;
    const d = districts.find((x) => x.districtId === district);
    model.titleText = d ? t("chart.lineDistrict", { name: districtName(d) }) : t("chart.lineCity");
    model.xAxisTitleText = t("chart.year");
    model.setAxisTitleText(t("chart.km2"), 1);
    // Years are plain integers: no "2,020" grouping on the axis.
    model.setAxisValueFormat(0, { type: "number", intlOptions: { useGrouping: false, maximumFractionDigits: 0 } });
    model.setAxisValueFormat(1, { type: "number", intlOptions: { maximumFractionDigits: 0 } });
    model.legendVisibility = false;
    await model.setDataFilters({ where: districtWhere(district) });
    lineChart.layer = layer;
    lineChart.model = model;
  };

  const renderBar = async (el: HTMLArcgisChartElement, data: DistrictChange[], value: (c: DistrictChange) => number, title: string, highlight: string | null) => {
    const top = data.slice(0, 10);
    const layer = changeLayer(top.map((c) => ({ name: (c.districtId === highlight ? "● " : "") + districtName(c), value: value(c) })), title);
    await layer.load();
    const model = await createModel({ layer, chartType: "barChart" });
    model.xAxisField = "name";
    model.numericFields = ["value"];
    model.aggregationType = "sum";
    model.titleText = title;
    model.legendVisibility = false;
    model.rotated = true;
    // The chart title already names the measure; axis titles would repeat it and squeeze the bars.
    model.setAxisTitleVisibility(false, 0);
    model.setAxisTitleVisibility(false, 1);
    model.setAxisValueFormat(0, { type: "category", characterLimit: 16 });
    model.setAxisValueFormat(1, { type: "number", intlOptions: { maximumFractionDigits: 1 } });
    // A ranking reads top-down by value, not alphabetically by district.
    model.setDataSortOrder("yAxisDesc");
    el.layer = layer;
    el.model = model;
  };

  const renderCharts = async () => {
    const [a, b] = compare();
    const district = store.get().district;
    try {
      await Promise.all([
        renderLine(),
        renderBar(changeChart, changeBetween(rows, a, b), (c) => c.changeKm2, t("chart.change", { from: i18n().year(a), to: i18n().year(b) }), district),
        renderBar(
          pctChart,
          changeBetween(rows, firstYear, lastYear)
            .filter((c) => c.fromKm2 >= MIN_BASELINE_KM2 && c.changePct !== null)
            .sort((x, y) => y.changePct! - x.changePct!),
          (c) => c.changePct!,
          t("chart.pct", { from: i18n().year(firstYear), to: i18n().year(lastYear) }),
          district,
        ),
      ]);
    } catch (error) {
      ctx.notify("danger", t("chart.failed"), String((error as Error).message));
    }
  };

  // ---- District highlight + zoom -----------------------------------------------------------
  let highlights: { remove(): void }[] = [];
  const focusDistrict = async (id: string | null) => {
    highlights.forEach((hl) => hl.remove());
    highlights = [];
    if (!id) return;
    const pairs = [
      [views.scene, layers.sceneDistricts],
      [views.map, layers.mapDistricts],
    ] as const;
    for (const [view, layer] of pairs) {
      if (!layer) continue;
      const result = await layer.queryFeatures({ where: districtWhere(id), returnGeometry: true, outFields: [layer.objectIdField] });
      const feature = result.features[0];
      if (!feature) continue;
      const lv = await view.whenLayerView(layer);
      highlights.push(lv.highlight(feature));
      if (view === views.scene && feature.geometry) await views.scene.goTo(feature.geometry).catch(() => undefined);
    }
  };

  // ---- Layout ------------------------------------------------------------------------------
  const yearBlock = h("calcite-block", { expanded: true, collapsible: true }, yearHeading, timeBar, builtLabel);
  const compareBlock = h("calcite-block", { expanded: true, collapsible: true }, h("div", { class: "field-row" }, fromLabel, toLabel), swipeLabel);
  const chartsBlock = h("calcite-block", { expanded: true, collapsible: true }, lineChart, changeChart, pctChart);
  localizer.prop(yearBlock, "heading", () => t("growth.yearBlock"));
  localizer.prop(compareBlock, "heading", () => t("growth.compareBlock"));
  localizer.prop(chartsBlock, "heading", () => t("growth.chartsBlock"));
  const noise = localizer.text(h("p", { class: "muted" }), () => t("about.noise"));

  content.append(districtLabel, stats);
  panel.append(yearBlock, compareBlock, chartsBlock, h("div", { class: "panel-pad" }, noise));

  const renderYear = () => {
    yearHeading.textContent = t("growth.showing", { year: i18n().year(store.get().year ?? lastYear) });
  };

  renderYear();
  renderStats();
  void renderCharts();
  if (store.get().district) void focusDistrict(store.get().district);
  if (store.get().compare) {
    swipeSwitch.checked = true;
    buildSwipe();
  }

  store.subscribe((state, prev) => {
    if (state.year !== prev.year) {
      renderYear();
      renderStats();
      const extent = timeBar.timeExtent;
      if (state.year !== null && extent?.start?.getUTCFullYear() !== state.year) {
        timeBar.timeExtent = new TimeExtent({ start: midYear(state.year), end: midYear(state.year) });
      }
    }
    if (state.district !== prev.district) {
      void focusDistrict(state.district);
      void renderCharts();
    }
    if (state.compare !== prev.compare) {
      void renderCharts();
      if (swipeSwitch.checked) buildSwipe();
    }
  });

  return {
    element: panel,
    onLocaleChange: () => {
      renderYear();
      renderStats();
      void renderCharts();
    },
  };
}
