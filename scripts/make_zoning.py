"""Generate the ILLUSTRATIVE zoning parcels layer (not real Riyadh regulations).

Real parcel-level zoning rules for Riyadh are not openly published, so this script builds a
deterministic demo grid of plots with plausible attributes. Every feature carries the notice
"Illustrative data for demonstration", and the app and docs label it the same way.

    python scripts/make_zoning.py
Output: data/processed/zoning_illustrative.geojson
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from _common import ILLUSTRATIVE_NOTICE, PROCESSED
from geo_helpers import local_m_to_lonlat, ring_area

# Grid origin: north Riyadh. Illustrative placement, not a real subdivision plan.
ORIGIN_LON = 46.6105
ORIGIN_LAT = 24.7955
BLOCK_W, BLOCK_H = 120.0, 80.0  # metres; each block splits into 2 x 2 plots
STREET = 20.0
COLS, ROWS = 6, 5


@dataclass(frozen=True)
class Zone:
    code: str
    name: str
    name_ar: str
    max_far: float
    max_height_m: float
    min_setback_m: float


ZONES = {
    "R1": Zone("R1", "Residential villa", "سكني فلل", 1.2, 12, 4),
    "R2": Zone("R2", "Residential apartments", "سكني شقق", 2.0, 20, 3),
    "MU": Zone("MU", "Mixed use", "استخدام مختلط", 3.5, 45, 3),
    "C1": Zone("C1", "Commercial corridor", "ممر تجاري", 5.0, 72, 2),
    "T1": Zone("T1", "High-rise node", "منطقة أبراج", 10.0, 180, 6),
    "OS": Zone("OS", "Open space", "مساحة مفتوحة", 0.1, 6, 10),
}


def zone_for_block(col: int, row: int) -> Zone:
    """Deterministic land-use pattern: a commercial spine, a tower node, a park, housing around."""
    if (col, row) in {(2, 2), (3, 2)}:
        return ZONES["T1"]
    if (col, row) == (4, 3):
        return ZONES["OS"]
    if row == 2:
        return ZONES["C1"]
    if col in (2, 3):
        return ZONES["MU"]
    if row in (1, 3):
        return ZONES["R2"]
    return ZONES["R1"]


def generate_parcels() -> list[dict]:
    features = []
    total_w = COLS * BLOCK_W + (COLS - 1) * STREET
    total_h = ROWS * BLOCK_H + (ROWS - 1) * STREET
    x0, y0 = -total_w / 2, -total_h / 2
    pw, ph = BLOCK_W / 2, BLOCK_H / 2
    for row in range(ROWS):
        for col in range(COLS):
            zone = zone_for_block(col, row)
            bx = x0 + col * (BLOCK_W + STREET)
            by = y0 + row * (BLOCK_H + STREET)
            for i in range(2):
                for j in range(2):
                    px, py = bx + i * pw, by + j * ph
                    local = [(px, py), (px + pw, py), (px + pw, py + ph), (px, py + ph), (px, py)]
                    ring = [tuple(round(v, 7) for v in local_m_to_lonlat(x, y, ORIGIN_LON, ORIGIN_LAT)) for x, y in local]
                    features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "parcel_id": f"P-{row + 1}{chr(65 + col)}-{i * 2 + j + 1}",
                                "zone_code": zone.code,
                                "zone_name": zone.name,
                                "zone_name_ar": zone.name_ar,
                                "max_far": zone.max_far,
                                "max_height_m": zone.max_height_m,
                                "min_setback_m": zone.min_setback_m,
                                "plot_area_m2": round(abs(ring_area(local)), 1),
                                "notice": ILLUSTRATIVE_NOTICE,
                            },
                            "geometry": {"type": "Polygon", "coordinates": [ring]},
                        }
                    )
    return features


def main() -> None:
    features = generate_parcels()
    PROCESSED.mkdir(parents=True, exist_ok=True)
    out = PROCESSED / "zoning_illustrative.geojson"
    collection = {"type": "FeatureCollection", "name": "Zoning (illustrative)", "features": features}
    out.write_text(json.dumps(collection, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {out.name}: {len(features)} illustrative parcels")


if __name__ == "__main__":
    main()
