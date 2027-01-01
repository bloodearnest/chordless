<!-- For a person: what changes for them and why, in one to three sentences, and anything they should look at or decide.
A screenshot if it changes what is seen. Everything else goes in the fold. -->

<details>
<summary>Details, written by an agent</summary>

## What and why

<!-- What changes, and the reason. Link the issue or TODO it comes from. -->

## Tests

<!-- What was tested and how, and what was not.
For API, Cloudflare D1 database or local IndexedDB database changes: which released clients and
direct upgrades were tested, how the change rolls out, and which builds or rollback targets still
depend on anything being retired. -->

## Checks

- [ ] `just ci` passes locally on the submitted commits, and so do the end-to-end tests of what changed
- [ ] What the tests caught is logged (`just test-catch`), or they caught nothing
- [ ] Docs changed with the code they describe

</details>
