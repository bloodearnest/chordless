# Internal Worker API

The browser can keep an old build offline while the Worker moves on. Migrate one area at a
time, preserving the HTTP contract that those builds use. A public API is future work.

Every business route says its major in its address: `/api/v2/…` is the only one served. v1's addresses had no number
(`/api/account`), and were let go in the release that brought v2 (the owner, 2027-01-01: nobody else used the app). An app on v1 is
told to update, keeps its edits, and sends them after. The [Beta and Stable design](BETA_CHANNEL.md#worker-api-support) says how another
breaking change goes. The OpenAPI document version is independent of release channels and API retirement.

## Compatibility before sync

`GET /api/compatibility` is independent of the business API major. It requires no session
and returns `Cache-Control: private, no-store`. Today it returns
`{"supported":[2],"retired":[1]}`. Each list contains positive integer majors. The lists
must be disjoint and at least one major must be supported. Only an explicit retirement
pauses sync. An unknown version, malformed response, timeout or network error leaves the
last decision in place. Explicit support clears a remembered retirement after a rollback.

After deployment the smoke test checks the live response against the Worker's
declared policy. Both the supported and retired lists must match, in any order.
An edge that supports the new client can still be missing a previous Stable API
or serving an outdated retirement decision. Smoke retries during propagation
and a persistent mismatch triggers the existing rollback path.

The app checks at online startup and reconnect without sending credentials. The shared
Worker client waits up to two seconds for a pending check. Cached charts remain available
during the check. The client recognises `{"error":"CLIENT_UPDATE_REQUIRED"}`
on HTTP 410 or 403 as retirement during a session. Ordinary refusals and expired shares
do not trigger an update.
The decision is stored per API major on that device. Pending edits stay queued. **Update
options** opens About for the existing update and repair controls.

Use `callWorker` for normal business calls. Use `fetchBusinessApi` for the account,
public invite lookup and shared setlists, which interpret their own responses. Both wait
for the same check and handle the retirement code before interpreting route-specific
errors. An unexpired shared setlist stays playable on retirement. A genuine expiry still
removes it, and retirement never extends its local deadline. Once the app confirms
retirement it leaves live rooms and stops polling shares. It rejoins on restored support.

The Worker uses one release policy for the compatibility response and for request dispatch.
For `GET /api/v2/shares/{shareId}` retirement returns HTTP 403. Older recipients delete their
local copy on any 404 or 410 before reading the body. A 403 lets them use the copy until
its existing deadline. Those builds may only learn they need an update on the next
compatibility check. Keep 410 for an expired or stopped share on a supported API.

After the origin check, all other retired business requests return HTTP 410 with
`{"error":"CLIENT_UPDATE_REQUIRED"}` and `Cache-Control: private, no-store` before session
lookup, body parsing or storage access. HEAD has no body. This covers legacy aliases and
new live connections even when the client never checks compatibility. The Worker leaves
existing sockets open. Compatibility, telemetry, OAuth, session routes (including sign-out),
recovery and app downloads stay independent of the business API major.

v1 is retired. `retiredBusinessApi` takes the major from the URL before dispatch, and an address with no number is v1's.
To let another go, add it to `LET_GO` in `scripts/released-api.ts` too: without it `just released-api` fails for the clients that need it. Verify [protected releases and rollback targets](BETA_CHANNEL.md#which-versions-stay-live)
before changing the policy. A build or channel header cannot change a URL's major.

## Account checks for queued setlists

Personal setlist and team data reads return `X-Chordless-Account` on both 200 and 304. This is the
opaque account ID of the authenticated reader. Two accounts can have identical snapshots and ETags.
A background sender must use the ID associated with the edit when queued. If unknown, leave the edit
for the page. Never infer it from the next successful request.

The two `background-batch` routes require this header. After authentication a missing or different
ID returns HTTP 412 before applying any operation. The usual permissions and version checks still
apply. The original batch routes stay compatible with released clients. An older Worker cannot
handle the new paths. Never retry a background write on an original route, even after rollback.

Library song index reads (200 and 304) and bundle reads (200) also return this header.
It lets the page schedule a refresh before the first library download completes. A background
download checks the account on the index and each bundle. A missing header after rollback
leaves song downloads to the page. Existing clients ignore the additional header.

## What runs today

Hono handles the following internal operations.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/compatibility` | Check supported and retired business API versions |
| GET, PUT | `/api/v2/account` | Read the account or update its name |
| GET, PUT | `/api/v2/account/library` | Read the library counts or ensure the library exists |
| GET | `/api/v2/account/setlists` | Read personal setlists in date and id order |
| POST | `/api/v2/account/setlists/batch` | Apply up to 100 changes in order |
| POST | `/api/v2/account/setlists/background-batch` | Apply a batch only for the expected account |
| GET, PUT | `/api/v2/account/overlays` | Read or replace personal settings and overlays at a given version |

The library song operations below are available at both `/api/v2/libraries/{scopeId}/songs`
and `/api/v2/teams/{scopeId}/library/songs`. The latter resolves the team's church library.

| Method | Suffix | Purpose |
| --- | --- | --- |
| GET | (none) | List song metadata with an ETag |
| GET | `/{songId}/bundle` | Read the song and its chart and score |
| PUT | `/{songId}` | Create, update or merge a song |
| PATCH | `/{songId}` | Delete or restore a song at a given version |

The following paths are relative to `/api/v2/libraries/{scopeId}` or `/api/v2/teams/{scopeId}/library`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/song-creators` | Say who added each song and when, only where its history has it (a `baseline` that names someone gives who, and when only if its summary has `addedAt`) |
| GET | `/songs/{songId}/history` | List up to 200 entries, newest first |
| GET | `/songs/{songId}/history/{entryId}` | Read the chart at an entry |
| POST | `/songs/{songId}/history/{entryId}/restore` | Restore at a given version, optionally keeping a version |
| POST | `/import/pdfs` | Stage a PDF for the signed-in account |
| GET, PUT | `/songs/{songId}/pdf` | Download the latest PDF or attach a raw PDF, a staged one (`stage`), or that of the account's waiting song (`import`) |
| GET, POST | `/pads` | List sets or ensure a named set exists |
| POST | `/pads/stage` | Stage MP3 audio |
| POST | `/pads/publish` | Publish a complete set at the expected revision |
| GET | `/pads/{setRef}/files` | List audio files |
| PUT | `/pads/{setRef}/files/{key}` | Upload audio for a key |
| POST | `/pads/{setRef}/trash` | Clear the files of a set |
| GET | `/pads/files/{ref}` | Stream MP3 audio |

`worker/src/library-api.ts` registers the same operations for both scopes. Older
calls with the extra `library/` segment for a library or without it for a team still work.
The Worker calls `authorizeLibrary` before dispatch, including for unknown pad paths
and unsupported methods. PDF staging keeps its early 404 for methods other than POST. Responses vary by Authorization and use `private, no-store`,
including refusals and 304s. Song uploads and OpenAPI share the metadata and bundle schemas in
`worker/src/song-contract.ts`. The upload reader also checks size limits and paired edit
fields. It serializes the original bundle once for the size check, content hash and R2
write, preserving field order and any extra fields sent by newer clients.

Raw PDF and pad uploads require `application/pdf` and `audio/mpeg` respectively.
The Worker compares the media type case-insensitively and allows parameters.
It rejects an oversized declared length before reading the body and stops reading
when the bytes exceed 1 MiB for a PDF or 20 MiB for a pad
sent by itself, or 50 MiB for one staged as part of a set. Attaching a staged PDF
still uses the stored file without reading the request body.

### Churches and teams

`worker/src/church-api.ts` registers the church management, activity and team sync
operations. Church settings, people, invitations and teams use `no-store`. Activity
answers use `private, no-store` and vary by Authorization. A method the activity feed
does not support returns 405 before authentication. Other church routes keep their
membership checks and 404 responses.

The activity feed rounds fractional page sizes down and clamps them to 1–100.
A missing, zero or nonnumeric limit uses 30. Repeated kinds count once. Song
search matches a literal substring, ignoring ASCII case. The 40 UTF-16 code unit
limit applies after trimming, regardless of the text’s UTF-8 byte length.

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/api/v2/churches` | List memberships or create a church and its first team |
| GET | `/api/v2/churches/matches` | Find churches by CCLI licence |
| GET, PUT | `/api/v2/churches/{churchId}` | Read or update settings |
| POST | `/api/v2/church-invites/lookup` | Preview an invitation before signing in, subject to rate limits |
| POST | `/api/v2/church-invites/join` | Redeem an invitation as the signed-in person |
| GET | `/api/v2/teams/{teamId}/data` | Read setlists and people with an ETag and `private, no-cache` |
| POST | `/api/v2/teams/{teamId}/batch` | Apply up to 100 changes with a result for each |
| POST | `/api/v2/teams/{teamId}/background-batch` | Apply a batch only for the expected account |

A team's setlist may be written by an admin of the church, the worship leader who leads it, or a worship leader on the
team (`docs/PERSONAL_LAYER.md`, "Who controls a setlist"). A change by anyone else has the result `forbidden`.

Within `/api/v2/churches/{churchId}` the Worker also handles these paths.

| Method | Suffix | Purpose |
| --- | --- | --- |
| GET | `/members` | List members |
| PUT, DELETE | `/members/{memberId}` | Change a role, remove a member or leave |
| GET, POST | `/teams` | List teams or create one |
| PUT, DELETE | `/teams/{teamId}` | Restore, archive or permanently remove an archived team |
| PUT | `/teams/{teamId}/name`, `/teams/{teamId}/colour` | Rename a team or change its colour |
| PUT, DELETE | `/teams/{teamId}/people/{personId}` | Add or remove a person |
| GET, POST | `/invites` | List or create invitations |
| DELETE | `/invites/{inviteId}` | Cancel an invitation |
| POST | `/teams/{teamId}/invites` | Support older clients inviting someone to a single team |
| GET | `/activity`, `/activity/new`, `/activity/batch/{batchId}` | Read the feed, unread count or songs in an import |
| POST | `/activity/seen` | Advance the caller's read position |
| GET, PUT | `/activity/digest` | Read or update daily email preferences |

### Setlist links and shares

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v2/setlists/{setlistId}/access` | Find a readable setlist's team, or null for a personal setlist |
| GET | `/api/v2/shares?setlistId=…` | Find a setlist's active share |
| POST | `/api/v2/shares` | Create a share, returning 409 if already shared |
| GET | `/api/v2/shares/{shareId}` | Read the live setlist and charts with the link |
| DELETE | `/api/v2/shares/{shareId}` | Stop sharing |

A direct setlist link requires sign-in. Only a writer of the setlist may find, create or
stop its share. Anyone holding the share link may read it until it ends. A conditional
read checks the share before comparing ETags, so an expired or stopped link returns 410
even with a matching tag. A 304 never loads charts from R2. Share reads use `no-cache`
and `X-Robots-Tag: noindex, nofollow`. HEAD on a share still requires sign-in. HEAD on
a direct setlist access URL falls through to assets. The share page and live socket
remain in the outer router.

### Printing

`POST /api/v2/print/pdf` prints a signed-in person's setlist. It takes JSON with
a mode and 1 to 60 charts and returns `application/pdf` with `private, no-store`.
Other methods on this exact path get 405 before sign-in. The outer origin check
still runs first.

The Worker and OpenAPI share the print mode and chart schemas. The Worker checks
the song count before validating individual charts so it can report the first
invalid song by position. Printed names keep up to 200 Unicode code points.

The Worker returns 413 if the declared
or received request body exceeds 4,000,000 bytes. It stops reading at the first
chunk over the limit, before parsing JSON or rendering. It keeps the existing
defaults for missing or unrecognised options, per-account rate limit and
[rendering behaviour](PRINTING.md). It strips lead sheets and score notes before
passing the charts to the browser.

### Waiting email imports

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v2/email-imports` | List waiting setlists from the account's addresses, newest first |
| GET | `/api/v2/email-imports/{importId}` | Read one waiting setlist |
| DELETE | `/api/v2/email-imports/{importId}` | Remove it if present for this account |
| GET | `/api/v2/email-imports/{importId}/leader?team=…` | Match the leader to a worship leader in the team's church |
| GET | `/api/v2/song-imports` | List the account's songs waiting to be imported, newest first |
| POST | `/api/v2/song-imports/files` | Add a ChordPro (`text/plain`) or a lead sheet (`application/pdf`): it joins the song waiting for it, or starts one |
| GET | `/api/v2/song-imports/{importId}` | Read one, with its ChordPro and its lead sheet as MusicXML |
| PATCH | `/api/v2/song-imports/{importId}` | Say whether it is the person's own arrangement |
| DELETE | `/api/v2/song-imports/{importId}` | Remove it, with its files, if present for this account |

The older dispatcher also accepted DELETE on the leader URL. It removes the whole
import and is marked deprecated. A missing, expired or other account's import gives
404 on read, a null leader on lookup and the same success response on delete.
Replies use `private, no-store`. A malformed ID falls through to assets. Unsupported
methods on valid paths, including HEAD, authenticate before returning 404.

### Sign-in and sessions

All ten operations accept POST. Other methods fall through to assets. The session is the
cookie, so a page can renew it or sign out without sending a body; one that is sent has to be
well formed. Text typed for a code that is not six digits is answered as a wrong code
(401), not as a bad request: the form does not check it, so this is what the person is told.

| Path | Purpose |
| --- | --- |
| `/oauth/callback` | Sign in with a Google authorization code |
| `/oauth/link` | Link Google to the account identified by a cookie or bearer token |
| `/session/token` | Refresh a session with a refresh token |
| `/session/upgrade` | Deprecated: always 401, so that a page from before sessions asks its person to sign in again. It can go once no protected release calls it |
| `/session/cookie` | Renew a cookie or exchange a refresh token for one |
| `/session/logout` | End the session and clear the cookie |
| `/session/email/start` | Request a sign-in email |
| `/session/email/verify` | Sign in with a six-digit code |
| `/session/email/link/peek` | Preview a link without consuming it |
| `/session/email/link` | Redeem a link and return the destination in the app |

### Dispatch and compatibility

In `worker/src/router.ts`, tracing wraps the whole request and the origin check runs before
dispatch. Hono sees the same URL pathname as the existing router. HEAD on `/api/v2/account` still
falls through to assets. Personal sync authenticates unsupported methods, including HEAD,
and returns 404 to a signed-in user. The old library alias `/api/v2/account/library/batch` still
works for GET and PUT.

`pathRoutes` in `worker/src/api-paths.ts` registers parameterised paths for churches,
libraries, email imports and shares. Each group supplies a full segment pattern for
each parameter, or `null` for a nonempty segment interpreted by the handler. The same
patterns produce Hono routes and OpenAPI parameters. Only the canonical path supplies
the published parameters, even when a legacy alias takes an extra ID.

A route miss continues through the existing handlers. A matched handler owns its answer,
including a 404. Matched responses default to `Cache-Control: private, no-store`.
This includes account, OAuth and session replies. Explicit cache policies, including
conditional reads for sync and shares, take precedence.

Unexpected exceptions go to the Worker log and the request trace. The 500 response
keeps the `error` and `message` fields and uses `Internal server error` for both.
A failed configuration check uses `server_misconfigured` for `error` and the same
generic message. Only the Worker log lists the settings that need attention.
Deliberate refusals still carry their client-facing reasons.

`signedInRoute` in `worker/src/api.ts` registers the method and path with Hono and records
the same operation for OpenAPI. Protected resource handlers share `requireSession` in
`worker/src/identity.ts` before reading the body. It checks the session cookie first,
then the older bearer token. OAuth linking reads the code first. Each resource checks
its own permissions. Church settings, members and teams share the active membership
lookup and keep role checks in the writes. Local HTTP uses the unprefixed cookie
described in `session-cookie.ts`. Keep the existing JSON reader for its media type handling
and error text. Zod checks the request shape. Shared parsers such as `cleanName` still decide
what the app can store. Both account forms, the account endpoint and first Google sign-in
use the same name rules. After trimming and collapsing whitespace, a name must have
1 to 100 Unicode code points with no control characters or unpaired surrogates.

Personal sync answers vary by Authorization and default to `private, no-store`. The response to
GET on `/api/v2/account/setlists` or `/api/v2/account/overlays` uses `private, no-cache` and an ETag. A matching If-None-Match returns 304 without a body.

The Worker measures JSON fields after serializing them as UTF-8. On writes, church
`licences` and the setlist `body` and `songs` fields each have a 64 KiB limit. The
whole songs array counts, including cues and extras. Song uploads allow
32 KiB each for `detection` and `form`. An oversized setlist gets an `invalid` result
inside its batch. Oversized licences or song metadata return 400.

Overlay writes accept up to 1 MiB (1,048,576 bytes) of UTF-8 JSON. The Worker
serializes the submitted `body` field and measures it before adding defaults or
filtering unreachable songs and setlists. The surrounding request fields, including
`baseVersion`, do not count. Larger writes return 400 and leave the saved document
and version unchanged. Existing documents remain readable regardless of size.

A malformed batch gets a 400. Inside a batch, each change gets a result even when a neighbour
is invalid. The operation schema describes valid inputs. At runtime Zod checks the batch
envelope and `parseSetlist` checks each record independently. Personal and team writes use
`writeSetlistBatch` to apply changes in order and notify shares of successful writes.

Setlist, overlay and song index reads use `conditionalJson` to hash and send the same
serialized JSON. Share reads calculate the ETag from metadata first so a 304 can skip
loading charts from R2. The contract tests check declared ETag and cache headers on both
200 and 304 responses.

Run `just openapi` and commit [the generated specification](openapi.json) and the page's types of it
(`src/js/account/api-types.ts`, below) with the route. `just check` rejects drift. The generator runs in Node and no endpoint serves the spec.

### What a request may say

**The schema that a route publishes is the one its body is read by**: `readBody(request, schema)`, and `readQuery` for what follows the `?` (`worker/src/request.ts`).
Its rules and the words of each refusal are in one place, `church-contract.ts` for a church's routes, so that the specification, the page's types and
the Worker cannot say different things. What the schema gives back is what is kept: trimmed, or null for nothing.

- A rule that JSON Schema has no word for (no control characters, a country that there is) is a `refine`, with a `describe` where a caller should know.
- `tests/request-contracts.node.test.ts` sends each route that takes JSON bodies of every kind: it answers 400 when its schema does not take the body, and never
  when it does. A new route is in it by itself.
- `lint/no-hand-read-body.grit` refuses a body read any other way.
- What is kept to the letter is checked, and kept as it was sent: `readBodyAsSent` gives both. A song's chart is known by the hash of its JSON, with its fields in
  their order and those of a newer app.
- Some things are apart, by decision, and the test names them. A typed code is above ("Sign-in and sessions"), and `/session/upgrade` refuses everyone. Three are read more
  loosely than they are published: a change in a batch that is not well formed has an answer of
  its own, and does not stop the others; a printed setlist takes the default for an option it does not know; and what a newer app keeps of a person's settings is kept as it came.

### From the page

The page calls a route by its name, and has its types from the contract:

```ts
const { songs } = await callApi('GET /api/v2/libraries/{scopeId}/songs', { params: { scopeId } }, connection)
```

- `src/js/account/api-types.ts` has what each route is given and answers. `just openapi` makes it from the specification (`scripts/api-types.ts`). It is
  types alone, so nothing of it is in the app.
- `callApi` (`call-api.ts`) fills in the address, each part made safe for a URL. `requestApi` gives the response back, for its headers or a body that is not JSON.
- `answerOf` and `refusalOf` (`api-answer.ts`) read what is answered. `lint/no-untyped-answer.grit` refuses a plain `response.json()` in the page's code.
- **An answer is not checked as it comes**: a newer Worker may say more than this version of the app knows, and that is kept (FORWARD_COMPATIBILITY.md).
  What has to be well formed to be used is checked by who uses it (`checkImport`, `validRecord`).
- A library has the same routes under `/api/v2/libraries/{scopeId}` and `/api/v2/teams/{scopeId}/library`: `LibraryRoot` (`library/library-root.ts`) is either.

### Checking changes against older clients

Run `just openapi-compat` after regenerating the spec. It compares the working file to
the copy at `origin/main`. Fetch main first to refresh that local reference. To check
another revision, use `just openapi-compat <ref>` with a local branch, tag or commit
that contains the specification. The checker reads local files and Git objects only.

`just ci` runs the same comparison. The GitHub Lint job compares the test merge to
its first parent (the target branch at the time of the run). On a merge to main the
first parent is the previous main. Even a PR editing only `docs/openapi.json` runs CI.

Run `just released-api` to check clients that reached users. Fetch the tags first with
`git fetch origin --tags`. The recipe itself is offline. It checks the API major of the
candidate and each protected client against the same policy the Worker serves. A
missing publication history, missing client record, omitted or retired major, or a
missing OpenAPI snapshot fails the check. It compares each distinct published spec
with the candidate using `just openapi-compat`. A reservation can precede a successful
retry, so the baseline comes from the publication commit.

With one channel, protect the most recent two publications by publication time. List
any older rollback targets by CalVer in `rollback` in `scripts/released-api.ts`.
An unpublished reservation never displaces a successful release. When channels split,
use the [protected channel pointers](BETA_CHANNEL.md#which-versions-stay-live) instead
of publication order. Keep the existing comparison against the PR base too.

To rehearse separate channels, run
`just check-channels BETA STABLE PREVIOUS_STABLE [ROLLBACK ...]` with published
CalVers. For example, `just check-channels 2026.12.23.13 2026.12.23.9 2026.12.23.4 2026.12.23.1`
tests four clients against the checkout’s Worker. It compares OpenAPI snapshots,
checks API support and runs the sync replays below. It also checks that Stable
declares support for opening the previous Stable local IndexedDB database schema.
Beta may be ahead. When Beta and Stable share a build, pass its version twice
and supply the last distinct Stable release as the third argument.

This is a read-only rehearsal. It takes the channel versions from the arguments,
keeps any configured rollback targets and does not change the default CI selection.
It does not move pointers, exercise browser migrations or deploy a build.

Run `just released-sync` to exercise the same protected clients, even when they share
an OpenAPI snapshot, and the last version published on each day of the last two weeks. For each publication the check loads the tagged TypeScript
transport and merge code with the checkout’s npm dependencies. It runs personal and team
setlist edits against the candidate Worker through Hono, with synthetic accounts and
the Cloudflare D1 database migrations on in-memory SQLite. A stale edit must receive
a conflict, preserve newer metadata and the leader when merged, and fail to recreate
a deleted setlist. The team replay also checks that an offline key change preserves
another member’s notes and unknown song fields. A writer who becomes a reader can
still read but cannot replay writes or deletions. Removing membership prevents both
reads and writes with the same session. The test checks conditional reads too.

The settings replay writes every candidate personal preference, lets a published
client sync twice and clear one known setting, then checks the result on a fresh
device. Run this before adding a key to `PERSONAL_PREFERENCE_KEYS`. Some older
clients turn settings they do not understand into deletions on their second sync.
Ship support for preserving unknown settings first. The replay covers protected
releases only. Older installations still using the same API can also sync, so
consider those clients before exposing a new setting.

The replay simulates the delayed write at the transport boundary. Browser tests cover
the local IndexedDB database queue and reconnect events separately.

`oasdiff` is pinned in `mise.toml`. Errors such as removing a route or making a
request body mandatory fail the check. Review warnings and keep old requests working
while adding a replacement. A field added to an answer is a warning
(`scripts/oasdiff-severity.txt`; decided 2026-12-27), though the schemas list every field and
allow no others: that holds the Worker to its contract, not its clients. A client ignores a
field it does not know, and one that refuses an answer for it is at fault. So is an object that may now
have fields that are not listed (2026-12-29: a newer app's, kept as they came, [FORWARD_COMPATIBILITY.md](FORWARD_COMPATIBILITY.md)). Removing a field or
changing its type still fails. The comparison covers only the documented contract.
Keep testing behaviour such as invalidating a session on logout in the Worker.

## Tests

Run `just test-node tests/worker-session.node.test.ts tests/worker-router.node.test.ts tests/trace.node.test.ts`.
The account property generates names and spacing with fast-check, writes through the Worker,
checks the response against the declared schema, reads back the result and checks a second
account. It uses the migrated SQLite stand-in for the Cloudflare D1 database. The seed and
run count follow [the testing guide](TESTING.md).

Run `just test-node tests/personal-setlists.node.test.ts tests/space-server-contract.node.test.ts tests/share-notify.node.test.ts`
for personal sync. The model sends generated changes through the Worker router, checks request
and response shapes against the OpenAPI source schemas, and compares results and stored records
with the in-memory server.

`tests/space-server-contract.node.test.ts` also sends mixed batches to the personal
and team routes. It puts malformed entries between a create and an update, then
tries a stale update. It checks the order of the results, the record returned on
conflict and the stored version. A batch of 100 still gives a result per entry.
A batch of 101 valid deletes must return 400 and leave the setlist in place.
These requests deliberately skip input schema validation in the test client.
Responses are still checked against the registered schemas.

Run `just test-node tests/internal-api.node.test.ts` to exercise every method and path
in `docs/openapi.json` through the Worker in process. The suite generates URL segments
from the published parameter schemas. Each operation gets a cross-origin request
(expected 403) and a same-origin request without credentials. The test checks the
declared security requirements and the actual response against independent expectations.
New operations require a session by default. Record exceptions in `publicRequests`
or `cookieRequests` with their expected signed-out status. The test rejects a fallback
to static assets or a call to Google. Use `CHORDLESS_FUZZ_RUNS` to vary the number of
examples per parameterised path and `CHORDLESS_FUZZ_SEED` to replay a run.

The same suite generates JSON bodies for account renames and personal batches.
The generator reads required fields, choices, ID patterns,
nullable versions and the batch size limit. It supplies a matching, songless setlist for
each put because the record itself is open-ended in the spec. Each case uses a fresh
SQLite fixture and calls the Worker in process. Replaying a batch checks the results
and stored state against the sync model a second time. A conditional read checks the
ETag and the empty 304 response.

The same suite generates song IDs and bundles from the OpenAPI components. It writes
through a team URL, checks the song through its library, then deletes and restores it
across both scopes. It checks the original chart in history, rejects a stale restore and
verifies the restored bundle through the team URL. `just test-node tests/library-server-contract.node.test.ts` compares
personal library requests with the in-memory model and checks the song schemas by status.

Run `just test-node tests/library-write-recovery.node.test.ts tests/library-history.node.test.ts`
to check interrupted saves. The model retries the same request after an upload failure,
a transaction rollback, a lost reply, a competing save or a permission change. A second
device can commit during the upload or before the retry. After each attempt the model
checks the chart a reader receives and every recorded version, author and chart.

Run `just test-node tests/pad-server-contract.node.test.ts tests/library-pdf-stage.node.test.ts`
for generated file requests. The pad model compares real responses to an in-memory library.
The PDF property varies the bytes and the staging account, checks that only that account can
attach the staged PDF once, then verifies the downloaded bytes and repeat upload. The file
suites use the same `checkAnswer` in `tests/api-contract.ts` as JSON routes. It checks
the status, media type and declared headers, including cache policies and session
cookies. Google sign-in and linking set a cookie only when they issue a session.
The checker parses a copy of JSON responses and leaves file streams for the tests
to compare byte for byte. It also checks that bodyless responses have no stream.

The test checks the expected HTTP status independently and selects the registered Zod
response schema by the actual status. When adding an operation, include it in a property
with an independent expectation for its effects. Extend the generator for new schema shapes.

Run `just test-node tests/church-rules-model.node.test.ts tests/church-activity.node.test.ts tests/space-server-contract.node.test.ts`
for the church membership and team sync models and the activity property. They check the
registered response contracts while comparing effects with independent expectations.
Out-of-order reads must keep each member's newest position and exclude their own changes
from the unread count.

Run `just test-node tests/shares.node.test.ts tests/overlays.node.test.ts tests/overlay-server-contract.node.test.ts`
for link access and personal overlays. Generated sequences vary the account, setlist ownership,
duplicate creates, stops and renewals. The overlay model compares conditional reads, stale
writes and reachability filtering with an independent in-memory implementation.

Run `just test-node tests/worker-session.node.test.ts tests/worker-router.node.test.ts`
for session contracts and dispatch. Generated sequences sign in through a local Google
fake, a legacy blob, an email code or an email link. They mix refresh and cookie
renewal, then sign out and check that both the cookie and refresh token stop working.
The tests capture email locally.

Run `just test-node tests/email-imports.node.test.ts` for waiting email imports,
and `tests/song-imports.node.test.ts` for songs waiting to be imported.
Generated cases vary the sender, expiry and which account reads or deletes an import.
They check both accounts’ lists after each step, including repeated deletes.

Run `just test-node tests/print-pdf.node.test.ts tests/worker-router.node.test.ts`
for PDF dispatch and rendering contracts. Generated jobs vary the song count and
layout. A local renderer captures what the Worker would give the browser, so no
Cloudflare browser session is needed.

## Next steps

When Stable has a release containing the spec, compare against that release too.
Keep sockets, Durable Objects,
telemetry, share pages and static files on their current paths.
