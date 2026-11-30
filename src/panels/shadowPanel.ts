import "@arcgis/map-components/components/arcgis-daylight";
import "@arcgis/map-components/components/arcgis-shadow-cast";
import "@esri/calcite-components/components/calcite-block";
import "@esri/calcite-components/components/calcite-input-date-picker";
import "@esri/calcite-components/components/calcite-input-number";
import "@esri/calcite-components/components/calcite-label";
import "@esri/calcite-components/components/calcite-select";
import "@esri/calcite-components/components/calcite-option";
import "@esri/calcite-components/components/calcite-slider";
import "@esri/calcite-components/components/calcite-switch";

import Graphic from "@arcgis/core/Graphic.js";
import type Polygon from "@arcgis/core/geometry/Polygon.js";
import type Point from "@arcgis/core/geometry/Point.js";
import { webMercatorToGeographic } from "@arcgis/core/geometry/support/webMercatorUtils.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import ShadowCastAnalysis from "@arcgis/core/analysis/ShadowCastAnalysis.js";
import SimpleFillSymbol from "@arcgis/core/symbols/SimpleFillSymbol.js";
import SimpleMarkerSymbol from "@arcgis/core/symbols/SimpleMarkerSymbol.js";

import type { AppContext, PanelInstance } from "../app/context.ts";
import { polygonToRing } from "../app/geometryUtils.ts";
import { ensureMassingVolume, toPolygon } from "../app/massingVolume.ts";
import { samplePolygon, toLocal, type LngLat, type XY } from "../lib/geometry.ts";
import { evaluateShadow, hourlyStrip, shadowStudy } from "../lib/shadow.ts";
import { RIYADH } from "../lib/site.ts";
import { localTimeToDate } from "../lib/sun.ts";
import { clear, h } from "../ui/dom.ts";

type Target = { kind: "area"; ring: LngLat[]; label: string } | { kind: "point"; point: LngLat; label: string };

const SAMPLE_SPACING_M = 2;

export default function shadowPanel(ctx: AppContext): PanelInstance {
  const { localizer, t, store, views, layers } = ctx;
  const i18n = () => ctx.i18n();
  const volume = ensureMassingVolume(ctx);
  const zoning = layers.sceneZoning;

  const panel = h("calcite-panel", { closable: true });
  localizer.prop(panel, "heading", () => t("panel.shadow"));
  panel.addEventListener("calcitePanelClose", () => ctx.openPanel(null));

  const targetLayer = new GraphicsLayer({ id: "shadow-target", listMode: "hide", elevationInfo: { mode: "on-the-ground" } });
  views.sceneElement.map?.add(targetLayer);
  let target: Target | null = null;

  // ---- Inputs ------------------------------------------------------------------------------
  const today = new Date();
  const dateInput = h("calcite-input-date-picker", { value: `${today.getFullYear()}-12-21`, overlayPositioning: "fixed" });
  const timeSlider = h("calcite-slider", {
    min: 5,
    max: 19,
    minValue: 8,
    maxValue: 16,
    step: 0.5,
    ticks: 1,
    labelHandles: true,
    labelTicks: false,
  });
  const stepSelect = h("calcite-select", { scale: "s" });
  for (const m of [10, 15, 30, 60]) stepSelect.append(h("calcite-option", { value: String(m), selected: m === 15 }, String(m)));
  const maxInput = h("calcite-input-number", { min: 0, max: 14, step: 0.25, value: "2" });
  localizer.prop(maxInput, "suffixText", () => t("unit.h"));

  const labelled = (key: Parameters<typeof t>[0], control: HTMLElement & { label?: string }) => {
    const label = h("calcite-label", {}, h("span"), control);
    localizer.text(label.firstElementChild!, () => t(key));
    localizer.prop(control, "label", () => t(key));
    return label;
  };

  // ---- Target picking ----------------------------------------------------------------------
  let picking: "parcel" | "point" | null = null;
  const pickParcel = h("calcite-button", { iconStart: "cursor-click", appearance: "outline", width: "full", disabled: !zoning });
  const pickPoint = h("calcite-button", { iconStart: "pin-plus", appearance: "outline", width: "full" });
  localizer.text(pickParcel, () => t("shadow.pickParcel"));
  localizer.text(pickPoint, () => t("shadow.pickPoint"));
  const targetInfo = h("div", { class: "muted", "attr:aria-live": "polite" });

  const setPicking = (mode: typeof picking) => {
    picking = mode;
    views.sceneElement.style.cursor = mode ? "crosshair" : "";
  };
  pickParcel.addEventListener("click", () => setPicking(picking === "parcel" ? null : "parcel"));
  pickPoint.addEventListener("click", () => setPicking(picking === "point" ? null : "point"));

  const drawTarget = () => {
    targetLayer.removeAll();
    if (!target) return;
    if (target.kind === "area") {
      targetLayer.add(
        new Graphic({
          geometry: toPolygon(target.ring),
          symbol: new SimpleFillSymbol({ color: [255, 200, 0, 0.25], outline: { color: [200, 140, 0, 1], width: 2 } }),
        }),
      );
    } else {
      targetLayer.add(
        new Graphic({
          geometry: { type: "point", longitude: target.point[0], latitude: target.point[1] },
          symbol: new SimpleMarkerSymbol({ color: [255, 200, 0, 1], size: 12, outline: { color: [120, 80, 0, 1], width: 1.5 } }),
        }),
      );
    }
  };

  views.sceneElement.addEventListener("arcgisViewClick", async (event) => {
    if (!picking) return;
    // A pick click selects a target; it must not also open a popup.
    event.detail.stopPropagation();
    const mode = picking;
    setPicking(null);
    if (mode === "point") {
      const mp = event.detail.mapPoint as Point | null;
      if (!mp) return;
      const geo = (mp.spatialReference?.isWebMercator ? webMercatorToGeographic(mp) : mp) as Point;
      target = { kind: "point", point: [geo.x, geo.y], label: t("shadow.pointTarget") };
    } else if (zoning) {
      const hit = await views.scene.hitTest(event.detail, { include: [zoning] });
      const graphic = hit.results.find((r) => r.type === "graphic")?.graphic;
      const parcelId = graphic?.attributes?.["parcel_id"];
      if (typeof parcelId !== "string") {
        ctx.notify("warning", t("massing.noParcel"));
        return;
      }
      const result = await zoning.queryFeatures({
        where: `parcel_id = '${parcelId.replace(/'/g, "''")}'`,
        returnGeometry: true,
        outFields: ["parcel_id", "zone_name"],
        outSpatialReference: { wkid: 4326 },
      });
      const f = result.features[0];
      if (!f?.geometry) return;
      target = { kind: "area", ring: polygonToRing(f.geometry as Polygon), label: `${parcelId} (${String(f.attributes["zone_name"])})` };
    }
    drawTarget();
    renderTarget();
    void run();
  });

  // ---- Results -----------------------------------------------------------------------------
  const resultNotice = h("calcite-notice", { open: true, kind: "brand", icon: "information", width: "full" });
  const resultTitle = h("div", { slot: "title", class: "status-banner" });
  const resultMessage = h("div", { slot: "message" });
  resultNotice.append(resultTitle, resultMessage);
  const strip = h("div", { class: "hour-strip", role: "img" });
  const stripLabels = h("div", { class: "hour-strip-labels", "attr:aria-hidden": "true" });
  const legend = localizer.text(h("p", { class: "muted" }), () => t("shadow.stripLegend"));
  const scope = localizer.text(h("p", { class: "muted" }), () => t("shadow.scope"));

  const hoursText = (hours: number) => {
    const total = Math.round(hours * 60);
    return t("shadow.duration", { h: Math.floor(total / 60), m: total % 60 });
  };

  const renderTarget = () => {
    targetInfo.textContent = target ? t("shadow.target", { name: target.label }) : t("shadow.noTarget");
  };

  function run() {
    const footprint = volume.footprint();
    clear(strip);
    clear(stripLabels);
    if (!footprint) {
      resultNotice.kind = "brand";
      resultTitle.textContent = t("shadow.needMassing");
      resultMessage.textContent = t("massing.hintFootprint");
      return;
    }
    if (!target) {
      resultNotice.kind = "brand";
      resultTitle.textContent = t("shadow.needTarget");
      resultMessage.textContent = "";
      return;
    }
    const origin = footprint[0]!;
    const prism = { footprint: footprint.map((p) => toLocal(p, origin)), baseZ: 0, topZ: volume.heightM() };
    const targetPoints: XY[] =
      target.kind === "area" ? samplePolygon(target.ring.map((p) => toLocal(p, origin)), SAMPLE_SPACING_M) : [toLocal(target.point, origin)];
    const [start, end] = [Number(timeSlider.minValue), Number(timeSlider.maxValue)];
    const date = String(dateInput.value || `${today.getFullYear()}-12-21`);
    const result = shadowStudy({
      date,
      startHour: start,
      endHour: end,
      stepMinutes: Number(stepSelect.value) || 15,
      utcOffsetHours: RIYADH.utcOffsetHours,
      lat: origin[1],
      lon: origin[0],
      targetPoints,
      targetZ: 0,
      prisms: [prism],
    });
    const maxHours = Math.max(0, Number(maxInput.value) || 0);
    const verdict = evaluateShadow(result, maxHours);
    resultNotice.kind = verdict.pass ? "success" : "danger";
    resultNotice.icon = verdict.pass ? "check-circle" : "x-circle";
    resultTitle.textContent = verdict.pass ? t("shadow.pass") : t("shadow.fail");
    resultMessage.textContent = t("shadow.summary", {
      shadow: hoursText(verdict.shadowHours),
      limit: hoursText(maxHours),
      daylight: hoursText(result.daylightHours),
    });

    const n = i18n();
    const buckets = hourlyStrip(result);
    strip.setAttribute(
      "aria-label",
      buckets.map((b) => `${n.number(b.hour, 0)}:00 ${b.shadedFraction === null ? t("shadow.dark") : n.percent(b.shadedFraction * 100, 0)}`).join(", "),
    );
    for (const b of buckets) {
      const cell = h("div", { class: `cell${b.shadedFraction === null ? " dark" : ""}`, title: `${b.hour}:00` });
      if (b.shadedFraction !== null) cell.style.setProperty("--f", b.shadedFraction.toFixed(3));
      strip.append(cell);
      stripLabels.append(h("span", {}, n.number(b.hour, 0)));
    }

    // Put the sun where the study starts so the live 3D shadow matches the strip's first hour.
    views.scene.environment.lighting = { type: "sun", date: localTimeToDate(date, start, RIYADH.utcOffsetHours), directShadowsEnabled: true };
    updateShadowCast(date, start, end);
  }

  // ---- 3D visualisation (official components) ---------------------------------------------
  const daylight = h("arcgis-daylight", { referenceElement: views.sceneElement, hideTimezone: false, timeZoneMode: "offset", utcOffset: RIYADH.utcOffsetHours });
  const castSwitch = h("calcite-switch", {});
  const castLabel = h("calcite-label", { layout: "inline-space-between" }, h("span"), castSwitch);
  localizer.text(castLabel.firstElementChild!, () => t("shadow.showCast"));
  let castElement: HTMLArcgisShadowCastElement | null = null;
  let castAnalysis: ShadowCastAnalysis | null = null;
  const castHost = h("div");

  function updateShadowCast(date: string, start: number, end: number) {
    if (!castSwitch.checked) return;
    if (!castAnalysis) {
      castAnalysis = new ShadowCastAnalysis({ mode: "total-duration" });
      castElement = h("arcgis-shadow-cast", { referenceElement: views.sceneElement, analysis: castAnalysis, hideDatePicker: true, hideTimeRangeSlider: true });
      castHost.append(castElement);
    }
    castAnalysis.date = localTimeToDate(date, 12, RIYADH.utcOffsetHours);
    castAnalysis.utcOffset = RIYADH.utcOffsetHours;
    castAnalysis.startTimeOfDay = start * 3_600_000;
    castAnalysis.endTimeOfDay = end * 3_600_000;
    castAnalysis.geometry = target?.kind === "area" ? toPolygon(target.ring) : null;
  }
  castSwitch.addEventListener("calciteSwitchChange", () => {
    if (castSwitch.checked) void run();
    else {
      castElement?.remove();
      castElement = null;
      castAnalysis = null;
    }
  });

  for (const control of [dateInput, timeSlider, stepSelect, maxInput]) {
    for (const evt of ["calciteInputDatePickerChange", "calciteSliderChange", "calciteSelectChange", "calciteInputNumberChange"]) {
      control.addEventListener(evt, () => void run());
    }
  }

  // ---- Layout ------------------------------------------------------------------------------
  const openMassing = h("calcite-button", { iconStart: "urban-model", appearance: "transparent", width: "full" });
  localizer.text(openMassing, () => t("shadow.openMassing"));
  openMassing.addEventListener("click", () => ctx.openPanel("massing"));

  const setupBlock = h(
    "calcite-block",
    { expanded: true, collapsible: true },
    h(
      "div",
      { class: "panel-pad" },
      labelled("shadow.date", dateInput),
      labelled("shadow.timeRange", timeSlider),
      h("div", { class: "field-row" }, labelled("shadow.step", stepSelect), labelled("shadow.maxHours", maxInput)),
      targetInfo,
      pickParcel,
      pickPoint,
      openMassing,
    ),
  );
  const resultBlock = h("calcite-block", { expanded: true, collapsible: true }, h("div", { class: "panel-pad" }, resultNotice, strip, stripLabels, legend, scope));
  const visualBlock = h("calcite-block", { expanded: false, collapsible: true }, h("div", { class: "panel-pad" }, daylight, castLabel, castHost));
  localizer.prop(setupBlock, "heading", () => t("shadow.setup"));
  localizer.prop(resultBlock, "heading", () => t("shadow.result"));
  localizer.prop(visualBlock, "heading", () => t("shadow.visual"));
  panel.append(setupBlock, resultBlock, visualBlock);

  renderTarget();
  run();
  store.subscribe((state, prev) => {
    if (state.massing !== prev.massing) run();
  });

  return {
    element: panel,
    onOpen: () => run(),
    onClose: () => setPicking(null),
    onLocaleChange: () => {
      renderTarget();
      run();
    },
  };
}
