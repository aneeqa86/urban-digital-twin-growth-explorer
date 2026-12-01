# Status

Last updated: 27 November 2026.

## Done

- **Repo and tooling:** Vite 8 + TypeScript 6 (strict), ESLint, Prettier, Vitest, GitHub Actions CI (lint, type-check, tests, portability guard, build, Python tests), `vercel.json`, MIT licence. Repo: https://github.com/aneeqa86/urban-digital-twin-growth-explorer
- **Boilerplate:** copied from `D:\Boilerplates\react-boilerplate`, the only Vite web-app boilerplate (the others are Django, FastAPI, Next.js and a Python codebase). React and Tailwind were removed because the brief requires Calcite as the only UI framework. Only the Vite scaffold (`index.html`, `.gitignore`, `public/`) was kept. `D:\Boilerplates` was not modified.
- **Portability:** typed config with a startup error screen; layers resolved by portal item ID; `npm run check:portability` (also a unit test and a CI step) finds no org hostnames, item IDs, service URLs or keys in committable files.
- **Content published to `grel.maps.arcgis.com`** (folder "Urban Digital Twin", all public, feature layers read-only):

  ```
  VITE_PORTAL_URL=https://grel.maps.arcgis.com
  VITE_WEBSCENE_ID=3c11b42be1fa4782855a5b72a791009c
  VITE_WEBMAP_ID=990e566071a2452ca6653185f4399449
  VITE_ZONING_LAYER_ID=e1e531ae0f034b7f9bb8b675f2bbc278
  VITE_DISTRICTS_LAYER_ID=4fd1d191c01641d18833c046a4e5d55c
  VITE_GROWTH_TABLE_ID=dbe2c8fc21d84e599ec5a26397a59e9a
  VITE_LANDCOVER_LAYER_ID=cfcb7609de5f478eb7666240902d4d3d
  VITE_BIM_LAYER_ID=f74ff7ebebdc43a78211a82aaa0bc81f
  VITE_DEFAULT_LOCALE=en
  ```

  `smoke_test_org.py`: 36/36 checks pass (anonymous). `validate_content.py`: all pass.
- **Data:** 142 OSM districts; built-up area for 2017 to 2025 (1,278 rows); 120 illustrative zoning parcels; buildingSMART BIM sample published as a building scene layer. Credits used: storage only, under 1 MB hosted (the org had 82.6 credits at the start).
- **App features:** Calcite shell; linked 2D/3D with viewpoint sync and split/single modes; growth explorer (time bar, built-up raster function, swipe, district picker, three charts, stat cards); what-if massing with live extrusion, metrics, zoning compliance with reasons, scenarios and GeoJSON export; shadow compliance (sun position, hourly strip, daylight and shadow-cast components); seven lazy 3D analysis tools; BIM explorer; shareable URL state; English/Arabic with RTL.
- **Tests:** 76 Vitest tests (GFA/FAR, zoning, sun and shadow, URL state, config, i18n parity, growth transforms, geometry, scenarios, portability) and 19 Python tests.
- **Docs:** README (case study), ARCHITECTURE, DEPLOY, MOVE-TO-ANOTHER-ORG, BIM-PUBLISHING, I18N, DATA-SOURCES.

## Manual steps for you

1. **Create the API key** (about 5 minutes). Follow the exact click path in [docs/DEPLOY.md, step 3](docs/DEPLOY.md#3-create-the-api-key): referrers are your Vercel domain and `http://localhost:5173`, and the only privilege is Location services > Basemaps. It was not scripted: arcgis 2.4 only creates legacy-style keys (retired by Esri), and the Vercel domain does not exist yet. The app also works without a key, because all its content is public.
2. **Create and deploy the Vercel project** with the settings in [docs/DEPLOY.md](docs/DEPLOY.md). Paste the env block above plus `VITE_ARCGIS_API_KEY`, for Production and Preview.
3. **Get the Arabic strings reviewed** by a native speaker (`src/i18n/ar.json`; terminology table in [docs/I18N.md](docs/I18N.md)).
4. **Look at the app in a browser once** (`npm run dev`, then http://localhost:5173). Per the project rules, nothing here was run in a browser (see "Not verified" below).
5. **Media for the README:** done. Web-sized screenshots, the hero image and a 720p tour video are in `docs/media` and shown in the README Media section.

## Decisions I made

- **Districts = OSM admin level 10 (neighbourhoods)**, not level 9 (sub-municipalities). Five central level-9 relations have unclosed boundaries in OSM, and I would not invent the missing edges.
- **Built-up statistics computed locally** in UTM 38N at 10 m, not in ArcGIS Online, so no raster-analytics credits were used. They are published as a hosted table.
- **`arcgis-time-bar` instead of `arcgis-time-slider`**, because the time slider is deprecated in 5.2.
- **Viewshed uses `ViewshedAnalysis`** because 5.x has no viewshed component. Everything else uses components.
- **TypeScript 6.0.3, not 7.0**, because typescript-eslint 8.74 supports TypeScript below 6.1.
- **npm scripts call `node node_modules/...` directly**, because npm's Windows `.cmd` shims break on the `&` in the folder name.
- **Zoning grid placement:** north Riyadh, over an existing neighbourhood. The parcels and rules are illustrative and labelled so everywhere.
- **Shadow test scope:** only the proposed massing counts as an obstacle. Existing OSM buildings are shown but not counted, and the UI says so.
- **Scenarios persist in `localStorage`** (per viewer); the active inputs are in the URL.
- **Public layers forced read-only:** GeoJSON/CSV publishing enables editing by default, so `publish_content.py` sets `capabilities: Query` before sharing, and the smoke test checks it.
- **BIM packaging runs in a child process:** `CreateBuildingSceneLayerPackage` crashed standalone arcpy (`InitDatetime`) on Pro 3.6.2 three times, then succeeded as a child process. The manual Pro fallback is documented.

## Browser QA (30 November 2026)

The deployed site was opened in headless Chromium against the live content. Fixed on `main`:

- **Charts:** all three growth charts showed "Something went wrong" because the CSP blocked `eval`, which the Charts components use for their schema validators. `script-src` now allows `'unsafe-eval'`. The year axis no longer reads "2,020", the value axis is titled km², and the bar charts drop their duplicate axis titles, rank by value and label every district. An app style (`.chart { display: block }`) had overridden the component's flex layout, so every chart drew at about 150px whatever its height.
- **3D-only and 2D-only links never finished loading:** the hidden view had `display: none` before it was ready, and a zero-size view never becomes ready. It now stays laid out (invisible) until both views are ready.
- **3D styling:** the web scene stores 2D `esriSFS` fill symbols, which scenes reject. Districts fell back to an opaque default fill and zoning parcels did not draw in 3D, so they could not be picked. The app now gives the scene layers 3D copies of the web map renderers, and `scene_json.py` writes `PolygonSymbol3D` for future publishing.
- **Swipe:** the before/after year layers were added above every layer, hiding districts and zoning while the swipe was on. They now sit directly above the land cover.
- **3D parcel picking (massing and shadow):** hit-test graphics only carried the object ID and the renderer field, so `parcel_id` was missing and every pick reported "no parcel". The zoning layers now request all fields. A pick click also no longer opens a 3D building popup.
- **Year in shared links:** `?year=` was only applied when the growth panel was open, so a link like `?year=2017` showed the default year. Both views now take the URL year at startup and on every change.
- **Manual step:** re-run `scripts/publish_content.py` (or update the web scene item) to store the 3D symbols. That also removes the remaining `esriSFS` console errors, which the SDK logs while parsing the stored scene.

## Not verified

- **No browser run.** Per the rules, there was no browser, screenshot or end-to-end testing. Lint, type-check, unit tests, the portability guard and the build pass, and the published content passes the smoke test. Component property names were checked against the installed 5.2 type definitions. Still, the following have only been checked statically: rendering of every panel, viewpoint sync feel, chart rendering, sketch interaction, the swipe, BIM explorer filters, RTL layout and the CSP header on Vercel.
- **`clone_to_org.py` has not been run against a second org** (only one org was available). Re-publishing with `publish_content.py` is the guaranteed path; see [docs/MOVE-TO-ANOTHER-ORG.md](docs/MOVE-TO-ANOTHER-ORG.md).
- **"No console errors or warnings"** can only be checked in a browser. Lint (`no-console`) and the build output are clean.
