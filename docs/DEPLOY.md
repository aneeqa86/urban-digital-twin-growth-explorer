# Deploy to Vercel

The app is a static Vite build. There is no server code, no deploy workflow and no Vercel CLI. You create and deploy the Vercel project yourself.

## 1. Create the project

1. Vercel dashboard > **Add New…** > **Project** > import `aneeqa86/urban-digital-twin-growth-explorer`.
2. Build settings (`vercel.json` already sets these; confirm them in the UI):

| Setting | Value |
| --- | --- |
| Framework preset | Other (or Vite) |
| Root directory | `./` |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js version | 22.x or 24.x |

`vercel.json` adds an SPA rewrite to `index.html` (assets excluded), long-lived caching for `/assets/*`, and security headers (CSP, HSTS, frame denial, nosniff, referrer and permissions policies).

## 2. Environment variables

Vercel > Project > **Settings** > **Environment Variables**. Add each one for **Production** and **Preview**. The values for the current org are in `.env.generated` (git-ignored, written by `scripts/publish_content.py`) and are also listed in [STATUS.md](../STATUS.md).

| Variable | Required | Value |
| --- | --- | --- |
| `VITE_PORTAL_URL` | yes | `https://grel.maps.arcgis.com` |
| `VITE_ARCGIS_API_KEY` | recommended | the key from step 3 |
| `VITE_WEBSCENE_ID` | yes | web scene item ID |
| `VITE_WEBMAP_ID` | yes | web map item ID |
| `VITE_ZONING_LAYER_ID` | yes | zoning feature layer item ID |
| `VITE_DISTRICTS_LAYER_ID` | yes | districts feature layer item ID |
| `VITE_GROWTH_TABLE_ID` | yes | built-up statistics table item ID |
| `VITE_LANDCOVER_LAYER_ID` | yes | Living Atlas land cover (same value as `.env.example`) |
| `VITE_BIM_LAYER_ID` | no | building scene layer item ID; empty hides the BIM panel |
| `VITE_DEFAULT_LOCALE` | no | `en` or `ar` (default `en`) |

Vite inlines `VITE_*` values at build time, so **redeploy after changing any of them**. A missing required variable shows a "Configuration needed" screen listing exactly which ones.

## 3. Create the API key

All of the app's content is shared publicly, so it loads without a key. A referrer-restricted key is still recommended: it is required if you later make items private or switch to the basemap styles service. The ArcGIS API for Python 2.4 only creates legacy-style keys, which Esri has retired, so create the key in the portal:

1. Sign in to `https://grel.maps.arcgis.com` > **Content** > **My content** > **New item** > **Developer credentials**.
2. Choose **API key credentials** > **Next**.
3. **Expiration:** up to one year. Note the date and regenerate before it expires.
4. **Referrers** (one per line):
   - `https://<your-project>.vercel.app`
   - `https://<your-custom-domain>` (if any)
   - `http://localhost:5173`
5. **Privileges:** under **Location services**, tick **Basemaps**. Nothing else is needed: no geocoding, routing or analysis.
6. **Item access:** add the web scene, web map, zoning layer, districts layer, built-up table and BIM layer. This is only required if the items are not public, but it keeps the key working if they are made private later.
7. **Title:** `Urban Digital Twin – Vercel`. Tags: `urban-digital-twin-growth-explorer`.
8. **Next** > **Generate the key** > copy it. It is shown only once.
9. Paste it into Vercel as `VITE_ARCGIS_API_KEY` and redeploy. Never commit it.

## 4. Verify

Locally, with the same env values in `.env.local` (including the key):

```powershell
& 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\validate_content.py
```

```powershell
& 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\smoke_test_org.py
```

Both print a pass/fail line per check and exit non-zero on any failure.
