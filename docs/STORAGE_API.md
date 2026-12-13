# The storage API

This page described the interface a Drive sync engine used to keep a space's files, with Google Drive as one backend among several.
The engine, the Drive adapter and the interface for songs and setlists are gone: every space syncs with Chordless, through the Worker,
D1 and R2 (`docs/CENTRAL_STORAGE.md`). What is left is the interface of the **pad sets**.

## Pad sets (`src/js/storage/types.ts`, `PadStorage`)

A library keeps pad audio in R2 and its published list of sets in the Cloudflare D1 database (`libraries.pad_sets`).
The browser stages each key as an immutable object under `library/<library>/pad-audio/<hash>`. Publishing checks that all keys
have arrived and writes the new manifest in one conditional update. A failed upload leaves the published set readable.
Older sets still use `library/<library>/pads/<set>/<key>.mp3`. Unreferenced audio objects from interrupted uploads and replacements
are retained pending storage cleanup.

`PadStorage` is how the page and the Worker's pad routes talk about them:

| Call | What it is for |
|---|---|
| `listSets()` | the sets, with when each last changed (what the device's cached copy is checked against) |
| `replaceSet(name, files, progress)` | stage every key and publish the complete set |
| `ensureSet(name)` | the set of this name, made if there is none |
| `listFiles(setRef)` | the files of a set (none for a set that is not there) |
| `addFile(setRef, padKey, audio)` | one key's audio (`audio/mpeg`, up to `MAX_PAD_BYTES`) |
| `trashFiles(setRef)` | empty a set (R2 has no bin: its files are deleted), to fill it again |
| `read(fileRef)`, `readStream(fileRef)` | a file's audio, whole or as it arrives, for passing on without holding it |

The page's implementation is `src/js/storage/library-pads.ts` (calls to the Worker); the Worker's routes are `worker/src/library-pads.ts`
and the rules in `worker/src/team-pads.ts` (any member adds a set or a key it lacks; only an admin replaces one). The tests keep sets in
memory (`tests/memory-storage.ts`, and `tests/pad-server-fake.ts`, which `tests/pad-server-contract.node.test.ts` checks against the Worker).

## A set replaced on another device

A set keeps its id when it is replaced, so what a device keeps of it (each key's audio in the Cache API, the list of its files) is
of the version it listed. Two rules keep a device from playing two versions at once (a pad that changes sound from one song to the
next, mid-service), found by `tests/pad-sets-model.test.ts`:

- **A file names its version.** The file of a set published whole is `<set>:<key>:<hash>`, and reading it gives that audio, whatever
  has been published since (the superseded audio stays in R2 until a cleanup). So a key not yet fetched is of the version the
  device listed, like the keys it holds. A ref with no hash (a set filled a key at a time, or a list kept from before) reads what the
  set holds now.
- **A new version is taken whole.** When the device lists the sets (as it does each time the page is loaded) and a set's version
  (`modified`) is not the one it kept, it forgets that set's files and audio together, and a set chosen is now that version (with
  `PadSetChangedEvent`). A file that is gone (its version cleaned away) does the same. Between listings the device plays the version
  it had.
