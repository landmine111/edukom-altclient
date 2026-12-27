# Kompas browser extension

A Manifest V3 browser extension for Chromium and Firefox that turns `https://ucenik.edukom.org` into the Kompas student experience. Everything runs locally in the browser: no Kompas server is involved, and the extension only talks to Edukom using the session created by the normal Edukom sign-in.

Created by [Bosnianlandmine](https://github.com/landmine111).

## Contents

- `extension/` — Chromium MV3 build folder to load unpacked, plus the shared extension source (`core/`, `overrides/`).
- `extension-firefox/` — Firefox MV3 build folder.
- `dist/kompas-firefox-0.4.3.xpi` — packaged Firefox build.

## Install

### Chromium browsers

1. Open `edge://extensions` or `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the `extension/` folder.
3. Open `https://ucenik.edukom.org` and sign in normally; the Kompas overlay appears automatically.
4. The toolbar icon opens the standalone cached app.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and select `extension-firefox/manifest.json` or `dist/kompas-firefox-0.4.3.xpi`.
3. Open `https://ucenik.edukom.org` and sign in normally.

Temporary add-ons disappear when Firefox closes. For a permanent unsigned install, use Firefox Developer Edition or ESR with `xpinstall.signatures.required` set to `false`, or submit the XPI to addons.mozilla.org for signing.

See [`extension/README.md`](extension/README.md) for features, permissions and details.
