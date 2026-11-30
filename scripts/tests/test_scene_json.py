import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scene_json import build_webmap, build_webscene, riyadh_extent, to_web_mercator  # noqa: E402

ITEMS = {
    "landcover": {"id": "1" * 32, "url": "https://img.example.test/ImageServer"},
    "buildings": {"id": "2" * 32, "url": "https://scene.example.test/SceneServer"},
    "districts": {"id": "3" * 32, "url": "https://fs.example.test/districts/FeatureServer"},
    "zoning": {"id": "4" * 32, "url": "https://fs.example.test/zoning/FeatureServer/"},
    "growth_table": {"id": "5" * 32, "url": "https://fs.example.test/growth/FeatureServer"},
}
BASEMAP = {"title": "Test", "baseMapLayers": []}


class SceneJsonTests(unittest.TestCase):
    def test_webscene_references_every_layer_by_item_id(self):
        scene = build_webscene(ITEMS, BASEMAP)
        ids = [layer["itemId"] for layer in scene["operationalLayers"]]
        self.assertEqual(ids, ["2" * 32, "1" * 32, "3" * 32, "4" * 32])
        zoning = next(layer for layer in scene["operationalLayers"] if layer["id"] == "zoning")
        self.assertEqual(zoning["url"], "https://fs.example.test/zoning/FeatureServer/0")
        self.assertEqual(zoning["elevationInfo"], {"mode": "onTheGround"})
        self.assertEqual(scene["viewingMode"], "global")

    def test_webscene_adds_bim_only_when_present(self):
        self.assertNotIn("bim", [layer["id"] for layer in build_webscene(ITEMS, BASEMAP)["operationalLayers"]])
        with_bim = {**ITEMS, "bim": {"id": "6" * 32, "url": "https://scene.example.test/bim/SceneServer"}}
        layer = build_webscene(with_bim, BASEMAP)["operationalLayers"][-1]
        self.assertEqual(layer["layerType"], "BuildingSceneLayer")

    def test_scene_uses_3d_symbols_and_map_uses_2d(self):
        def symbols(doc):
            out = []
            for layer in doc["operationalLayers"]:
                renderer = layer.get("layerDefinition", {}).get("drawingInfo", {}).get("renderer")
                if renderer:
                    out += [renderer["symbol"]] if "symbol" in renderer else [i["symbol"] for i in renderer["uniqueValueInfos"]]
            return out

        scene_symbols = symbols(build_webscene(ITEMS, BASEMAP))
        self.assertEqual(len(scene_symbols), 7)
        self.assertTrue(all(s["type"] == "PolygonSymbol3D" for s in scene_symbols))
        district = scene_symbols[0]["symbolLayers"][0]
        self.assertEqual(district["material"], {"color": [11, 85, 99], "transparency": 93})
        self.assertTrue(all(s["type"] == "esriSFS" for s in symbols(build_webmap(ITEMS, BASEMAP))))

    def test_webmap_has_growth_table(self):
        webmap = build_webmap(ITEMS, BASEMAP)
        self.assertEqual(webmap["tables"][0]["itemId"], "5" * 32)
        self.assertNotIn("elevationInfo", webmap["operationalLayers"][1])

    def test_riyadh_extent_is_centred(self):
        x, y = to_web_mercator(46.6753, 24.7136)
        ext = riyadh_extent(1000)
        self.assertAlmostEqual((ext["xmin"] + ext["xmax"]) / 2, x)
        self.assertAlmostEqual((ext["ymin"] + ext["ymax"]) / 2, y)
        self.assertAlmostEqual(x, 5_195_877, delta=200)


if __name__ == "__main__":
    unittest.main()
