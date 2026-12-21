# Internal Worker API

The browser can keep an old build offline while the Worker moves on. Migrate one area at a
time, preserving the HTTP contract that those builds use. A public API is future work.

## What runs today

Hono handles the following internal operations.

| Method | Path | Purpose |
| --- | --- | --- |
| GET, PUT | `/api/account` | Read the account or update its name |
| GET, PUT | `/api/account/library` | Read the library counts or ensure the library exists |
| GET | `/api/account/setlists` | Read personal setlists in date and id order |
| POST | `/api/account/setlists/batch` | Apply up to 100 changes in order |

The library song operations below are available at both `/api/libraries/{scopeId}/songs`
and `/api/teams/{scopeId}/library/songs`. The latter resolves the team's church library.

| Method | Suffix | Purpose |
| --- | --- | --- |
| GET | (none) | List song metadata with an ETag |
| GET | `/{songId}/bundle` | Read the song and its chart and score |
| PUT | `/{songId}` | Create, update or merge a song |
| PATCH | `/{songId}` | Delete or restore a song at a given version |

The following paths are relative to `/api/libraries/{scopeId}` or `/api/teams/{scopeId}/library`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/songs/{songId}/history` | List up to 200 entries, newest first |
| GET | `/songs/{songId}/history/{entryId}` | Read the chart at an entry |
| POST | `/songs/{songId}/history/{entryId}/restore` | Restore at a given version, optionally keeping a variant |
| POST | `/import/pdfs` | Stage a PDF for the signed-in account |
| GET, PUT | `/songs/{songId}/pdf` | Download the latest PDF or attach a raw or staged PDF |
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
including refusals and 304s. The existing metadata and bundle parsers enforce size limits
and paired edit fields. A bundle keeps its original field order for serialization and hashing.

In `worker/src/router.ts`, tracing wraps the whole request and the origin check runs before
dispatch. Hono sees the same URL pathname as the existing router. HEAD on `/api/account` still
falls through to assets. Personal sync authenticates unsupported methods, including HEAD,
and returns 404 to a signed-in user. The old library alias `/api/account/library/batch` still
works for GET and PUT.

A route miss continues through the existing handlers. A matched handler owns its answer,
including a 404. Unexpected exceptions go to the existing Worker error reporter.

`signedInRoute` in `worker/src/api.ts` registers the method and path with Hono and records
the same operation for OpenAPI. Authentication runs before reading the body. The production
cookie and the older bearer token are both supported. Local HTTP uses the unprefixed cookie
described in `session-cookie.ts`. Keep the existing JSON reader for its media type handling
and error text. Zod checks the request shape. Shared parsers such as `cleanName` still decide
what the app can store. The name length applies after normalizing whitespace.

Personal sync answers vary by Authorization and default to `private, no-store`. The response to
GET `/api/account/setlists` uses `private, no-cache` and an ETag. A matching If-None-Match returns 304 without a body.
A malformed batch gets a 400. Inside a batch, each change gets a result even when a neighbour
is invalid. The operation schema describes valid inputs. At runtime Zod checks the batch
envelope and `parseSetlist` checks each record independently.

Run `just openapi` and commit [the generated specification](openapi.json) with the route.
`just check` rejects drift. The generator runs in Node and no endpoint serves the spec.

## Tests and next steps

Run `just test-node tests/worker-session.node.test.ts tests/worker-router.node.test.ts tests/trace.node.test.ts`.
The account property generates names and spacing with fast-check, writes through the Worker,
checks the response against the declared schema, reads back the result and checks a second
account. It uses the migrated SQLite stand-in for the Cloudflare D1 database. The seed and
run count follow [the testing guide](TESTING.md).

Run `just test-node tests/personal-setlists.node.test.ts tests/space-server-contract.node.test.ts tests/share-notify.node.test.ts`
for personal sync. The model sends generated changes through the Worker router, checks request
and response shapes against the OpenAPI source schemas, and compares results and stored records
with the in-memory server.

Run `just test-node tests/internal-api.node.test.ts` for requests generated from the two JSON
bodies in `docs/openapi.json`. The generator reads required fields, choices, ID patterns,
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

Run `just test-node tests/pad-server-contract.node.test.ts tests/library-pdf-stage.node.test.ts`
for generated file requests. The pad model compares real responses to an in-memory library.
The PDF property varies the bytes and the staging account, checks that only that account can
attach the staged PDF once, then verifies the downloaded bytes and repeat upload. The file
suites check declared statuses, JSON shapes, empty responses and binary media types.

The test checks the expected HTTP status independently and selects the registered Zod
response schema by the actual status. When adding an operation, include it in a property
with an independent expectation for its effects. Extend the generator for new schema shapes.

1. Move churches and teams, shares and overlays, and finally sessions.
   Keep sockets, Durable Objects, telemetry, share pages and static files on their current paths.
2. Review the specification diff against main, eventually against the Stable release.
   Choosing a compatibility checker is still open.
