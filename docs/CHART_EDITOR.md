# The chart editor: changing a chart, and where the change is kept

> **A new design is under review (2026-12-23): `docs/SONG_VERSIONS.md`.** If approved, an edit always makes a version, and "Fix the song" is no longer
> a change in place.

Status: **a design, nothing built.** Settled with the user on 2026-12-05 (the decisions are listed at the end). It
supersedes the "Editing songs" paragraph of `docs/PERSONAL_LAYER.md` and the editor plan in `docs/VARIANTS.md`
("Editing a chart"); both point here. The data plumbing it writes through is built: `src/js/chart-edit.ts`
(`editChart`, `resetEdit`, `copyAsVariant`, `keepEdits`: `docs/DERIVED_CHARTS.md`, slice 9) and `overwriteSong`.

**Prerequisite (2026-12-05): `docs/LIBRARY_HISTORY.md`,** an audit log of the library's imports and edits, with revert and an
activity feed. Its slices 1 and 2 (the log, and history with restore in song info) come before slice 1 below; with
them an edit can be undone, and the roles here may be loosened later (the worship leader's fix in place, with an admin able
to revert it).

Two questions, answered separately: **how** a person edits (the editor), and **where the edit is kept** (the scope).

## The editor: one text area over a range of the ChordPro

There is one editor, a native monospace `<textarea>` over a **range of the chart's ChordPro source**. What differs is the
range it opens on:

| Opened from | Range | Notes |
|---|---|---|
| song info, "Edit chart" | the whole file | the only place raw metadata (`{title}`, `{key}`, `{ccli}`, `{tempo}`) is fixed |
| a section's controls (edit mode) | that section, its name line included | the section name is part of the fragment |
| a long press on a word or a chord (edit mode) | that line | the size a typo wants |
| a long press on a chord | the chord only | a small chord picker, not a text area |

A **"Show whole chart"** button widens the range, so the three text editors are one component. Saving **splices** the
fragment back into the source text (a pure function, tested alone), then saves the whole text as below. Cancelling a
changed edit asks first. An empty or unparseable result is refused (an empty text area must not wipe a song).

**Long press** is the annotation press (`docs/ANNOTATIONS.md`, "Making annotations": about half a second, right-click,
Enter or the context-menu key; the same targets, and `snapOffset` to find the word). Its menu becomes: *Annotate*, *Edit
chord*, *Edit line*, *Edit section*. Annotating stays in edit mode; so do the section pencil and the long press, to keep
live mode minimal. "Edit chart" in the song info dialog is available live (`docs/VARIANTS.md`: the friction is the dialog
and the cancel confirmation, not edit mode).

**What the parser has to give:** the source range of each line and each section. Not checked yet whether it does; if not,
adding it is the first piece of work.

### Pitfalls the editor must handle

- **The key.** The page shows the song in the setlist's key; the text is stored in the song's own. The text editor shows
  the stored text and says so ("stored in G, showing in A"). The chord picker writes back in the **stored** key (the
  inverse of the transposition, the capo and the pitch).
- **Raw metadata is identity.** A change to `{ccli}` or `{title}` changes the song's id (`ccli-…` or `title-…`, shared by
  its variants); a change to `{key}` breaks the transposition of every setlist entry. The whole-file editor says so before
  saving and, for the id, leaves the change to an admin (the same rule as the Replace in `docs/VARIANTS.md`).
- **A renamed section** can lose its hidden or collapsed state and move annotations anchored by name. Annotations find their
  place again (`annotations/anchor.ts`); the keying of section state is to be checked when the editor is built.
- **A chart with a lead sheet.** An edit can make a section disagree with its sheet. The detector runs again on each save
  (`refreshDetection`), the notation and bar grid follow it section by section, and the save says which section lost them.
- **Undo.** A save is followed by a toast with Undo (fifteen seconds): `resetEdit` for an edit in place (the `base` is kept),
  the deletion of the copy for the others.

## Where the edit is kept: the scope

Four reaches, from the widest. The person chooses (as the annotation editor chooses "Just me" or "Everyone"); **only the
scopes the person may use are offered, and the widest of them is never a dead end**: whoever cannot fix a chart for
everyone can always keep the change for a setlist, and the last slice (below) is for those who cannot even do that.

| Scope | What is written | Who |
|---|---|---|
| **Fix the song** | the row is edited in place (`editChart`; its `base` and `editedFrom` are kept, so it can be reset); every setlist that plays it shows the fix | **church admin** (in a Personal space, its owner) |
| **New version** | a copy as a proper variant (`copyAsVariant`), named by the person; the setlist's entry is switched to it, keeping its key and tempo | **worship leader** and admin |
| **This setlist only** | a *hidden* variant (below); the entry is switched to it | those who control the setlist (`docs/PERSONAL_LAYER.md`, `docs/CHURCH_TEAM_DESIGN.md`: the leader, a worship leader, an admin) |
| **Just me** | not decided: the last slice | anyone |

**The default scope** is the narrowest the person may use when the editor is opened from a setlist (a stray edit then
reaches one setlist, and mid-service nothing changes under the band), and "Fix the song" from the library. After a save for
a narrower scope the toast offers the wider one: "Saved for this setlist. Make it the song's fix" (friction in the helpful
direction: the person asks again, with their role checked).

**A worship leader reaches everyone through the admin.** A worship leader makes a new version; an admin makes it the song's
default (the existing "Make default", `docs/VARIANTS.md`, decision 2), or applies it as the fix. Fixing in place and making
a variant the default change what everyone gets by default, so they are one permission level. A one-tap "propose as the
fix" on a version is a small addition, not part of the first slices.

**A non-default version** may be fixed in place by its creator, a worship leader or an admin (the admin rule is for the
song's default).

### The hidden variant (this setlist only)

A "this setlist only" edit is a **row of `library_songs` that is scoped to a setlist**: a variant (`variant_of` names the
chart it was made from, the label is made by the app) that belongs to one setlist and is not listed anywhere else. The
entry names it with `songUuid`, as it names any variant, so what already works for a variant works for it with no new
path: the bundle in R2, sync, the detector and the lead-sheet gate, share links (which read a setlist's songs by uuid),
the export, and keeping an edit when the original changes (`editedFrom`, `keepEdits`).

- **Schema:** one nullable column naming the setlist (a foreign key; NULL for every row there is), and its index if it is
  queried. This is a migration: **read `docs/SCHEMA_RULES.md`, draw it with `just schema-diagram` and get approval first.**
- **Hidden** means: not in the library list or the song picker, not found by search, skipped by the library repair
  (`chartFingerprint` would merge it into the chart it came from), not counted as a version in "Versions", and not the song's
  "last played".
- **Promotion** (a worship leader chooses "keep this for the library") clears the column: it is then a normal variant. This
  is why the scope is cheap to widen.
- **Deleting the setlist deletes it** (cascade). A setlist already played keeps its chart: the text is a record of what was
  played, not of the song as it is now.
- **When the original is fixed later** the hidden variant does not follow. The setlist's song info says "the original was
  fixed since", with compare, keep my edits, or drop them (the flag that row B has when it is made again under edits).
- A hidden variant is not a copy of anyone's licence: its CCLI number and song id are the original's, so the usage report
  counts the song once.

### The permissions are checked by the Worker

A church's roles are known to the Worker, and the library is shared by every team, so **the Worker enforces the table above**
for writes to a library song: editing a row in place needs an admin (or, for a non-default version, its creator or a worship
leader); creating a variant needs a worship leader; a hidden variant needs control of its setlist. This differs from the
song delete and the setlist's key, which are advisory (`docs/SPACES.md`, "Roles"), because those are accidents of the
interface and this changes what every musician sees. What the Worker enforces today for a library song's write has not been
checked and is the first thing to read. An offline edit made when the person was allowed and sent after they were not is
refused with a toast (and kept as a copy on the device: nothing is lost).

## Slices

Each its own branch and pull request, with its tests (`docs/TESTING.md`).

| # | Slice | Needs approval | Done when |
|---|---|---|---|
| 1 | **The core.** Source ranges from the parser; the splice and its checks, as a pure module; the whole-file editor in the song info dialog; *Fix the song* and *New version* through the existing plumbing; one role-check function, used by the page and the Worker; the toast with Undo | - | a chart is edited, saved, undone, reset, and refused for a role that may not |
| 2 | **Section and line.** The section pencil, long press and its menu, the line editor, the chord picker, the stored-key writing | a drawing of the menu and the picker | a typo is fixed from a long press, in any key |
| 3 | **This setlist only.** The migration, the hidden variant, its hiding in lists and search, promotion, the "original was fixed" flag | the schema diagram, then the migration | an edit stays with its setlist, is shared and exported with it, and is promoted |
| 4 | **Just me.** To be decided *after* 1 to 3 have been used (below) | - | - |

Slices 1 and 2 need no migration. All of them come after the log and revert of `docs/LIBRARY_HISTORY.md` (its slices 1 and 2).

## The last slice: Just me (undecided)

`CLAUDE.md` says read-only must never stop a local edit and a last-minute change must work for everyone, which a church
member with no worship leader role cannot do with the three scopes above. Whether the cost is worth it is for later. Two
shapes:

- **In the setlist's personal layer:** the text and the hash it was based on, in the setlist's local state (`setlist_local`),
  which already syncs privately through the person's own account (`overlay-sync.ts`). Small, no schema change, a second way
  of keeping a chart's text that the page must apply.
- **As a variant in the person's own Personal space** (the user's suggestion, 2026-12-05): the edit is a copy of the song in
  their Personal library, and the personal layer says "for this setlist entry, play that song". It reuses everything a
  variant is (the bundle, sync, the detector, versions), survives on every device, and is private by construction. Open
  points: a shared setlist's entries must name songs of its own library (the Worker's rule), so the personal layer needs a
  *substitution* (entry id to a personal song uuid) and the page must read a song from another library; the copy would show in
  the person's library unless hidden in the same way as above. Whether a church's chart may be copied into a personal
  library is **answered: it may** (user, 2026-12-05): a person with access through their church's CCLI licence may store and
  change songs for their own use. What they may not do is give them to another church. So the copy stays in the person's
  own library and account, is never offered to a church library except by the existing explicit promotion
  (`docs/CENTRAL_STORAGE.md`, step 9, where the receiving church's own licence is the question), and its provenance
  (`import_source`, CCLI number, `variant_of`) is kept so the rule can be applied. **Leaving the church:** removing
  any personal copies is the person's own responsibility (user, 2026-12-05). The app does not remove them when a membership
  ends, and says so where it makes the copy ("a copy for your own use while you have access through your church's licence;
  remove it if you leave").

## Decisions (2026-12-05)

- A person with access through a church's licence may keep a personal copy of a church chart for their own use; it may not go
  to another church.

- One editor over a range of the source, at whole file, section, line and chord; a long press on the chart to reach it.
- Four scopes; **fixing a song in place is admin only**, with the worship leader reaching everyone through a new version
  that an admin makes the default (the "promote flow"). This reverses the worship leader's right to change library songs
  in `docs/CHURCH_TEAM_DESIGN.md` for **editing existing songs in place**; adding songs and making versions stay as they were.
- A setlist-only edit is a hidden `library_songs` row, promoted by clearing its column.
- The Worker enforces the roles for library song writes.
- Just me is a final slice, to be decided later; the variant in a Personal space is the shape to weigh against the
  personal layer's.
