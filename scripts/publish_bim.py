"""Build and publish the sample BIM building scene layer (needs ArcGIS Pro's Python: arcpy).

Source: buildingSMART International "Simple-Scene" IFC 4 sample (Architecture, Structural, HVAC),
CC BY 4.0. The files are downloaded to data/bim/source (git-ignored), relocated to Riyadh by
rewriting their IfcMapConversion (UTM 38N), converted with arcpy and published as a hosted
building scene layer. The web scene is then rebuilt to include it.

Credit use: storage only (the scene layer package is about 1 to 3 MB).

    python scripts/publish_bim.py [--auth pro|env|prompt] [--skip-publish]
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

import requests

from _common import DATA, connect, item_ref_from, read_manifest, write_generated_env, write_manifest
from geo_helpers import local_m_to_lonlat
from scene_json import TERRAIN_URL, build_webscene

SOURCE_BASE = "https://raw.githubusercontent.com/buildingSMART/Sample-Test-Files/main/IFC%204.0.2.1%20(IFC%204%20ADD2%20TC1)/Simple-Scene/"
FILES = ("Building-Architecture.ifc", "Building-Structural.ifc", "Building-Hvac.ifc")
BIM_DIR = DATA / "bim"
SOURCE_DIR = BIM_DIR / "source"
WORK_DIR = BIM_DIR / "work"
TARGET_EPSG = 32638  # WGS 84 / UTM zone 38N (Riyadh)

# Placement: 520 m east of the illustrative zoning grid, so it does not overlap test parcels.
GRID_ORIGIN = (46.6105, 24.7955)
OFFSET_EAST_M, OFFSET_NORTH_M = 520.0, 0.0

MAP_CONVERSION = re.compile(r"(IFCMAPCONVERSION\(#\d+,#\d+,)([-\d.E+]+),([-\d.E+]+),([-\d.E+]+),")
PROJECTED_CRS = re.compile(r"IFCPROJECTEDCRS\('EPSG:\d+','[^']*'")


def download_sources() -> None:
    SOURCE_DIR.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        path = SOURCE_DIR / name
        if path.exists() and path.stat().st_size > 0:
            continue
        print(f"Downloading {name} (buildingSMART, CC BY 4.0)")
        resp = requests.get(SOURCE_BASE + name, timeout=120)
        resp.raise_for_status()
        path.write_bytes(resp.content)


def ground_height(lon: float, lat: float) -> float:
    """Terrain height at the site from the public Terrain3D service (identify uses no credits)."""
    params = {
        "geometry": json.dumps({"x": lon, "y": lat, "spatialReference": {"wkid": 4326}}),
        "geometryType": "esriGeometryPoint",
        "returnGeometry": "false",
        "returnCatalogItems": "false",
        "f": "json",
    }
    value = requests.get(f"{TERRAIN_URL}/identify", params=params, timeout=60).json().get("value")
    return float(value)


def relocate_ifc(text: str, easting: float, northing: float, height: float) -> str:
    """Rewrite the projected CRS and map-conversion origin; keep rotation and unit scale."""
    if not MAP_CONVERSION.search(text) or not PROJECTED_CRS.search(text):
        raise ValueError("IFC has no IfcMapConversion/IfcProjectedCRS to relocate")
    text = PROJECTED_CRS.sub(f"IFCPROJECTEDCRS('EPSG:{TARGET_EPSG}','EPSG:{TARGET_EPSG} - WGS 84 / UTM zone 38N'", text, count=1)
    return MAP_CONVERSION.sub(lambda m: f"{m.group(1)}{easting:.4f},{northing:.4f},{height:.3f},", text, count=1)


PACKAGE_STEP = r"""
import sys, arcpy
arcpy.env.overwriteOutput = True
layer = arcpy.management.MakeBuildingLayer(sys.argv[1], "SampleBuildingLayer").getOutput(0)
arcpy.management.CreateBuildingSceneLayerPackage(layer, sys.argv[2], arcpy.SpatialReference(4326))
"""

MANUAL_STEP = """
Create Building Scene Layer Package crashed in standalone arcpy (known issue seen on Pro 3.6.2:
"Fatal Python error: InitDatetime"). Everything before it succeeded. Finish in ArcGIS Pro:

  1. Open ArcGIS Pro > any project > Catalog > add folder connection to data/bim/work.
  2. Drag bim.gdb > SampleBuilding into a local scene (this makes the building layer).
  3. Run the tool Create Building Scene Layer Package:
       Input Dataset:        SampleBuilding (the building layer)
       Output:               data/bim/work/sample_building.slpk
       Coordinate System:    GCS_WGS_1984 (WKID 4326)
  4. Back here, run:  python scripts/publish_bim.py --from-slpk data/bim/work/sample_building.slpk
"""


def prepare_geodatabase() -> Path:
    """Relocate the IFC files and convert them to a building feature dataset (in-process)."""
    import arcpy
    from pyproj import Transformer

    lon, lat = local_m_to_lonlat(OFFSET_EAST_M, OFFSET_NORTH_M, *GRID_ORIGIN)
    easting, northing = Transformer.from_crs(4326, TARGET_EPSG, always_xy=True).transform(lon, lat)
    height = ground_height(lon, lat)
    print(f"Placing BIM at {lon:.5f}, {lat:.5f} (UTM {easting:.1f}, {northing:.1f}), ground {height:.1f} m")

    if WORK_DIR.exists():
        shutil.rmtree(WORK_DIR)
    WORK_DIR.mkdir(parents=True)
    relocated = []
    for name in FILES:
        text = (SOURCE_DIR / name).read_text(encoding="utf-8", errors="replace")
        out = WORK_DIR / name
        out.write_text(relocate_ifc(text, easting, northing, height), encoding="utf-8")
        relocated.append(str(out))

    arcpy.env.overwriteOutput = True
    gdb = WORK_DIR / "bim.gdb"
    arcpy.management.CreateFileGDB(str(WORK_DIR), "bim.gdb")
    sr = arcpy.SpatialReference(TARGET_EPSG)
    print("BIM File To Geodatabase...")
    arcpy.conversion.BIMFileToGeodatabase(relocated, str(gdb), "SampleBuilding", sr)
    return gdb / "SampleBuilding"


def build_package() -> Path | None:
    import subprocess

    dataset = prepare_geodatabase()
    slpk = WORK_DIR / "sample_building.slpk"
    print("Make Building Layer + Create Building Scene Layer Package (separate process)...")
    # Run in a child process: if the packaging tool crashes the interpreter, this script survives.
    result = subprocess.run([sys.executable, "-c", PACKAGE_STEP, str(dataset), str(slpk)], capture_output=True, text=True, cwd=WORK_DIR)
    if result.returncode != 0 or not slpk.exists():
        tail = (result.stderr or result.stdout).strip().splitlines()[-3:]
        print("\n".join(tail), file=sys.stderr)
        print(MANUAL_STEP, file=sys.stderr)
        return None
    print(f"Package: {slpk.name} ({slpk.stat().st_size / 1e6:.1f} MB)")
    return slpk


def publish(slpk: Path, auth: str) -> None:
    from publish_content import TAGS, ensure_folder, make_public

    gis = connect(auth)
    manifest = read_manifest()
    items = manifest.setdefault("items", {})
    folder = ensure_folder(gis, "Urban Digital Twin")
    props = {
        "title": "Sample building (BIM, buildingSMART)",
        "type": "Scene Package",
        "tags": ",".join(TAGS + ["BIM", "IFC"]),
        "snippet": "buildingSMART Simple-Scene IFC 4 sample relocated to Riyadh for demonstration.",
        "accessInformation": "© buildingSMART International Ltd. (CC BY 4.0). Relocated to Riyadh for demonstration.",
        "licenseInfo": "Creative Commons Attribution 4.0 International. https://creativecommons.org/licenses/by/4.0/",
    }
    print("Uploading scene layer package...")
    package = folder.add(props, file=str(slpk)).result()
    print("Publishing building scene layer...")
    service = package.publish()
    service.update(item_properties={k: v for k, v in props.items() if k != "type"})
    make_public(service)
    items["bim_source"] = item_ref_from(package)
    items["bim"] = item_ref_from(service)

    webscene_ref = items.get("webscene")
    if webscene_ref:
        webscene = gis.content.get(webscene_ref["id"])
        basemap = {k: v for k, v in gis.properties["defaultBasemap"].items() if k in ("baseMapLayers", "title")}
        webscene.update(data=json.dumps(build_webscene(items, basemap)))
        print("Web scene updated with the BIM layer")
    write_manifest(manifest)
    write_generated_env(manifest, gis.url)
    print(f"Set VITE_BIM_LAYER_ID={service.id}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--auth", default="auto", choices=["auto", "pro", "env", "prompt"])
    parser.add_argument("--skip-publish", action="store_true", help="build the .slpk only")
    parser.add_argument("--from-slpk", type=Path, help="publish an existing .slpk made in ArcGIS Pro")
    args = parser.parse_args()
    if args.from_slpk:
        slpk: Path | None = args.from_slpk
        if not slpk.exists():
            print(f"{slpk} not found", file=sys.stderr)
            return 1
    else:
        download_sources()
        try:
            slpk = build_package()
        except Exception as exc:  # arcpy raises ExecuteError with licence details
            print(f"Preparing the BIM geodatabase failed: {exc}", file=sys.stderr)
            print("Follow docs/BIM-PUBLISHING.md to run the same steps in ArcGIS Pro.", file=sys.stderr)
            return 1
        if slpk is None:
            return 2
    if not args.skip_publish:
        publish(slpk, args.auth)
    return 0


if __name__ == "__main__":
    sys.exit(main())
