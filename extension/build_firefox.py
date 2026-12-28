#!/usr/bin/env python3
"""Build extension-firefox/ and dist/kompas-firefox-<version>.xpi.

Run: python extension/build_firefox.py
"""

from __future__ import annotations

import json
import shutil
import sys
import zipfile
from pathlib import Path

EXT = Path(__file__).resolve().parent
ROOT = EXT.parent
FF = ROOT / "extension-firefox"
DIST = ROOT / "dist"

if str(EXT) not in sys.path:
    sys.path.insert(0, str(EXT))
import build as chrome_build  # noqa: E402

GECKO_ID = "kompas@example.com"


def build_firefox() -> tuple[Path, Path]:
    chrome_build.build_app()
    if FF.exists():
        shutil.rmtree(FF, ignore_errors=True)
    FF.mkdir(parents=True)
    for name in ("app", "core", "icons"):
        shutil.copytree(EXT / name, FF / name)
    for name in ("content.js", "content.css", "background.js"):
        shutil.copy2(EXT / name, FF / name)

    chrome_manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    ff_manifest = {
        "manifest_version": 3,
        "name": chrome_manifest["name"],
        "version": chrome_manifest["version"],
        "description": chrome_manifest["description"],
        "homepage_url": chrome_manifest["homepage_url"],
        "developer": {"name": "Bosnianlandmine", "url": "https://github.com/landmine111"},
        "icons": chrome_manifest["icons"],
        "action": chrome_manifest["action"],
        "browser_specific_settings": {
            "gecko": {
                "id": GECKO_ID,
                "strict_min_version": "142.0",
                "data_collection_permissions": {"required": ["none"]},
            }
        },
        "background": {"scripts": ["background.js"]},
        "content_scripts": chrome_manifest["content_scripts"],
        "host_permissions": chrome_manifest["host_permissions"],
        "web_accessible_resources": chrome_manifest["web_accessible_resources"],
    }
    (FF / "manifest.json").write_text(json.dumps(ff_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="")

    DIST.mkdir(exist_ok=True)
    for old in DIST.glob("kompas-firefox-*.xpi"):
        old.unlink()
    xpi = DIST / f"kompas-firefox-{chrome_manifest['version']}.xpi"
    with zipfile.ZipFile(xpi, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(FF.rglob("*")):
            if path.is_file():
                zf.write(path, path.relative_to(FF).as_posix())
    return FF, xpi


def main() -> int:
    ff, xpi = build_firefox()
    print("Built Firefox extension into", ff)
    print("Packaged XPI:", xpi)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
