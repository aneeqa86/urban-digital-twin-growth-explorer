"""Fetch Riyadh district (neighbourhood, OSM admin_level=10) boundaries and write a small GeoJSON.

Admin level 9 (sub-municipality) exists in OSM too, but five central relations have unclosed
boundaries, so the default is level 10, which is complete enough and finer-grained for growth analysis.

Source: OpenStreetMap contributors, licensed ODbL 1.0 (see DATA-SOURCES.md).
No ArcGIS credits are used. Output: data/processed/riyadh_districts.geojson

    python scripts/fetch_districts.py [--tolerance 0.00008]
"""

from __future__ import annotations

import argparse
import json
import re
import sys

import requests

from _common import PROCESSED, RAW
from geo_helpers import lonlat_to_local_m, ring_area, simplify_ring, stitch_rings

OVERPASS_URLS = ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter")
# Riyadh city bounding box (south, west, north, east).
BBOX = (24.40, 46.40, 25.05, 47.10)


def build_query(admin_level: int) -> str:
    b = f"{BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]}"
    return (
        "[out:json][timeout:180];"
        f'(relation["boundary"="administrative"]["admin_level"="{admin_level}"]({b});'
        f'way["boundary"="administrative"]["admin_level"="{admin_level}"]["name"]({b}););'
        "out geom;"
    )
HEADERS = {"Accept": "application/json", "User-Agent": "urban-digital-twin-growth-explorer/0.1 (data script)"}

_MUNICIPALITY = re.compile(r"\b(municipality|muncipality|municipalty|district)( of)?\b", re.IGNORECASE)
_ARABIC = re.compile(r"[؀-ۿ]")


def clean_english(name: str) -> str:
    cleaned = _MUNICIPALITY.sub("", name).replace("  ", " ").strip(" -")
    return cleaned or name


def clean_arabic(name: str) -> str:
    return re.sub(r"^(بلدية|حي)\s+", "", name).strip()


def names(tags: dict[str, str]) -> tuple[str, str]:
    raw = tags.get("name", "")
    en = tags.get("name:en") or (raw if raw and not _ARABIC.search(raw) else "")
    ar = tags.get("name:ar") or (raw if _ARABIC.search(raw) else "")
    return clean_english(en) if en else "", clean_arabic(ar) if ar else ""


def element_to_polygons(el: dict) -> list[list[list[tuple[float, float]]]]:
    """Return GeoJSON-style MultiPolygon coordinates (lists of rings) for a relation or closed way."""
    if el.get("type") == "way":
        ring = [(round(p["lon"], 7), round(p["lat"], 7)) for p in el.get("geometry", [])]
        if len(ring) >= 4 and ring[0] == ring[-1]:
            return [[ring if ring_area(ring) > 0 else list(reversed(ring))]]
        return []
    rel = el
    outers, inners = [], []
    for member in rel.get("members", []):
        if member.get("type") != "way" or "geometry" not in member:
            continue
        coords = [(round(p["lon"], 7), round(p["lat"], 7)) for p in member["geometry"]]
        (inners if member.get("role") == "inner" else outers).append(coords)
    outer_rings = stitch_rings(outers)
    inner_rings = stitch_rings(inners)
    polygons = []
    for ring in outer_rings:
        if ring_area(ring) < 0:
            ring = list(reversed(ring))
        polygons.append([ring])
    # Assign holes to the first outer ring containing their first vertex.
    from geo_helpers import point_in_ring

    for hole in inner_rings:
        if ring_area(hole) > 0:
            hole = list(reversed(hole))
        for poly in polygons:
            if point_in_ring(hole[0], poly[0]):
                poly.append(hole)
                break
    return polygons


def area_km2(polygons, lon0: float, lat0: float) -> float:
    total = 0.0
    for poly in polygons:
        for i, ring in enumerate(poly):
            projected = [lonlat_to_local_m(x, y, lon0, lat0) for x, y in ring]
            a = abs(ring_area(projected))
            total += a if i == 0 else -a
    return total / 1e6


def fetch_elements(query: str) -> list[dict]:
    import time

    last_error: Exception | None = None
    for attempt in range(6):
        url = OVERPASS_URLS[attempt % len(OVERPASS_URLS)]
        print(f"Querying {url} for Riyadh boundaries (attempt {attempt + 1})...")
        try:
            resp = requests.post(url, data={"data": query}, headers=HEADERS, timeout=240)
            resp.raise_for_status()
            return resp.json().get("elements", [])
        except (requests.RequestException, ValueError) as exc:
            last_error = exc
            time.sleep(10 * (attempt + 1))
    raise SystemExit(f"Overpass API unavailable: {last_error}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tolerance", type=float, default=0.00008, help="simplification tolerance in degrees (~9 m)")
    parser.add_argument("--admin-level", type=int, default=10, help="OSM admin_level (10 = district, 9 = sub-municipality)")
    parser.add_argument("--use-cache", action="store_true", help="reuse the cached Overpass response in data/raw")
    args = parser.parse_args()

    cache = RAW / f"overpass_riyadh_admin{args.admin_level}.json"
    if args.use_cache and cache.exists():
        elements = json.loads(cache.read_text(encoding="utf-8"))
    else:
        elements = fetch_elements(build_query(args.admin_level))
        RAW.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(elements), encoding="utf-8")
    lon0, lat0 = (BBOX[1] + BBOX[3]) / 2, (BBOX[0] + BBOX[2]) / 2

    features = []
    seen_names: set[str] = set()
    skipped = 0
    # Relations first so a closed way that duplicates a relation is dropped.
    for rel in sorted(elements, key=lambda e: (e["type"] != "relation", e["id"])):
        tags = rel.get("tags", {})
        key = tags.get("name", "")
        if key and key in seen_names:
            continue
        polygons = element_to_polygons(rel)
        if not polygons:
            skipped += 1
            print(f"  skipped {rel['type']} {rel['id']}: no closed rings", file=sys.stderr)
            continue
        seen_names.add(key)
        polygons = [[simplify_ring(r, args.tolerance) for r in poly] for poly in polygons]
        en, ar = names(rel.get("tags", {}))
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "district_id": f"osm-{rel['type'][0]}{rel['id']}",
                    "name_en": en or ar or f"District {rel['id']}",
                    "name_ar": ar or en,
                    "area_km2": round(area_km2(polygons, lon0, lat0), 3),
                    "source": "© OpenStreetMap contributors (ODbL)",
                },
                "geometry": {"type": "MultiPolygon", "coordinates": polygons},
            }
        )

    PROCESSED.mkdir(parents=True, exist_ok=True)
    out = PROCESSED / "riyadh_districts.geojson"
    out.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
    size_kb = out.stat().st_size / 1024
    print(f"Wrote {out.relative_to(PROCESSED.parent.parent)}: {len(features)} districts ({skipped} skipped), {size_kb:.0f} KB")


if __name__ == "__main__":
    main()
