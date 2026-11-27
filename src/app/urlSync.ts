import * as reactiveUtils from "@arcgis/core/core/reactiveUtils.js";
import { encodeUrlState, type UrlState } from "../state/urlState.ts";
import type { AppContext } from "./context.ts";
import { currentViewpoint } from "./views.ts";

/** Mirrors app state into the address bar (replaceState, debounced) so every view is a shareable link. */
export function startUrlSync(ctx: AppContext, defaults: UrlState): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const query = encodeUrlState(ctx.store.get(), defaults);
      const url = `${location.pathname}${query ? `?${query}` : ""}${location.hash}`;
      if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(null, "", url);
    }, 250);
  };

  ctx.store.subscribe(write);

  const captureViewpoint = () => {
    const vp = currentViewpoint(ctx.views, ctx.store.get().view);
    if (vp) ctx.store.set({ viewpoint: vp });
  };
  for (const view of [ctx.views.scene, ctx.views.map]) {
    reactiveUtils.when(
      () => view.stationary,
      () => captureViewpoint(),
    );
  }

  // Layer visibility: any operational layer toggled in either view is recorded by its id.
  const syncHidden = () => {
    const hidden = new Set<string>();
    for (const map of [ctx.views.sceneElement.map, ctx.views.mapElement.map]) {
      map?.layers.forEach((layer) => {
        if (!layer.visible && layer.id) hidden.add(layer.id);
      });
    }
    const next = [...hidden].sort();
    if (next.join() !== ctx.store.get().hiddenLayers.join()) ctx.store.set({ hiddenLayers: next });
  };
  for (const map of [ctx.views.sceneElement.map, ctx.views.mapElement.map]) {
    map?.layers.forEach((layer) => reactiveUtils.watch(() => layer.visible, syncHidden));
  }

  // Restore hidden layers from the URL.
  const hidden = new Set(ctx.store.get().hiddenLayers);
  if (hidden.size) {
    for (const map of [ctx.views.sceneElement.map, ctx.views.mapElement.map]) {
      map?.layers.forEach((layer) => {
        if (hidden.has(layer.id)) layer.visible = false;
      });
    }
  }
  write();
}
