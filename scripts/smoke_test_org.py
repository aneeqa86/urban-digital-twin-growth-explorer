"""Smoke-test an org after publishing or moving: the web scene opens, every layer in it resolves,
sharing is public where it must be, and the API key can read each item.

    python scripts/smoke_test_org.py [--manifest content-manifest.json] [--portal URL] [--api-key KEY]

Defaults come from the app env (.env.local / .env.generated) and content-manifest.json.
Optional: --auth pro|env|prompt also checks ownership and folder with the ArcGIS API for Python.
Read-only, no credits used.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from _common import MANIFEST_PATH, MUST_BE_PUBLIC, connect, is_item_id, load_env, read_manifest
from portal_checks import Report, check_item, check_service, get_item_data


def check_container(report: Report, portal: str, label: str, item_id: str, api_key: str | None, public_ids: set[str]) -> None:
    item = check_item(report, portal, label, item_id, api_key, must_be_public=True)
    if not item:
        return
    data = get_item_data(portal, item_id, api_key)
    layers = data.get("operationalLayers", []) + data.get("tables", [])
    report.add(f"{label} has layers", bool(layers), f"{len(layers)} layers/tables")
    for layer in layers:
        name = f"{label} > {layer.get('title', layer.get('id'))}"
        if layer.get("itemId"):
            check_item(report, portal, name, layer["itemId"], api_key, must_be_public=layer["itemId"] in public_ids)
        elif layer.get("url"):
            check_service(report, name, layer["url"], api_key)
        else:
            report.add(name, False, "layer has neither itemId nor url")
    for ground in data.get("ground", {}).get("layers", []):
        if ground.get("url"):
            check_service(report, f"{label} > ground {ground.get('title')}", ground["url"], None)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=MANIFEST_PATH)
    parser.add_argument("--portal")
    parser.add_argument("--api-key")
    parser.add_argument("--auth", choices=["pro", "env", "prompt"], help="also verify ownership with the Python API")
    args = parser.parse_args()

    env = load_env()
    manifest = read_manifest(args.manifest)
    items = manifest.get("items", {})
    portal = args.portal or env.get("VITE_PORTAL_URL") or manifest.get("portal")
    api_key = args.api_key or env.get("VITE_ARCGIS_API_KEY") or None
    webscene = items.get("webscene", {}).get("id") or env.get("VITE_WEBSCENE_ID")
    webmap = items.get("webmap", {}).get("id") or env.get("VITE_WEBMAP_ID")
    if not portal or not is_item_id(webscene):
        print("Need a portal URL and a web scene ID (manifest or VITE_WEBSCENE_ID).")
        return 1

    public_ids = {v["id"] for k, v in items.items() if k in MUST_BE_PUBLIC and is_item_id(v.get("id"))}
    report = Report()
    print(f"Smoke-testing {portal} ({'with' if api_key else 'without'} API key)")
    check_container(report, portal, "Web scene", webscene, api_key, public_ids)
    if is_item_id(webmap):
        check_container(report, portal, "Web map", webmap, api_key, public_ids)

    if args.auth:
        gis = connect(args.auth, portal_url=portal)
        me = gis.users.me.username
        for key in MUST_BE_PUBLIC:
            ref = items.get(key)
            if ref and is_item_id(ref.get("id")):
                item = gis.content.get(ref["id"])
                report.add(f"{key} owned in this org", item is not None and item.owner == me, getattr(item, "owner", "missing"))

    report.print()
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
