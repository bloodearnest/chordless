# Backing up what Chordless holds

The server's copy (the D1 database, and the R2 bucket of song charts, source PDFs and pads: docs/CENTRAL_STORAGE.md) is the only
whole one: a device holds only its own libraries. R2 has no versioning, so an
object that is deleted or overwritten is gone; D1 keeps 30 days of point-in-time history of its own (Time Travel), which
protects the database and nothing in the bucket.

## `just backup`

```
just backup        # the bucket: CLOUDFLARE_API_TOKEN or the file .cloudflare-token (R2 read); the database: `wrangler login`, or a token with D1
```

It makes, under `backups/server/` of the data folder (`just data-dir` says where; every worktree has the same one: DATA_FOLDER.md),
readable by its owner alone, as it holds people's addresses and charts:

- `<time>/database.sql`: the whole database (`wrangler d1 export --remote`), one per run;
- `<time>/manifest.json`: the bucket's objects as they were listed (key, etag, size), one per run;
- `r2/<key>`: every object in the bucket, by its key, saved once. An object that is there already and the same is
  not fetched again, so a second run is quick. That is told from the file itself (R2's etag is the MD5 of the bytes), not from an
  earlier run's manifest: a run that was stopped is carried on from, and so is a copy of `r2/` from another computer. One that **changed** since (a pad that was replaced) is kept beside as
  `<key>.replaced-<old etag>` and the new one saved. **Nothing is ever deleted from the copy**, including an object the bucket
  no longer lists: it may have been deleted by mistake, which is what a backup is for.

It only reads on the server. It ends by checking the copy is whole: each object is, byte for byte, what the bucket listed, and every song
chart the database refers to (`library_songs.bundle_ref`) is in the bucket. It prints what it found, and exits with an error if
anything is missing.

Cloudflare allows 1,200 requests in five minutes, and each object is one: a first copy of a larger bucket reaches that, says so,
waits as long as Cloudflare asks and carries on, so it takes some minutes. Later runs fetch only what is new.

A backup on the computer that runs it is a backup against the server losing things, not against the computer: copy `backups/`
somewhere else now and then (an external disk, another machine). Run it before any change that deletes or rewrites data, and now and then.

## Restoring

**The database** (into an emptied database; the file is SQL):

```
npx wrangler d1 execute chordless-teams --remote --file "$(just data-dir)/backups/server/<time>/database.sql"
```

(or, to look first, into a local one: `--local --file …`). Within 30 days of a mistake, D1's own Time Travel restores a point in
time without this file: `npx wrangler d1 time-travel restore chordless-teams --timestamp <time>`.

**The bucket**, an object at a time, or all of them:

```
cd "$(just data-dir)/backups/server/r2" && find library account -type f ! -name '*.replaced-*' ! -name '*.part' | while read -r key; do
  npx wrangler r2 object put "chordless-songs/$key" --remote --file "$key"
done
```

(`wrangler r2 object put` sets no content type: put `--content-type application/json` for `*.json` and `audio/mpeg` for `*.mp3`.)

## Trying the data locally

`just clone-church` writes one church from the latest backup into the **local** Cloudflare D1 database and R2 bucket that
`just serve` runs against (never the remote ones: it uses wrangler's local simulation, in `src/.wrangler/state`, where the dev
server keeps its database because its root is `src/`), so its real songs,
setlists, teams and people can be tried on this computer, on `localhost`, with no risk to the live church.

    just db-local                              # once, and after a migration: makes the local tables
    just backup                                # a fresh copy, if the last is old
    just clone-church                          # the only church; or --church "St Mark" (a name or an id), --backup <dir>

It copies the church, its library (songs, and the files behind them), its teams and their setlists, and its people: the
members as they are, with their names and emails, and the roles. It does **not** copy sessions, login codes, shares, or a member's own overlays and personal library. Run it again after a newer
backup to refresh: the church's setlists and songs are cleared and written again, and the rest is updated.

To sign in, use a Google account that is a member of the church, through the dev project's client (its consent screen's test
users, docs/ENVIRONMENTS.md); a private window gives a second person. The people's emails are in the local database: it is on
this computer only, like the backups.

## Not yet

- A copy somewhere that nothing on this computer or in the Cloudflare account can reach (a scheduled job to another provider,
  with a key that can add but not delete). That is what protects against a compromise, and is the next step of the TODO's
  "backups" item.
- A check that a backup has been made lately.
