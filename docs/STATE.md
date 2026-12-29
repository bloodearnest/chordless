# State: what is kept where, and how a change reaches everything that shows it

The rule here came from finding the same fault five times over: a copy of a record, held somewhere for a while, was saved back over a newer one, or never
heard that there was a newer one.

## Where state lives

1. **The library's local IndexedDB database** (`ChordlessDB`; DATA_MODEL.md): setlists, songs, charts. This
   is the authority for what the person sees. What the sync needs to know is kept beside them.
2. **What a person keeps for themselves** (localStorage; `setlist/local-state.ts`, `song-user-prefs.ts`): the capo,
   which sections are shown, private annotations, preferences. Most of it syncs through their account (PERSONAL_LAYER.md).
3. **A view's own state**: where it is (current song, scroll, edit mode), and what is tried on a song in the library. Thrown away with the view.

## The rule

> Stored state (1, 2) is the only authority. A view renders from it and from its own state (3). It
> never keeps a copy of a stored record that it later writes back.

Three things follow:

- **A write is a change to what is stored, not a save of a copy.** An edit reads the record, changes
  it and writes it in one IndexedDB transaction (`updateSetlist(id, draft => …)`), so it cannot
  undo a change made since the view loaded. An edit that has to be sent is queued in the same transaction (SYNC_ARCHITECTURE.md).
- **Every committed write says so, once, from the database.** Whoever made it (a page, an import, a
  sync, another tab), the same event is sent, saying what kind of record, which ones, and where the
  change came from. No writer announces for itself, and none can stay silent.
- **A view that shows stored state listens, and reads again.** Not "the sync tells the page": the
  database tells whoever shows the data.

## The change bus (`src/js/data-changes.ts`)

```ts
interface DataChange {
  spaceId: string
  kind: 'setlist' | 'song' | 'chart' | 'person' | 'score' | 'pad-set'
  ids: string[] | null                     // null: everything of that kind (a reset)
  origin: 'local' | 'sync'                 // local: made here by the user, so it may need sending
  remote: boolean                          // came from another tab of the app
}
```

- Sent as a `DataChangeEvent` on `window`, and on a `BroadcastChannel` to the other tabs, which
  send it on their own `window` with `remote: true`.
- `ChordlessDB` is opened with an `origin` (`'local'` by default; a sync opens it as `'sync'`).
  The origin is a fact about who is writing; nothing is silenced by it. What listens decides:
  auto-sync nudges on `origin === 'local' && !remote` (its own tab's edits: another tab's own
  auto-sync sends its edits), a view reads again on anything that is not its own write.
- A view's own writes need no special case: they are `origin: 'local'`, not `remote`, and a view
  that has just written compares the stored record with what it shows (the content hash), and does
  nothing if it is the same.

## Listening: `watchData`

A Lit `ReactiveController` that runs a loader and runs it again when a change of a kind the page
shows arrives for its space. The home list, the library and the add-song modal use it, so a page
is one declaration of "what I show" and not a load plus a hand-wired refresh.

The setlist page keeps its parsed songs (they are costly to build), but not the record they came
from: it reads the setlist again on a change and applies the difference to what it shows (it
already does this for a changed setlist, `applyChangedSetlist`), whatever the origin.

## What follows from it in the code

- **Edits** use `db.updateSetlist(id, change)` and `db.updateSong(uuid, change)`, which read, change and write in one transaction (`change` returns `NO_CHANGE` to leave the
  record). The page takes the stored result as its copy, and an edit that names a song at a place checks that it is still that song there.
- **A lint rule** (`lint/no-whole-record-save.grit`) bans `saveSetlist` and `saveSong` in the components, views, models and the setlist page. A record that is new says so with a `biome-ignore`.
  The library's own maintenance (`song-versions.ts`, `library-repair.ts`), imports, copies and the sync write whole records on purpose.
- **The setlist page** holds a copy of its setlist for showing (`currentSetlist`), and never writes it back. It follows a write by a sync or another tab (`applyChangedSetlist`, which compares
  content hashes, keeps the song being viewed and says what changed). It does not follow a write made in the same tab by something else.
  Draws of the whole setlist take turns, each reading it when its turn comes (`renderSetlist`), and the page listens for changes from before its first draw, so one saved while it is
  opening is shown after it. Until then a slow draw could finish last with what it had read first, and a sync during opening was missed (`tests/setlist-page-loading.test.ts`).
  What the page holds for a song by its place goes with the song in every draw, whoever moved it: how its sections are shown and its capo are read again by song, and whether it is shown as
  its lead sheet is carried over (`#sheetsFollow`). Until 2026-12-28 a setlist reordered by a sync left the lead sheet view at the place, on another song.
  Each song it shows holds its own entry of that copy, in the same place, so one method takes a stored setlist as the copy (`#takeStored`) and gives every song its entry again:
  when the two were changed apart, a key chosen after edit mode had been left was stored and not drawn, and a capo then wrote the old key back. There is a song for every entry, one that is not on
  this device too (`buildRuntimeSongs`): with one left out, an edit went to the song beside it. `tests/setlist-page-model.test.ts` holds this through random edits.
- **What a person keeps for a song in a setlist is kept by the song**, not by its place, so a setlist that someone else reorders leaves it with the right one. A song that is in a setlist twice shares it. There is no event for
  a change to it: the one other writer is a second tab, and the last write winning on a capo is harmless.

The random-edit models hold these rules (`space-data-model.test.ts` and its neighbours: TESTING.md, "Property tests").

## A promise that is not waited for

Biome's `noFloatingPromises` refuses a promise that is neither waited for nor marked `void`. It is one of Biome's experimental rules (`nursery`), so its name
may change when Biome is updated.

**`void` says only that it is not waited for, and not that a failure of it is dealt with.** One that fails is reported (`unhandledrejection`, `telemetry/start.ts`)
if reports are on, and the person sees nothing. So before writing it:

- What saves something that a person asked for says when it could not, as a toast with "Try again" (`#orSay` in `setlist-page.ts`), and catches it itself.
- What they changed is shown all the same where they need it now: a new key is drawn in the chart, saved or not.
- What starts sound says when it did not start.
- A move to another page (`goTo`), an animation, or drawing again is `void`: the router shows its own failure.
