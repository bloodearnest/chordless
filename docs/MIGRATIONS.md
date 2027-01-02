# Migrations

The local IndexedDB database upgrades on each device when its app opens. The Cloudflare D1
database must work with multiple deployed clients at once. See [Beta and Stable releases](BETA_CHANNEL.md#worker-api-support)
for the planned compatibility policy.

The rules for what a table looks like (`STRICT`, foreign keys, ids, `WITHOUT ROWID`, `CHECK`s) are in
[SCHEMA_RULES.md](SCHEMA_RULES.md); this file is how a change of shape is rolled out.

## Changing a stored format and its API

Which places a new field may go in, and what older versions do with it: [FORWARD_COMPATIBILITY.md](FORWARD_COMPATIBILITY.md).

1. **Expand.** Make the Cloudflare D1 database additions compatible with the running
   Worker and rollback targets. Production deploys the Worker before applying migrations.
   Ship the migration before any code that requires it, or keep that code disabled until
   the migration completes. Add compatible reads before a client starts writing new fields.
2. **Migrate.** Keep both representations usable during the transition. Backfill where
   needed and test retry after interruption. Replay an offline edit against a newer record
   and check that unknown fields, explicit deletions and pending edits survive. For
   example, an older client can turn an unfamiliar setting into a deletion on its second
   sync even when the API accepts both requests.
3. **Retire.** Check [protected releases and rollback targets](BETA_CHANNEL.md#which-versions-stay-live)
   before retiring an API. Remove an old representation only once every supported API
   and deployable Worker can do without it. Keep the local IndexedDB database upgrade
   path for offline devices after their API retires.

`just released-api` checks the candidate’s declared local IndexedDB database range
against **every published client**. Its version must be at least the highest shipped
version and its upgrade floor must cover the lowest published floor. A reservation
without a publication does not change either bound. The check reads release metadata.
The [upgrade tests](#tests) exercise the actual migrations.

## The local IndexedDB database

One local IndexedDB database for each library (DEVICE_LIBRARIES.md), opened by `ChordlessDB.init()` in `src/js/db.ts`.
Its stores and the steps between versions are in `src/js/db-schema.ts`, and what a person is told of another version in `src/js/db-version.ts`.
The browser and the release manifest use the same schema version, `DB_VERSION` in
`src/js/release-versions.ts`. The browser handles upgrades as follows.

- `indexedDB.open(name, version)` runs `onupgradeneeded` if the stored version is lower, in one
  **versionchange transaction**. It is atomic: if the handler throws or the transaction aborts, nothing
  changes and the version stays what it was. It cannot `await` anything but IndexedDB requests (the
  transaction commits when its requests run out), so the steps are written with request callbacks.
- Only one connection can upgrade at a time: the others get `versionchange`, and the one waiting gets
  `onblocked` until they close.
- **There is no downgrade**: opening at a lower version fails with `VersionError`.
- There is no schema declaration, no history of what ran, no dry run. Devtools (Application, IndexedDB) can
  look at a database and delete it.

How it is done here: no library (`idb` and Dexie were looked at, and neither does what is hard here: skew,
rollback, telemetry). `onupgradeneeded` makes every store and index that is missing (`if (!contains)`, so a new
database and an old one end up alike), then `upgradeRecords(transaction, oldVersion)` rewrites what a version
changed, with `oldVersion < N` guards, so steps compose. Steps of versions before the floor (below) are not kept: `git log -S`
finds them.

### The floor

The oldest supported local IndexedDB database schema is v14 (`OLDEST_UPGRADABLE` in
`src/js/release-versions.ts`). An older version aborts the upgrade and raises `DatabaseTooOldError`. The data
stays untouched regardless of sign-in. Unsynced edits may exist only on that device.

Keep the forward path from v14 and every subsequent shipped schema, including Beta, even
after the corresponding API retires. Keep the fixtures in `tests/old-database.ts` and test
direct upgrades including pending edits. Never infer that a device holds no unsynced data
from its age or the absence of telemetry.

### Rules for a change

1. **Bump `DB_VERSION`, and add a snapshot of the version you left** to `tests/db-upgrade.test.ts`
   (`SCHEMAS`, in `tests/old-database.ts`): the test fails without it, and checks that the upgrade gives the
   stores and indexes a new database has. Add a test of what the step does to the records, from a
   database built with `oldDatabase()`.
2. **Derived data is cleared, not converted**, where it can be made again (v14 did this for the lead sheet).
3. **Destructive changes take two releases.** Copy in one, drop in the next: a store that is dropped in the
   release that copies it cannot be had back. (v15 dropped `melodies` at once, as scores can be read again.)
4. **Roll forward, never back.** A device that has been upgraded fails to open its database under an older build
   (`VersionError`), and a rolled-back service worker *is* an older build: devices that already updated install it.
   A bad release is fixed by a new one. (`wrangler rollback` in the deploy's smoke test is safe because nobody has
   updated to a build that failed its smoke test.)
5. Each step is idempotent where it can be, and does not depend on the app's other code: the records are read
   as they were, not through today's types.

### How a rollout goes

A new service worker installs and waits (`service-worker-core.ts`); the page is told, and the user reloads when
they choose (`app-update.ts`). So a device's code and its database change together, at a moment of the user's,
and builds a few weeks apart can be in the field at once without touching each other's databases. What can
go wrong:

- **Two windows.** The window on the older build lets go of the database when the newer one upgrades it
  (`onversionchange`), and can no longer use it: it says "Chordless was updated in another window. Reload this one to
  carry on." The newer window, if the older held it open, says "Close the other Chordless windows to finish
  updating." (`onblocked`).
- **Data older than the floor**: see above.
- **Data newer than the code** (a rolled-back build, or an old tab on a new database): `init()` rejects with
  `DatabaseNewerError`, and says "This device has newer Chordless data than this version can read", with a
  button that looks for a newer app.

**Moving to another database** is not an upgrade, and has rules of its own: DEVICE_LIBRARIES.md, "Moving a device".

## The Cloudflare D1 database

Its tables are the files in `migrations/`, numbered (`0001_...sql`), applied in order by the deploy
(`wrangler d1 migrations apply`, after `wrangler deploy`) and for development by `just db-local`.
Roll forward only, as everywhere: a change is a new file, never an edit of one that has been applied. It
must only add (a column with a default, a table, an index), because the Worker that was running
before the deploy keeps running on it for a moment, and again after a rollback. The tests run the files
as they stand against SQLite (`tests/d1-db.ts`).

**The exception: a rebuild (0011).** A migration may only add, except when a schema has to be put right in a
way SQLite cannot do in place (foreign keys, `NOT NULL`, `CHECK`s and dropped columns can only be added by making
the table again). `0011_schema_cleanup.sql` does that: every table is rebuilt under a `_v2` name with its foreign
keys, copied parents first, the old ones dropped, the new ones renamed. It is **not** safe for the Worker before it to
run on it, and the Worker after it cannot run before it, so it is deployed once, deliberately: `just db-backup` first,
read-only checks against production of the rows the migration assumes (counts of any that would break a new constraint, with `wrangler d1 execute --remote`), and not on a Sunday. D1 runs a migration
as one transaction and undoes it if any statement fails (tried on a local D1), and this one is written to fail
rather than guess (`tests/schema-cleanup.node.test.ts`). Merging the pull request that carries it is what applies it, as
for any migration, so it is merged when the owner is ready for that.

**The exception: a column renamed in place (0042).** `RENAME COLUMN` writes no row and keeps the table's trigger, keys and indexes, but a Worker that
knows only the old name fails from that moment. So the Worker that takes either name is put out first, in a release of its own, then the migration, merged alone, then a release without
the old name. From the migration on, no Worker from before the first of them can be rolled back to. Both of 0042 are of `library_songs`: `variant_of` and `variant_label` are `version_of` and `version_label`.

**The exception: names inside stored JSON (0043).** The setlists, what each person keeps and the history had field names from before January 2027 in their JSON. The Worker that
answers them all by the names of now was out first (API v2), so the rewrite changes nothing that a device is given: it keeps each row's version, by taking the trigger that wants a new one away and
putting it back in the same transaction, and no device has anything to take again. It is rehearsed on a backup, comparing every row with what the Worker makes of it (`src/js/old-names.ts`).

**Expand, then contract.** Because a migration may only add, a change of shape is two steps: the first
migration adds the new tables and columns and fills them from the old, the new Worker writes both, and a later migration drops the old
columns once nothing that could be rolled back to reads them (`0031_drop_drive.sql` did, for everything only Google Drive used).

**A migration merged alone** changes no build, and the deploy does not put out again a build that is live. It then applies the migrations by
themselves (`scripts/ci/migrations-changed.sh`). Before the code that needs one is merged, see that it is there, and not only that the deploy
is green: `wrangler d1 execute chordless-teams --remote --command "SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1"`.

**Backing up first.** The deploy applies a migration by itself, so the database is backed up before a pull
request that adds one is merged:
- `just db-backup` writes the whole database to `backups/` of the data folder (`wrangler d1 export --remote`; `docs/DATA_FOLDER.md`;
  it holds email addresses, so it is never committed, never uploaded as a CI artifact). Restoring it is
  `wrangler d1 execute chordless-teams --remote --file "$(just data-dir)/backups/<file>.sql"` into an emptied database, or
  into the local one to rehearse a migration on real data (`just db-local` first).
- The deploy also notes a restore point just before it migrates: `wrangler d1 time-travel info` in the
  job's summary gives the bookmark, and `wrangler d1 time-travel restore chordless-teams --bookmark <it>`
  puts the database back to that moment (D1 keeps that history for a limited time: check how long on the
  account's plan before relying on it past the day). It holds a time, not data.

## Tests

- `tests/old-database.ts` makes a database as an older version left it (a written-out schema, and records), and
  `schemaOf` describes one that was opened.
- `tests/db-upgrade.test.ts`: from every version below the current one, the upgrade gives a new database's stores
  and indexes, and there is a snapshot for each.
- A step's own test builds the old records and checks the new (`db.test.ts` for the older steps, `db-scores.test.ts`).
- `tests/db-open.test.ts`: what opening reports and tells (below), and preservation of the local IndexedDB database below the floor.

## What is reported

`chordless.db.open` is one span, only when an open is **upgraded**, **blocked** or **failed** (the many plain opens
are not worth the spans): `chordless.db.outcome` (`upgraded`, `blocked`, `failed`, and `too_old`),
`.old_version` (when there was one), `.new_version`, `.open_ms`, and for a failure `.error` (the DOMException's name: `VersionError`,
`AbortError`, ...) and `.error_message`. Every browser span carries `chordless.db.version`, the version of the database
last opened, so how far the devices have been upgraded is a query (COUNT_DISTINCT `device.id` by
`chordless.db.version`), and a smeared rollout can be seen to finish. See `docs/OBSERVABILITY.md`.

## A hash that a device remembers

A record's shape changes with a migration (above). What a stored hash is *made of* is also a stored format, and cannot be
migrated: the device keeps the hash, not what was hashed. Changing it needs the old definition kept for the compare, and a pinned
test of both: see "What a stored hash is made of" in `docs/SYNC_ARCHITECTURE.md`.
