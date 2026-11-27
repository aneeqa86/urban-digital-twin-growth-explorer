"""Built-up area per district per year from Esri's Sentinel-2 10 m annual land cover.

Zonal statistics run locally (GDAL + numpy in the ArcGIS Pro Python env). The script only calls
``exportImage`` on the public Living Atlas image service, which uses no ArcGIS credits.

* Pixels are requested in UTM zone 38N (EPSG:32638) at the native 10 m, so each pixel is 100 m².
* Raw class values (rendering rule "None"); class 7 = Built Area.
* Output: data/processed/builtup_by_district.csv (small, committed). Raw tiles go to data/raw/.

    python scripts/compute_builtup.py [--years 2017-2025] [--keep-tiles]
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import shutil
from pathlib import Path

import numpy as np
import requests
from osgeo import gdal, ogr, osr
from pyproj import Transformer

from _common import PROCESSED, RAW, is_item_id, load_env

gdal.UseExceptions()

UTM_EPSG = 32638
PIXEL = 10.0
MAX_TILE = 4000
BUILT_CLASS = 7
NODATA_VALUES = (0, 255)
HEADERS = {"User-Agent": "urban-digital-twin-growth-explorer/0.1 (data script)"}


def resolve_service_url(portal_url: str, item_id: str) -> str:
    """Look the service URL up from the item, so no service URL is hard-coded."""
    resp = requests.get(f"{portal_url.rstrip('/')}/sharing/rest/content/items/{item_id}", params={"f": "json"}, timeout=60)
    resp.raise_for_status()
    item = resp.json()
    if "url" not in item:
        raise SystemExit(f"Item {item_id} has no service URL: {item.get('error', item)}")
    return item["url"].rstrip("/")


def available_years(service_url: str) -> list[int]:
    info = requests.get(service_url, params={"f": "json"}, timeout=60, headers=HEADERS).json()
    start, end = info["timeInfo"]["timeExtent"]
    y0 = dt.datetime.fromtimestamp(start / 1000, dt.timezone.utc).year
    y1 = dt.datetime.fromtimestamp(end / 1000, dt.timezone.utc).year
    return list(range(y0, y1 + 1))


def year_time_param(year: int) -> str:
    t0 = dt.datetime(year, 1, 1, tzinfo=dt.timezone.utc)
    t1 = dt.datetime(year, 12, 31, 23, 59, 59, tzinfo=dt.timezone.utc)
    return f"{int(t0.timestamp() * 1000)},{int(t1.timestamp() * 1000)}"


def project_districts(geojson: dict):
    to_utm = Transformer.from_crs(4326, UTM_EPSG, always_xy=True)
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(UTM_EPSG)
    # GDAL >= 3.11 renamed the in-memory vector driver to MEM.
    driver = ogr.GetDriverByName("MEM") or ogr.GetDriverByName("Memory")
    ds = driver.CreateDataSource("districts")
    layer = ds.CreateLayer("districts", srs, ogr.wkbMultiPolygon)
    layer.CreateField(ogr.FieldDefn("zone", ogr.OFTInteger))
    xmin = ymin = math.inf
    xmax = ymax = -math.inf
    for index, feature in enumerate(geojson["features"], start=1):
        coords = [
            [[list(to_utm.transform(x, y)) for x, y in ring] for ring in polygon]
            for polygon in feature["geometry"]["coordinates"]
        ]
        for polygon in coords:
            for x, y in polygon[0]:
                xmin, ymin, xmax, ymax = min(xmin, x), min(ymin, y), max(xmax, x), max(ymax, y)
        geom = ogr.CreateGeometryFromJson(json.dumps({"type": "MultiPolygon", "coordinates": coords}))
        out = ogr.Feature(layer.GetLayerDefn())
        out.SetField("zone", index)
        out.SetGeometry(geom)
        layer.CreateFeature(out)
    snap = lambda v, f: f(v / PIXEL) * PIXEL  # noqa: E731
    bbox = (snap(xmin, math.floor) - 100, snap(ymin, math.floor) - 100, snap(xmax, math.ceil) + 100, snap(ymax, math.ceil) + 100)
    return ds, layer, bbox


def tiles(bbox):
    xmin, ymin, xmax, ymax = bbox
    width = int(round((xmax - xmin) / PIXEL))
    height = int(round((ymax - ymin) / PIXEL))
    for row in range(0, height, MAX_TILE):
        for col in range(0, width, MAX_TILE):
            w, h = min(MAX_TILE, width - col), min(MAX_TILE, height - row)
            tx0 = xmin + col * PIXEL
            ty1 = ymax - row * PIXEL
            yield (row // MAX_TILE, col // MAX_TILE), (tx0, ty1 - h * PIXEL, tx0 + w * PIXEL, ty1), (w, h)


def zone_raster(layer, tile_bbox, size) -> np.ndarray:
    w, h = size
    mem = gdal.GetDriverByName("MEM").Create("", w, h, 1, gdal.GDT_Int16)
    mem.SetGeoTransform((tile_bbox[0], PIXEL, 0, tile_bbox[3], 0, -PIXEL))
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(UTM_EPSG)
    mem.SetProjection(srs.ExportToWkt())
    gdal.RasterizeLayer(mem, [1], layer, options=["ATTRIBUTE=zone"])
    band = mem.GetRasterBand(1)
    array = band.ReadAsArray()
    band = None
    mem = None
    return array


def download_tile(service_url: str, year: int, tile_bbox, size, path: Path) -> None:
    if path.exists() and path.stat().st_size > 0:
        return
    params = {
        "bbox": ",".join(f"{v:.1f}" for v in tile_bbox),
        "bboxSR": UTM_EPSG,
        "imageSR": UTM_EPSG,
        "size": f"{size[0]},{size[1]}",
        "format": "tiff",
        "compression": "LZ77",
        "pixelType": "U8",
        "interpolation": "RSP_NearestNeighbor",
        "renderingRule": json.dumps({"rasterFunction": "None"}),
        "mosaicRule": json.dumps({"mosaicMethod": "esriMosaicNone", "where": f"Year = {year}"}),
        "time": year_time_param(year),
        "f": "image",
    }
    for attempt in range(4):
        resp = requests.get(f"{service_url}/exportImage", params=params, timeout=600, headers=HEADERS)
        if resp.ok and resp.headers.get("content-type", "").startswith("image"):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(resp.content)
            return
        print(f"    retry {attempt + 1}: HTTP {resp.status_code} {resp.text[:200]}")
    raise SystemExit(f"exportImage failed for {year} {tile_bbox}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--years", help="e.g. 2017-2025 (default: every year the service offers)")
    parser.add_argument("--keep-tiles", action="store_true", help="keep downloaded tiles in data/raw/landcover")
    args = parser.parse_args()

    env = load_env()
    item_id = env.get("VITE_LANDCOVER_LAYER_ID", "")
    if not is_item_id(item_id):
        raise SystemExit("VITE_LANDCOVER_LAYER_ID must be set (see .env.example)")
    service_url = resolve_service_url(env.get("VITE_PORTAL_URL", "https://www.arcgis.com"), item_id)
    years = available_years(service_url)
    if args.years:
        a, _, b = args.years.partition("-")
        years = [y for y in years if int(a) <= y <= int(b or a)]
    print(f"Land cover service resolved from item; years {years[0]}-{years[-1]}")

    geojson = json.loads((PROCESSED / "riyadh_districts.geojson").read_text(encoding="utf-8"))
    features = geojson["features"]
    _ds, layer, bbox = project_districts(geojson)
    tile_list = list(tiles(bbox))
    print(f"Grid {bbox} -> {len(tile_list)} tiles at {PIXEL:.0f} m")

    zones = {key: zone_raster(layer, tb, size) for key, tb, size in tile_list}
    n = len(features) + 1
    zone_pixels = sum(np.bincount(z.ravel(), minlength=n) for z in zones.values())

    tile_dir = RAW / "landcover"
    rows = []
    for year in years:
        built = np.zeros(n, dtype=np.int64)
        valid = np.zeros(n, dtype=np.int64)
        for key, tb, size in tile_list:
            path = tile_dir / f"lc_{year}_{key[0]}_{key[1]}.tif"
            download_tile(service_url, year, tb, size, path)
            src = gdal.Open(str(path))
            data = src.GetRasterBand(1).ReadAsArray()
            src = None
            if data.shape != zones[key].shape:
                raise SystemExit(f"Tile {path.name} has shape {data.shape}, expected {zones[key].shape}")
            z = zones[key].ravel()
            d = data.ravel()
            ok = ~np.isin(d, NODATA_VALUES)
            valid += np.bincount(z[ok], minlength=n)
            built += np.bincount(z[ok & (d == BUILT_CLASS)], minlength=n)
        total_built = 0.0
        for index, feature in enumerate(features, start=1):
            props = feature["properties"]
            built_km2 = built[index] * PIXEL * PIXEL / 1e6
            area_km2 = zone_pixels[index] * PIXEL * PIXEL / 1e6
            total_built += built_km2
            rows.append(
                {
                    "district_id": props["district_id"],
                    "name_en": props["name_en"],
                    "name_ar": props["name_ar"],
                    "year": year,
                    "built_km2": round(built_km2, 4),
                    "area_km2": round(area_km2, 4),
                    "built_pct": round(100 * built_km2 / area_km2, 2) if area_km2 else 0,
                    "valid_pct": round(100 * valid[index] / zone_pixels[index], 2) if zone_pixels[index] else 0,
                }
            )
        print(f"  {year}: {total_built:,.1f} km² built-up across {len(features)} districts")

    out = PROCESSED / "builtup_by_district.csv"
    with out.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {out.name}: {len(rows)} rows")
    if not args.keep_tiles:
        shutil.rmtree(tile_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
