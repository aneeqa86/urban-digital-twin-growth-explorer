"""Pure builders for the web map and web scene JSON (no arcgis import, unit-tested).

Every item ID and URL is passed in by the caller (resolved from the portal at run time).
"""

from __future__ import annotations

import math
from typing import Any

RIYADH_CENTRE = (46.6753, 24.7136)
TERRAIN_URL = "https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer"
WEB_MERCATOR = {"wkid": 102100, "latestWkid": 3857}

ZONE_COLOURS = {
    "R1": [242, 201, 76, 150],
    "R2": [235, 140, 52, 150],
    "MU": [190, 90, 160, 150],
    "C1": [214, 60, 60, 150],
    "T1": [110, 40, 120, 160],
    "OS": [80, 170, 90, 150],
}


def to_web_mercator(lon: float, lat: float) -> tuple[float, float]:
    r = 6378137.0
    x = math.radians(lon) * r
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * r
    return x, y


def riyadh_extent(pad_m: float = 18_000) -> dict[str, Any]:
    x, y = to_web_mercator(*RIYADH_CENTRE)
    return {"xmin": x - pad_m, "ymin": y - pad_m, "xmax": x + pad_m, "ymax": y + pad_m, "spatialReference": WEB_MERCATOR}


def _fill_symbol(fill: list[int], outline: list[int], width: float, scene: bool) -> dict[str, Any]:
    """A polygon symbol: 2D simple fill for web maps, draped 3D fill for web scenes.

    Web scenes do not support `esriSFS`; the SDK drops it, leaving zoning undrawn and districts opaque.
    """
    if not scene:
        return {
            "type": "esriSFS",
            "style": "esriSFSSolid",
            "color": fill,
            "outline": {"type": "esriSLS", "style": "esriSLSSolid", "color": outline, "width": width},
        }

    def transparency(rgba: list[int]) -> int:
        return round((1 - rgba[3] / 255) * 100)

    return {
        "type": "PolygonSymbol3D",
        "symbolLayers": [
            {
                "type": "Fill",
                "material": {"color": fill[:3], "transparency": transparency(fill)},
                "outline": {"color": outline[:3], "transparency": transparency(outline), "size": width},
            }
        ],
    }


def _districts_drawing(scene: bool = False) -> dict[str, Any]:
    return {"renderer": {"type": "simple", "symbol": _fill_symbol([11, 85, 99, 18], [11, 85, 99, 220], 1.2, scene)}}


def _zoning_drawing(scene: bool = False) -> dict[str, Any]:
    return {
        "renderer": {
            "type": "uniqueValue",
            "field1": "zone_code",
            "uniqueValueInfos": [
                {"value": code, "label": code, "symbol": _fill_symbol(colour, [40, 40, 40, 200], 0.6, scene)}
                for code, colour in ZONE_COLOURS.items()
            ],
        }
    }


def _popup(title: str, fields: list[tuple[str, str]]) -> dict[str, Any]:
    return {
        "title": title,
        "fieldInfos": [{"fieldName": f, "label": label, "visible": True} for f, label in fields],
        "popupElements": [{"type": "fields"}],
    }


def feature_layer(layer_id: str, title: str, item: dict[str, str], drawing: dict, popup: dict | None, scene: bool) -> dict:
    layer: dict[str, Any] = {
        "id": layer_id,
        "title": title,
        "layerType": "ArcGISFeatureLayer",
        "itemId": item["id"],
        "url": item["url"].rstrip("/") + "/0",
        "visibility": True,
        "opacity": 1,
        "layerDefinition": {"drawingInfo": drawing},
    }
    if popup:
        layer["popupInfo"] = popup
    if scene:
        layer["elevationInfo"] = {"mode": "onTheGround"}
    return layer


def landcover_layer(item: dict[str, str]) -> dict[str, Any]:
    return {
        "id": "landcover",
        "title": "Land cover (Sentinel-2 10 m)",
        "layerType": "ArcGISImageServiceLayer",
        "itemId": item["id"],
        "url": item["url"],
        "visibility": True,
        "opacity": 0.75,
        "timeAnimation": True,
        "renderingRule": {"rasterFunction": "Cartographic Renderer for Visualization and Analysis"},
    }


def _common_layers(items: dict[str, dict[str, str]], scene: bool) -> list[dict[str, Any]]:
    layers = [landcover_layer(items["landcover"])]
    layers.append(
        feature_layer(
            "districts",
            "Riyadh districts (OSM)",
            items["districts"],
            _districts_drawing(scene),
            _popup("{name_en}", [("name_en", "District"), ("name_ar", "District (Arabic)"), ("area_km2", "Area (km²)")]),
            scene,
        )
    )
    layers.append(
        feature_layer(
            "zoning",
            "Zoning (illustrative)",
            items["zoning"],
            _zoning_drawing(scene),
            _popup(
                "{zone_name} ({parcel_id})",
                [
                    ("zone_name", "Zone"),
                    ("max_far", "Max FAR"),
                    ("max_height_m", "Max height (m)"),
                    ("min_setback_m", "Min setback (m)"),
                    ("plot_area_m2", "Plot area (m²)"),
                    ("notice", "Notice"),
                ],
            ),
            scene,
        )
    )
    return layers


def build_webmap(items: dict[str, dict[str, str]], basemap: dict[str, Any]) -> dict[str, Any]:
    growth = items["growth_table"]
    return {
        "operationalLayers": _common_layers(items, scene=False),
        "tables": [{"id": "growth", "title": "Built-up area by district", "itemId": growth["id"], "url": growth["url"].rstrip("/") + "/0"}],
        "baseMap": basemap,
        "spatialReference": WEB_MERCATOR,
        "initialState": {"viewpoint": {"targetGeometry": riyadh_extent()}},
        "authoringApp": "urban-digital-twin-growth-explorer",
        "authoringAppVersion": "0.1",
        "version": "2.31",
    }


def build_webscene(items: dict[str, dict[str, str]], basemap: dict[str, Any]) -> dict[str, Any]:
    layers: list[dict[str, Any]] = []
    if "buildings" in items:
        layers.append(
            {
                "id": "buildings",
                "title": "OpenStreetMap 3D Buildings",
                "layerType": "ArcGISSceneServiceLayer",
                "itemId": items["buildings"]["id"],
                "url": items["buildings"]["url"].rstrip("/") + "/layers/0",
                "visibility": True,
            }
        )
    layers.extend(_common_layers(items, scene=True))
    if "bim" in items:
        layers.append(
            {
                "id": "bim",
                "title": "BIM sample building",
                "layerType": "BuildingSceneLayer",
                "itemId": items["bim"]["id"],
                "url": items["bim"]["url"].rstrip("/") + "/layers/0",
                "visibility": True,
            }
        )
    cx, cy = to_web_mercator(*RIYADH_CENTRE)
    return {
        "operationalLayers": layers,
        "baseMap": basemap,
        "ground": {
            "layers": [
                {
                    "id": "terrain",
                    "title": "Terrain3D",
                    "layerType": "ArcGISTiledElevationServiceLayer",
                    "url": TERRAIN_URL,
                    "visibility": True,
                }
            ],
            "navigationConstraint": {"type": "stayAbove"},
            "surfaceColor": [235, 225, 205],
        },
        "heightModelInfo": {"heightModel": "gravity_related_height", "heightUnit": "meter"},
        "spatialReference": WEB_MERCATOR,
        "viewingMode": "global",
        "initialState": {
            "environment": {
                "lighting": {"type": "sun", "datetime": 1781946000000, "displayUTCOffset": 3, "directShadowsEnabled": True},
                "atmosphereEnabled": True,
                "starsEnabled": False,
            },
            "viewpoint": {
                "camera": {
                    "position": {"x": cx, "y": cy - 16_000, "z": 9_000, "spatialReference": WEB_MERCATOR},
                    "heading": 0,
                    "tilt": 60,
                }
            },
        },
        "authoringApp": "urban-digital-twin-growth-explorer",
        "authoringAppVersion": "0.1",
        "version": "1.33",
    }
