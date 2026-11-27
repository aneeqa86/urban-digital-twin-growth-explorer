# Content scripts

Run these with the ArcGIS Pro Python environment (it has `arcgis`, GDAL, numpy, pyproj and shapely):

```powershell
$py = 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe'
```

| Step | Script | Credits | Output |
| --- | --- | --- | --- |
| 1 | `fetch_districts.py` | none (OSM Overpass) | `data/processed/riyadh_districts.geojson` |
| 2 | `compute_builtup.py` | none (public Living Atlas `exportImage`, local zonal stats) | `data/processed/builtup_by_district.csv` |
| 3 | `make_zoning.py` | none | `data/processed/zoning_illustrative.geojson` (illustrative) |
| 4 | `publish_content.py` | storage only (< 1 MB hosted) | hosted layers, web map, web scene, `content-manifest.json`, `.env.generated` |
| 5 | `validate_content.py` | none | pass/fail report for every env item ID |
| 6 | `smoke_test_org.py` | none | pass/fail report walking the web scene and web map |
| - | `clone_to_org.py` | storage in target | copies content to another org |
| - | `publish_bim.py` | storage only | building scene layer from an IFC sample (see `docs/BIM-PUBLISHING.md`) |

Steps 1 to 3 are already done. Their outputs are committed under `data/processed/` because they are small and openly licensed, so a new org only needs step 4 onward.

## Authentication

No script reads credentials from a file. Choose one:

- `--auth pro` uses the portal ArcGIS Pro is signed in to.
- `--auth env` uses `ARCGIS_PORTAL_URL`, `ARCGIS_USERNAME` and `ARCGIS_PASSWORD` from the environment.
- `--auth prompt` asks interactively. The password goes through `getpass` and is never stored.

`clone_to_org.py` uses `SRC_*` and `TGT_*` variables for the two orgs.

## Tests

```powershell
python -m unittest discover -s scripts/tests -v
```

The tests cover the pure helpers (ring stitching, simplification, zoning generator, web scene JSON, env parsing) and need no ArcGIS packages.
