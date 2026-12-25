# The library's history: an audit log, revert, and an activity feed

Status: **all five slices built** (the `activity` table and the Worker writing it, `worker/src/library-activity.ts`; the History section of the song info and restoring a chart, `worker/src/library-history.ts`, `src/components/song-history.ts`); the activity feed, `worker/src/church-activity.ts`, `src/components/church-activity.ts`; the daily email, `worker/src/activity-digest.ts`; invitations, joins, removals and leaving (slice 5) are in the feed and the email too. Proposed and agreed in outline with the user on 2026-12-05; the points marked
**proposed** are my recommendations, not yet confirmed. It is a **prerequisite of the chart editor**
(`docs/CHART_EDITOR.md`): with a record of every change and a way back, the editor's permissions can be looser (friction
and undo, not prohibition: `CLAUDE.md`). It also closes a gap in `docs/BACKUP.md`: R2 has no versioning, so an overwritten
chart is gone today.

## What it is for, and is not

It exists **to help a church manage its use of Chordless, and to recover from mistakes**: see what changed, who changed it, and
put it back (user, 2026-12-06). It is **not a compliance audit log** (nothing financial, nothing about patients or access): so no
tamper-evidence (no hash chain), no guarantee against someone with write access to the Cloudflare D1 database, no append-only
triggers, and no rule that keeps an entry for a regulator. Where convenience of recovery and strictness of record disagree,
recovery wins.

## What it covers

**Songs are the main thing:** a church library's (and a Personal library's) songs: an import, an edit, a revert, a new
variant, a rename, a change of the default, a merge, a delete and its restore, a PDF uploaded, a chart made again by the
generator.

**Later, a second step:** a church's **invites and removals** of people (the user, 2026-12-05). They are not built into the
first slices, but the design must not rule them out (below). This changes the earlier decision that Chordless keeps no
member history log (2026-12-03): that was said of a history of members and licence changes kept for its own sake, and is now
wanted for what an admin needs to see: who was invited, who was removed, by whom. Roles and licence changes are **not** part
of it unless the user says so.

Not covered: setlists, annotations, preferences, pads.

## What is there already

- **Immutable objects.** Bundles and source PDFs are not rewritten (`docs/CENTRAL_STORAGE.md`); a revision can name one.
- **The version guard.** `library_songs.version` rejects a stale write (migration 0015's trigger), so every accepted write has
  a number.
- **One writer.** The Worker is the only writer of a library song, and is where the editor's roles are enforced
  (`docs/CHART_EDITOR.md`). The log is written **in that same write**, so no path skips it.
- **Soft deletion** (#520). A delete is `PATCH …/songs/<id>` setting `library_songs.deleted_at` and advancing the version, and a restore clears it; the song, its chart and its R2 objects stay. The Worker logs each as a `delete` or `restore` entry in the same batch (slice 1), and **reverting a delete is the existing restore, not a new write**: one mechanism. Who may do what is as #520 has it (a writer may delete a variant while another version is active; the last version, and any restore, is an admin's), which is also who may revert.
- **Email.** `[[send_email]]` (Cloudflare Email Sending, from `signin@mail.chordless.app`) already sends the sign-in code, and a
  daily cron exists (`wrangler.toml [triggers]`), so alerts need no new vendor.

## The model

**One table, `activity`** (D1; `STRICT`, ULIDs, declared foreign keys: `docs/SCHEMA_RULES.md`; to be drawn and
approved before it is built), for the feed and for each song's history:

| column | what |
|---|---|
| id | the entry (ULID) |
| library, church | exactly one is set: the library a song entry is in (a church's or a person's), or the church an entry about the church itself (invite, removal) is in |
| kind | what happened (the kinds above) |
| actor | the account that did it; nullable, set to NULL if the account is deleted (the feed then says "a former member") |
| subject | for an invite or removal (later), the account it is about; nullable, NULL otherwise and once that account is deleted |
| at | a full timestamp (ISO 8601 UTC, milliseconds), set by the Worker; the ULID orders entries and is not the time |
| song | the song's uuid, or NULL for a kind that is not about a song (the later invites and removals) |
| number | the song's `version` after the write |
| content | the hash of the chart text this entry left the song with, or NULL |
| batch | a ULID shared by what one import or one action did together, or NULL |
| summary | a small JSON document: counts and section names, for the feed (never lyrics) |

**Kinds are data, not columns,** so the second step adds `invited` and `removed` with no new table. (If the column is `CHECK`ed
to its kinds, adding one is a table rebuild: decide when the schema is drawn.) A person's entry has `song` NULL and names
the person in `summary`; what is kept about a removed person is the minimum, to be settled with that step.

**The text is in R2 already, and is not copied** (built in slice 1): a song's bundle is stored under its own hash, `library/<library>/songs/<song>/<hash>.json`, immutable and never removed, so an entry's `content_hash` names the revision's text. **No code may delete a bundle object that an `activity` row names**, so the day a cleanup of old bundles is written, it must leave them. The same text twice is one object. The song's bundle is unchanged (`base` and `editedFrom` in `DERIVED_CHARTS` stay: they mean "the text a regeneration starts from", not history).

**A song with no history yet** gets a baseline entry from the Worker on its next write (the bundle as it was just before
it), so the first edit can be undone. No backfill job. Its `at` is when the baseline was written, not when the song was added; who added
the song, where that was told later, is the baseline's actor, and when is `addedAt` in its `summary`. (On 2026-12-23 this was filled in
by hand for the one library with songs from before its history: the actor as its owner said, `addedAt` the date of the first setlist
that has the version, at midday UTC. An original in no setlist has the date of the song's other version, and a song with neither has none.)

**Revert is a new entry.** Putting an old text back writes an ordinary write of that text (kind `revert`, naming the entry it
restores); history is never rewritten or removed. First slice: the whole chart, with the existing `chart-diff` comparison
beside it. Later: one section (the editor's splice, `docs/CHART_EDITOR.md`). Reverting a **delete** is the restore
that #520 has; a deleted song and its history are **kept** (below).

**Imports in bulk** share a `batch`, and the feed shows them as one line ("Alex imported 137 songs"), openable.

**Lost races** leave no history entry. Two writes can target the same version in the same millisecond.
The winning batch in the Cloudflare D1 database records that version in the activity table. A later
batch checks for that entry before inserting its own. A restore keeps a variant only if its own
activity ID was inserted. R2 may still contain an unreferenced bundle from a refused write.

**Hidden setlist-only variants** (`docs/CHART_EDITOR.md`) are logged but left out of the feed unless filtered for.

**Retention (user 2026-12-06): nothing is thinned or deleted.** A song's history and the text of every revision are kept for ever, including after the song is deleted, so a delete can be reverted at any time (soft deletion keeps the song, #520). Only a **source PDF** is worth deleting, and that is a later problem. **A deleted church's history goes with the church's content, after the church's 30 days** (confirmed, user 2026-12-06): the song bundles in R2 and the `activity` rows of its library, and its own rows (`church_id`: invites, removals), which the purge removes explicitly because the church register row stays and so its cascade does not run. Size: about 300 songs ×
5 edits × 8 KB is 12 MB: R2 pennies. Thinning old entries is a later question if a library grows well past that.

**A Personal library** has the same table and the same history (a History list in the song's info, with restore); no feed or email.

## Privacy

- The log is metadata and chart text kept in private R2, like the charts: authorised against the library, never by the object
  key. **No chart text or lyric fragment goes to telemetry, the feed's summary or an email** (`CLAUDE.md`); the feed names
  the song, the person, the kind and counts ("2 lines changed in Verse 1").
- Who made a change is personal data: shown to the church's members (who may see the activity, below), nulled on account deletion, and said in the privacy copy
  (`docs/COPY.md`, `src/text/en.ts`) when it ships. A church that is deleted takes its log with it after the 30 days.

## Who sees and does what (user, 2026-12-05)

| | sees | may revert |
|---|---|---|
| a Personal library's owner | its history | yes |
| church admin | the feed, every song's history | **yes: the only role that reverts** |
| worship leader, member | the feed, every song's history | no |

The editor's decision that fixing in place is admin-only stands **until this log exists**; then it is reviewed again,
because with the log a worship leader's fix, with an admin able to revert it, may be safe (`docs/CHART_EDITOR.md`).

## Slice 2: history and restore in the song info (built)

The song info dialog has a **History** section under Versions (`<song-history>`), for every member of the library: who did what and when
(a rename shows the old and new title), **Compare** on an earlier chart (the existing `<chart-diff>`: *Current version* and *Previous
version*), and, for an admin or a Personal library's owner, **Restore this chart**, asked once, with a toast to **Undo** (a restore of
the entry the song was at: one more line, nothing rewritten). A restore may **keep the current version as a variant** (a checkbox, off,
with a name defaulting to "Edited by <who>, <date>"): the same Worker batch writes the variant as a new song of the same `song_id`,
not the default, `variant_of` the default, with its own R2 object and its own history. A deleted song's newest entry offers **Restore
song**, which is #520's restore. It needs the network (a library kept on the device alone has no history); a restore reaches the
device's copy by the ordinary sync, which the section asks for at once.

Routes (`worker/src/library-history.ts`): `GET …/songs/<song>/history` (every member; each entry has who, `changedChart`, its chart's hash),
`GET …/history/<entry>` (the chart as that entry left it, read from its immutable bundle and checked against its hash), and
`POST …/history/<entry>/restore {baseVersion, keepAsVariant?: {label}}` (admin or a Personal library's owner; a stale `baseVersion` is a
409). What is restored is the chart and its lead sheet; the title, key and licence are not, because an entry records which fields changed
and not their old values. Undoing keeps a variant that was made: the undo is a restore only.

## The activity feed (slice 3, built)

A page for every member of a church, a reader too, at `/account/church/<id>/activity` (`church-activity-view.ts`), linked from the
church page by a row that says how many items are new ("4 new since you last looked"). It is not in the admin console, and a Personal
library has none. It is server-first, like the church screens: it needs a connection and says so offline.

- **Items, newest first.** Each is who did what to which song and when, from the church library's `activity` rows. The rows of one
  import share a `batch` and are **one item** ("Jo added 137 songs"), which opens to list its songs. Baselines are not shown; a rename
  shows the old and new title.
- **Filters:** what changed (all, added, edited, deleted and restored), who (the church's people), and a word of the song's title, each a
  query to the Worker, so a page is a page of what was asked for. "Load older" pages back.
- **A song opens its info on its History**, from this device's copy of the church's library: Compare and Restore are only there (an admin
  restores), so the feed has no mechanism of its own.
- **"New since you last looked"** is kept on the server with the person's membership (`church_members.activity_seen_id`, migration 0036), so
  a tablet and a desktop agree and nothing shows twice. It is the newest entry the person has been shown; it **only moves forward** (the
  Worker writes it where the stored one is older), so a device that looks later at less changes nothing. An item is new if it is newer
  than that and not the person's own; a person who has never looked has all of it new, once. Showing the unfiltered feed marks it read
  (`POST …/activity/seen`), and the feed's answer says where it was, so the line stays for that visit. It needs a connection, like the
  feed; the church page shows no count offline. Only the person can see it, and it goes when they leave the church.

Routes (`worker/src/church-activity.ts`, a member of the church only; any other is a 404): `GET /api/churches/<id>/activity?limit&before&kinds&person&song`,
`GET …/activity/new` (how many items are new to the person, and not their own), `POST …/activity/seen {entry}` (the person has read as far as this entry) and `GET …/activity/batch/<batch>` (the songs of one
import). One column, `church_members.activity_seen_id`, for the marker (migration 0036); slice 4's digest is meant to keep its own opt-in and watermark there too.

## Email alerts (slice 4, built)

An admin can ask for **one email a day** for a church, with a switch on the church's page (`<church-activity-digest>`, shown to admins only, off until they
turn it on). It is per admin and per church, so it is kept with the membership: `church_members.activity_digest` and `activity_digest_id` (migration
0037). The daily cron (`wrangler.toml [triggers]`, 03:17 UTC, after the shares cleanup) sends each admin who asked one email per church, to
the address they last signed in with (`account_identities`, by `last_seen_at`), from `activity@mail.chordless.app`, through the existing `EMAIL` binding.

- **What is in it:** the church's name, the kinds of change (Added, Changed, Deleted, Restored), the songs' titles and counts (an import
  is one line; up to twenty titles a section, then "and N more"), a link to the feed and a link to the church's page to turn it off. No
  lyrics, no chart and not who did what. Deletes are in it (a deleted song is always restorable, so a day's wait costs nothing). Nothing is
  immediate.
- **What is left out:** the admin's own changes, and baselines. When there is nothing to say, nothing is sent (and where only their own
  changes came, their place moves on).
- **Where it has got to** is `activity_digest_id`: the newest entry the last email covered. Turning the email on sets it to the newest entry
  then, so the first email is of what comes after, and turning it on again while on keeps it. It moves only once Cloudflare has taken the
  message, so **an email that could not be sent is sent again the next day**, from the same place.
- **Where it goes** is an address that is proved to be the admin's (`account_emails`), the one they last signed in with if there are several.
  A login's own address may not be proved, so it is never used by itself; with none proved, nothing is sent and it counts as a failure.
- **A failure** is on the run's trace and in the log: the daily run is a span of its own, `chordless.worker.daily` (`worker/src/daily.ts`,
  `withJobSpan` in `trace.ts`), with `chordless.digest.sent` and `chordless.digest.failed` and the exceptions recorded on it, and the Workers
  Log has the sender's code (`[ActivityDigest]`) and nothing of the email. One church's trouble, a D1 error say, does not stop the others,
  and the shares cleanup and the summaries do not stop each other (the run then fails, so the cron is seen to). At most 500 admins are
  written to in a run, and the rest the next day.
- **Turning it off** is the church page's switch, reached by the link in every email (a sign-in first): a one-click link would need a signed
  token, which is more to secure for a small audience. Only an admin can turn it on (`PUT …/activity/digest`, a 403 for anyone else); a person
  who stops being an admin, or whose church ends, is skipped.
- The privacy page says that the history records who changed a song, that an admin may ask for the email, and what is in it.

## The church's people (slice 5, built)

Four kinds of entry about the church itself, which have `church_id` and no `library_id` and no song: **`invited`** (an admin invited an
address: the role, how many teams, and the address), **`joined`** (the person accepted: actor and subject are them), **`removed`** (an admin
removed a member: actor the admin, subject the person) and **`left`** (a member left of their own accord). Roles and licences are not logged.
Each is written in the same D1 batch as the change, and only where it took (`peopleEntry`): a removal refused as the last admin's leaves none,
a code that was already used leaves none. The ones already there are not backfilled.

- **What is kept about a person** (decided with the user, 2026-12-08): the entry points at their account (`subject_account_id`) and says the role
  they had; their name is read from the account when the feed is shown, so it says "a former member" once the account is deleted, and nothing else
  is copied. It lasts as long as the church. An invitation's person has no account, so its entry keeps the **address**, which the daily run
  takes out after 30 days (`INVITE_ADDRESS_DAYS`; the entry then says someone was invited); the address is an admin's to see, as the
  invitations list is.
- **Who sees them:** every member sees the **names** of people in the feed (who joined, left or was removed, and by whom); only an admin sees an
  address. They are one more filter ("People joining and leaving").
- **In the daily email:** counts only ("2 people joined, 1 person removed"), no names: an email is a less private place than the app.
- **Church deletion** is not built (docs/CHURCHES.md): when its purge is, it removes the church's own entries explicitly, since the
  register row stays and the cascade does not run.
- The privacy page says what is recorded and that an address goes after 30 days.

## Slices

Each its own branch and pull request, with its tests (`docs/TESTING.md`).

| # | Slice | Needs approval | Done when |
|---|---|---|---|
| 1 | **The log.** The table; the Worker writes an entry and the revision text on every library song write (baseline on first write); none of it visible | the schema diagram, then the migration | every kind of write leaves an entry; a stale write leaves none |
| 2 | **History and revert in song info.** A list, Compare, Restore (admin; a Personal library's owner) | a drawing | an edit is undone and the undo is itself an entry |
| 3 | **The activity feed.** The page, filters, batches, the "new since" marker | a drawing | a member sees an import, an edit and a delete, and an admin reverts them |
| 4 | **Email.** The preference, the daily digest, copy and privacy text | the migration for the preference | an opted-in admin gets one email a day, deletes included, and none for their own actions |
| 5 | **Invites and removals** (built). Their kinds, their entries in the feed and the digest | what is kept about a removed person | an admin sees who invited and who removed whom |

Slices 1 and 2 come before the editor's core slice. 3, 4 and 5 can follow it.

## Open

Nothing: `kind` is not a `CHECK` (adding the people's kinds needed no rebuild).
