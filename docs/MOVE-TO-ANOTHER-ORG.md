# Move to another ArcGIS org

Target: about an hour of work, no code changes. Only env vars and script runs change.

Use the ArcGIS Pro Python environment for the scripts:

```powershell
$py = 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe'
```

## Checklist

1. **Copy the content** (choose A, or B if A reports anything missing).

   **A. Clone** (web scene, web map and their hosted layers, with data):

   ```powershell
   $env:SRC_PORTAL_URL = 'https://grel.maps.arcgis.com'; $env:TGT_PORTAL_URL = 'https://<new-org>.maps.arcgis.com'
   ```

   ```powershell
   & $py scripts\clone_to_org.py --src-auth pro --tgt-auth prompt
   ```

   This writes `content-manifest.<new-host>.json` and `.env.generated` for the new org. Exit code 2 means some items were not cloned; the script lists them.

   **B. Re-publish from source** (always works; the source data is in `data/processed/`):

   ```powershell
   $env:ARCGIS_PORTAL_URL = 'https://<new-org>.maps.arcgis.com'
   ```

   ```powershell
   & $py scripts\publish_content.py --auth prompt --replace
   ```

   ```powershell
   & $py scripts\publish_bim.py --auth prompt
   ```

2. **Create a new API key in the new org** with the Vercel domain and `http://localhost:5173` as referrers. Follow [DEPLOY.md, step 3](DEPLOY.md#3-create-the-api-key).
3. **Update env vars:** copy the values from `.env.generated` into `.env.local` and into Vercel (Production and Preview), and add the new `VITE_ARCGIS_API_KEY`. `VITE_PORTAL_URL` must be the new org's URL.
4. **Validate:**

   ```powershell
   & $py scripts\validate_content.py
   ```

   ```powershell
   & $py scripts\smoke_test_org.py
   ```

5. **Redeploy:** Vercel > Deployments > **Redeploy** (env vars are baked in at build time).

## What clones and what does not

| Content | `clone_to_org.py` | Fallback |
| --- | --- | --- |
| Web scene, web map | cloned, IDs remapped | `publish_content.py` |
| Hosted feature layers and table | cloned with data (`copy_data=True`), then made read-only and public | `publish_content.py` |
| Living Atlas land cover, OSM 3D buildings, Terrain3D | referenced, not copied (public, same for every org) | none needed |
| Building scene layer (BIM) | not reliably cloned by `clone_items` (hosted scene layers) | `publish_bim.py` (downloads the IFC, rebuilds and publishes) or `publish_bim.py --from-slpk data\bim\work\sample_building.slpk` |

**Test status:** `clone_to_org.py` has not been run against a second org, because only one org was available while building this. Same-org cloning was not attempted, to avoid filling the org with duplicate items. Treat path A as best effort and path B as the guaranteed route. `smoke_test_org.py` tells you which one worked.

## Why no code changes are needed

- Every org-specific value comes from env vars through `src/config` (validated at startup).
- Layers are found in the web scene and web map by portal item ID, never by URL.
- `npm run check:portability` (also a unit test and a CI step) fails the build if an org hostname, 32-character item ID, `services*.arcgis.com` URL or API key appears anywhere outside `.env.example` and the docs.
