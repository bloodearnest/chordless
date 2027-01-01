# What goes in which folder of `src/js`

The page's code that is not a component (`src/components/`) is in `src/js`, in a folder for each area. A file keeps a name that says what it is
without its folder (`score/score-read.ts`), so that it can be named in a doc, found by its name and imported in one form.

| Folder | What is in it |
|---|---|
| `account` | signing in, the person's account, and calls to the Worker as them |
| `app` | the shell: routes, starting, updating and installing the app, the service worker, what the device stores, help |
| `chart` | a chart as text and as sections: reading it, its form and structures, keys and transposing, and the chart made from a lead sheet |
| `cues` | what is written on a chart: cues and notes (CUES.md) |
| `import` | songs and setlists on their way in: files, lead sheets, emails and SongSelect (IMPORT_WIZARD.md, EMAIL_IMPORT.md) |
| `library` | songs as they are kept: reading, adding and changing them, their versions, and editing a chart |
| `media` | pads, the click and the media player |
| `score` | a lead sheet as music: reading, writing, changing and drawing it (LEAD_SHEETS.md) |
| `settings` | what a person has chosen for themselves: how the app and a chart look, and what they play |
| `setlist` | a setlist and its page |
| `share` | share links, made and opened (SHARING.md) |
| `spaces` | spaces, churches, teams, people and libraries, and what a device holds of each |
| `sync` | sending and fetching changes, and the live channel (SYNC_ARCHITECTURE.md, LIVE_SYNC.md) |
| `speed-test`, `storage`, `telemetry` | the speed test, the pad sets' storage, and traces |
| `utils` | small helpers that know nothing of songs or spaces, and a few that do |
| `views`, `models` | the pages the router shows, and what they share |

**Beside the folders** are the app's start (`app.ts`), what every area uses (`data-types.ts`, `text.ts`, `toast.ts`, `ulid.ts`, …) and the local IndexedDB
database (`db.ts` and `db-*.ts`). A new file goes in a folder unless most areas would import it.

A few paths are named outside the code that imports them: the chunks in `vite.config.ts`, `biome.json`, `knip.json`, `tsconfig.sw.json` and
`docs/coverage-floor.json`. Look there when a file is moved: a chunk that names no file fails nothing, and only changes what the app downloads.
