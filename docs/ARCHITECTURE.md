# Architecture

## Stack

| Layer | Choice | Version (verified on npm, November 2026) |
| --- | --- | --- |
| Build | Vite (Rolldown) | 8.4.0 |
| Language | TypeScript, strict, `noUncheckedIndexedAccess` | 6.0.3 (typescript-eslint supports < 6.1) |
| Maps | `@arcgis/core`, `@arcgis/map-components` | 5.2.9 |
| Charts | `@arcgis/charts-components` | 5.2.9 |
| UI | `@esri/calcite-components` | 5.2.1 |
| Tests | Vitest (node environment, no browser) | 5.1.2 |
| Lint | ESLint flat config + typescript-eslint strict + Prettier | 10.16 / 8.74 / 3.10 |

No UI framework: Calcite web components plus a 60-line DOM helper (`src/ui/dom.ts`).

## Source layout

```
src/
  main.ts              boot: validate config -> error screen, or lazy-load the app
  config/              typed env parsing and validation (the only place env is read)
  app/
    startApp.ts        Calcite shell, panel manager, notices, live language switching
    views.ts           arcgis-scene + arcgis-map, two-way viewpoint sync
    layers.ts          resolve layers by portal item ID (fallback: Layer.fromPortalItem)
    urlSync.ts         store -> URL (replaceState), layer visibility, viewpoint capture
    massingVolume.ts   shared extruded volume (used by massing and shadow tools)
  panels/              one lazily imported module per tool
  lib/                 pure, unit-tested logic (no SDK imports)
    geometry.ts        local metric frame, area, containment, setback distance, inset
    massing.ts         GFA, FAR, height
    zoning.ts          compliance rules and plain-language reason keys
    sun.ts             NOAA solar position, sun vector
    shadow.ts          ray vs extruded prism, shadow-hours study, hourly strip
    growth.ts          built-up series, change, ranking, summary
    scenarios.ts       scenario evaluation, rename/delete, GeoJSON export
    viewpoint.ts       2D rotation <-> 3D heading, change detection
  state/
    store.ts           tiny typed store
    urlState.ts        pure encode/decode of the shareable URL
  i18n/                en.json, ar.json, Intl formatting
scripts/               Python content pipeline and the portability guard
tests/                 Vitest unit tests
```

## Data flow

1. `main.ts` calls `loadConfig()`. Missing or invalid env vars render a plain error screen listing every problem, with no SDK loaded.
2. `startApp.ts` sets `esriConfig.portalUrl` and `apiKey`, decodes the URL into the store and renders the Calcite shell.
3. `views.ts` (a separate chunk) creates `<arcgis-scene item-id=VITE_WEBSCENE_ID>` and `<arcgis-map item-id=VITE_WEBMAP_ID>`, waits for both, restores the URL viewpoint and starts viewpoint sync.
4. `layers.ts` finds the land-cover, zoning, districts, growth-table and BIM layers in those maps by `portalItem.id`. If a container lacks one, it is loaded through the portal by item ID and added.
5. Panels load on first open. Each registers its strings with the `Localizer`, so switching language re-renders text without a reload.
6. Every state change (view mode, year, compare years, district, panel, tool, massing inputs, hidden layers, language, viewpoint) is written to the URL with `history.replaceState`.

## Viewpoint sync

Whichever view the user is interacting with drives the other:

- **3D to 2D:** `map.viewpoint = scene.viewpoint.clone()`. The SDK projects the camera to a 2D centre, scale and rotation.
- **2D to 3D:** `scene.goTo({ center, scale, heading: rotationToHeading(map.rotation), tilt: scene.camera.tilt })`, which keeps the 3D tilt so the perspective is not flattened.
- An `active` flag, set from each view's `interacting`/`animation` state, prevents feedback loops.

## Shadow engine

`lib/shadow.ts` tests, for every sample point on the target and every time step, whether the ray towards the sun (NOAA solar position) passes through the extruded massing prism. In 2D, the ray's entry and exit parameters across the footprint edges give "inside" intervals. Because the ray rises monotonically, it is blocked if it is below the roof at entry and has reached the base by exit. The result is area-weighted shadow hours, the daylight hours, and an hourly strip. Concave footprints, vertical sun, targets above ground and night steps are handled and tested.

The official `arcgis-daylight` and `arcgis-shadow-cast` components show the same situation visually. The scene's sun is set to the study start time, and shadow-cast can be limited to the target polygon.

## Code splitting

Initial download before the config check is about 6 KB. Sizes from `npm run build` (gzip):

| Chunk | Gzip | Loaded |
| --- | --- | --- |
| `index` (boot, config, error screen) | about 3 KB | always |
| `startApp` (Calcite shell) | about 176 KB | after config passes |
| `views` (SDK view engines, scene and map components) | about 650 KB | in parallel with the shell paint |
| `growthPanel` (charts and amCharts) | about 770 KB | when the growth panel opens |
| `massingPanel` / `shadowPanel` | about 54 / 35 KB | on open |
| `analysisPanel` | about 4 KB, plus each tool's component on selection | on open |
| `bimPanel` | about 17 KB | on open (only offered when BIM is configured) |

The SDK itself is further split into about 1,000 lazily fetched chunks (workers, layer types, renderers).

## Security

- `vercel.json` sets CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, a referrer policy and a permissions policy. `script-src` allows `'wasm-unsafe-eval'` (the SDK uses WebAssembly), `'unsafe-eval'` (the Charts components compile their JSON-schema validators with `new Function`; without it every chart shows "Something went wrong") and `https://js.arcgis.com` (component assets).
- URL state is parsed defensively: unknown values are dropped, IDs are pattern-checked, numbers are clamped.
- SQL `where` clauses built from data escape quotes (`districtWhere`).
- Public hosted layers are read-only (`capabilities: Query`); the smoke test enforces this.

## Testing

`npm run verify` runs lint, type-check, Vitest, the portability guard and the build. CI (GitHub Actions) runs the same on every push and pull request, plus the Python helper tests. Per the project rules, no browser, screenshot or end-to-end tooling is used. Runtime behaviour in a browser is therefore not yet verified by automated tests; see [STATUS.md](../STATUS.md).
