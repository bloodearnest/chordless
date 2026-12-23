## What and why

<!-- What changes, and the reason. Link the issue or TODO it comes from. -->

<!-- For API, Cloudflare D1 database or local IndexedDB database changes, describe
which released clients and direct upgrades were tested, how the change rolls out,
and which builds or rollback targets still depend on anything being retired. -->

## Release notes

<!-- For a user-facing change, add a new release-notes/<topic>.md with a heading
of ## New, ## Improved or ## Fixed and one short paragraph. Link it here. -->
- [ ] No user-facing change

## Checks

- [ ] `just ci` passes locally on the submitted commits
- [ ] Test catches logged in `docs/test-catches.jsonl`, with `"fix": "#<this PR>"`
- [ ] Docs changed with the code they describe
