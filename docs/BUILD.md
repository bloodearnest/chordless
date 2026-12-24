# Build

Development and production are one codebase with two shapes.

| | Dev (`just serve`) | Production (`just build`, `just deploy`) |
| --- | --- | --- |
| App | `src/` served by Vite as written, modules on demand | Bundled and hashed into `dist/client/` |
| Worker | `worker/src` in workerd, through `@cloudflare/vite-plugin` | Bundled into `dist/chordless/` |
| Service worker | Bundled per request, **empty precache** | Built once, with the **whole app precached** |
| Environment | `[env.dev]` in `wrangler.toml` (the dev pages) | The top level |

`vite.config.ts` has the settings, with the reasons beside them. Port 8787 is fixed because the
browser's data (IndexedDB, sign-in) belongs to the origin and the Tailscale funnel points at it.

**`just serve-live`** is the same dev server for trying live sync (LIVE_SYNC.md), and only that. The
Cloudflare plugin (1.64) cannot pass a WebSocket upgrade to the Worker, so here the Worker is
`wrangler dev --env dev` in its own process (port 8789, `CHORDLESS_WORKER_PORT`), and Vite, still on
8787, proxies `/oauth`, `/session` and `/api` to it with `ws: true` (`CHORDLESS_WORKER_URL` in
`vite.config.ts` turns that on and the plugin off; `scripts/serve-live.sh` starts both and stops
the Worker with Vite). It keeps the Host, so the Worker's cross-origin check sees the page's origin.
`/s/` and `/dev` stay with Vite, which transforms the files; a received share's link preview (the
Worker's `/s/` page) is therefore not seen here. It is slower to start and takes two processes, so
use `just serve` for everything else. Playwright and the other tests use the plugin, as before.

## Layout

- `src/` is Vite's root: `index.html` (the app) and `privacy.html`, `terms.html`, `licences.html` and `ios-debugging.html` (documents that
  link `css/style.css` for the theme and `css/document.css` for reading: they are built, because the
  page's policy refuses an inline `<style>`), `js/`, `components/`,
  `css/`, `service-worker.js`, and `dev/` (the playgrounds, not built).
- `public/` is copied as it is: the icons and the manifest.
- `dist/` is the output, and is not committed. `dist/client` is what is served, and
  `dist/chordless` the Worker with a generated `wrangler.json`.

## The service worker

`vite-plugins/service-worker.ts` builds `src/service-worker.ts` itself, because the app's
needs are unusual:

- **Classic script.** Module service workers need Chrome 91 or later, and are late in
  Firefox. A classic worker, with its one import bundled in, runs wherever service workers do.
  The page registers it with no `type`.
- **A full precache.** After the build the plugin lists every file in `dist/client` and injects
  the list (`__PRECACHE__`). The worker installs by caching all of them, so every view, which
  loads its code on demand, works offline from the first visit, and the worker is only "active"
  once they are all there.
- **Versioned by content.** `__CACHE_VERSION__` is a hash of the files, and names the cache
  (`cache-<hash>`). Any change to the build is a new worker, which installs its own cache, and on
  activation the old one is deleted. Files with hashes in their names are served from the cache;
  the shell (`/`) too, at once, so a slow or hung network can't hold up an app that is already on
  the device. It is never replaced, so it always matches the cached files; a new version comes as a
  new worker. (Without a precache, in dev, the shell is fetched from the network first.)
- **Deferred, not precached:** the PDF reader, Verovio (the lead sheet view's engraver, 7.2 MB) and
  the Help pictures (`public/help/`) are left out of the install, which keeps the first visit
  quick (`DEFERRED` in the plugin; the plugin injects them as `__DEFERRED__`). Once the page has loaded and is idle
  (a few seconds), `src/js/precache-deferred.ts` sends the worker `PRECACHE_DEFERRED`, and the worker fetches
  what its `deferred-v1` cache does not have yet, one file at a time at low priority, and keeps it.
  So they work offline, and it is done on every load: with everything kept it costs a few cache lookups and
  no network, and a failure (offline, no room) is silent and left for the next load. Taking an update stops it (`STOP_DEFERRED`:
  `docs/RECOVERY.md`). Each file is kept under its path and a hash of its contents (`/assets/verovio-x.js?v=<hash>`), so a release that changes one file fetches only that one (the hash in the name of a built file already says so; the Help pictures have none), and the worker deletes the keys that are no longer in the list when it activates. Kept files are served
  from the cache first, without asking the network. A deferred file used before the page asked is fetched
  and kept then. A response is kept only if it is the file: the host answers a path it has no file for
  with the app shell (200, HTML), which is never kept as a script. Never cached ahead of use: the worker,
  source maps, `_headers` and the iOS startup images.
  Pad audio, and other things fetched while running, go in `runtime-v1` and `padsets-cache-v1`, which survive
  an update.
- **A built file that is not there is a 404, never the app shell.** The host (`not_found_handling =
  "single-page-application"`) answers a path it has no file for with the shell: 200, HTML. For `/assets/*`, whose
  headers say "immutable, one year" (`public/_headers`), that made a browser (and Cloudflare's edge) keep the shell
  under a script's name: a phone that asked for chunks while a deploy was going out was left with a blank page,
  `Failed to load module script ... MIME type of "text/html"`, that clearing the service worker and Cache Storage did not
  mend (the HTTP cache has it), 2026-12-01. So `/assets/*` goes through the Worker first (`run_worker_first`), which
  turns an HTML answer for a path that is not a page into a 404 with `no-store`
  (`worker/src/router.ts`; tests: `worker-router.node.test.ts`, and `built.playwright.ts` against the real host). The
  service worker, too, fails its install if a precached file is not the file (it used `cache.addAll`, which keeps any 200),
  does not serve one it finds kept, and does not keep one from the network.

In dev the precache is empty and the worker caches what it sees, as it always did, so the
dev server can't show the production behaviour. `tests/built.playwright.ts` (the `built`
Playwright project) tests the build, served by `vite preview` on a port chosen for the run (docs/TESTING.md; `just preview` uses 8788).

## First visit

A page that starts loading before the service worker is active is not controlled by it. The auth
blob is the worker's to answer for, but such a page (or one loaded with a hard reload, which bypasses
the worker) reads and writes it in the same database itself (`src/js/auth-messages.ts`), so it is
signed in all the same. Where the worker's `clients.claim()` reaches the page (Chromium)
the page becomes controlled when the worker activates, with no reload. Where it does not (a
browser that ignores a page still loading), `public/boot.js` waits two seconds for the
`controllerchange` and then reloads once. `sessionStorage` `sw-first-load` is set from the start
and cleared when the page is controlled: tests wait for it to go (`waitForServiceWorker` in
`tests/fixtures.ts`; `openApp` does). Safari has not been tried without the reload: check it on a
device.

`index.html` has a `.boot-shell` in `#view-outlet`: the header's colours and the title, painted
before any script runs, so the first paint is not behind the JavaScript. The router replaces it
with the first view. The client build groups the shell and home page imports into a few files.
The home view and its welcome card are preloaded alongside the shell (`vite-plugins/preload-home.ts`).
When opening on the home page, the app lets the list or welcome card render before starting
background work such as sync and telemetry. It waits at most 500 ms. A direct link into a setlist
skips that wait. Run `just performance` to measure the production build (see [CI](CI.md)).

## Deploying

`just deploy` runs `vite build` then `wrangler deploy --config
dist/chordless/wrangler.json`. The plugin writes a redirect file for Wrangler under
`src/.wrangler`, where a deploy run from the repo root doesn't look, hence `--config`.

## Security headers

`public/_headers` is read by Cloudflare's static assets (and by `vite preview`, so the `built`
tests see it) and puts a Content-Security-Policy, `nosniff`, a referrer policy and a permissions
policy on every file. The dev server does not send them. It is not in the precache, and it is not
served.

The policy is enforced (`Content-Security-Policy`): the browser blocks what it doesn't allow and
logs "Refused to ..." in the console. To trial a change without blocking, send it as
`Content-Security-Policy-Report-Only` and watch the console. The `built` test opens every view and
fails on a violation. What the policy allows, and why, is in the comment at the top of the file.
A worker has the policy of its own response, not the page's, so a file that needs something the page does not allow (Verovio's WebAssembly) gets a rule of its own in the file, taking the page's policy off first with a `!` line (two policies on one file are both enforced). When the app starts using a new host, add it there; the service worker script gets the same
header, so its `connect-src` must cover what it fetches.

Below the floor (`.browserslistrc`), `public/floor.js` replaces the page with a plain "Please update your device" message and stops it loading the app. It is a classic script in syntax any browser parses, and tests `:has()` and `structuredClone` as an approximation of the floor. "Try it anyway" is remembered in localStorage, so a wrong guess never locks anyone out.

The one exception to "no `<style>` elements" is the Google Picker's, which puts a single inline `<style>`
on the page (the layout of its dialog). It is allowed by its hash in `style-src`, because without it the
folder picker for a team space shows as bare text. The hash does not vary with locale, device or colour
scheme. Google could change the style: if the picker looks unstyled again, open it with the console
open, and the "Applying inline style violates ..." message names the new hash to put in `public/_headers`.

The page has no inline script (`public/floor.js` and `public/boot.js` are the classic scripts), so scripts need no
`'unsafe-inline'`. Style attributes are allowed (`style-src-attr`), `<style>` elements are not.

## The browser floor

Decided (2026-10-10): the floor is iOS/Safari 17 and Chrome/Edge 120 (raised to Safari/iOS 17.4 on 2026-10-27; the original `scrollend` rationale was incorrect, as Safari added it in 26.2), set in .browserslistrc
and TARGET in vite.config.ts (keep them the same). Reasoning: support devices up to about five
years old; asking people to update their OS is fine, excluding a device that cannot update is
not, and every iPhone/iPad from 2021 on can run iOS 17 and later (a survey of the worship team:
all on 26+, lowest 26.5), but some people dislike updating, so the floor is what the code
needs with margin, not the newest. An audit (grep for version-gated features) found nothing
between 26.2 and 16.2 that costs anything: the first thing below that is color-mix() (42 uses).
View transitions are feature-detected. The 2017 iPad (16.7), the Air 2 and the 2019-2020 models
stuck on iOS 18 or lower are mostly outside the window on purpose. The floor is a claim
from reading the code, not tested on an old device: do that (Playwright's WebKit is current)
- A user reported iPadOS 15.8.8 (2026-10-11): so an iPad Air 2 (2014) or iPad mini 4 (2015), the
last models on iPadOS 15, which cannot update. Outside the window on purpose, so nothing is
done for now. If it is revisited: lower TARGET and .browserslistrc to Safari 15.4, give the 42
color-mix() uses fallback colours (Safari 16.2), test on a real device (a module using class
static blocks or regex lookbehind, Safari 16.4, would not even parse: unknown). The "update
your device" page below is the cheap part either way

## Tightening the Content-Security-Policy

the Content-Security-Policy is enforced (public/_headers). Not yet checked: the service worker's
own fetches (its violations are not in the page console: chrome://serviceworker-internals or the
worker's DevTools), and Safari
Tightening it further (raised 2026-11-07, after the Verovio worker took `'wasm-unsafe-eval'` off the page):
- drop `style-src-attr 'unsafe-inline'`, the loosest directive left: it is only for the 26 `style="..."`
  attributes in 14 files (grep `style="` in src/). Static ones become classes. A style set through the DOM
  (`element.style`, or Lit's `styleMap`) is not blocked, so the dynamic ones (the media player's rotate and
  translate) move to that; a `style="...${x}"` binding sets an attribute and is blocked. Check that
  Google's sign-in button works without it
- Trusted Types: `require-trusted-types-for 'script'`, so a string cannot reach `innerHTML` and the like.
  The app has one `innerHTML = ''` (song-view-manager.ts) and Lit has its own policy (`lit-html`); the risk is
  Google's sign-in and Picker scripts, which may need policies of their own. Try it as
  `Content-Security-Policy-Report-Only` first and see what is reported
- `upgrade-insecure-requests` (nothing is http: it costs nothing), and a `report-to` so a violation on a
  device is heard of (it would go through the Worker's telemetry route; the privacy policy would need a line)

## Gotchas

- `wrangler.toml` has `html_handling = "none"`. With the default, `/dev/x.html` redirects to
  `/dev/x`, and Vite's dev server then fails to serve the page's inline module script. The dev
  pages' scripts are files for the same reason (`src/dev/*.js`).
- Vite does not read `.browserslistrc`: `TARGET` in `vite.config.ts` is the same floor, and is
  used for the app and for the service worker. Change them together.
