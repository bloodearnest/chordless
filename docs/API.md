# Internal Worker API

The browser can keep an old build offline while the Worker moves on. Migrate one area at a
time, preserving the HTTP contract that those builds use. A public API is future work.

## What runs today

Only GET and PUT on `/api/account` use Hono. In `worker/src/router.ts`, tracing wraps the
whole request and the origin check runs before dispatch. Hono sees the same URL pathname as
the existing router. HEAD bypasses Hono because an implicit GET would change the response.
A route miss continues through the existing handlers. A matched handler owns its answer,
including a 404. Unexpected exceptions go to the existing Worker error reporter.

`signedInRoute` in `worker/src/api.ts` registers the method and path with Hono and records
the same operation for OpenAPI. Authentication runs before reading the body. The production
cookie and the older bearer token are both supported. Local HTTP uses the unprefixed cookie
described in `session-cookie.ts`. Keep the existing JSON reader for its media type handling
and error text. Zod checks the request shape. Shared parsers such as `cleanName` still decide
what the app can store. The name length applies after normalizing whitespace.

Run `just openapi` and commit [the generated specification](openapi.json) with the route.
`just check` rejects drift. The generator runs in Node and no endpoint serves the spec.

## Tests and next steps

Run `just test-node tests/worker-session.node.test.ts tests/worker-router.node.test.ts tests/trace.node.test.ts`.
The account property generates names and spacing with fast-check, writes through the Worker,
checks the response against the declared schema, reads back the result and checks a second
account. It uses the migrated SQLite stand-in for the Cloudflare D1 database. The seed and
run count follow [the testing guide](TESTING.md).

1. Move personal setlists next. Pin status codes, refusal bodies, cache headers and conditional
   reads first. Use the existing space server contract tests and keep the shared setlist parser.
2. Extend generated tests to derive request examples from the operation schemas and check
   responses by status. Keep independent expectations for which records should change.
3. Move library content, then churches and teams, shares and overlays, and finally sessions.
   Keep sockets, Durable Objects, telemetry, share pages and static files on their current paths.
4. Review the specification diff against main, eventually against the Stable release.
   Choosing a compatibility checker is still open.
