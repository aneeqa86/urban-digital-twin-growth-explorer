"""Unit tests for the pure Python helpers (run in CI without arcgis/arcpy)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from _common import env_lines_from_manifest, is_item_id, parse_env_file  # noqa: E402
from geo_helpers import (  # noqa: E402
    local_m_to_lonlat,
    lonlat_to_local_m,
    point_in_ring,
    ring_area,
    simplify,
    simplify_ring,
    stitch_rings,
)
from make_zoning import ZONES, generate_parcels  # noqa: E402

SQUARE = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]


class GeoHelperTests(unittest.TestCase):
    def test_stitch_rings_joins_reversed_segments(self):
        ways = [[(0, 0), (10, 0)], [(10, 10), (10, 0)], [(10, 10), (0, 10), (0, 0)]]
        rings = stitch_rings(ways)
        self.assertEqual(len(rings), 1)
        self.assertEqual(rings[0][0], rings[0][-1])
        self.assertAlmostEqual(abs(ring_area(rings[0])), 100)

    def test_stitch_rings_drops_open_chains(self):
        self.assertEqual(stitch_rings([[(0, 0), (1, 0)], [(5, 5), (6, 6)]]), [])

    def test_ring_area_sign(self):
        self.assertEqual(ring_area(SQUARE), 100)
        self.assertEqual(ring_area(list(reversed(SQUARE))), -100)

    def test_point_in_ring(self):
        self.assertTrue(point_in_ring((5, 5), SQUARE))
        self.assertFalse(point_in_ring((15, 5), SQUARE))

    def test_simplify_removes_collinear_points(self):
        line = [(0, 0), (1, 0.001), (2, 0), (3, 0)]
        self.assertEqual(simplify(line, 0.01), [(0, 0), (3, 0)])

    def test_simplify_ring_stays_closed(self):
        ring = [(0, 0), (5, 0.0001), (10, 0), (10, 10), (0, 10), (0, 0)]
        out = simplify_ring(ring, 0.01)
        self.assertEqual(out[0], out[-1])
        self.assertEqual(len(out), 5)

    def test_local_projection_round_trip(self):
        x, y = lonlat_to_local_m(46.7, 24.8, 46.6, 24.7)
        self.assertAlmostEqual(x, 10_100, delta=150)
        self.assertAlmostEqual(y, 11_120, delta=50)
        lon, lat = local_m_to_lonlat(x, y, 46.6, 24.7)
        self.assertAlmostEqual(lon, 46.7, places=9)
        self.assertAlmostEqual(lat, 24.8, places=9)


class CommonTests(unittest.TestCase):
    def test_parse_env_file(self):
        env = parse_env_file("# c\nA=1\nB = 'two'\n\nC=\nbad line\n")
        self.assertEqual(env, {"A": "1", "B": "two", "C": ""})

    def test_is_item_id(self):
        self.assertTrue(is_item_id("ab" * 16))
        self.assertFalse(is_item_id("xyz"))
        self.assertFalse(is_item_id(None))

    def test_env_lines_from_manifest(self):
        manifest = {"items": {"webscene": {"id": "a" * 32}}}
        lines = env_lines_from_manifest(manifest, "https://org.test/")
        self.assertIn("VITE_PORTAL_URL=https://org.test", lines)
        self.assertIn("VITE_WEBSCENE_ID=" + "a" * 32, lines)
        self.assertIn("VITE_BIM_LAYER_ID=", lines)


class ZoningTests(unittest.TestCase):
    def test_parcels_are_labelled_illustrative_and_complete(self):
        parcels = generate_parcels()
        self.assertEqual(len(parcels), 6 * 5 * 4)
        for f in parcels:
            p = f["properties"]
            self.assertEqual(p["notice"], "Illustrative data for demonstration")
            for key in ("max_far", "max_height_m", "min_setback_m", "zone_name"):
                self.assertIn(key, p)
            self.assertAlmostEqual(p["plot_area_m2"], 60 * 40, delta=1)

    def test_every_zone_is_used(self):
        used = {f["properties"]["zone_code"] for f in generate_parcels()}
        self.assertEqual(used, set(ZONES))

    def test_parcel_ids_unique(self):
        ids = [f["properties"]["parcel_id"] for f in generate_parcels()]
        self.assertEqual(len(ids), len(set(ids)))


if __name__ == "__main__":
    unittest.main()
