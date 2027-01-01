# The data folder

What is kept but can never be committed (people's addresses, copyrighted charts) is in one folder that every worktree, and so every
agent, shares. `just data-dir` says where it is:

1. `CHORDLESS_DATA`, if it is set;
2. in an agent VM, `/data` (`AGENT_VM_DATA`), which is on the developer's computer and outlives the VM;
3. otherwise `data/` at the top of the **primary** checkout, which git ignores.

| In it | What | Made by |
| --- | --- | --- |
| `backups/server/` | copies of the server's database and bucket | `just backup` (BACKUP.md) |
| `backups/chordless-teams-<time>.sql` | the database alone | `just db-backup` (MIGRATIONS.md) |
| `backups/current/` | each song's current bundle, out of the last backup | `scripts/current-bundles.ts` |
| `test-data/private/emails/`, `test-data/private/charts/` | real emails and charts to test on | you (TESTING.md) |
| `test-data/export/` | SongSelect's charts and lead sheets, for `just chart-audit` | you (DERIVED_CHARTS.md) |
| `test-data/test-export.zip` | the export a branch preview starts from | you (PREVIEWS.md) |
| `test-catches.jsonl` | the log of what the tests catch | `just test-catch` (TESTING.md) |

Code asks `scripts/data-dir.ts` for it (`dataPath('test-data', 'private', 'emails')`).

## Sharing it

Several agents use it at once, so a recipe only adds to it, except `backups/current/`, which is made again each time. What a script writes in order to run it next
(the SQL of a change to the server's data) goes in `.work/` of its own checkout, where no other run can replace it.

Not in it: secrets (`.dev.vars`, `.cloudflare-token`), and the local databases of a running dev server or preview (`src/.wrangler/state`, `.preview/`):
SQLite files in use by one process, which two machines must not open at once.

## Moving to it

Before 2027 each worktree had its own `.backups/` and `tests/fixtures/private/`. `just gather-data` lists what every worktree of this clone still has, and
`just gather-data --apply` moves it. Nothing is written over: a file that differs from the one there already stays where it was, and is listed.
Run it on each computer that has a clone.
