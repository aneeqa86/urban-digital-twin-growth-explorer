# Plan

Milestones, worked in order. Each one ends with lint, type-check, test, portability check and build, then a commit and push to `main`.

1. [x] **Setup**: boilerplate copy, repo, CI, typed config module, `.env.example`, portability guard.
2. [x] **Content pipeline**: Python scripts to fetch districts, compute built-up statistics, generate illustrative zoning, publish the web scene and web map, clone, validate and smoke-test.
3. [x] **Shell**: Calcite shell, linked 2D/3D views with synchronised viewpoint, split/single toggle, i18n (EN/AR) with RTL.
4. [x] **Growth explorer**: land-cover time bar, built-up raster function, before/after swipe, district picker, charts, stat cards.
5. [x] **Massing and shadow**: sketch footprint, live extrusion, GFA/FAR/height, zoning compliance, scenarios with GeoJSON export, then shadow-hours compliance.
6. [x] **Analysis, BIM, URL state**: lazy-loaded 3D analysis tools, BIM explorer (hidden when not configured), shareable URL state.
7. [x] **Polish**: accessibility pass, performance pass, docs, `STATUS.md`.

See [STATUS.md](STATUS.md) for what remains manual.
