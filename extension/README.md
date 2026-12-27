# Kompas browser extension

A Manifest V3 extension for Chromium browsers (Chrome, Edge, Brave, Opera,
Vivaldi) and Firefox, version 0.4.4, that turns `https://ucenik.edukom.org` into
the Kompas experience with **no Kompas server involved**.

- The user logs in on Edukom normally (Microsoft sign-in). When a session exists,
  the extension overlays the Kompas UI in the same tab.
- All data (API calls, cache, threads, settings, media cache) stays local in the
  browser (IndexedDB + `localStorage`). The extension only talks to
  `https://ucenik.edukom.org` with the session created by the Edukom login, and
  never stores passwords or sends telemetry.
- A **Classic Edukom** button in Settings / the mobile More sheet reveals the
  normal Edukom page in the same tab; a floating **Kompas** pill switches back.
- Clicking the toolbar icon opens the standalone cached app. Without a session it
  shows a simple screen that opens Edukom for sign-in; the session then appears
  automatically in the extension page.

## Credits

Created by [Bosnianlandmine](https://github.com/landmine111).

## Extension behavior

- **Language and script:** defaults to Serbian in Latin script. Language can be
  English or Serbian. The Script choice (Latinica / Ćirilica) is shown only while
  Serbian is selected: Latin transliterates Cyrillic data from Edukom, Cyrillic
  keeps the original data. Latin is the default when Serbian is chosen.
- **Automatic caching and sync:** every page open starts one background sync and
  caches the result locally. If Edukom is unreachable, cached data is shown
  silently. There are no sync buttons, sync interval settings, offline banners,
  status pills, connection status, or reconnect controls.
- **Settings:** an enriched student card and appearance (theme, language, script
  for Serbian, text size). The student card loads from
  `GET /api/Student/GetStudentWithParents?studentRegisterBookId=<own id>` (synced
  and cached with the other resources) and shows the student's full name, status,
  email, class and group, programme, school year, date and place of birth,
  address, and linked parents. A trailing school-year suffix on the programme name
  (for example `(2020/2021)`) is stripped everywhere it is shown. If the student card data is not available yet it
  falls back to the basic profile/header fields. Desktop notifications live in
  the bell popover (enable button or on/off switch). No PWA install cards, data
  freshness list, sync/offline card, cache export/import/clear, About/.env block,
  notification card, or environment hints. Settings copy stays user-facing and
  does not explain internal mechanics.
- **Sidebar:** the top shows the Kompas logo and name only; the "Edukom klijent za učenike" tagline was removed.
- **Overview:** no duplicate class/school/year chips (topbar subtitle keeps them).
  On free days the compact next-class card shares the left column with the four
  stat cards in a 2x2 grid while the grade card sits beside them at the same
  height, so nothing stretches and there is no gap. On school days the normal
  equal-height next-class and grade cards return. The grades hero ring is kept.
  Boilerplate copy was trimmed: login footer, feature paragraphs, page subtitles,
  year-picker hint, logout modal and support reply hint.
- **Grades page tools:** the improvement plan and school-year comparison are
  collapsed accordion rows below the toolbar, not large cards. Clicking a row
  reveals its content; the plan opens as a clean subject list with grade moves
  and a target average selector, and the comparison loads only when opened.
- **Removed filler notes:** no grade calculation rule note under the grades
  hero, no teacher date-change note on Exams, no calendar legend description
  line, and no internal mechanics hints anywhere in extension settings or pages.
- **No PWA install offers:** the extension is not a PWA, so install prompts and
  cards are hidden and the extension login screen has no device-code, browser
  login, or `.env` options.

## Files

```
extension/               Chromium build folder (also shared source)
  manifest.json        Chromium MV3 manifest (name: Kompas, version 0.4.4, minimal permissions)
  background.js        toolbar action -> standalone app page (browser || chrome)
  content.js           page overlay + Edukom session/API/media/hub bridge (browser || chrome)
  content.css          overlay + classic-toggle styles
  core/                JS port of the Kompas backend
    normalize.js       Edukom response normalisers (matches the Python backend; also student card)
    changes.js         "new since last sync" diffing
    store.js           IndexedDB cache (resources, threads, changes, snapshots, media, meta)
    edukom.js          session bridge / direct fetch client / API errors
    engine.js          sync engine, state builder, threads, messages, help desk,
                       schedule, absences, events, announcements, year switching
    api.js             frontend API adapter (copied to app/static/js/api.js by build);
                       starts one sync per page open and reloads standalone sessions
  overrides/           extension-only frontend files copied over web/ during build
    js/i18n.js         Serbian Latin default, extension login strings, script labels
    js/app.js          Serbian Latin defaults, script only for Serbian, silent sync
    js/views/shell.js  sidebar logo + name only (no tagline), no sidebar/topbar sync UI, no offline banners, no PWA install entries
    js/views/settings.js  account (no chips) + appearance only
    js/views/overview.js  overview without duplicate context chips
    js/views/login.js  minimal "sign in on Edukom" screen
    js/views/academics.js  grades planner and school-year comparison as collapsed rows; removed rule/exam notes
    js/views/more.js   calendar without the legend description line
    css/extension.css  small extension-only layout additions
  app/                 loadable extension app page (generated by build.py)
    prelude.js         extension flags + protected media link resolver
    index.html / static / icons / ...
  build.py             copies web/ assets then overlays overrides/ into app/
  build_firefox.py     runs build.py, then assembles extension-firefox/ and dist/*.xpi
extension-firefox/     generated Firefox MV3 build (loadable folder)
dist/
  kompas-firefox-0.4.4.xpi  packaged Firefox build (generated)
```

## Build & load

### Chromium browsers (Chrome, Edge, Brave, Opera, Vivaldi)

```powershell
python extension/build.py
```

Then open `edge://extensions` or `chrome://extensions`, enable **Developer
mode**, choose **Load unpacked** and pick the `extension/` folder. The toolbar
icon opens the standalone cached app; navigating to `https://ucenik.edukom.org`
and signing in normally brings up Kompas automatically.

### Firefox

```powershell
python extension/build_firefox.py
```

This rebuilds the shared app and generates `extension-firefox/` plus
`dist/kompas-firefox-0.4.4.xpi`. The Firefox manifest uses a Gecko add-on id
(`kompas@example.com`), a background event page (`background.scripts`)
instead of a service worker, and `data_collection_permissions: none`.

Temporary load for testing:

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on**.
3. Select `extension-firefox/manifest.json` (or the `.xpi` in `dist/`).
4. Open `https://ucenik.edukom.org` and sign in normally. The overlay appears
   automatically; the toolbar button opens the standalone cached app.

Temporary add-ons disappear when Firefox closes. For a permanent unsigned
install, use Firefox Developer Edition or ESR with
`xpinstall.signatures.required` set to `false` (via `about:config`), or submit
the XPI to addons.mozilla.org for signing.

Both `extension/build.py` and `extension/build_firefox.py` copy `web/` first and
then overlay `extension/overrides/`. Website files in `web/` are never edited
for extension-only work.

## Privacy / permissions

- `host_permissions`: only `https://ucenik.edukom.org/*`.
- No `tabs`, `cookies`, `webRequest`, `storage` or `<all_urls>` permission; no
  remote code, no `eval`, no analytics. The extension never sees the Microsoft
  password: sign-in stays on Microsoft's own page.
- Session tokens are read from Edukom's own `localStorage` and copied to the
  extension's local storage for offline/standalone use; logout clears them.

## Notes

- Checked live in Chromium (Edge): normal Edukom sign-in, overlay injection,
  Serbian Latin default, Latin/Cyrillic data switching, script-only-for-Serbian
  setting, removal of sync/offline/PWA/freshness/about UI, automatic fresh sync
  on every open, silent offline cached reload, standalone extension login
  screen, collapsed planner and comparison rows with click-to-expand, planner
  target switching, overview content-sized next-class card, settings with only
  account and appearance, bell-popover notification control, and boilerplate-free
  pages. 49/49 live checks passed.
- Checked live in Firefox 162 (Selenium): temporary XPI install, real Microsoft
  Edukom login, overlay injection into the Edukom tab, Serbian Latin UI, live
  data, settings, grades hero with collapsed planner/comparison, planner expand,
  and authenticated direct fetch from the `moz-extension://` origin (status 200).
  `web-ext lint` reports 0 errors and 5 warnings (4 existing `innerHTML`
  warnings in the shared web app, 1 Firefox-for-Android manifest note).
- Firefox build notes: `strict_min_version` is `140.0` (required for
  `data_collection_permissions`); the overlay iframe uses
  `moz-extension://<uuid>/app/index.html` and `window.postMessage` works with
  the `moz-extension://` origin unchanged.
- Read pages, search/filters, grades planner, CSV/JSON export, official-style
  certificate print, schedule/absence/calendar on-demand loading, message
  threads and sending, offline outbox, help desk FAQ/tickets/messages, new
  tickets with attachments and replies via the help-desk hub are supported.
- Realtime pushes use frontend polling fallbacks; the SignalR to SSE bridge from
  the hosted version is not ported.
- School-year switching, cache export/import/clear and metrics all run locally.
