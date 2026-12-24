# When the app does not start

On 2026-12-01 the app was left blank on a phone: a header with no menu, no setlists, and nothing on the page to say why.
The browser had kept a page of HTML as the script of the app (`Failed to load module script ... MIME type of
"text/html"`), and it kept it for a year (`docs/BUILD.md`, "A built file that is not there is a 404"). Clearing the service
worker and Cache Storage did not mend it, because the **HTTP cache** has it; only clearing every bit of the site's data did,
which a person with setlists on the device should not have to do.

Preventing it is in `docs/BUILD.md` (the Worker, the precache). This is what a person does **when it has happened anyway**,
and how the page finds out. Everything here works with the app dead, so none of it is part of the app's modules.

## When a downloaded update does not take over

If the waiting service worker cannot receive the request or takes longer than three seconds,
the open page stays in place. **Try again** asks the worker waiting at that moment, and reloads the
page after another three seconds if it still has not taken over. If the
update took over in the meantime, the button reloads the page under it. A late response alone
cannot reload the setlist.

A browser does not replace a service worker that has work under way (a request it is answering, a message it is still
handling), whatever `skipWaiting()` asks. In Chrome 159, a worker that had requests coming to it when it was asked was
not replaced for at least 15 seconds after they stopped either, nor when it was asked again: only once the page
reloaded or closed. That is how a phone could not be updated on 2026-12-24: its syncs went through the worker, one
request after another. So:

- `/api/`, `/oauth/` and `/session/` do not go to the worker: it gives the browser a static route for them as it installs
  (`addRoutes`, Chrome 123 and later). Elsewhere the worker is asked and leaves them to the browser, without passing them
  on, which is enough for all but requests with no pause between them;
- the page tells the worker to stop fetching the deferred files (`STOP_DEFERRED`) before it asks the new one to take over.
  The rest are fetched the next time the app loads;
- anything added to the worker that takes more than a moment needs a way to be stopped too. Ordinary update retries keep the service worker registration and
offline files. Use the separate repair page below if the installation needs repair.

## The repair page: `/repair.html`

A plain page (`src/repair.html`, `public/repair.js`): no modules, no service worker, no components. It is not in the precache
and the service worker passes `.html` through to the network, so it is always this version's. It is linked from **About**
("Repair"), and from the page that says the app did not start. A person can be told the address, and it works in a browser
tab while the app is blank.

What it does, in this order, and says each step:

1. **Checks the connection** (fetches `/service-worker.js` past the HTTP cache). With no connection, **nothing is changed**:
   clearing the copies of a device that cannot fetch them again would leave an app that cannot start at all.
2. **Unregisters the service worker.** A worker that is gone cannot serve what is wrong.
3. **Deletes the app's caches**: `cache-<version>` (the version's files), `deferred-v1` and `runtime-v1`. Not `padsets-cache-v1`
   (pad sets the person downloaded) and not `shared-incoming-v1` (a share the person has not opened yet): those hold
   something the person has. Each step has a timeout, as the browser's Cache Storage has been found hung (`caches.keys()` never
   answered): a step that does not answer is skipped, and said.
4. **Loads itself again** (`?phase=2`), because the old worker still controls the page it was started from, and answers
   what the page asks from what it kept (and keeps what it fetches). The new page is not controlled.
5. **Fetches every file of the app with `cache: 'reload'`**, which replaces what the HTTP cache has (the worker's own
   `precache` list, read from `/service-worker.js`, and the scripts that start the page). A file that is not the file (HTML for
   a script, or a status that is not 200) is listed on the page. If the list cannot be read, that is a problem, not a pass.

It never touches IndexedDB or localStorage: the songs, setlists, settings and pad choices are not touched. A test
(`tests/built.playwright.ts`) leaves a marker in each and checks it is still there.

`?auto=1` runs it without the button and goes back to `/` when it is done: that is how the page that did not start sends people.

## The page that did not start: `public/boot.js` and `#boot-failed`

`boot.js` is a classic script, loaded before the app. It watches for the app **not having started** (`window.chordlessBooted`,
set in `js/app.ts` once the first view is shown):

- A `<script>` or `<link>` of the page that **fails to load** (an `error` event, captured) is the sign. Once per visit, with
  a connection, it sends the page to `/repair.html?auto=1`, which brings it back. (`sessionStorage` remembers it was done,
  so it never loops; a started app clears that, so a later visit may be repaired again.)
- If it was already repaired and the app still does not start, or there is no connection, `#boot-failed` (static markup in
  `src/index.html`, with "Repair Chordless" and "Reload") is shown. No component can show it: nothing has loaded.
- A start that is only **slow** (a venue's wifi, a first visit) has no failed file: it is not sent anywhere. After
  12 seconds the same message is shown, and goes when the app does start.
- **Never once the app has started**: a live setlist is never sent anywhere. A chunk that fails later is the router's to
  handle (`app-router.ts`), as before.

The words of the repair page, `#boot-failed` and `floor.js` are written in the HTML or the script, not in `src/text/en.ts`
(`docs/COPY.md`), as the catalogue is loaded by the app that is not there. Anything that is shown by the running app, such as
the About panel, is in the catalogue as usual. `tests/built.playwright.ts` covers: the page that repairs itself, the one that
still fails (message, no loop), the one that is only slow (no redirect, the message goes), the repair with no connection (nothing
changed), and that the repair keeps what the person has.

## Knowing it happened: the reports

The app's telemetry (`docs/OBSERVABILITY.md`) is a module, so a page that did not start was never heard of: on 2026-12-01
Honeycomb showed healthy sessions while one phone was blank. So the two classic scripts send a report each, with
`sendBeacon` to the Worker's telemetry route (`/api/otlp/v1/traces`, which still limits, redacts and forwards it):

- `chordless.boot.failed` (`boot.js`), once per page, when the page has not started: `chordless.boot.reason`
  (`script-error` or `slow`), `chordless.boot.failed_path` (the first script or style that did not load), `chordless.boot.repair`
  (`sent`, `already-done`, `offline` or `none`), `chordless.boot.online`, and `user_agent.original`. A `slow` start is not an error
  status: it is how often a start takes more than 12 seconds.
- `chordless.repair.finished` (`repair.js`): `chordless.repair.outcome` (`repaired`, `problems` or `no-connection`),
  `chordless.repair.problems`, `chordless.repair.first_problem` (a path and a status) and `chordless.repair.auto`: whether
  the repairs work.

Neither has an id, content, or anything of the person's. Both follow Preferences' telemetry switch (read from localStorage as
`preferences.ts` does: off when it says `false` or `0`, or when storage cannot be read). In Honeycomb, `chordless.boot.failed`
by `chordless.boot.failed_path` shows which file, and `chordless.repair.finished` by outcome whether the repair fixed it. Two
triggers (`infra/honeycomb-alerts/`, by email) watch them: three `chordless.boot.failed` errors in half an hour (a page whose
own files did not load, which is what would have noticed the 2026-12-01 outage; one can be a browser extension), and three
`chordless.repair.finished` errors in an hour (a repair that did not mend it). `slow` starts are not errors, so they are not in
the first. Both are on the `error` field, not the new `chordless.*` columns, as Honeycomb refuses a trigger on a column it
has not met.

## Telling a person

"Open chordless.app/repair.html in your browser, press Repair now, wait for it to say Repaired. Your songs and setlists are
not touched." If even that page does not open, clear this site's data in the browser's settings, **after** checking the
setlists are in the person's account (that does remove what was kept only on the device).

## What was tried, and found not to be enough (2026-12-01)

- Unregistering the service worker and clearing Cache Storage by hand in DevTools: the HTTP cache still had the HTML.
- Reloading: the entries were "immutable", so the browser never asked the server again (checked against a local server that
  answered one chunk wrongly once: after two reloads the server had still been asked once).
- The router's one reload for a stale page (`#reloadForNewVersion`): a plain reload does not replace an immutable subresource.
