"""Check that every item ID in the app env resolves, is shared correctly and is readable with the API key.

Reads the same variables the web app reads (.env.local / .env.generated / process env).
Read-only, no credits used.

    python scripts/validate_content.py            # anonymous + API key (if VITE_ARCGIS_API_KEY set)
"""

from __future__ import annotations

import sys

from _common import MANIFEST_TO_ENV, MUST_BE_PUBLIC, is_item_id, load_env
from portal_checks import Report, check_item


def main() -> int:
    env = load_env()
    portal = env.get("VITE_PORTAL_URL")
    if not portal:
        print("VITE_PORTAL_URL is not set")
        return 1
    api_key = env.get("VITE_ARCGIS_API_KEY") or None
    report = Report()
    print(f"Validating app env against {portal} ({'with' if api_key else 'without'} API key)")
    for key, var in MANIFEST_TO_ENV.items():
        value = env.get(var, "")
        if key == "bim" and not value:
            report.add(f"{var} (optional)", True, "not set: BIM panel hidden")
            continue
        if not report.add(f"{var} is an item ID", is_item_id(value), value or "missing"):
            continue
        check_item(report, portal, var, value, api_key, must_be_public=key in MUST_BE_PUBLIC)
    report.print()
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
