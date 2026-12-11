# A song changed in two places

Status: **designed with the user on 2026-12-11; built: the engine, the page, and the toast and marker that lead to it** (below,
"Built"). Left: a church team's wrapper and a Playwright test of the page in the app with a real clash. The wording of what the person reads is settled (below); the rest is a recommendation until built.

## Why

When a song's chart or details are changed on this device **and** in the library since they last agreed, the song sync cannot
merge them (it keeps a hash of what was agreed, not the text: `docs/SYNC_ARCHITECTURE.md`, "The songs of a library"). It keeps
this device's copy, ends the sync with `LibrarySongSyncConflict`, and does so again at every sync. The person is told
"This change is saved on this device, but could not be synced", with the reason behind Details, and has **no way to resolve it**.
A dead end, which `CLAUDE.md` rules out ("friction, not prohibition… never a dead end"). It was found on 2026-12-09 on a clash
that was not even real (`docs/SYNC_ARCHITECTURE.md`, "What a stored hash is made of"), which is how long it can go on.

## What a clash is

One song, with something changed here and in the library since they agreed:

- **The chart changed in both places.**
- **The details changed in both places** (key, title, variant label, whether it is the default, where it came from), the chart
  being the same.
- **A song this device has, that it never agreed on with the library, and that differs from the library's** (a device that had
  the song before it was in the library).

A change in one place only is not a clash: it is taken or sent. A change that looks like one but is the old hash definition's
doing is not one either (`legacyMetadataHash`).

## Built: the engine (slice 1)

- **`libraryClash` on the song** (`LibraryClash` in `data-types.ts`: the kind, the library's version when found, when first
  found), written by the song sync at the end of a pass for each song it found clashing, and taken off one that no longer does.
  A song already recorded as it is now is not written. A moment's race with a change made here while the pass ran is told, as
  before, and is not recorded.
- **`resolvePersonalSongClash`** (`library-song-sync.ts`), over the library's current version: `device` sends this device's
  version, based on the library's current one; `library` takes the library's, and with `keepDevice` (the default) first keeps this
  device's chart as another version of the song, labelled "From this device", when it differs (`copyAsVariant`). It is refused
  with `LibraryClashChanged` when `shownVersion` is not the library's, and leaves everything as it was. A church team's
  `resolveTeamSongClash` is for the page to add, when a church space has one to call it.
- **A clash no longer holds up the space's setlists.** The songs were synced first, and a clash ended the sync there with an
  error, so `sync.sync` for the setlists was never reached: for as long as a clash lasted, **none of that space's setlists
  synced**, in either direction (seen in the traces of 2026-12-09, which have no `chordless.sync.pull` or `push` for the
  failing runs). `syncSongsThen` runs the setlists after the songs whether or not they clash, and throws the clash after, so the
  failure is told as it was until the toast of slice 2 replaces it.
- **Tests.** The song model test records and resolves: a device that differs from the library must say so on the song, and after
  the run every clashing song is chosen over, with random choices and settings, then everything settles: nothing clashes, every
  device holds what the library holds, a choice does what it says, and a chart is kept as a version exactly when it was asked
  for and differed. Scenarios for each kind and choice, a choice over a version the person was not shown, and a clash that stops
  being one. With the engine broken three ways (nothing sent, nothing kept, nothing recorded) the random run fails.
- **Telemetry:** `chordless.sync.song_clash_resolved`, with every fact of the choice.

## Built: the page (slice 2, first part)

- **The route** `song-clash`: `/songs/<uuid>?clash` and `/songs?clash` (`docs/ROUTING.md`), the view `song-clash-view.ts`, and the
  component `<song-clash>` (`src/components/song-clash.ts`). What it reads and does are properties (`load`, `choose`, `list`),
  the app's by default (`src/js/song-clash-page.ts`), so that it is tested, and photographed, with a song that clashes and no
  library.
- **What differs, not two whole charts.** Seen on a phone, a full chart pushed the choice a song's scroll below the heading, and
  two tabs show one chart at a time, so what changed has to be found by flipping between them. The page opens with the chart's
  lines that are only on this device and only in the library (`js/line-diff.ts`, the first eight of each, the rest counted),
  the details that differ as a short table, and the choice; the two whole charts (`chart-diff`) are behind "Look at both charts".
  The whole choice is on the first screen of a phone.
- **Each side by where it is**: "this device", and "your library" or "{ church }'s library" (`churchName`, else "your church's
  library"). A reader of a church's library is offered only the library's version.
- **Left for the rest of slice 2:** the toast, the marker on the song and in the library list, the church team's wrapper where
  a church space is concerned (`resolveSongClash` takes any root, and the page picks it from the space), and a Playwright test of
  the page in the app with a real clash.

## Built: the toast and the marker (slice 2, the rest)

- **A toast, once for each new set** (`js/song-clash-telling.ts`, wired in `space-data-runtime.ts`): when a background sync ends
  with `LibrarySongSyncConflict` it is no longer *"This change is saved on this device, but could not be synced"* (which a clash
  is not), but *"{ title }" was changed in two places. This device keeps its own version until you choose.* or, for several, the
  count, with one action, **Choose**, to the song's page or to the list. `ClashTelling` remembers what was told of for each
  space, by song and the library's version when found: the same songs found again at the next sync are not news, one whose
  library version changed is, and one chosen over is forgotten, so it is told of again if it clashes again. A sync that finishes
  with nothing waiting lets a space be told of afresh. A race with a change made here (not recorded on a song: see above) is
  not told: the next sync does not find it.
- **A marker on the song in the library list** (*Changed in two places* beside its title, on the card) and **a banner over the
  open song** (`<song-clash-banner>`, a link to its page): so a person who missed the toast finds it where the song is.
  `libraryClash` goes with the song as the page and the list read it (`SongWithContent`).
- Not on the setlist: the setlist is for playing, and the song there is this device's own version, as it was.

## What the person is told, and where they choose

Nothing here navigates by itself, and nothing stops the setlist: until a choice is made, **this device keeps showing, and
playing, its own version**, and nothing is overwritten on either side.

- **A toast, once for each new set of clashes**, not at every sync, with one action:
  - one song: *"{ $title }" was changed in two places. This device keeps its own version until you choose.*
  - several: *{ $count } songs were changed in two places. This device keeps its own versions until you choose.*
  - the action: **Choose**.
- **A marker where the song is:** on its row in the library list and a banner on its page: *This song was changed in two places.
  Choose which version to use.* (Not on the setlist: the setlist is for playing.)
- **A page, not a modal:** `/songs/<uuid>?clash` for one song (beside `?melody`, `docs/ROUTING.md`), and `/songs?clash` for the
  list of songs waiting for a choice, so several are taken one after another. The comparison needs the width (the song's
  history compares in a modal today, and is cramped on a phone), it has a back button, it can be linked to from the toast and
  the banner, and it survives a reload. Preferences are a modal because they must not interrupt a live setlist; this is not
  needed mid-song, because the device's copy plays meanwhile.

## The choice

The page shows the two versions: a chart with `chart-diff` (`src/components/chart-diff.ts`), details as a short list of only
the fields that differ, one column *On this device* and one *In { $library }*. `{ $library }` is "your library" in a Personal
space and the church's name ("Grace Church's library") in a church: each side is named by where it is, never as "yours" or
"the library's".

> **"{ $title }" was changed in two places**
>
> This device and { $library } each have their own version. Until you choose, this device keeps showing its own, and nothing is
> overwritten.
>
> - **Use the version on this device**
>   { $library } will be changed to match this device. Its current version stays in the song's history.
> - **Use the version in { $library }**
>   This device will change to match it.
>   - ◉ Keep the version on this device as another version of the song *(the default)*
>   - ○ Discard the changes made on this device
>     *This device's changes to "{ $title }" will be deleted. This can't be undone.*
> - **Decide later**

- **The safe choice is the default**, so a quick press destroys nothing. Choosing "Discard" changes the button to **Discard and
  use the version in { $library }**, which names the loss, and shows the warning: that is the friction for the one thing that
  cannot be undone afterwards (the library's history has only what was synced, so this device's unsynced changes are in no
  history; see `docs/LIBRARY_HISTORY.md`).
- A clash **in the details only** has no chart to keep or discard: the radios do not appear, and the second choice says *The
  details on this device are replaced.*
- "Use the version on this device" is an ordinary write, based on the library's **current** version (the Worker rejects a
  stale one, so it cannot overwrite what it has not seen), and the library's history records it, so it can be put back.
- Keeping this device's chart as another version is `copyAsVariant` (`chart-edit.ts`): the song gains a version labelled for
  where it came from, as the lead sheet one is. It is made only when the text differs.
- **Someone who may only read the library** (a reader of a church's library) is offered only "Use the version in
  { $library }": `CLAUDE.md` says read-only should stop writing back, never local edits, so keeping a local-only copy is a
  separate piece of work, left out of the first version.
- **No server change.** A resolution is a write the Worker already takes, or a download the device already makes.

## What is recorded

The clash is recorded **on the song** (`libraryClash`: which kind, and the library's version when it was found), so that:

- the sync no longer ends with an error for it at every pass (the song is not failing: it is waiting for a choice), and it
  carries on with every other song; the generic "could not be synced" toast is no longer shown for a clash;
- the toast is told once for a new set, and the marker has something to read;
- when the library's version changes again before the choice, the clash is **updated** (the comparison on the page is of what
  there is now), and never decided on what was seen earlier.

A clash that is no longer one (the other side has since taken what this device has, or the person has changed this device's
copy back to the library's) is cleared by the next sync.

## The engine first

`resolveClash(song, 'device' | 'library', { keepDevice })` in `library-song-sync.ts`, with the page and the toast built on it.
It is where a fault would lose someone's edit, so it has the strongest tests before any page exists:

- The song model test (`library-song-model.test.ts`) gains a **`resolve` action**: a device with a clashed song chooses at
  random, with either setting. Properties: after it, and a settle, **no clash outlives its resolution**; the devices and the
  library agree; choosing the device's leaves the library with the device's version; choosing the library's with
  `keepDevice` leaves this device's text **as another version** (no edit lost), and without it leaves the device equal to the
  library. The generator's songs (`tests/realistic-library.ts`), with devices that begin as older builds left them, are what
  it runs on.
- Scenarios beside it for each kind of clash and each choice, and for the library changing between finding a clash and
  choosing (the choice is refused, and the page shows what there is now).
- A **choice is refused rather than applied** when the library's version is not the one the page showed.

## Telemetry

A span for each clash found (the song, its kind, the hashes and versions: everything the compare knew, as
`chordless.sync.song_clash` records today), one for each time the page is shown, and one for each choice with the setting
and the outcome. Never the text of a chart.

## Words

All of it in `src/text/en.ts`, asked for by name (`docs/COPY.md`): whole sentences, the count a selector, `{ $library }` and
`{ $title }` given by the code. No fragment is joined to another in code.

## Order of building

1. **The engine** (built), with the clash recorded on the song, the resolve phase in the model test and the scenarios. No page
   yet; what the person sees changes only in that the setlists of a space with a clash sync again.
2. **The page**, `?clash`, with the choice, and the toast and marker.
3. Later, if wanted: a local-only copy for a reader; the clash list's marker in the setlist's overview.

## Not decided here

- Whether a clash that has waited a long time should say so (a song changed in two places a month ago is probably forgotten).
- Whether a church's admin should see which songs have clashes on which devices: it would need the clash on the server, which
  today knows nothing of it, and it would send a title or a key to Honeycomb or the Worker, which `CLAUDE.md` rules about.
