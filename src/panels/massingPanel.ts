import "@arcgis/map-components/components/arcgis-sketch";
import "@esri/calcite-components/components/calcite-block";
import "@esri/calcite-components/components/calcite-chip";
import "@esri/calcite-components/components/calcite-icon";
import "@esri/calcite-components/components/calcite-input-number";
import "@esri/calcite-components/components/calcite-input-text";
import "@esri/calcite-components/components/calcite-label";
import "@esri/calcite-components/components/calcite-table";
import "@esri/calcite-components/components/calcite-table-cell";
import "@esri/calcite-components/components/calcite-table-header";
import "@esri/calcite-components/components/calcite-table-row";

import Graphic from "@arcgis/core/Graphic.js";
import type Polygon from "@arcgis/core/geometry/Polygon.js";
import Point from "@arcgis/core/geometry/Point.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import SimpleFillSymbol from "@arcgis/core/symbols/SimpleFillSymbol.js";

import type { AppContext, PanelInstance } from "../app/context.ts";
import { polygonToRing } from "../app/geometryUtils.ts";
import { ensureMassingVolume, toPolygon } from "../app/massingVolume.ts";
import { centroid, fromLocal, insetConvexPolygon, toLocal, type LngLat } from "../lib/geometry.ts";
import { computeMassing, FLOOR_LIMITS, FLOOR_TO_FLOOR_LIMITS, normaliseFloors, normaliseFloorToFloor } from "../lib/massing.ts";
import {
  deleteScenario,
  evaluateScenario,
  nextScenarioName,
  renameScenario,
  scenariosToGeoJSON,
  type Scenario,
} from "../lib/scenarios.ts";
import { checkCompliance, maxCompliantFloors, parseZoningAttributes, type ZoningRule } from "../lib/zoning.ts";
import type { MassingUrlState } from "../state/urlState.ts";
import { clear, downloadText, h } from "../ui/dom.ts";

const STORAGE_KEY = "udt.scenarios.v1";
const DEFAULT_MASSING: MassingUrlState = { floors: 10, floorToFloor: 3.5, footprint: null, plotId: null };

interface Plot {
  ring: LngLat[];
  parcelId: string | null;
  rule: ZoningRule | null;
}

function loadScenarios(): Scenario[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Scenario[]) : [];
    return Array.isArray(parsed) ? parsed.filter((s) => Array.isArray(s.footprint) && s.footprint.length >= 3) : [];
  } catch {
    return [];
  }
}

function saveScenarios(list: Scenario[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Storage blocked (private mode): scenarios stay in memory for this session.
  }
}

export default async function massingPanel(ctx: AppContext): Promise<PanelInstance> {
  const { localizer, t, store, views, layers } = ctx;
  const i18n = () => ctx.i18n();
  const volume = ensureMassingVolume(ctx);
  const zoning = layers.sceneZoning;
  if (zoning) zoning.outFields = ["*"];

  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.massing"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  // ---- Sketch (footprint and custom plot) -----------------------------------------------------
  const sketchLayer = new GraphicsLayer({ id: "massing-sketch", listMode: "hide", elevationInfo: { mode: "on-the-ground" } });
  views.sceneElement.map?.add(sketchLayer);
  let drawing: "footprint" | "plot" | null = null;
  const sketch = h("arcgis-sketch", {
    referenceElement: views.sceneElement,
    layer: sketchLayer,
    creationMode: "update",
    hideCreateToolsPoint: true,
    hideCreateToolsPolyline: true,
    hideCreateToolsMultipoint: true,
    hideCreateToolsCircle: true,
    hideSelectionToolsLassoSelection: true,
    hideSelectionToolsRectangleSelection: true,
    hideSettingsMenu: true,
    hideDeleteButton: true,
    hideDuplicateButton: true,
    toolbarKind: "docked",
    layout: "horizontal",
  });

  let plot: Plot | null = null;
  const plotSymbol = new SimpleFillSymbol({ color: [11, 85, 99, 0.12], outline: { color: [11, 85, 99, 1], width: 2, style: "dash" } });
  const footprintSymbol = new SimpleFillSymbol({ color: [0, 0, 0, 0], outline: { color: [20, 20, 20, 1], width: 1.5 } });

  const massing = (): MassingUrlState => store.get().massing ?? DEFAULT_MASSING;
  const setMassing = (patch: Partial<MassingUrlState>) => store.set({ massing: { ...massing(), ...patch } });

  const findRule = async (ring: LngLat[]): Promise<{ rule: ZoningRule | null; parcelId: string | null }> => {
    if (!zoning) return { rule: null, parcelId: null };
    const origin = ring[0]!;
    const c = fromLocal(centroid(ring.map((p) => toLocal(p, origin))), origin);
    const result = await zoning.queryFeatures({
      geometry: new Point({ longitude: c[0], latitude: c[1] }),
      spatialRelationship: "intersects",
      outFields: ["*"],
      returnGeometry: false,
    });
    const attrs = result.features[0]?.attributes as Record<string, unknown> | undefined;
    const rule = attrs ? parseZoningAttributes(attrs) : null;
    return { rule, parcelId: rule?.parcelId ?? null };
  };

  const setPlot = (next: Plot | null) => {
    plot = next;
    for (const g of sketchLayer.graphics.filter((g) => g.attributes?.role === "plot").toArray()) sketchLayer.remove(g);
    if (next) sketchLayer.add(new Graphic({ geometry: toPolygon(next.ring), symbol: plotSymbol, attributes: { role: "plot" } }));
    render();
  };

  const loadParcel = async (parcelId: string) => {
    if (!zoning) return;
    const result = await zoning.queryFeatures({
      where: `parcel_id = '${parcelId.replace(/'/g, "''")}'`,
      outFields: ["*"],
      returnGeometry: true,
      outSpatialReference: { wkid: 4326 },
    });
    const feature = result.features[0];
    if (!feature?.geometry) return;
    const rule = parseZoningAttributes(feature.attributes as Record<string, unknown>);
    setPlot({ ring: polygonToRing(feature.geometry as Polygon), parcelId: rule?.parcelId ?? parcelId, rule });
    if (massing().plotId !== parcelId) setMassing({ plotId: parcelId });
  };

  sketch.addEventListener("arcgisCreate", async (event) => {
    const { state, graphic } = event.detail;
    if (state !== "complete" || !graphic?.geometry) return;
    const ring = polygonToRing(graphic.geometry as Polygon);
    if (drawing === "plot") {
      sketchLayer.remove(graphic);
      const { rule, parcelId } = await findRule(ring);
      setPlot({ ring, parcelId, rule });
      setMassing({ plotId: null });
    } else {
      graphic.attributes = { role: "footprint" };
      graphic.symbol = footprintSymbol;
      for (const g of sketchLayer.graphics.filter((g) => g.attributes?.role === "footprint" && g !== graphic).toArray()) sketchLayer.remove(g);
      setMassing({ footprint: ring });
      if (!plot) {
        const { rule, parcelId } = await findRule(ring);
        if (parcelId) await loadParcel(parcelId);
        else if (rule) setPlot({ ring, parcelId, rule });
      }
    }
    drawing = null;
  });

  sketch.addEventListener("arcgisUpdate", (event) => {
    const graphic = event.detail.graphics[0];
    if (!graphic?.geometry || graphic.attributes?.role !== "footprint") return;
    setMassing({ footprint: polygonToRing(graphic.geometry as Polygon) });
  });

  // ---- Inputs ------------------------------------------------------------------------------
  const floorsInput = h("calcite-input-number", {
    min: FLOOR_LIMITS.min,
    max: FLOOR_LIMITS.max,
    step: 1,
    integer: true,
    value: String(massing().floors),
    numberButtonType: "horizontal",
  });
  const f2fInput = h("calcite-input-number", {
    min: FLOOR_TO_FLOOR_LIMITS.min,
    max: FLOOR_TO_FLOOR_LIMITS.max,
    step: 0.1,
    value: String(massing().floorToFloor),
  });
  localizer.prop(f2fInput, "suffixText", () => t("unit.m"));
  floorsInput.addEventListener("calciteInputNumberInput", () => {
    const v = Number(floorsInput.value);
    if (Number.isFinite(v) && v >= FLOOR_LIMITS.min) setMassing({ floors: normaliseFloors(v) });
  });
  f2fInput.addEventListener("calciteInputNumberInput", () => {
    const v = Number(f2fInput.value);
    if (Number.isFinite(v) && v >= FLOOR_TO_FLOOR_LIMITS.min) setMassing({ floorToFloor: normaliseFloorToFloor(v) });
  });
  const floorsLabel = h("calcite-label", {}, h("span"), floorsInput);
  const f2fLabel = h("calcite-label", {}, h("span"), f2fInput);
  localizer.text(floorsLabel.firstElementChild!, () => t("massing.floors"));
  localizer.text(f2fLabel.firstElementChild!, () => t("massing.floorToFloor"));
  localizer.bind(() => {
    floorsInput.label = t("massing.floors");
    f2fInput.label = t("massing.floorToFloor");
  });

  // ---- Plot + footprint actions ------------------------------------------------------------
  let picking = false;
  const pickButton = h("calcite-button", { iconStart: "cursor-click", kind: "neutral", width: "full", disabled: !zoning });
  const drawPlotButton = h("calcite-button", { iconStart: "polygon", appearance: "outline", width: "full" });
  const drawFootprintButton = h("calcite-button", { iconStart: "urban-model", width: "full" });
  const fillButton = h("calcite-button", { iconStart: "zoom-in-fixed", appearance: "outline", width: "full" });
  const clearButton = h("calcite-button", { iconStart: "trash", appearance: "transparent", kind: "danger", width: "full" });
  localizer.text(pickButton, () => (picking ? t("massing.pickingParcel") : t("massing.pickParcel")));
  localizer.text(drawPlotButton, () => t("massing.drawPlot"));
  localizer.text(drawFootprintButton, () => t("massing.drawFootprint"));
  localizer.text(fillButton, () => t("massing.fillPlot"));
  localizer.text(clearButton, () => t("massing.clear"));

  pickButton.addEventListener("click", () => {
    picking = !picking;
    pickButton.textContent = picking ? t("massing.pickingParcel") : t("massing.pickParcel");
    views.sceneElement.style.cursor = picking ? "crosshair" : "";
  });
  views.sceneElement.addEventListener("arcgisViewClick", async (event) => {
    if (!picking || !zoning) return;
    // A pick click selects a parcel; it must not also open a popup.
    event.detail.stopPropagation();
    picking = false;
    pickButton.textContent = t("massing.pickParcel");
    views.sceneElement.style.cursor = "";
    const hit = await views.scene.hitTest(event.detail, { include: [zoning] });
    const graphic = hit.results.find((r) => r.type === "graphic")?.graphic;
    const parcelId = graphic?.attributes?.["parcel_id"];
    if (typeof parcelId === "string") await loadParcel(parcelId);
    else ctx.notify("warning", t("massing.noParcel"));
  });
  drawPlotButton.addEventListener("click", () => {
    drawing = "plot";
    void sketch.create("polygon");
  });
  drawFootprintButton.addEventListener("click", () => {
    drawing = "footprint";
    void sketch.create("polygon");
  });
  fillButton.addEventListener("click", () => {
    if (!plot) {
      ctx.notify("info", t("massing.needPlot"));
      return;
    }
    const origin = plot.ring[0]!;
    const local = plot.ring.map((p) => toLocal(p, origin));
    const inset = insetConvexPolygon(local, (plot.rule?.minSetbackM ?? 0) + 0.01);
    if (!inset) {
      ctx.notify("warning", t("massing.fillFailed"));
      return;
    }
    const ring = inset.map((p) => fromLocal(p, origin));
    for (const g of sketchLayer.graphics.filter((g) => g.attributes?.role === "footprint").toArray()) sketchLayer.remove(g);
    sketchLayer.add(new Graphic({ geometry: toPolygon(ring), symbol: footprintSymbol, attributes: { role: "footprint" } }));
    setMassing({ footprint: ring });
  });
  clearButton.addEventListener("click", () => {
    void sketch.cancel();
    sketchLayer.removeAll();
    plot = null;
    store.set({ massing: null });
    render();
  });

  // ---- Outputs -----------------------------------------------------------------------------
  const plotInfo = h("div", { class: "muted", "attr:aria-live": "polite" });
  const metricsList = h("dl", { class: "metrics" });
  const statusNotice = h("calcite-notice", { open: true, kind: "brand", icon: "information", width: "full" });
  const statusTitle = h("div", { slot: "title", class: "status-banner" });
  const statusMessage = h("div", { slot: "message" });
  statusNotice.append(statusTitle, statusMessage);
  const checksList = h("ul", { class: "check-list", "attr:aria-live": "polite" });

  const m2 = (v: number | null) => (v === null ? "–" : `${i18n().number(v, 0)} ${t("unit.m2")}`);

  function render() {
    const m = massing();
    const metrics = computeMassing({ footprint: m.footprint ?? [], floors: m.floors, floorToFloor: m.floorToFloor, plot: plot?.ring ?? null });
    const compliance = checkCompliance(metrics, plot?.rule ?? null);
    volume.setStatus(compliance.status);

    plotInfo.textContent = plot
      ? plot.rule
        ? t("massing.plotInfo", {
            parcel: plot.parcelId ?? t("massing.customPlot"),
            zone: plot.rule.zoneName,
            far: plot.rule.maxFar,
            height: plot.rule.maxHeightM,
            setback: plot.rule.minSetbackM,
          })
        : t("massing.plotNoRule")
      : t("massing.noPlot");

    clear(metricsList);
    const n = i18n();
    const rows: [string, string][] = [
      [t("massing.footprintArea"), m2(metrics.footprintAreaM2 || null)],
      [t("massing.plotArea"), m2(metrics.plotAreaM2)],
      [t("massing.gfa"), m2(metrics.gfaM2 || null)],
      [t("massing.far"), metrics.far === null ? "–" : n.number(metrics.far, 2)],
      [t("massing.height"), `${n.number(metrics.heightM, 1)} ${t("unit.m")}`],
      [t("massing.setback"), metrics.setbackM === null ? "–" : `${n.number(metrics.setbackM, 1)} ${t("unit.m")}`],
    ];
    for (const [k, v] of rows) metricsList.append(h("dt", {}, k), h("dd", {}, v));

    const kind = compliance.status === "pass" ? "success" : compliance.status === "fail" ? "danger" : "brand";
    statusNotice.kind = kind;
    statusNotice.icon = compliance.status === "pass" ? "check-circle" : compliance.status === "fail" ? "x-circle" : "information";
    statusTitle.textContent = t(`massing.status.${compliance.status}`);
    if (compliance.status === "incomplete") {
      statusMessage.textContent = !m.footprint ? t("massing.hintFootprint") : t("massing.hintPlot");
    } else if (plot?.rule && metrics.plotAreaM2) {
      const best = maxCompliantFloors(metrics.footprintAreaM2, metrics.plotAreaM2, m.floorToFloor, plot.rule);
      statusMessage.textContent = t("massing.maxFloors", { floors: best });
    } else statusMessage.textContent = "";

    clear(checksList);
    for (const check of compliance.checks) {
      checksList.append(
        h(
          "li",
          {},
          h("calcite-icon", { icon: check.pass ? "check-circle-f" : "x-circle-f", class: check.pass ? "pass" : "fail", scale: "s", textLabel: check.pass ? t("compliance.passLabel") : t("compliance.failLabel") }),
          h("span", {}, i18n().tk(check.reasonKey, check.params)),
        ),
      );
    }
    if (String(floorsInput.value) !== String(m.floors)) floorsInput.value = String(m.floors);
    if (Number(f2fInput.value) !== m.floorToFloor) f2fInput.value = String(m.floorToFloor);
    renderScenarios();
  }

  // ---- Scenarios ---------------------------------------------------------------------------
  let scenarios = loadScenarios();
  const scenarioTable = h("div", { class: "compare-table" });
  const saveButton = h("calcite-button", { iconStart: "save", width: "full" });
  const exportButton = h("calcite-button", { iconStart: "download", appearance: "outline", width: "full" });
  localizer.text(saveButton, () => t("scenario.save"));
  localizer.text(exportButton, () => t("scenario.export"));

  const persist = (next: Scenario[]) => {
    scenarios = next;
    saveScenarios(next);
    renderScenarios();
  };

  saveButton.addEventListener("click", () => {
    const m = massing();
    if (!m.footprint) {
      ctx.notify("info", t("massing.hintFootprint"));
      return;
    }
    persist([
      ...scenarios,
      {
        id: crypto.randomUUID(),
        name: nextScenarioName(scenarios, t("scenario.defaultName")),
        footprint: m.footprint,
        floors: m.floors,
        floorToFloor: m.floorToFloor,
        plotId: plot?.parcelId ?? null,
        plot: plot?.ring ?? null,
        rule: plot?.rule ?? null,
        createdAt: new Date().toISOString(),
      },
    ]);
    ctx.notify("success", t("scenario.saved"));
  });

  exportButton.addEventListener("click", () => {
    if (!scenarios.length) {
      ctx.notify("info", t("scenario.none"));
      return;
    }
    downloadText("massing-scenarios.geojson", JSON.stringify(scenariosToGeoJSON(scenarios), null, 2), "application/geo+json");
  });

  function renderScenarios() {
    clear(scenarioTable);
    if (!scenarios.length) {
      scenarioTable.append(h("p", { class: "muted" }, t("scenario.none")));
      return;
    }
    const n = i18n();
    const table = h("calcite-table", { caption: t("scenario.compare"), scale: "s", striped: true, bordered: true });
    const head = h("calcite-table-row", { slot: "table-header" });
    for (const key of ["scenario.name", "massing.floors", "massing.height", "massing.gfa", "massing.far", "scenario.status", "scenario.actions"] as const) {
      head.append(h("calcite-table-header", { heading: t(key) }));
    }
    table.append(head);
    for (const s of scenarios) {
      const e = evaluateScenario(s);
      const nameInput = h("calcite-input-text", { value: s.name, scale: "s", maxLength: 60, label: t("scenario.rename") });
      nameInput.addEventListener("calciteInputTextChange", () => persist(renameScenario(scenarios, s.id, nameInput.value)));
      const load = h("calcite-button", { iconStart: "reset", appearance: "transparent", scale: "s", label: t("scenario.load"), title: t("scenario.load") });
      load.addEventListener("click", async () => {
        if (s.plotId) await loadParcel(s.plotId);
        else setPlot(s.plot ? { ring: s.plot, parcelId: null, rule: s.rule } : null);
        for (const g of sketchLayer.graphics.filter((g) => g.attributes?.role === "footprint").toArray()) sketchLayer.remove(g);
        sketchLayer.add(new Graphic({ geometry: toPolygon(s.footprint), symbol: footprintSymbol, attributes: { role: "footprint" } }));
        store.set({ massing: { floors: s.floors, floorToFloor: s.floorToFloor, footprint: s.footprint, plotId: s.plotId } });
      });
      const del = h("calcite-button", { iconStart: "trash", appearance: "transparent", kind: "danger", scale: "s", label: t("scenario.delete"), title: t("scenario.delete") });
      del.addEventListener("click", () => persist(deleteScenario(scenarios, s.id)));
      const status = h("calcite-chip", {
        scale: "s",
        kind: e.compliance.status === "pass" ? "brand" : e.compliance.status === "fail" ? "inverse" : "neutral",
        icon: e.compliance.status === "pass" ? "check" : e.compliance.status === "fail" ? "x" : "minus",
        label: t(`massing.status.${e.compliance.status}`),
        value: e.compliance.status,
      });
      status.textContent = t(`massing.status.${e.compliance.status}`);
      table.append(
        h(
          "calcite-table-row",
          {},
          h("calcite-table-cell", {}, nameInput),
          h("calcite-table-cell", { alignment: "end" }, n.number(s.floors, 0)),
          h("calcite-table-cell", { alignment: "end" }, n.number(e.metrics.heightM, 1)),
          h("calcite-table-cell", { alignment: "end" }, n.number(e.metrics.gfaM2, 0)),
          h("calcite-table-cell", { alignment: "end" }, e.metrics.far === null ? "–" : n.number(e.metrics.far, 2)),
          h("calcite-table-cell", {}, status),
          h("calcite-table-cell", {}, h("div", { class: "actions-row" }, load, del)),
        ),
      );
    }
    scenarioTable.append(table);
  }

  // ---- Layout ------------------------------------------------------------------------------
  const notice = h(
    "calcite-notice",
    { open: true, kind: "warning", icon: "exclamation-mark-triangle", scale: "s", width: "full" },
    localizer.text(h("div", { slot: "message" }), () => t("notice.illustrativeZoning")),
  );
  const plotBlock = h("calcite-block", { expanded: true, collapsible: true }, h("div", { class: "panel-pad" }, plotInfo, pickButton, drawPlotButton));
  const buildBlock = h(
    "calcite-block",
    { expanded: true, collapsible: true },
    h("div", { class: "panel-pad" }, drawFootprintButton, fillButton, sketch, h("div", { class: "field-row" }, floorsLabel, f2fLabel), clearButton),
  );
  const resultBlock = h("calcite-block", { expanded: true, collapsible: true }, h("div", { class: "panel-pad" }, statusNotice, metricsList, checksList));
  const scenarioBlock = h("calcite-block", { expanded: false, collapsible: true }, h("div", { class: "panel-pad" }, saveButton, scenarioTable, exportButton));
  localizer.prop(plotBlock, "heading", () => t("massing.plotBlock"));
  localizer.prop(buildBlock, "heading", () => t("massing.buildBlock"));
  localizer.prop(resultBlock, "heading", () => t("massing.resultBlock"));
  localizer.prop(scenarioBlock, "heading", () => t("scenario.block"));
  panel.append(h("div", { class: "panel-pad" }, notice), plotBlock, buildBlock, resultBlock, scenarioBlock);

  // ---- Restore from URL --------------------------------------------------------------------
  const restored = store.get().massing;
  if (restored?.footprint) {
    sketchLayer.add(new Graphic({ geometry: toPolygon(restored.footprint), symbol: footprintSymbol, attributes: { role: "footprint" } }));
  }
  if (restored?.plotId) await loadParcel(restored.plotId);
  else if (restored?.footprint) {
    const { parcelId } = await findRule(restored.footprint);
    if (parcelId) await loadParcel(parcelId);
  }
  render();

  store.subscribe((state, prev) => {
    if (state.massing !== prev.massing) render();
  });

  return {
    element: panel,
    onClose: () => {
      picking = false;
      views.sceneElement.style.cursor = "";
      void sketch.cancel();
    },
    onLocaleChange: render,
  };
}
