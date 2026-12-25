# Observability

Traces from the page and the Worker go to Honeycomb (OpenTelemetry, OTLP), so that before and after
going live we can see what the app does in the field: sync failures, slow Drive calls, auth
refreshes, how a setlist session goes, how long a live update takes to reach a follower. Honeycomb's
environments and keys are Terraform (`infra/honeycomb/`); the Worker's secret is wrangler's, as ever
(`infra/README.md`).

**Status:** designed, being built in steps (below). Built so far: the Worker's own traces to Honeycomb
(step 1, live since 2026-10-27), the Worker's telemetry route (step 2, live 2026-10-28) and the page's
SDK (step 3, live 2026-10-28), then the setlist session with its two spans and the Support ID in
Preferences (step 4a, below). Still to do (step 4b and c): the account and
team ids kept in synced data, and the live-update latency.

## Decisions

- **Traces only.** No OTel metrics, no OTel logs from the page. Workers Logs stay in Cloudflare. SLOs
  and triggers in Honeycomb are queries over spans.
- **The page sends through the Worker**, `POST /api/otlp/v1/traces`, same origin (so the CSP's
  `connect-src 'self'` is unchanged and ad blockers are less likely to catch it). The ingest key is a
  Worker secret; a browser cannot keep one. No OTel Collector: the route does the parts of a
  collector we need (below).
- **Offline is supported, not primary.** Telemetry lost offline is fine. The exporter drops a batch
  that fails; no persistent queue, nothing in the service worker. A bounded in-memory queue covers
  short drops. A telemetry failure never reaches the UI and is never a `toast()`.
- **On by default, with a preference to turn it off** (changes without a reload).
- **Sampling** keeps one in ten timer syncs. See "What started a sync" and "If volume grows".
- **What may be in a span (decided 2026-10-28):** setlist uuids, service dates, CCLI numbers, URLs, and
  fragments of lyrics or titles where they help (an error that names a song). Honeycomb keeps events for
  60 days, so this is a limited, third-party copy of fragments, and the privacy text says so. **Never an
  email address**: the Worker route blanks every one it finds (`[email]`), in any text, and that is the
  only content rule it enforces. Not a reason to send whole charts or lyrics: spans are for what the
  app did, and each attribute is sized (2 KB at most).
- Chordless's own servers store no copyrighted content (CLAUDE.md): the route parses a small body in
  memory and forwards it. Nothing is written to KV, R2, a Durable Object or the cache. (CLAUDE.md's
  headline rule says Chordless never stores copyrighted content: Honeycomb's 60 days of fragments is
  an exception to it, so the wording there and in `src/privacy.html` needs to say so.)

## Production Lighthouse

The [production check](CI.md#production-lighthouse) records one trace in the
`chordless-lighthouse` service in Honeycomb EU production. Filter on `name = chordless.lighthouse`
for the medians and `chordless.lighthouse.result` (`pass` or `warn`). Its three
`chordless.lighthouse.run` children have the individual browser measurements. Both use
`chordless.lighthouse.score` (out of 100), `.lcp_ms`, `.tbt_ms` and `.cls`. Span durations measure
the time to run Lighthouse. `chordless.lighthouse.trigger` identifies the source and
`ci.pipeline.run.url.full` links to the report. `vcs.ref.head.revision` identifies the workflow
checkout. The site can change while the check is running.

`just lighthouse` writes OTLP JSON in `.stats/lighthouse/trace.json`. Only the separate export
job on main sends that file, using `HONEYCOMB_INGEST_KEY` from GitHub's protected `production`
environment. The value is the raw `prod_ingest_key` output of `infra/honeycomb`, without the
Worker's header prefix. Rotate it with `gh secret set HONEYCOMB_INGEST_KEY --env production`
and check the name with `just check-gh-secrets`. The browser sees no ingest key. The HTML
and full JSON audit reports stay in the GitHub artifact.

Every five minutes the four email triggers in `infra/honeycomb-alerts/lighthouse.tf` check the
last 15 minutes of root spans. The score alert counts reports whose median is below 80.
Its email shows the number of misses. A window without measurements contributes zero misses,
while a measured score of zero counts as a miss. The other three alerts show the highest
median in the window. One missed budget is enough. Notifications follow state changes, so
a recovery can mean the last miss aged out. The report and alerts share the limits in
`infra/honeycomb-alerts/lighthouse.json`.

Once the first trace has created the dataset, configure alerts from GitHub without a local checkout.

1. In **Settings → Environments → infra-apply**, set `HONEYCOMB_API_KEY` to a `chordless-prod`
   configuration key with permission to manage triggers, recipients and queries and to run queries.
   Set `HONEYCOMB_ALERT_EMAIL` to the recipient address.
2. In **Actions → Lighthouse alerts → Run workflow**, select `main`, leave **Apply** unchecked
   and approve the environment request. Review the Terraform plan in the job log.
3. Run again with **Apply** checked and approve the request. The job creates a fresh plan,
   checks it and applies it on the same runner. It can create the shared email recipient and
   create or update Lighthouse triggers. It refuses deletions and changes to the existing recipient.
   Other app alerts remain managed by hand.

## Conventions

1. **Attributes over spans.** Few, wide spans. Durations, counts and outcomes are attributes on a span
   that exists anyway. A new span only for a real operation with a network call or children.
2. **Standard names first; ours start with `chordless.`** (`chordless.sync.pull_ms`,
   `chordless.setlist.id`). Standard where one exists: `service.name`, `service.version`,
   `deployment.environment.name`, `session.id`, `enduser.pseudo.id`, `device.id`,
   `user_agent.original`, `http.*`, and the `exception` event.
3. **Cardinality is a feature.** Setlist uuids, ids and CCLI numbers go on as they are. Ids are values,
   never part of an attribute name (Honeycomb limits the columns of a dataset).
4. **One home for each fact.** An error is an `exception` event on the active span, not also a log
   line or a second span.
5. **Cost is per span, attributes are free.** Hence the baseline attributes below.
6. **Vendor neutral.** The route's destination is `OTLP_ENDPOINT` (a var, `https://api.eu1.honeycomb.io/v1/traces`:
   our Honeycomb team is on the **EU** instance, a different host from the US one) and `OTLP_HEADERS` (a
   secret, `x-honeycomb-team=<key>`): moving backend is configuration.

## What is traced

| Span | Where | Attributes |
|---|---|---|
| `chordless.sync.run` | `syncSpaceDataFor` (`space-data-runtime.ts`) | One sync of a space on Chordless (a church's team, or a Personal space that has moved): **trigger**, operation, `chordless.sync.space_kind` (`church`, `team`, `personal`), Worker call counts and times, error count, outcome, and what the songs pass spent: `lock_wait_ms` (waiting for another sync of the space), `songs_wait_ms` (for another pass over the library), `songs_index_ms` (the index fetch and read), `songs_local_ms` (sum of local comparison and hashing times across songs, which can overlap), `song_index_rows` (songs listed), `song_full_comparisons` (passes without a previous comparison), `songs_skipped` (verified bundles reused), `songs_compared` (index entries needing reconciliation), `song_bundle_reads` (local chart and score pairs requested, including retries), `setlist_rows` (setlists in applied snapshots), `songs_up`, `songs_down`, and `songs_not_modified` (the library had nothing new: a 304, no song read). Steps below it: `chordless.sync.songs`, `.push`, `.pull`. Only one sync's span is open at a time (the calls are counted on one): a sync that starts while another's is open is not reported. Each call is a child span, named by its method (`GET`) |
| `chordless.setlist.open` | `SetlistPage` start | open ms (the page's own set-up, from the page being made to the setlist being known: **not** the browser's drawing of it), what drawing cost (`chordless.setlist.first_paint_ms`: the first paint after the songs were in the page; `.settled_ms`: every song's display rendered and painted; `.dom_elements`: elements in the page and the songs' shadow roots; all from the page being made, and left off if the page was hidden and no frame came: made for old Safari, which has no `content-visibility` and laid out every song at once; now only the songs near the one in view are drawn, `chordless.setlist.drawn` of the `.songs`: docs/LAZY_SONGS.md), songs, `chordless.setlist.scores` (how many of them have a lead sheet in the space: a song with none shows a greyed-out button, so a 0 here is how a Team with no sheets looks), CCLI numbers (a comma-joined string, queried with `contains`: Honeycomb does not query array elements), source (library or share) `chordless.setlist.window`: how far ahead songs are drawn on this device, `auto:<level>` (tuned, 0 to 2) or `pinned:<level>` (docs/LAZY_SONGS.md, "Tuned to the device") |
| `chordless.score.engrave` | `ScoreView` | a song's whole lead sheet engraved (docs/LEAD_SHEETS.md): `chordless.score.ms`, `.pages`, `.measures`, `.narrow`, `.first` (the first on the page, which starts the engraver in its worker), and the outcome, with the exception if it failed. The lines of an instrumental part are not spans of their own: one that fails is a `chordless.error` span with `chordless.score.kind` `cue` |
| `chordless.print.pdf` | `makePdf` (`print-controller.ts`) | a setlist's PDF made by the Worker, for the home-screen app on an iPhone or iPad (docs/PRINTING.md): `chordless.print.songs`, `.mode`, `.black_and_white`, `.pdf_bytes`, and the outcome, with the exception if it failed (no connection, signed out, a refusal: the call under it is the `/api/print/pdf` fetch). A browser's own print is not traced: there is nothing to measure but the browser's dialog |
| `chordless.setlist.leave` | `dispose()` and `pagehide` | Layout totals include all checks while reporting is on (`chordless.layout.checks`), how many found problems (`.failures`), and the largest resize bursts (`.max_resizes`, `.max_visual_resizes`). Use the sum of failures divided by the sum of checks for the failure rate across sessions with leave reports. Also records songs viewed, song changes, transposes, edit-mode entries, and how smoothly it ran (`src/js/telemetry/frames.ts`; Safari has no Long Tasks API, so it is the time between `requestAnimationFrame` callbacks): `chordless.perf.frames` measured, `.long_frames` (50 ms or more), `.long_frame_ms` (their time), `.worst_frame_ms`, and the same for the first 10 seconds, `.open_frames`, `.open_long_frames`, `.open_worst_frame_ms`. It runs for those seconds and for 1.5 s after each scroll, tap or key, not all the time (a callback every frame is a cost in battery), so it counts the frames that someone could feel, and the first frame of each run is not seen: the figures undercount a little. `chordless.perf.by_song`: the frames on each song in turn, `song:long frames/frames@songs drawn`, then `L<n>` when n songs were shown as lead sheets (those are kept further out than lyrics, as drawing one again engraves it again), comma-joined (the overview is -1), in the order they were seen, the last sixty, which shows where a long setlist begins to slow (docs/LAZY_SONGS.md). "Is the iPad laggy?" is `P95(chordless.perf.long_frame_ms)` or `chordless.perf.open_long_frames` by `os.name` and `chordless.setlist.songs`; "is it the drawing of every song?" is `chordless.setlist.settled_ms` against `.dom_elements` |
| `chordless.speedtest.song` | the speed test (`/speed-test`, `src/js/speed-test/telemetry.ts`, `docs/SPEED_TEST.md`) | one span for each song of each pass of a run through one of the person's setlists on its own page, sent when the test ends, while reports are on: `.id` (one for the test), `.report_version` (3), `.songs`, `.passes`, `.pass`, `.song_index`, `.order`, `.charted`, `.draw_ms`, `.open_ms`, the move's and the scroll's frames (`.move_frames`, `.move_long_frames`, `.move_worst_ms`, `.move_median_ms`, `.move_p95_ms`, the same for `scroll_`), `.screens`, `.sync_writes`, `.elements`, `.shadow_roots`, `.heap_mb` (where the browser says), `.hidden`, `.stopped`, `.total_ms`, `.cores`, `.reduced_motion`, `.controlled`, `.theme`, `.low_power` (said by the person), `.outcome`. A song is its place in the setlist: no title or chart. The note a person types is not sent. A test that cannot finish is one `chordless.speedtest.run` span with `.outcome` `error`, `.error` and `.error_message` (report versions 1 and 2, the made-up songs' test, sent `chordless.speedtest.run` spans with a `.variant`) |
| `chordless.libraries.start` | `startLibrariesNow` (`src/js/library-start-app.ts`), at app start, only on a device set to use libraries (docs/DEVICE_LIBRARIES.md) | how the move into libraries and the first check against the server went: `chordless.libraries.outcome` (`nothing`: no library waited on the server; `later`: it could not ask, offline or signed out; `checked`; `skipped`: the person pressed Skip; `failed`), `.moved` (libraries made now), `.already`, `.left` (spaces left out of the move), `.dropped_edits`, `.duplicate_songs` (a song that more than one team held), `.waiting`, `.checked`, `.failed`, `.ms`. Counts only: nothing of what a library holds. A start that threw is a `chordless.error` span with `chordless.libraries.start` = `error`. "Did the move work for people?" is `COUNT` by `chordless.libraries.outcome`, and `COUNT where chordless.libraries.outcome = failed` |
| `chordless.layout.check` | `watchLayout` (`src/js/setlist/layout-check.ts`), in a setlist | made for an iPad on iOS 17 that, after the screen was turned, showed the header's round buttons wider than tall and a swipe that stopped between two songs: the browser laying out with a stale width. Check after each resize settles (at 0.4 s and 1.5 s), when the setlist opens and after the first swipe. Only checks finding a problem create spans (up to twelve per page, including problems the app fixes). The row was seen split with no turn of the screen (docs/LAZY_SONGS.md): `chordless.layout.phase` (`settled`, `late`, `open`, `swipe`), `.ok`, `.problems` (comma-joined: `viewport` when `innerWidth` and the document's width differ, `visual_viewport`, `section_width` when a song is not as wide as the row that scrolls them, `off_snap` when the row is stopped between two songs, `button_shape` when a header button is not square), `.healed` (the row was put back on the nearest song, which is the one thing it mends; not while it is being scrolled), `.still` (the problems left after), `.orientation`, and the widths (`.inner_width`, `.client_width`, `.visual_width`, `.container_width`, `.section_width`), `.snap_offset`, `.button_stretch` (how far a button is from square, 0.3 is a third too wide; the column showed only 0s, probably typed as whole numbers by the first reports, which had none) and, as whole numbers, `.button_stretch_pct` (30 for the same) and `.button_worst` (which button and how big: `share-button 56x40`, empty when all are square). What the viewport did across the burst of resizes that began the check (a swarm of 30 to 60 `resize` events, with the width and the orientation unchanged, came just before each stretch of slow compositing in four Web Inspector recordings of an iPad): `.resizes` (on the window) and `.visual_resizes` (on the visual viewport), `.height_min` and `.height_max` (the layout viewport's height over the burst), `.visual_height_min`, `.visual_height_max` and `.visual_scale_pct_min` and `_max` (the visual viewport's height, and its scale in percent, over it), and the values at the check, `.inner_height`, `.visual_height` and `.visual_scale_pct`. The range ones are left off when no resize came (the checks at open and after the first swipe), and the visual ones where the browser has no visual viewport. "Does it happen, and is it only after a turn?" is `COUNT where chordless.layout.ok = false` by `os.name`, `chordless.layout.orientation` and `.problems` |
| `chordless.db.open` | `ChordlessDB.init()`, only when the open upgraded, was blocked or failed | `chordless.db.outcome` (`upgraded`, `blocked`, `failed`, `cleared`, `too_old`), `.old_version`, `.drive` (for `too_old`: the account's Google Drive, `connected`, `not-connected` or `needs-reconnecting`; until 2026-12-02 `.sign_in`), `.new_version`, `.open_ms`, and for a failure `.error` (`VersionError`, `AbortError`, ...) and `.error_message` (docs/MIGRATIONS.md) |
| `chordless.share.open` | `openShare` | a received share opened: `chordless.share.id`, `.outcome` (`ready`, `ended`, `needs-key`, `bad-key`, `unavailable`, `error`), `.via` (`downloaded`; `not_modified`, the worker's 304; `local_copy`, shown from the device for want of an answer, with `.reason`: `offline`, `server_error`, `not_a_file`), `.had_copy`, `.key_from_link`, `.fresh` (the live channel asked for the newest), `.http_status`, `.bytes`, `.songs`, `.decrypt_ms`, `.open_ms`, `.expired` |
| `chordless.join` | `TeamJoin` (`src/js/join-telemetry.ts`) | one visit to an invite link, ended when they join or reach a dead end, or on `pagehide` or leaving the page ("abandoned"; a visit that never took a step makes none): `chordless.join.outcome` (`joined`, `bad_link`, `not_valid`, `needs_admin_address`, `abandoned`), `.steps` (the states it went through, comma-joined: `checking`, `sign-in`, `make-account`, `ready`, `joining`, `syncing`, `joined`, `failed`), `.last_step` (where they stopped), `.role`, `.invite_google` (`gmail`, `workspace`, `other`, `unknown`, or `none` when the invite could not be looked up), `.has_google_answer` (`assumed` for a phone, a Gmail or Workspace address or an admin invite; `yes`, `no`, `unknown`), `.in_app_browser` (the app, or `none`), `.signed_in_as_invited` (the account was the address invited), `.sign_in_error` (the error's class), `.ms`. OS, browser and device class are on every span already. Never an address, a name or a team: "where do invitees get stuck on an iPhone?" is `chordless.join.last_step` by `os.name` |
| `chordless.storage.launch` | the SDK starting (`src/js/telemetry/launch.ts`), once a page load while reports are on | whether what the device keeps survived from the last launch (`src/js/storage-survival.ts`; made for a Safari "Add to Dock" app reported to open as a first use every time): `chordless.storage.local` and `.indexeddb` (`kept`, `new`, `unavailable`: a marker the last launch left in each), `.launches` (counted by whichever store kept it), `.fresh` (no store remembered a launch: a first launch, or everything cleared), `.first_seen_days`, `.previous_s` (seconds since the last launch), `.persisted`, `.controlled` (a service worker has the page), `.caches` (how many the browser holds), `.signed_in_record` (the sign-in's record is in storage), `.cookie_valid` (only asked when there is no sign-in record and a store lost its marker: the Worker's answer to `POST /session/cookie`, which the browser's `HttpOnly` cookie can survive what script wrote), `.evicted` (always sent: `cookie_valid` and no sign-in record; a trigger in `infra/honeycomb-alerts/` watches it). `.persisted` is read after the page's request for persistent storage. A device that is cleared at every launch makes a new device id each time, so it shows as many `.fresh` reports from one `browser.name` and `chordless.display_mode`, each a single launch: `COUNT where chordless.storage.fresh = true` by `browser.name`, `os.name` and `chordless.display_mode`, against the same count of `chordless.storage.launches > 1` |
| `chordless.live.receive` | a follower receiving `changed` | see "Live update latency" |
| Worker request | Cloudflare's native export | |
| Errors | `toast()` errors, `window` `error` and `unhandledrejection`, the sync catch | an `exception` event on the active span, plus `chordless.error`; class and message only |
| Worker errors | The router calls `recordError` in `worker/src/trace.ts` before returning a generic 500. The trace also captures exceptions that escape the router. | Look for the `exception` event on the request span. It records the error class and message. For Cloudflare D1 errors, `chordless.error.cause` can identify a failed constraint. |
| Caught and swallowed errors | the page's `catch` blocks that only log (a failed save of a preference, the setlist's state or an annotation, a pad's cache, the overlays' sync, ...) call `reportError(error, { 'chordless.error.where': '<place>' })`; the Worker's (an email that did not send, a live room not told, a derived chart that failed) call `recordError`. A `console.error` alone is not telemetry: the rule is that a handled error is also reported | a `chordless.error` span (page, `chordless.error.where` says where) or an `exception` on the request's span (Worker). Not yet: the Worker's `scheduled` and `email` entry points have no span, and `score-pdfjs.ts` is shared with the Worker so it cannot import the page's telemetry |

The Worker's span for `/api/account/drive/token` (until 2026-11-19, `/session/refresh`) says why Google's access was refused, and how old the connection was, so
"why did this sign-in expire?" is a query: `chordless.auth.refresh_result` (`ok`, `invalid_grant`,
`invalid_blob`), `chordless.auth.google_description` (Google's own words, e.g. "Token has been expired
or revoked."), `chordless.auth.blob_age_days` (since the person signed in) and `chordless.auth.blob_kid`.
The session's own routes say what became of it in `chordless.auth.session_result`: `issued` (a sign-in),
`upgraded`, `refreshed` or `invalid` (`/session/token`), and, for `/session/cookie`, which the app asks each time it
starts (its span is `chordless.auth.cookie`, with `chordless.auth.cookie_status`), `cookie_set` (the cookie was
good, and is set again), `swapped` (a refresh token from before the cookie became it) or `signed_out`. "Why was
this device signed out?" starts at `chordless.auth.session_result` in (`invalid`, `signed_out`) by `user_agent.original`.
The Worker's span for an invite says what it was for, never who: `chordless.invite.found` (`yes`, `no`),
`.role`, `.google_kind` (`gmail`, `workspace`, `other`, `unknown`, on the lookup the page makes before sign-in),
`.dns_ms` (the MX question) and, on a join, `.joined_as_other` (`yes` when the account's address was not the
one invited). No address or domain is recorded.

A device whose sign-in has expired stops syncing, which leaves no sync span; the toast that tells the
person is a `chordless.error` span, once a visit.

Other work (auth refresh, share open, import, pad loading) is an attribute (`..._ms`, outcome, counts)
on whichever of those spans encloses it.

**On every browser span**, stamped when it starts by one span processor from a small in-memory store
(not as resource attributes, because they change: sign-in, a reset, switching space): `device.id`,
`enduser.pseudo.id` (signed in), `chordless.team.pseudo_id` (a team space), `chordless.space_kind`;
in a setlist, `session.id` (so a sync or an error during it joins it); and
`chordless.db.version` (the version of the local database last opened: how far this device has been upgraded), `chordless.route` (the template, not the URL), `chordless.live`, `chordless.online`,
`chordless.display_mode`, and the device (`js/telemetry/device.ts`, asked of the browser, not read from
the user agent, which an iPad sets to a Mac's): `chordless.device_class` (`phone`, `tablet`, `desktop`: a
finger-first device by its screen's shorter side, 600 CSS pixels; a mouse makes a desktop), `chordless.touch` (any touch point), `chordless.touch_points`,
`browser.name` and `.version` (major) and `os.name` and `.version` (read from the user agent string, the one place Safari,
Firefox and iOS say it, with an iPad's Mac string told by its touch points; a Mac's, Windows' and Linux's versions are frozen
in the string, so left off), `chordless.pointer` (`coarse`, `fine`, `none`), `chordless.hover`, `chordless.screen` (upright, `390x844`),
`chordless.viewport` (to the nearest 50), `chordless.pixel_ratio`, and where the browser has
`navigator.userAgentData` (Chromium) `browser.brands`, `browser.platform` and `browser.mobile`. The Contact
page lists the same, so what a person writes with and what we recorded agree. **Not the setlist or the song in view** (decided 2026-10-28): they would
make a background sync look as if it were about the song on screen. A span that is about them names
them itself (`chordless.setlist.id`, `.date` on the open and leave spans); a song-specific span,
when there is one, adds `chordless.song.*` itself. Resource attributes: `service.name` (`chordless-web`), `service.version`,
`deployment.environment.name`, `user_agent.original` (the browser and device mix: the app targets
older devices).

**Not traced** (they cost spans): page-load resource spans (`instrumentation-document-load` is not
used; timings are attributes), user interaction spans (key and scroll activity are counters on
`chordless.setlist.leave`), and the fetch to the telemetry route itself.

## Sessions

A session is a **setlist session**: opening a setlist starts it, leaving it or closing the tab ends it.
There is no idle timeout and no engagement analysis: the app has no use for either. `session.id` is
Honeycomb's special field (it drives their session views); it is a UUID made when a `SetlistPage`
starts, and for a setlist with a room (docs/LIVE_SYNC.md) one made from the device and the time it was opened. Spans
outside a setlist have none. No span is held open for a session: length is a query, MIN to MAX of
`time` grouped by `session.id`, and two short spans (`open`, `leave`) mark the ends. A tab that dies
before `leave` loses that span's counters.

## Identity

Anonymous, and re-identifiable only when the user gives the id to us.

- `device.id`: a random UUID in localStorage. Safari may evict it for a site that is not installed, so it
  is stable in practice, not guaranteed.
- `enduser.pseudo.id` (signed in): a random UUID kept in the user's **own synced data** (their
  Drive, by the sync engine), so every device picks up the same one. It is not derived from the
  account, email or `sub`, and the Worker keeps no mapping: nobody can derive or reverse it, and there is no
  secret whose rotation would unlink everyone. Two devices that each make one before syncing keep the
  lowest. Where it lives in the synced data is still to decide (`docs/SYNC_ARCHITECTURE.md`).
- `chordless.team.pseudo_id`: the same, in the team space's own synced data, made by a worship
  leader's client and regenerable by the leader for that team only.
- The user sees a **Support ID** (the first 8 characters of `enduser.pseudo.id`, or of `device.id` when
  signed out), with a copy button, and the Contact page includes it. We find
  their traces with a starts-with query. "Reset Support ID" makes new ones; turning telemetry off
  stops sending them.
- The privacy text (`src/privacy.html`) says what is sent, that signed-in use can be linked across
  devices, and for how long Honeycomb keeps it (set per dataset in Terraform).

## Reports from a page that did not start

The page's SDK is a module: a page whose scripts did not load never sends anything, and was invisible. `public/boot.js` and
`public/repair.js` (classic scripts, no SDK) send one span each with `sendBeacon` to the same route: `chordless.boot.failed` and
`chordless.repair.finished`, with no session id, no device id and nothing of the person's. They follow the same Preferences switch.
What is in them and what to query is in `docs/RECOVERY.md`, which also says what alerts on them
(`infra/honeycomb-alerts/`, the one place triggers are made so far).

## The Worker route

**Built** (`worker/src/telemetry.ts`, tested in `tests/telemetry.node.test.ts`), `POST /api/otlp/v1/traces`. It is
the small collector: authentication and abuse limits, redaction, forwarding.

- Same origin only (`isCrossOrigin`, `Sec-Fetch-Site: same-origin` for a beacon); `application/json`
  only; a body size cap (256 KB, also when the sender does not say how big it is); a rate-limit
  binding by address (`TELEMETRY`, 600 a minute: a band shares one wifi address; repeated in
  `[env.dev]`). A refusal is 403 (another origin), 405, 413, 415, 400 (not JSON, or no span left) or 429;
  a limit that cannot be asked about lets the batch through.
- **Rebuilt, and emails blanked:** the capped body is parsed in memory and **rebuilt field by field**
  from what we know of OTLP/JSON: an unknown field does not pass, an attribute passes with a name that
  looks like one (lower-case words and dots, at most 100 characters, or `SampleRate`: not an id or a
  sentence, which would make a column of each) and a plain value (no list or map) of at most 2048
  characters, at most 64 attributes a span, 500 spans a batch. A scope keeps its name and version and
  loses its attributes. **Every email address in any text** (values, names, events, resource, status
  message; also percent-encoded in a URL) is replaced with `[email]`. Nothing else is judged: lyrics
  fragments and URLs pass. Never stored, never logged.
  A sender that is not our page (anyone can POST here, as `curl` sends no `Origin`) can still make
  columns in the dataset with names of that shape, and spend events: the rate limit is the bound, and
  Honeycomb's column limit is the one to watch (see "Open questions").
- Forwards, after answering, to `OTLP_ENDPOINT` (a variable in `wrangler.toml`, repeated in
  `[env.dev.vars]`, https only) with `OTLP_HEADERS` (`name=value,name=value`, as
  `OTEL_EXPORTER_OTLP_HEADERS` has it; an optional secret). No headers or endpoint (local development
  without a key): the batch is accepted and dropped.
- Answers 204 to a good batch, whatever upstream says; an upstream failure is logged as a status
  or an error's name, never what was sent.
- The secret: `wrangler secret put OTLP_HEADERS` is `x-honeycomb-team=<prod_ingest_key>` (and for
  `npm run dev`, `OTLP_HEADERS=x-honeycomb-team=<dev_ingest_key>` in `.dev.vars`).

## What the Worker's native export carries

Checked in Honeycomb on 2026-10-27. The Worker's traces are in a dataset named `chordless` (the
service name; `cloudflare-workers-observability` holds only the destination's test event). A request is a
root `GET` or `POST` span, with an outbound `fetch` child where the Worker called out (the Google token
exchange is a child of `/api/account/drive/token`). Error statuses are traced too, but Cloudflare's own
`status_code` stays unset for a 4xx and `cloudflare.outcome` is `ok` when the Worker ran: **failure is
`http.response.status_code`**, so Worker triggers and SLOs filter on that (`>= 500`).

This export does not go through the telemetry route, so **its attributes are not redacted**. It carries
the geography of the sender (country, region, city) and the network (ASN) from the address, the parsed
user agent, the Cloudflare ray id, and the URL as it came: `url.path` has the ids of spaces and shares
(`/api/space/<id>/...`), which are identifiers, not content. There is no `http.route`, so group by
path with care. The privacy text says all of this. (No client address is exported.)

## Context propagation

Every `fetch` of the page is a `CLIENT` span, made by OpenTelemetry's own instrumentation of it
(`@opentelemetry/browser-instrumentation`'s `FetchInstrumentation`, experimental, started with the SDK:
`fetch.ts`): the method, `url.full`, `server.address` and `server.port`, `http.response.status_code`,
`error.type` and the request's size, and `traceparent` for our own Worker, which the Worker's span is a
child of; never to Google (a CORS preflight, and trace ids leaked to a third party). It is named by its
method (`GET`, `POST`), as the conventions have it, and where it went is `server.address` (the span's
name is not ours to change, and the `chordless.` prefix is for what we invent). `fetch.ts` keeps the
first 500 characters of the URL (a Drive listing's `q` says why it was made) and adds `url.path`, the
Cloudflare ray id and the answer's size. Its span ends once the instrumentation has read its copy of the
body, so after the sync that made it may be over. A refusal or a failure is an error to it, a 404 too
(Drive's way of saying there is no such file); the sync's error count (below) does not count a 404.

What the instrumentation cannot know is which span is the parent, there being no async context in a
browser: `timedFetch` (`telemetry.ts`), what the Drive client and `callWorker` are given as their
`fetch`, makes the call with the sync running (it holds the one that runs, under the lock), or the span it
was told of (the token refresh), as the *active* span for the moment the instrumentation reads it
(`StackContextManager`, which tracks the call stack and nothing across an `await`), and counts the call on
the sync's span. A call by any other code is a trace of its own. At most 200 calls of one sync are spans: past
that they are made as if the sync were not reported, and the totals on the sync's span count them all.

**The Worker's spans do not join.** Cloudflare's native export ignores an incoming `traceparent`: the
Worker's `/api/account/drive/token` span is a root in a trace of its own (checked 2026-10-28). So the page's
call span carries the response's `cf-ray` as `cloudflare.ray_id`, the same value as on the Worker's span
(in the `chordless` dataset): find one from the other by the ray id. The `traceparent` header is still
sent, in case Cloudflare honours it one day. There is no setting for it (checked 2026-10-28: the
zone-level "incoming trace context" option of Cloudflare Traces is not in the dashboard for a Worker,
and Cloudflare's own support says it is a platform gap they are working on); the request to follow is
https://github.com/cloudflare/workers-sdk/discussions/11062. A custom span in the Worker cannot take
the caller's trace id either: parent-child wiring is automatic only.

**Hono owns the Worker’s HTTP server span** (`@hono/otel` in `worker/src/trace.ts`, service
`chordless-worker`). For calls with a valid sampled `traceparent`, it continues the page’s trace
under the calling span. The middleware wraps the whole request so it sees the final response even
when an origin check rejects the call or the API router falls through to assets. It names the span
by method and route, for example `GET /api/shares/:shareId`. The API supplies its matched Hono
pattern without parameter constraints. Outside the API we still replace long IDs with `:id`.

Hono records the method, route, status and failures. We limit `url.full` to the origin and keep
the path separately in `url.path`, excluding the query. Handlers add attributes and caught errors
to this same span. The request’s provider sends the batch after the response in `waitUntil`,
subject to the `TELEMETRY` limit and a configured destination. We add `server.address`,
`user_agent.original`, `cloudflare.ray_id`, from `request.cf` the colo, ASN and where it came from (country,
continent, region, city, timezone), the Worker's version (the `[version_metadata]` binding, also
`service.version`), and `chordless.outcome`. Not available to us: `cpu_time_ms`, time to first byte and the
spans of bindings (Durable Objects, the rate limiter, subrequests), which only Cloudflare's native
export has. Keep the native export at full sampling while the `email_handler_threw` trigger relies on
Cloudflare’s `email` span. Before changing it, compare unsampled event volumes by span name in
`chordless` with `chordless-worker` over the same week. Use `cloudflare.ray_id` to check overlap
for HTTP requests. Native spans also cover requests without browser trace context. Check alerts
and SLOs before changing the rate, since lower sampling can miss a single email failure.

**Setlist writes** can return HTTP 200 with rejected changes. For both team and personal batches,
`chordless.batch.total` counts submitted operations. The same span counts each outcome under
`chordless.batch.ok`, `.conflict`, `.missing`, `.forbidden` and `.invalid`. If a write throws, the
counts cover only completed operations and can sum to less than the total.

**Storage totals on the HTTP span** (`worker/src/storage-trace.ts`). Only recorded requests wrap
the storage bindings. These attributes add no spans and include no SQL, arguments, keys or bodies.

- `chordless.d1.queries` counts statements submitted to the Cloudflare D1 database, including
  each statement in a batch. `chordless.d1.rows_read` and `chordless.d1.rows_written` sum
  available result metadata. They exclude calls to `first()`, which returns only the row.
- `chordless.r2.gets`, `.puts`, `.lists` and `.deletes` count calls, including misses and failures.
  `chordless.r2.bytes_read` and `.bytes_written` sum object sizes reported by successful gets
  and puts. A get counts the whole object even if the caller stops reading early.
- `chordless.d1.duration_ms` and `chordless.r2.duration_ms` sum time waiting for each binding,
  counting a batch once. Concurrent waits overlap, so totals can exceed the request duration.
  An R2 get ends when the binding returns the object, before the body streams.

**The Worker's calls are spans below it** (`tracedFetch` and `tracedStub` in `trace.ts`). The Worker has
async context (`AsyncLocalStorage`, from `nodejs_compat`; the OTel context manager is
`@opentelemetry/context-async-hooks`), so Hono’s server span is active while the request
runs and what it awaits is below it, with no explicit parenting. `tracedFetch` wraps the Drive calls of a
team space, a share's download and the token endpoint: `chordless.worker.fetch`, with the method, host,
path (never the query) and status, ended when the response's headers arrive; the body is never read or
cloned, so a stream goes through as it was. `tracedStub` wraps a Durable Object's stub:
`chordless.worker.do`, with the method and class, ended when the call is answered. No trace context
is sent on, to Google or to the objects. At most 50 calls of a request are spans. No existing OTel fetch
instrumentation fits: `instrumentation-fetch` clones and reads the whole response (a stream would be
buffered in memory: Drive and pad audio go through here), `instrumentation-undici` and `-http` hook
Node's own clients, which workerd does not have, and `otel-cf-workers` is an older release candidate that
pins the 2.x packages and wants to wrap the whole Worker.

**The standard HTTP attributes** are on the Worker's span and on the call spans, page and Worker, wherever
the value is known without reading a body: `http.request.method`, `http.route` (the Worker's), `url.path`,
`url.scheme`, `server.address`, `server.port`, `http.response.status_code`, `error.type` (the status of a
failure, or the error's class; `_OTHER` for something thrown that is not an Error), and on the Worker's span
`network.protocol.name` and `.version` (from `request.cf.httpProtocol`) and `user_agent.original`. The sizes,
`http.request.body.size` and `http.response.body.size`, come from `Content-Length` or from a body held in
memory (a string, bytes, a Blob); a streamed or chunked body has no size, and is not read or counted to
find one (wrapping a stream in JavaScript costs CPU, which the pad audio passing through would pay). So a
response's size is often missing on the Worker's side, and the sizes are the bytes on the wire when the body is compressed. Left
out: `client.address` (an IP address), the request and response headers (opt-in in the conventions, and
their names have hyphens, which the telemetry route drops), the query on the Worker's side (the page's call
spans keep a truncated URL), `http.request.method_original` and the TLS attributes.

**The names come from the conventions' own constants** (`@opentelemetry/semantic-conventions`: the stable ones
from its main entry, the experimental ones, such as the sizes, `session.id` and the geography, from
`/incubating`, whose names may change in a minor release, as the package warns), not typed as strings. The Worker's
geography is what the conventions have (`geo.country.iso_code`, `geo.region.iso_code`, `geo.continent.code`,
`geo.locality.name`); the colo, ASN and ray id stay `cloudflare.*`, as on the native spans, and the timezone,
which the conventions have no name for, is `chordless.geo.timezone`.

**The page knows the size of the answers it gets from the Worker.** A call to our Worker is to the page's
own address, so the browser's resource entry for it (`PerformanceResourceTiming`) has the sizes of the
answer even when it is streamed or chunked: `http.response.body.size` (the bytes on the wire, as
compressed), `chordless.http.response.decoded_body_size` (what they came to) and `http.response.size`
(with the headers; none from the cache). `fetch.ts` reads it as the span ends, when the whole body is in. Drive's
calls are cross-origin, whose entries have no sizes without a `Timing-Allow-Origin`, so they keep the
`Content-Length` only.

**What a call knows of its sync.** A span's parent is the step or the sync, and Honeycomb's `root.` filters reach
the trigger from any span of the trace. Because a query by a call's own columns is the common one (how slow are
the Drive calls of a manual sync?), the span processor (`span-processor.ts`) also copies
`chordless.sync.trigger` and `chordless.sync.operation`, and `SampleRate`, from the span above a span to it as
it starts, so the steps and the calls below a sync carry them too.

For same-origin calls, the sync sampler puts the trigger and operation in the W3C `tracestate`
member `chordless` (for example `tick:incremental`). The Worker accepts only known triggers paired
with `full` or `incremental` and derives `SampleRate` for timer syncs from the shared sampling rule.
These attributes go on the Hono span and its client spans. They describe the caller’s report and
have no bearing on access or rate limiting. Older clients send no such member.

**Steps of a sync.** `phase()` (`telemetry.ts`) makes a step of the sync running a span of its own, the
parent of the calls it makes, so a trace says which step each call belonged to: `chordless.sync.init`,
`.feed`, `.prepare` (a full sync's feed position, members and access, asked together), `.members`, `.access`,
`.inventory`, `.pull`, `.push`. It holds the one
sync's "current span" the same way the calls do, and does nothing outside a sync. A call by other code
while a sync runs (a pad loading) is a trace of its own, as no `timedFetch` made it.

**What started a sync**, `chordless.sync.trigger`: `manual` (the Sync button on a space's card),
`tick` (the one-minute timer), `resume` (the app opened or came back), `online` (the device came back
online), `edit` (a change made here, at once), `live` (another device said it changed
something), `other` (anything else: a start over, a reset, a push or pull). The operation says which
sync it was (`Sync`, the full one, or `Incremental sync`); the trigger says why.

**Sampling.** The `tick` syncs are the many (a device left awake on a charger makes 1,440 a day) and
mostly find nothing, so one in ten is reported. That is a `Sampler` on the provider (`sampler.ts`): for a trace
that starts with a span whose `chordless.sync.trigger` is `tick` it keeps one in `TICK_SAMPLE` (by the trace
id, `TraceIdRatioBased`) and says so with `SampleRate = 10`, which Honeycomb counts as ten; every other
trace is kept. It is `ParentBased`, so a trace is kept or not as a whole: what is made below a span that is
not kept is not either, and the sampled flag of `traceparent` says so to our Worker, whose span then is not
made. The span processor (`span-processor.ts`) copies `SampleRate` to the spans below a kept one. The cost:
an unsampled tick that fails is not reported (its failure is on the console only). A failure could be
reported afterwards as a plain span, if it matters.

Volume (estimated 2026-10-28): the app syncs every minute while on screen, about 3 Drive calls each,
so the call spans make the sync's events about 4 times as many (60 to 240 an hour on screen): about
125,000 events a month for 6 weekly users on two devices each, against 20 million on Honeycomb's
free tier. The totals stay on the sync span for the day the call spans are sampled.

The browser has no async context: there is no `AsyncLocalStorage`, and the default context manager
loses the *active* span across `await` (the TC39 AsyncContext proposal is not available). A span can
live across any number of awaits, but a span or auto-instrumented fetch started after one has no
implicit parent and becomes a root. zone.js is the usual answer and cannot follow native
`async`/`await` (it needs code down-compiled to ES2015, against our Safari 17.4 floor). So parents are
passed explicitly where we want children: the fetch of a live update is a child span of `chordless.live.receive`, which we hold in a variable. The calls of a sync are children
of it by the same means: the sync runs one at a time, under a lock, so its span is a module variable
that `timedFetch` reads (`telemetry.ts`), and makes active for the call.

## Live update latency

`docs/LIVE_SYNC.md` lists "measuring the real latency" as undone. The socket carries `changed`
(`src/js/live-protocol.ts`), and the content moves by a sync after it (there were follow-up fetches for Drive's lag, removed
2026-11-30). The follower's span, `chordless.live.receive`, records
each leg:

- On the follower's own clock (`performance.now()`, no protocol change): `chordless.live.sync_ms`
  (`changed` received to the content applied), and `chordless.live.found`. (There is one fetch now, so no attempt number.) The leader's `chordless.live.publish_ms` is edit to `changed` sent.
- Across two devices: `changed` gains optional metadata, never content: `sentAt` and a `traceparent`
  (the follower's span has a **span link** to the leader's, the messaging shape), and the Durable
  Object adds `relayedAt` when it relays. The follower records `chordless.live.transit_ms`, split into
  `chordless.live.up_ms` (leader to server) and `chordless.live.down_ms` (server to follower).
- Device clocks differ, so each client estimates its offset to the server's clock with one round trip
  on connect (Cristian's algorithm), sends `sentAt` already corrected, and records
  `chordless.live.clock_offset_ms` and `chordless.live.rtt_ms` so bad samples can be dropped. The
  answered `pong` is a fixed string, so the probe is a new message, `time`, answered with the
  Object's clock and nothing else.

## Honeycomb and Terraform

`infra/honeycomb/`: an environment for each of `chordless-prod` and `chordless-dev`, and an ingest
key for each. Datasets are made by the first span (the key may create them). Starter SLOs and triggers
come once there are datasets: they need a configuration key for the environment, apart from the
management key the stack uses. The provider is set to the EU host (`api_url` in `main.tf`: a US key or
host gives "invalid API key"). It needs a **management key** (`HONEYCOMB_KEY_ID` and
`HONEYCOMB_KEY_SECRET`) with the `environments:write` and `api-keys:write` scopes. The ingest
key is set as the Worker's secret by hand (`infra/README.md`):

    wrangler secret put OTLP_HEADERS            # x-honeycomb-team=hcaik_...   (and --env dev)

Retention is set explicitly, and is what the privacy text says.

## The Worker's own spans

Cloudflare's native export sends the Worker's traces (handler, fetch, binding and Durable Object
calls) to an OTLP destination. The destination is made **in the Cloudflare dashboard** (Observability,
Destinations; type Traces, endpoint `https://api.eu1.honeycomb.io/v1/traces`, header `x-honeycomb-team`),
not in `wrangler.toml` or Terraform, so it is a by-hand step, like a secret. Cloudflare sends JSON,
which Honeycomb accepts. It is in beta, and exports traces and logs separately and not metrics. The
Worker then lists the destination:

    [observability.traces]
    enabled = true
    head_sampling_rate = 1
    persist = false          # export only: do not also keep them in Cloudflare
    destinations = ["honeycomb-traces"]

The destination `honeycomb-traces` exists (made 2026-10-27, with the production ingest key), and the
block is in `wrangler.toml`, with traces turned off for `[env.dev]` (the destination has the
production key). The `destinations` key is as Cloudflare's examples show it, but their page on
tracing does not. Wrangler's dry-run (`scripts/lint-wrangler.sh`) accepts the block without a
warning, but that does not check the destination, so the first deploy is the test. `persist = false` matters:
from 1 December 2026 Cloudflare bills the traces it stores. Whether an incoming `traceparent` is
honoured is not documented, so the first thing to check is that a page's trace and the Worker's span
share a trace id in Honeycomb.

## The daily run (a job with no request)

The Worker's cron (`wrangler.toml [triggers]`, once a day) has no request to carry the page's trace, so `withJobSpan` (`worker/src/trace.ts`)
makes the run a root span of its own, `chordless.worker.daily`, kind internal, sent when it ends (a cron may wait for the send), by the same
forwarding exporter and with the same destination as the request spans, and not at all where none is set up. `annotateRequest` and
`recordError` reach it while it runs. It carries `chordless.job`, the version, `chordless.shares.removed` (the shares cleaned up),
`chordless.digest.sent` and `chordless.digest.failed` (the summaries of library activity, docs/LIBRARY_HISTORY.md, slice 4), and an
`exception` event for each failure, with the span in error if either half failed (the other half still runs). No address, title or text
of an email is on it.

An email to the import address (docs/EMAIL_IMPORT.md) is handled under one too, `chordless.worker.email`: Cloudflare's own `email` span
says who sent it and that it failed, not why. Ours carries `chordless.email.size`, `.has_message_id`, `.references` and `.in_reply_to`
(how many ids the email's headers have), `.reply_references` (how many the reply's References have), `.vouched` (a DMARC pass:
the setlist can be held), `.outcome` (`answered`, `reply-refused` or `seen-before`), `.reply_error` (the `code` of Cloudflare's refusal, if
it had one) and an `exception` event for a refused reply, which also puts the span in error (`error.type` `reply-refused`, by `markFailed`:
the email is taken all the same), so that a trigger sees it: `infra/honeycomb-alerts/` mails on any `chordless.worker.email` in
error, and on any of Cloudflare's own `email` spans in error (the handler threw, so the sender will deliver it again). No address,
subject or Message-ID.

## If volume grows

Beyond the timer sync sampling above, possible ways to reduce event volume are

1. **Stateless sampling in the route**: keep or drop by a hash of the trace id (the same decision
   for every span of a trace), always keep errors and slow spans, and stamp the sample-rate
   attribute (`SampleRate`, to be checked) so Honeycomb scales its counts. It covers the page's spans only, since the
   native export does not pass through the route. With one wide span per operation this is nearly
   tail sampling.
2. A Durable Object per trace id for real tail sampling. It would need a decoder for the native
   export's format and a change to CLAUDE.md's list of what a Durable Object may hold.
3. Honeycomb Refinery or an OTel Collector, in a Cloudflare Container or a VM. The Collector cannot run
   as a Worker.

## The page (built, step 3)

`src/js/telemetry/`. The facade, `telemetry.ts`, is only the small `@opentelemetry/api` package, so any
file may use it: until the SDK is loaded, and whenever the preference is off, every call does nothing.
The SDK (`start.ts`: `sdk-trace-web`, the OTLP/HTTP exporter, `resources`) is loaded when the page is
idle, only if reports are on, and again when they are turned on.

- `traced(name, attributes, fn, { trackCalls })`: a span that records how it ended (`chordless.outcome`,
  an exception on error). With `trackCalls` it also counts the Drive and Worker calls made while it
  runs (`timedFetch('drive')` on the page's Drive API, `timedFetch('worker')` in `callWorker`):
  `chordless.sync.drive_calls`, `drive_ms_total`, `drive_ms_max`, `worker_calls`, `errors`. Each call
  is also a span (see Context propagation). Only one sync runs at a time (the sync lock), so the one
  "tracked" span is a module variable, not async context.
- Spans made so far: `chordless.sync.run` (`SyncOrchestrator`), `chordless.auth.refresh` (a span of its
  own, not an attribute: how long the Worker took is its duration, and a sign-in that has expired
  is its error; `chordless.auth.refused` says which refusal, `invalid_grant` or `invalid_blob`), and `chordless.error` (an unhandled error, an unhandled rejection, or a `toast()` error:
  at most 20 a visit). No auto-instrumentation (`instrumentation-fetch`, document-load, interaction):
  the call spans are our own wrapper, so that they are the calls we choose.
- Every span gets `baselineAttributes()` as it starts: the device id, the page's name, live, online,
  the display mode, the device (see Identity above), and what `context.ts` knows (nothing yet: step 4 sets the session, setlist, song and
  account ids there). Resource: `service.name` `chordless-web`, `service.version` (the installed client’s CalVer,
  with the service worker version as a fallback for unlabelled builds), `deployment.environment.name`, `user_agent.original`.
- Batches go every five seconds, and when the page is hidden or left, through `GatedExporter`, which
  drops a batch while offline or when reports are off (nothing is queued across page loads).
- Preference `telemetry` (the privacy page, `<usage-reports-setting>`; on unless `false`; off where storage cannot be
  read). Turning it off deletes the device id.
- To see spans without Honeycomb: `localStorage.setItem('telemetry-console', '1')` and reload.
- Deferred: the space kind and the team and account ids (the sync span has no
  `chordless.sync.space_kind` yet), which come with the ids in synced data.
- Tests: `tests/telemetry.test.ts` (unit, with an in-memory exporter), `tests/telemetry.playwright.ts`
  (the page's real batch, with the service worker blocked so that Playwright can see the request).
  The unit tests resolve packages as a browser does (`web-test-runner.config.js`): OpenTelemetry has
  a Node and a browser build of some files.

## The setlist session (built, step 4a)

`src/js/telemetry/setlist-session.ts`, called from `SetlistPage`. When a setlist has loaded
(`start()`), `startSetlistSession` makes the session id (a UUID, or while live
`<device>-live-<startedAt>`, so a reload mid-service stays one session), puts it where
every span gets it (`context.ts`), and records `chordless.setlist.open`: `chordless.setlist.id` and
`.date`, `.songs`, `.ccli` (comma-joined), `.source` (`library` or `share`) and `.open_ms`.
`dispose()` and `pagehide` end it with `chordless.setlist.leave`: the setlist's id and date again,
`.session_ms`, `.songs_viewed`, `.song_changes` (a different song or the overview, not a re-render
of the same one), `.transposes` and `.edit_entries`, and two that tell whether changes were lost:
`.left` (`page` when the page went, as the tab closed or the app was put away; `navigation` when the
app moved to another page and carries on) and `.unsent_on_leave` (whether changes made in this tab
had not reached the storage yet: `AutoSync.hasUnsent`, which counts a save waiting for the quiet, one
in the sync running, and one a sync left behind). `unsent_on_leave` with `left = page` is the
sync-on-close problem (TODO), and the way to see how often it happens; with `navigation` it is just a
moment's wait. It sees this tab's edits only: what an earlier visit left is the next sync's to find.
The song in view is only counted, for those totals: no span carries it. The `pagehide` listener is a capturing one, so the leave span is made before the SDK's own flush on pagehide sends it.
Both spans are made and ended at once: a span held open for the length of a setlist would be
invisible until it ended, and lost with the tab.

The **Support ID** is on the privacy page, by the usage reports switch: the first eight characters of the device
id, with Copy and Reset (Reset forgets the id; a new one is made at once). It is not shown while
reports are off. The Contact page (`/contact`, `src/js/contact.ts`) puts it in the email it makes.

Not done, on purpose: the import and pad attributes (they would be on a span that encloses them,
and the setlist spans no longer enclose anything; each becomes a span of its own when the data says it
is worth one). A share's is: `chordless.share.open` above, and on the Worker's span for `/api/share/:id`
`chordless.share.result` (`ok`, `not_modified`, `gone`, `drive_error`, `not_found`, `unavailable`),
`.cache` (`hit`, `miss`, `joined` an ask already in flight, `bypass` for `?fresh=1`), `.fresh` and `.id`:
so "how many of the band opened it, from what, and did any get an error" is a query on either.

## Steps

1. This page; `infra/honeycomb/`; the native export of the Worker's traces. **Built:** this page and
   `infra/honeycomb/` (not yet in CI: `infra/README.md`).
2. The route, its limits and its email blanking.
3. The page's SDK, `session.id`, the preference, `traced()` around a sync, baseline attributes.
4. `setlist.open` and `leave`, the attributes on other work, the identity ids and the Support ID in
   the app, error recording, the live-latency measurement, the privacy text (in or before the release
   of step 3).

## To do

- **The answer's size from the browser's resource entry is not arriving** (checked 2026-10-29, build
  `873416986e37`): `chordless.http.response.decoded_body_size` and `http.response.size` have no column in
  `chordless-web`, so `fetch.ts` never found an entry for a call, while its unit test does (a same-origin
  script of the test page). Suspects: the browser's resource-timing buffer (250 entries by default) is full by
  then and drops new ones; the entry is not in the timeline yet when the instrumentation's hook runs (it
  runs as the body's last read finishes); the service worker. The fix to try: a `PerformanceObserver` on
  `resource` entries started with the SDK, keeping the recent ones by URL, instead of reading the buffer
  afterwards; and `chordless.http.entry_found` on the span until it works, to see how often. Until then
  only `Content-Length` gives a size (`http.response.body.size`; Drive's gzipped answers have one, our
  Worker's answers mostly do not).

- **Where the time of a full sync goes** (2026-10-29, a manual sync is 2.0 s; a resume that finds nothing 0.9 s):
  `prepare` 0.4 s and the inventory 1.3 s, which is two calls deep (the space's folder, then the folders in it).
  The inventory now lists the folders it found last time together with the space's own (`knownFolders`
  in `drive-storage.ts`; the first one after a page load is still two deep). A sync's `push` step spent 0.3 s
  on a phone with no call at all: it read each song's chart in a transaction of its own, one after another, to
  hash it (`pushSongs`); `getChordPros` reads them together (400 charts: 35 ms to 6 ms on a desktop). Check the
  next traces for both.

## Open questions

- `[observability.traces]` as above, and whether the native export honours an incoming `traceparent`.
- Where the account and team ids live in the synced data, and how the sync engine merges a new small file.
- Whether `live-relay.ts` relays `changed` as it came or parses it (`relayedAt` needs it to parse).
- Honeycomb's limits on columns per dataset and event size: attribute names are no longer a fixed list, so junk names from a non-browser sender could fill a dataset's columns.
- Whether Honeycomb bills span events like spans (the sync's slow-request events are capped for that).

### The PDF route (`POST /api/print/pdf`)

The request's span (`worker/src/print-pdf.ts`) carries `chordless.print.songs`, `.mode`, `.black_and_white`, `.bytes` (what was sent),
`.pdf_bytes` (what came back) and `.ms`, and how long each step of the headless browser took: `.launch_ms` (starting it), `.load_ms`
(the print page), `.draw_ms` (the songs drawn: `renderPrint`) and `.print_ms` (`page.pdf()`). A script error in the print page is
`chordless.print.page_error` (the first, cut to 300 characters). A PDF that failed is a 502 (so the span is failed, as any 5xx is) with the exception recorded, and `chordless.print.failed_in`, the step it was in: `launch`, `load`, `draw`, `print`, or `start`.
Never a song, a title or a chart. Browser Rendering's own cost is in Cloudflare's dashboard, by the hour.
