"""Copy the web scene, web map and their hosted dependencies from one org to another.

Uses ``gis.content.clone_items()``, which follows the web scene / web map JSON to clone the
hosted layers they reference and remaps the item IDs. Living Atlas items (land cover,
OSM 3D buildings) are public and are referenced, not copied.

Source and target credentials come from env vars or prompts, never files:

    SRC_PORTAL_URL / SRC_USERNAME / SRC_PASSWORD   (or --src-auth pro)
    TGT_PORTAL_URL / TGT_USERNAME / TGT_PASSWORD   (or --tgt-auth prompt)

    python scripts/clone_to_org.py --src-auth pro --tgt-auth prompt [--folder "Urban Digital Twin"]

Writes content-manifest.<target-host>.json and .env.generated for the target org.

Hosted scene layers (the BIM building scene layer) are not reliably cloned by clone_items;
if the BIM item is missing in the target, re-publish it from source (docs/BIM-PUBLISHING.md)
and set VITE_BIM_LAYER_ID. Feature layers and tables clone with their data (copy_data=True).
"""

from __future__ import annotations

import argparse
import sys
from urllib.parse import urlparse

from _common import ROOT, connect, is_item_id, read_manifest, write_generated_env, write_manifest
from publish_content import lock_down, make_public

CLONED_KEYS = ("webscene", "webmap")
HOSTED_KEYS = ("districts", "zoning", "growth_table", "bim")
REFERENCED_KEYS = ("landcover", "buildings")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src-auth", default="auto", choices=["auto", "pro", "env", "prompt"])
    parser.add_argument("--tgt-auth", default="auto", choices=["auto", "pro", "env", "prompt"])
    parser.add_argument("--folder", default="Urban Digital Twin")
    args = parser.parse_args()

    manifest = read_manifest()
    items = manifest.get("items", {})
    if not all(is_item_id(items.get(k, {}).get("id")) for k in CLONED_KEYS):
        sys.exit("content-manifest.json must list the source webscene and webmap (run publish_content.py first).")

    print("Source org:")
    src = connect(args.src_auth, prefix="SRC")
    print("Target org:")
    tgt = connect(args.tgt_auth, prefix="TGT")
    if src.url.rstrip("/") == tgt.url.rstrip("/"):
        sys.exit("Source and target are the same org.")

    source_items = [src.content.get(items[k]["id"]) for k in CLONED_KEYS]
    if items.get("bim", {}).get("id"):
        source_items.append(src.content.get(items["bim"]["id"]))
    source_items = [i for i in source_items if i is not None]
    print(f"Cloning {len(source_items)} container items and their dependencies (copy_data=True)...")
    if tgt.content.folders.get(args.folder) is None:
        tgt.content.folders.create(args.folder)
    cloned = tgt.content.clone_items(
        items=source_items,
        folder=args.folder,
        copy_data=True,
        search_existing_items=True,
    )
    by_source = {}
    for new in cloned:
        # clone_items tags each clone with source-<id> in typeKeywords.
        source_id = next((kw[7:] for kw in new.typeKeywords if kw.startswith("source-")), None)
        by_source[source_id] = new

    target_items: dict[str, dict] = {k: items[k] for k in REFERENCED_KEYS if k in items}
    missing = []
    for key in CLONED_KEYS + HOSTED_KEYS:
        ref = items.get(key)
        if not ref:
            continue
        new = by_source.get(ref["id"])
        if new is None:
            missing.append(key)
            continue
        if key in ("districts", "zoning", "growth_table"):
            lock_down(new)
        make_public(new)
        target_items[key] = {"id": new.id, "title": new.title, "type": new.type, "url": new.url or ""}
        print(f"  {key}: cloned")

    host = urlparse(tgt.url).hostname or "target"
    out = {"items": target_items, "portal": tgt.url, "owner": tgt.users.me.username, "cloned_from": src.url}
    write_manifest(out, ROOT / f"content-manifest.{host}.json")
    write_generated_env(out, tgt.url)
    if missing:
        print("Not cloned (see docs/MOVE-TO-ANOTHER-ORG.md, fallback: publish_content.py in the target org):")
        for key in missing:
            print(f"  - {key}")
        return 2
    print("Clone complete. Next: create the API key in the target org, then run validate_content.py.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
