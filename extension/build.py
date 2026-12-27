#!/usr/bin/env python3
"""Build the Chromium extension app bundle from web/ and extension/overrides/.

Run: python extension/build.py
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path

EXT = Path(__file__).resolve().parent
ROOT = EXT.parent
WEB = ROOT / "web"
APP = EXT / "app"
STATIC = APP / "static"
OVERRIDES = EXT / "overrides"


def copy_tree(src: Path, dst: Path) -> None:
    if dst.exists():
        shutil.rmtree(dst, ignore_errors=True)
    shutil.copytree(src, dst)


def build_app() -> Path:
    APP.mkdir(parents=True, exist_ok=True)
    for name in ("css", "fonts"):
        copy_tree(WEB / name, STATIC / name)
    # Copy shared JS; api.js is replaced with the extension adapter below.
    js_dst = STATIC / "js"
    if js_dst.exists():
        shutil.rmtree(js_dst, ignore_errors=True)
    shutil.copytree(WEB / "js", js_dst)
    # Point the extension API adapter at core/ after copying.
    api_src = (EXT / "core" / "api.js").read_text(encoding="utf-8")
    api_out = re.sub(r"from '\./([^']+)'", r"from '../../../core/\1'", api_src)
    (js_dst / "api.js").write_text(api_out, encoding="utf-8", newline="")
    # Apply extension-only overrides on top of the shared files.
    if OVERRIDES.exists():
        for src in OVERRIDES.rglob("*"):
            if src.is_file():
                dst = STATIC / src.relative_to(OVERRIDES)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
    # Copy icons for the app UI and the manifest.
    copy_tree(WEB / "icons", APP / "icons")
    copy_tree(WEB / "icons", EXT / "icons")
    shutil.copy2(WEB / "favicon.svg", APP / "favicon.svg")
    manifest_txt = (WEB / "manifest.webmanifest").read_text(encoding="utf-8-sig").replace("__BASE__", "/app")
    (APP / "manifest.webmanifest").write_text(manifest_txt, encoding="utf-8", newline="")
    # Replace the inline script with prelude.js; MV3 CSP blocks inline scripts.
    html = (WEB / "index.html").read_text(encoding="utf-8-sig")
    html = html.replace("__BASE__", "/app")
    html = re.sub(
        r"\s*<script>window\.KOMPAS_BASE = \"/app\";</script>",
        '\n  <script type="module" src="/app/prelude.js"></script>',
        html,
    )
    # Fallback if the inline script markup changes.
    if "/app/prelude.js" not in html:
        html = html.replace(
            '<script type="module" src="/app/static/js/app.js',
            '<script type="module" src="/app/prelude.js"></script>\n  <script type="module" src="/app/static/js/app.js',
            1,
        )
    if (STATIC / "css" / "extension.css").exists() and "/app/static/css/extension.css" not in html:
        html = html.replace("</head>", '  <link rel="stylesheet" href="/app/static/css/extension.css">\n</head>', 1)
    (APP / "index.html").write_text(html, encoding="utf-8", newline="")
    return APP


def main() -> int:
    build_app()
    print("Built extension app into", APP)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
