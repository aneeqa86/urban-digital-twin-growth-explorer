# BIM publishing

The BIM layer is the buildingSMART "Simple-Scene" IFC 4 sample (CC BY 4.0), published as a hosted **building scene layer** and added to the web scene. It is already published in the current org. This page explains how it was made and how to redo it.

## Scripted path (what ran)

```powershell
& 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\publish_bim.py --auth pro
```

The script:

1. Downloads `Building-Architecture.ifc`, `Building-Structural.ifc` and `Building-Hvac.ifc` from buildingSMART's GitHub into `data/bim/source/` (git-ignored).
2. Relocates copies to Riyadh. It rewrites `IfcProjectedCRS` to EPSG:32638 (UTM 38N) and the `IfcMapConversion` origin to a point 520 m east of the zoning grid, at the ground height from the public Terrain3D service. Rotation and the millimetre scale are kept.
3. Runs `arcpy.conversion.BIMFileToGeodatabase` (all three files into one building feature dataset, `data/bim/work/bim.gdb/SampleBuilding`).
4. Runs `arcpy.management.MakeBuildingLayer` and `arcpy.management.CreateBuildingSceneLayerPackage` (WGS 84) in a **child process**. On Pro 3.6.2, `CreateBuildingSceneLayerPackage` sometimes crashes a standalone interpreter with `Fatal Python error: InitDatetime`; the same call succeeds as `python -c` in a fresh process, and a crash no longer kills the script.
5. Uploads the 0.55 MB `.slpk`, publishes it as a hosted scene layer, makes it public, records it in `content-manifest.json`, rebuilds the web scene JSON with the BIM layer, and writes `VITE_BIM_LAYER_ID` to `.env.generated`.

Licensing: ArcGIS Pro Basic (ArcView) was enough. No extension was needed for these three tools on this machine.

## Manual path in ArcGIS Pro (if the packaging step fails)

The script prints these steps if the child process fails.

1. Run `publish_bim.py --skip-publish` once, so `data/bim/work/bim.gdb/SampleBuilding` exists.
2. Open ArcGIS Pro and create a **Local Scene** in any project.
3. In **Catalog**, add a folder connection to `D:\Urban Digital Twin & Growth Explorer\data\bim\work`. Drag `bim.gdb` > `SampleBuilding` into the scene. Pro creates a building layer.
4. **Analysis** > **Tools** > search for **Create Building Scene Layer Package**:
   - Input Dataset: the `SampleBuilding` building layer
   - Output Scene Layer Package: `D:\Urban Digital Twin & Growth Explorer\data\bim\work\sample_building.slpk`
   - Output Coordinate System: `GCS_WGS_1984` (WKID 4326)
   - Texture Optimization: Desktop
5. Run it, then publish from Python:

   ```powershell
   & 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\publish_bim.py --from-slpk data\bim\work\sample_building.slpk --auth pro
   ```

   Or in Pro: **Catalog** > right-click the `.slpk` > **Share Package** > ArcGIS Online, then publish the resulting Scene Package item as a hosted layer and share it publicly.
6. Put the hosted scene layer's item ID in `VITE_BIM_LAYER_ID` and redeploy.

## Using a different model

Any IFC or Revit model works if it is georeferenced (IFC: `IfcMapConversion`; Revit: shared coordinates, or a `.prj` and world file next to the file). Put the files in `data/bim/source/`, adjust `FILES` and the placement constants at the top of `scripts/publish_bim.py`, and record the model's licence in `DATA-SOURCES.md`. Large models stay out of git (`*.ifc`, `*.rvt` and `*.slpk` are git-ignored).
