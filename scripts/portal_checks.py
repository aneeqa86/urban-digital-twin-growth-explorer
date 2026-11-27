"""Read-only portal checks shared by validate_content.py and smoke_test_org.py.

Uses plain REST calls (``requests``) so it runs anywhere, with no arcgis package needed. Each check
is made anonymously (what a public visitor sees) and, if given, with the API key (what the
deployed app sees).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import requests

TIMEOUT = 60
HEADERS = {"User-Agent": "urban-digital-twin-growth-explorer/0.1 (content check)"}
WRITE_CAPABILITIES = {"Create", "Update", "Delete", "Editing", "Sync"}


@dataclass
class Check:
    name: str
    ok: bool
    detail: str = ""


@dataclass
class Report:
    checks: list[Check] = field(default_factory=list)

    def add(self, name: str, ok: bool, detail: str = "") -> bool:
        self.checks.append(Check(name, ok, detail))
        return ok

    @property
    def failed(self) -> list[Check]:
        return [c for c in self.checks if not c.ok]

    def print(self) -> None:
        for c in self.checks:
            print(f"  [{'PASS' if c.ok else 'FAIL'}] {c.name}" + (f": {c.detail}" if c.detail else ""))
        print(f"{len(self.checks) - len(self.failed)}/{len(self.checks)} checks passed")


def _get(url: str, token: str | None = None, **params) -> dict:
    params = {"f": "json", **params}
    if token:
        params["token"] = token
    resp = requests.get(url, params=params, timeout=TIMEOUT, headers=HEADERS)
    resp.raise_for_status()
    return resp.json()


def get_item(portal: str, item_id: str, token: str | None = None) -> dict:
    return _get(f"{portal.rstrip('/')}/sharing/rest/content/items/{item_id}", token)


def get_item_data(portal: str, item_id: str, token: str | None = None) -> dict:
    return _get(f"{portal.rstrip('/')}/sharing/rest/content/items/{item_id}/data", token)


def check_item(report: Report, portal: str, label: str, item_id: str, api_key: str | None, must_be_public: bool) -> dict | None:
    """Item resolves, has the expected sharing, its service answers, and the API key can read it."""
    try:
        anon = get_item(portal, item_id)
    except requests.RequestException as exc:
        report.add(f"{label} resolves", False, str(exc))
        return None
    if "error" in anon:
        report.add(f"{label} resolves anonymously", not must_be_public, anon["error"].get("message", ""))
        item = None
    else:
        item = anon
        report.add(f"{label} resolves", True, f"{item.get('title')} ({item.get('type')})")
        if must_be_public:
            report.add(f"{label} is public", item.get("access") == "public", f"access={item.get('access')}")
    if api_key:
        with_key = get_item(portal, item_id, api_key)
        report.add(f"{label} readable with API key", "error" not in with_key, with_key.get("error", {}).get("message", ""))
        item = item or (with_key if "error" not in with_key else None)
    if item and item.get("url"):
        check_service(report, label, item["url"], api_key)
    return item


def check_service(report: Report, label: str, url: str, api_key: str | None) -> None:
    try:
        info = _get(url, api_key)
        report.add(f"{label} service responds", "error" not in info, info.get("error", {}).get("message", ""))
        if "/FeatureServer" in url and "capabilities" in info:
            writable = sorted(set(info["capabilities"].replace(" ", "").split(",")) & WRITE_CAPABILITIES)
            report.add(f"{label} is read-only", not writable, f"capabilities={info['capabilities']}")
    except requests.RequestException as exc:
        report.add(f"{label} service responds", False, str(exc))
