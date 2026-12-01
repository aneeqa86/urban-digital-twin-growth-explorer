# Urban Digital Twin & Growth Explorer

An urban digital twin of **Riyadh** built on the ArcGIS Maps SDK for JavaScript 5.x and the Calcite Design System. It links nine years of satellite land cover (2017 to 2025) to district growth statistics. It also gives planners a what-if massing tool that checks a proposed building against zoning and shadow rules in real time.

> Zoning parcels and their rules are **illustrative data for demonstration**. Real parcel-level zoning for Riyadh is not openly published. See [DATA-SOURCES.md](DATA-SOURCES.md).

## The problem

Riyadh is one of the fastest-growing cities in the region. Planning teams have to answer two kinds of question quickly:

1. **Where is the city growing?** How much built-up land each district added, and when.
2. **What can be built here?** Whether a proposed building fits the plot's FAR, height and setback limits, and how long it shades the plot or park next to it.

These answers usually sit in separate tools: a GIS for land cover, a spreadsheet for FAR, a 3D package for shadows. This app puts them in one browser-based twin that can be shared with a link.

## Target users

- Municipal and Royal Commission planning teams reviewing development proposals
- Real-estate developers testing massing options before design work
- Consultants and GIS teams who need a portable, white-label digital twin template

## Features

| Area | What it does |
| --- | --- |
| Linked 2D and 3D | Web scene and web map side by side with synchronised viewpoint. Split, 3D-only or 2D-only, stacking on mobile. |
| Growth explorer | Time bar over the annual land cover, a raster function to isolate built-up land, a before/after swipe on the 2D map, a district picker, stat cards and three charts (Charts components). |
| What-if massing | Pick a zoning parcel or draw a plot, sketch a footprint, set floors and floor-to-floor height. The footprint extrudes live, with footprint area, GFA, FAR, height and setback. |
| Zoning compliance | Pass/fail against max FAR, max height and min setback, each with a plain-language reason and the highest floor count that complies. |
| Scenarios | Save, rename, compare side by side, delete, and export as GeoJSON. |
| Shadow compliance | Hours of shadow on a target parcel or point for a date and time range, computed from the sun position. Pass/fail against a limit, an hour-by-hour strip, and live sun and shadow in 3D (daylight and shadow-cast components). |
| 3D analysis | Shadow cast, viewshed, line of sight, slice, elevation profile, distance and area. Each loads only when opened. |
| BIM explorer | A building scene layer (buildingSMART IFC sample) with level, phase and discipline filters. The panel hides when no BIM layer is configured. |
| Shareable URL | Viewpoint, view mode, year(s), district, panel, analysis tool, massing inputs, hidden layers and language all live in the URL. Copy it with one click. |
| Arabic and English | Live switching with full RTL, plus `Intl` number and date formatting (Gregorian calendar in Arabic). |

## Architecture

```mermaid
flowchart LR
  subgraph Data["Data pipeline (Python, ArcGIS Pro env)"]
    OSM["OSM Overpass<br/>district boundaries"] --> F[fetch_districts.py]
    LC["Living Atlas<br/>Sentinel-2 10 m land cover"] --> C[compute_builtup.py<br/>local zonal stats]
    F --> C
    Z[make_zoning.py<br/>illustrative parcels]
    IFC["buildingSMART IFC"] --> B[publish_bim.py]
    F & C & Z --> P[publish_content.py]
  end

  subgraph Org["ArcGIS Online org (portable)"]
    WS["Web scene<br/>(container)"]
    WM["Web map (2D)"]
    L1[Districts layer] & L2[Zoning layer] & T1[Built-up table] & BSL[Building scene layer]
  end

  P --> WS & WM & L1 & L2 & T1
  B --> BSL --> WS

  subgraph App["Web app (Vite + TS, static on Vercel)"]
    CFG["src/config<br/>env validation"] --> SHELL[Calcite shell]
    SHELL --> VIEWS["arcgis-scene + arcgis-map<br/>viewpoint sync"]
    SHELL --> PANELS["Lazy panels:<br/>growth, massing, shadow,<br/>analysis, BIM"]
    PANELS --> LIB["src/lib (pure, tested)<br/>massing, zoning, sun, shadow, growth"]
    SHELL <--> URL["URL state<br/>encode/decode"]
  end

  WS & WM --> VIEWS
  T1 --> PANELS
```

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Key decisions

- **The web scene is the container.** The app loads one web scene and one web map by item ID. Every layer is found by its portal item ID, never by a pasted service URL. Moving the app means moving those items.
- **Zero hard-coded org values.** All IDs, the portal URL and the key come from env vars through one typed config module that validates at startup. A guard (`npm run check:portability`, also a unit test and a CI step) fails the build if an org hostname, item ID, hosted service URL or API key appears in source.
- **Precomputed statistics.** Built-up area per district per year is computed once in Python, using local zonal statistics on the raw land-cover classes in UTM 38N at 10 m. It is then published as a tiny hosted table. Charts load instantly and cost no credits. Computing it live in the browser would be slow, and server-side raster analytics would consume credits.
- **Pure logic, tested.** GFA/FAR, zoning rules, the NOAA solar position, ray-against-prism shadow tests, growth transforms, URL state and config parsing are pure TypeScript functions with Vitest tests.
- **Components only.** Every SDK UI element is a 5.x web component. `arcgis-time-bar` is used because `arcgis-time-slider` is deprecated in 5.2. Viewshed uses the `ViewshedAnalysis` class because 5.x has no viewshed component.
- **Read-only public layers.** The publishing script forces hosted layers to `Query` only before sharing them publicly, and the smoke test fails on any writable public layer.

## Cost notes

| Item | Credits |
| --- | --- |
| Hosted feature layers and table (about 250 KB) | storage only, well under 0.1 credit per month |
| Building scene layer (about 0.5 MB) | storage only, negligible |
| Land cover, 3D buildings, terrain, basemap | Living Atlas public content, no credits |
| Built-up statistics | computed locally; `exportImage` on a public service uses no credits |
| Geocoding, routing, raster analytics | not used |

## Run locally

```powershell
npm ci
```

```powershell
Copy-Item .env.example .env.local
```

Fill in `.env.local` (or copy `.env.generated` after running `scripts/publish_content.py`), then start the dev server:

```powershell
npm run dev
```

The full check suite (lint, type-check, tests, portability guard, build):

```powershell
npm run verify
```

## Deploy

The app is a plain static Vite build (`npm run build`, output in `dist`) with a `vercel.json` that adds SPA rewrites and security headers. [docs/DEPLOY.md](docs/DEPLOY.md) lists the exact Vercel settings, the env vars and how to create the referrer-restricted API key.

## Move to another ArcGIS org

About an hour of work and no code changes: clone or re-publish the content, create a new API key, update the env vars, redeploy. See [docs/MOVE-TO-ANOTHER-ORG.md](docs/MOVE-TO-ANOTHER-ORG.md).

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, data flow, code splitting
- [docs/DEPLOY.md](docs/DEPLOY.md): Vercel settings, env vars, API key
- [docs/MOVE-TO-ANOTHER-ORG.md](docs/MOVE-TO-ANOTHER-ORG.md): portability checklist
- [docs/BIM-PUBLISHING.md](docs/BIM-PUBLISHING.md): IFC to building scene layer
- [docs/I18N.md](docs/I18N.md): Arabic and English, RTL, review status
- [DATA-SOURCES.md](DATA-SOURCES.md): every dataset, licence and attribution
- [STATUS.md](STATUS.md): what is done and what is still manual

## Media

[![Urban Digital Twin & Growth Explorer: click to watch the 60-second tour](docs/media/hero.jpg)](docs/media/showcase-720p.mp4)

**[Watch the 60-second tour (MP4, 720p)](docs/media/showcase-720p.mp4)**: nine years of land cover, district growth charts, a what-if tower checked against zoning, shadow compliance across a winter day, 3D analysis and Arabic RTL. All footage and screenshots are captures of the deployed app. Zoning parcels and rules are illustrative.

| | |
| --- | --- |
| ![Linked 2D and 3D views](docs/media/01-linked-2d-3d-views.jpg) | ![Growth explorer](docs/media/02-growth-explorer.jpg) |
| **Linked 2D and 3D.** Web scene and web map with synchronised viewpoints over Sentinel-2 land cover and 142 district boundaries. | **Growth explorer.** 993 km² built-up in 2025, up 111 km² (12.6%) since 2017; Mahdia grew fastest. |
| ![Growth charts](docs/media/03-growth-charts.jpg) | ![Before and after swipe](docs/media/04-before-after-swipe.jpg) |
| **District growth charts.** City trend, largest gains and fastest relative growth, precomputed so they load instantly. | **Before and after.** Swiping 2017 against 2025 shows Al Nargis filling in. |
| ![Massing complies](docs/media/05-massing-complies.jpg) | ![Massing fails](docs/media/06-massing-fails.jpg) |
| **What-if massing.** A 38-floor, 133 m tower on P-3C-1 (FAR 9.47) passes every rule; up to 40 floors would comply. | **Pushed too far.** At 55 floors, FAR 13.71 and 192.5 m both fail, each with a plain-language reason. |
| ![Shadow compliance](docs/media/07-shadow-compliance.jpg) | ![Shadow cast analysis](docs/media/08-shadow-cast-analysis.jpg) |
| **Shadow compliance.** On 21 December the tower shades parcel P-4C-1 for 1 h 4 min between 08:00 and 16:00, within the 2-hour limit. | **3D analysis.** Shadow cast marks surfaces shaded for more than 4 hours; one of seven tools loaded on demand. |
| ![Arabic RTL](docs/media/09-arabic-rtl.jpg) | ![3D twin](docs/media/10-3d-twin-tower.jpg) |
| **Arabic and English.** Full right-to-left layout, translated reasons and localised numbers, kept in the shareable URL. | **The twin in 3D.** OSM buildings, colour-coded illustrative zoning and the proposed tower. |

## Licence

Code: [MIT](LICENSE). Data keeps its own licences; see [DATA-SOURCES.md](DATA-SOURCES.md).
