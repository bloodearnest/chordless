# The chart editor: changing a chart, and where the change is kept

Status: **built**: editing the whole chart as text, and changing the chords of a lead sheet (slices 1 and 2 of the first table below, but for what they say is left). The rest is a design. Settled with the user on 2026-12-05, and **changed on 2026-12-23**: SONG_VERSIONS.md, "Editing makes a version", comes first where the two differ.

- **An edit makes a version, but for a mistake put right.** Since 2026-12-29 a mistake is fixed in the song itself, with the original kept ("Fixing a mistake", below). Where "Fix the song" below says
  that it makes an edited version the default, that is from before.
- Later edits change that version in place, for those who may.

Two questions, answered separately: **how** a person edits (the editor), and **where the edit is kept** (the scope).

## Decided 2026-12-26: edit the lead sheet, and the chart follows; or edit the text (the text is built)

**What it is for**, from the owner, most usual first: **new chords** for a song (a reharmonisation); **a mistake** in the words or chords, which is
rare; and **another language** for a section, which is a thing of its own (SONG_LANGUAGES.md).

Until now an edit of a lead sheet version was to make a *chart* version, with no notation and no bar grid. Most of the church's songs play their
lead sheet version, so one wrong word put right for everyone would have taken the sheet music from everyone. Instead:

- **An edit of a lead sheet version makes a lead sheet version.** What is changed is the score, and the same chords in the chart's text with it, so the words,
  chords, bar grid and sheet music cannot disagree, and "a version has one source" (SONG_VERSIONS.md) stays true.
- **The fallback, for any song: edit the text, and save it as a version with no lead sheet** (the owner). It does what the sheet cannot: a chord for one verse
  alone, a word of another length, a section added or taken out. Before saving, the page says that the version has no sheet music, and no bar grid.

### Changing chords

In edit mode, on the chart or the bar grid:

| The person | What changes in the score |
|---|---|
| presses a chord, and picks another, or "No chord" | that chord, at the same bar and beat |
| presses a word, and picks a chord | a chord is added where that word's first note starts |
| presses a beat of the bar grid, and picks a chord | a chord is added there: for one that comes between words, or over none |

- **Nothing is matched by guessing.** The text is made from the score, so which chord of the score each chord of the text is can be worked out by making it again
  with every chord marked. Nothing new is stored for it.
- **A marked chord is its name and a private use character** (`src/js/score/syllable-marks.ts`), as a marked syllable is. Code of the generator that compares chords or words
  has to compare them `unmarked()`: with the marks in, the same chord twice is two, the chart comes out another way, and the song can no longer be put right ("no longer matches its lead sheet":
  39 of 145 songs from generator 18 on, for the chords of a coda; 2027-01-02).
- **The text is not made again from the changed score** (2026-12-28, when it was built): which line some words are on, and even which section, goes by the chords on them, so
  taking chords out moved or lost words in 3 of 145 songs. Only the chords are changed in the text there is.
- **A chord printed once and sung more than once** (verses 1 and 2 over the same bars) changes for all of them, and the picker says so: "Also in Verse 1". For one
  verse alone, the person edits the text.
- **The key.** The picker shows chords as the person sees them (the setlist's key, their capo and pitch) and writes them in the sheet's own.
- Changes are kept together until **Save**, with the scope chosen once, as a reharmonisation is many chords.

**Tried on the lead sheets in the backup of 2026-12-22** (143 in the larger library, 9,320 chords): 97% of the chords are in the text made from the sheet, so can be pressed there (83%
once, 15% more than once, in 100 of the songs); the other 3% only in the bar grid. On all 143, chords changed to six kinds of name (`F#m7b5`, `Bb/D`, `E7#9`…)
were the same after being written as MusicXML and read again. Not tried: adding a chord, and how a sheet with many more chords looks when it is drawn.

### Changing words

In the song editor ("The song editor", below), a line at a time. (`src/js/score/sheet-words.ts`.)

- **Words go onto the notes the old ones had.** They are in one box, with a hyphen where a word goes on to its next note ("mer-cy"), so what is on each note is seen, and typed. None of the 25,285
  words of the lead sheets has a hyphen of its own. What the sheet writes its own way, a capital or a comma, stays as it is there unless the person changed it.
- **Only what was changed is touched**: the line is compared word by word with what it was (`changeLine`). Words can be joined, or divided, where there are as many pieces as notes.
- **A word typed with no hyphens** is divided as the old one was, where what was changed is within a syllable. Else the person is asked for them. It is never guessed: a wrong division would be
  printed on the sheet, and nobody would notice.
- **More syllables or fewer are for the text** ("Edit as text"), and the editor says so: the notes would have to change.
- **Words printed once and sung more than once** change in all of them, and the editor names them, as chords do.
- **How a word is found**: each syllable of the score is marked with a character that nothing that compares words sees (a private use one: `src/js/score/syllable-marks.ts`), and the chart is made again. Its
  words are matched with those of the text one by one, in order, so it does not matter where the lines end now.
- **An edited version is laid out by the sheet of the one it was made from** (`sheetToEdit`): where lines end, and which section words are in, goes by the words and the chords, so its own would be laid out another way.
- **Tried on every lead sheet in the backup of 2026-12-27** (145, 25,285 words): every word was found. Of 1,436 changes of a line (words changed, joined and divided), all were found again on the
  same notes, and so were they with a third of the chords taken out too. A mistake that is only in the text ("vleil", in To The One, which the sheet has right) can be put right.

### Slices, in place of 1 and 2 below

| # | Slice | Done when |
|---|---|---|
| 1 | **The fallback**: "Edit chart" in the song's details, the whole chart as text, saved as a version with a name; "Use in this setlist" and "Make this the default"; Undo | a chart is edited, saved, used in a setlist and undone |
| 2 | **Change and remove chords** of a lead sheet version, on the chart: saved as a new version, or into one of the person's | a chorus is reharmonised, and the chart, the grid and the sheet all show it, in any key |
| 3 | **Add chords**, on a word (built) and in the bar grid | a passing chord is added between two words |
| 4 | **The same presses on a version with no lead sheet** (changing a word of one that has is built) | a typo is put right from its line |

**Slice 1, as built** (`src/components/chart-editor.ts`, `src/js/library/edited-chart.ts`): "Edit chart" beside each version in the song's details, for a worship leader or an admin,
or anyone in their own space.

- An edit of an import makes a version of it (`importSource` `edited`), named by the person ("Edited" if they give no name), with its structure worked out. An edit
  of a version made this way changes that one.
- It has no lead sheet, and the page says so before it is saved. The lines that say which part of the sheet a section is (`x_chordless_part`) are taken out.
- Refused, with the reason, and nothing typed lost: no words or chords; another title or CCLI number (it would be another song's chart); no key.
- **What was set for the song stays with it**: its key and tempo in the library, unless that line was edited, and the order it is sung in, step by step to the sections of the
  same name (`stepsOnto`). A changed key line is said before it is saved, as it does not move the chords.
- **Opened from a setlist, the setlist plays the new version**, in the key, tempo and order it had there, for whoever may change it (`playEdited`,
  `setlist/versions-controller.ts`). A church's version is sent to its library first, as nobody else could open it: with no connection the setlist stays as it was, and says so.
- **Made the default**, it says how many setlists to come play another version. They are moved from the song's details (`<setlists-on-another>`).
- What is typed and not saved is kept until the tab is closed (`sessionStorage`, on this device), and is there when the chart is opened again. Saved, it offers Undo, which puts back the setlist too.
- Tried on every chart in the backup of 2026-12-22 (1,004 texts, those made from lead sheets among them): none was refused, and each had a structure.

**Slice 2, as built.** In edit mode, on the setlist page and in the library, a song made from its lead sheet has its chords in the song editor (below). For whoever may
edit its charts.

- A chord is **typed**, as the person sees the chords (`src/js/chart/typed-chord.ts`): in the setlist's key,
  or as a number. No chords are suggested (the owner, 2026-12-28). "No chord" takes it out.
- **A chord printed once and sung more than once** changes in all of them, and the editor names them. **"Just this verse" is next** (below).
- **The changes are in view in the editor**, marked and counted, and undone one at a time; the page is as it was until they are saved. They are kept until the tab is closed (`sessionStorage`; `src/js/library/chord-session.ts`).
- **Saving** asks for a name, and whether it is to be the default; it says and undoes what the text editor does (`src/js/library/chart-edited.ts`), and the setlist plays the version.
- **Cues** are on lines and bars, and not on chords (CUES.md), so one stays where it is whatever becomes of the chords, and goes with the song to the version that is
  saved.
- The code: `<song-editor>` is the dialog, one for each page, and `<line-chords>` a line of it. Finding the chords
  is `src/js/score/sheet-chords.ts`, saving them `saveOnSheet` (`src/js/library/edited-chart.ts`).
- The version has the lead sheet, its source is `edited-lead-sheet`, and its sections, order, key and tempo are those of the one it was made from. Changing its chords again changes that version;
  editing its *text* makes another, with no sheet.
- **"No chord" on the last chord of a section with no words leaves "N.C."**, a bar of rest: with none it would be no section. A pickup bar left with no chord goes from the bar grid.
- Tried on every lead sheet version in the backup of 2026-12-27 (145): every chord of the charts was found; with all of them changed, no word moved, the bar grid had the same bars, and the
  score was the same after being written and read. After chords were taken out (all, or every 2nd, 3rd or 5th), one song in two of the 580 tries (Refiner's Fire) could not be changed a second time: then its text can be.
- 10 SongSelect charts still have a sheet of their own, from before there were two versions. They were not made from it, so they are for the text.

### The song editor (the owner, 2026-12-28; built)

**Changing a song and writing on it are two things, in two places.** A cue is a setlist's, and a change of the words or the chords is of the library, for everyone: they were in one
editor for a day, and that was not a good idea (the owner). So holding a line in a setlist writes a cue on it, and nothing else (CUES.md), and a song is changed in an editor of its own.

- **"Edit song"** is in the bar under the header in edit mode in the library, and beside each version in the song's details. In a setlist it is seldom wanted, so it is not on the bar: it is under the versions that the Version button
  opens (the owner, 2027-01-01), which is there for a song with only one version too. Whoever may not choose the setlist's version has it in the song's details. For whoever may edit the church's charts.
- **It is a dialog over the page** (`<song-editor>`), not a move to the library: closing it is to be where one was, and what plays goes on. It is the same from everywhere.
- **It is drawn as the page draws it** (the owner, 2026-12-29: his first fix was made in one that "didn't look like the normal rendering"): by `<song-display>`, with its sections in the setlist's order, instrumentals in
  the bars of the sheet, and what was changed in it. None is hidden there. What differs is `choosing`: **each line is in a box with a pencil**, as it was not clear that one is pressed, and the line that is open has what
  changes it in a slot. A grid of bars is one box, and its chords are changed as a row under it. It has no capo and no numbers. Tried on the 145 lead sheets of the backup of 2026-12-29: each had the same lines, chords and bars as the page.
- **All of the song is there, and a tap opens a line** (`<line-chords>`), as there is nothing else to do there that a tap could be meant for. Its words are in one box, with **a hyphen where a word goes
  on to its next note**, always shown; its chords are over them, and a tap on one puts it in a box of its own. Chords are in the key the song has where it was opened, with no capo and no numbers.
- **Then what was changed is looked over**, line by line as it was and is, and saved as a version, with a name, whether the setlist it was opened from is to play it, and whether it is to be the default.
- **A song with no lead sheet is edited as text** (`<chart-editor>`), by the same button. So can any other be, for words, lines or sections to add or take out: it says that the version has no sheet music.
- What is not saved is kept until the tab is closed (`src/js/library/chord-session.ts`), and said when the song is opened again.
- **Later: download the text** (the owner, 2026-12-29). Beside the box to edit it as text, offer the chart as a ChordPro file, to change in another app and import again, with a directive of our own that says which song and
  version it is, so that importing finds it.
- **Everything on the chart that takes a cue is pressed and held** (`src/js/long-press.ts`), never tapped: swipes and stray taps opened the editors. A right click does the same, and Enter on
  the keyboard. As a hold cannot be seen, a toast says so ("Right-click", on a device used with a mouse) each time edit mode is turned on, with "Don’t show again", which is kept on the device (`src/js/setlist/edit-hint.ts`).
- **It asks first what one is doing**: *fixing a mistake*, or *making a new version*. A version that an edit made is itself changed, and nothing is asked.
- **Then**: "just this verse" (below), which is asked there too.

### Fixing a mistake (the owner, 2026-12-28; built 2026-12-29)

A wrong word is not another version. So it is put right in the song itself, in every setlist that has it, past ones too: the review says how many. Undo is offered once it is saved, and the
song's details say that it was fixed, with "Go back to the original". Whoever may edit the church's charts may do it.

- **How a small fix is kept**: words and chords on the notes there are, as a list of what was changed, in the MusicXML itself (a `miscellaneous-field`, `chordless-fixes`; `src/js/score/sheet-fixes.ts`),
  with the fixes made in the sheet too. Taking them back gives the sheet as it was (`originalSheet`). The chart's text from before is in `base`, with its hash in `editedFrom`.
- **The list is always against the original.** The editor opens with the fixes there are, and only what is new is counted (`ChordSession`), so fixing twice is one list, and going back is one step.
- **When the chart is made again, or the song is imported again**, the fixes are put on again (`refit`), each where the bar still has what was fixed. One that no longer fits is not dropped silently:
  it is counted, and the song's details say how many.
- **It is of the version that was edited**, and no other one of the song.
- **A song with no lead sheet** has its text put right, with `base` alone. One that has a sheet its chart is no longer found on can only be changed as a version, and the question says why.
- **A larger change**, of the notes or the bars, is to be a fork: the whole changed sheet, copy on write, with the whole original beside it (`baseMusicxml` in the song's bundle, CENTRAL_STORAGE.md).
  Devices keep `baseMusicxml`, and any field they do not know, since 2026-12-29: before, one that did not know a field sent the song back without it.
- Tried on every lead sheet in the backup of 2026-12-29 (145): 870 fixes, each taken back to the very same sheet, and each put on again the same.

### Adding a chord (the owner, 2026-12-29; built)

In a line that is open, **"Add a chord"** puts a "+" over each syllable that has none, inside a word too; the one that is tapped has the box a chord is typed in. They are not there all the time: half the lines have 8 syllables
or more. "No chord" takes one out again.

- **It is played when the syllable's note starts** (`chordOn`, `src/js/score/sheet-chords.ts`), so the chart, the bar grid and the sheet music all have it. Where the sheet has a chord at that time that was taken out, it is that one put back.
- **Every verse that sings the bar has it**, and the editor names them. One with no word at that time has it on the next, as the generator does (`placeAdded`); on the words that lead into a section, it is that section's.
- **It is known by its bar and its beat**, not by a place among the bar's chords, so the sheet's own keep theirs. In a sheet that was fixed they are a list of their own (`added`), and the fixes are then `v: 2`: an app that only
  knows 1 would take them for the sheet's own chords.
- **An edited version is laid out by the sheet it was made from**, and the chords that one has not are put where they were put at first, so it can be edited again.
- Tried on the 145 lead sheets of the backup of 2026-12-29, at each of the 21,150 times that have a syllable and no chord: 96% gave the very chart the generator makes of a sheet with that chord. The others differ by a word, in a verse with
  none there. Six at once were taken back to the same sheet in all, and put on again the same. As a version, the words of two (In Christ Alone, King Of Kings) were not found again: their chords can be changed, and their text.
- **Left**: a chord where nobody sings (in an intro, or between two lines), from the bar grid.

### Next: every verse, or just this one (the owner, 2026-12-28)

For a chord that is printed once and sung in several verses, the picker is to ask: **every verse** (chosen at first), or **just this verse**. The sheet has one place for that chord, so for one verse
its section is written out in the score, once for each row of words, with its own bars; the rest of the sheet stays as printed, and all forms still agree. From then on those verses are apart, and
a later change is of the one pressed. Where a section cannot be written out safely (1st and 2nd endings, words that begin in the bar before), only "every verse" is offered, and the picker says why.
It is to be tried on all the songs with such chords (101 of 145 in the backup of 2026-12-27, 1,417 chords) before there is anything to press.

**Left**: a hidden section is kept by its number, so adding or taking out a section of a version that is edited again can hide another one, on each device that hid one.

**A mistake in a lead sheet song is not for the text** (the owner, 2026-12-28: "sometimes it will be a version, sometimes a correction to the default"): losing the sheet
music for one word is not all right. It is put right on the sheet ("Fixing a mistake", above).

The fallback is first as it is the smallest, serves every use at once, and has the saving that the others need.
Then "This setlist only", as below: a reharmonisation is often for one Sunday.

### Who may (the owner, 2026-12-26)

**Making an edited version the song's default is a worship leader's**, and an admin's. (On 2026-12-05 it was an admin's alone, when a fix changed the import in
place. It no longer does, every change is in the song's history, and an admin can undo it.) So "Fix the song" in the table below is a worship leader's too, and
the "promote flow" is not needed.

**The licence** is the owner's to settle, and does not hold this up.

## The editor: one text area over a range of the ChordPro

(The fallback above, slice 1. The section, line and chord ranges are for a version with no lead sheet: slice 4.)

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
changed edit asks first. An empty or unparseable result is refused (an empty text area must not wipe a song). Names typed as plain lines are
marked as sections, and a chart is not left with none, as at import (`src/js/chart/mark-sections.ts`; IMPORT_WIZARD.md, "A chart with no sections").

(What follows is from before 2026-12-28: see "The song editor" above for what a hold does.)

**Long press** is the cue press (`docs/CUES.md`, "Making cues": about half a second, right-click,
Enter or the context-menu key; the same targets, and `snapOffset` to find the word). Its menu becomes: *Cue*, *Edit
chord*, *Edit line*, *Edit section*. Writing cues stays in edit mode; so do the section pencil and the long press, to keep
live mode minimal. "Edit chart" in the song info dialog is available live (the friction is the dialog
and the cancel confirmation, not edit mode).

**What the parser has to give:** the source range of each line and each section. Not checked yet whether it does; if not,
adding it is the first piece of work.

### Pitfalls the editor must handle

- **The key.** The page shows the song in the setlist's key; the text is stored in the song's own. The text editor shows
  the stored text and says so ("stored in G, showing in A"). The chord picker writes back in the **stored** key (the
  inverse of the transposition, the capo and the pitch).
- **Raw metadata is identity.** A change to `{ccli}` or `{title}` changes the song's id (`ccli-…` or `title-…`, shared by
  its versions); a change to `{key}` breaks the transposition of every setlist entry. The whole-file editor says so before
  saving. (As built, a change of the id is refused, whoever makes it.)
- **A renamed section** can lose its hidden or collapsed state and move cues anchored by name. Cues find their
  place again (`cues/anchor.ts`); the keying of section state is to be checked when the editor is built.
- **A chart with a lead sheet.** An edit can make a section disagree with its sheet. The detector runs again on each save
  (`refreshDetection`), the notation and bar grid follow it section by section, and the save says which section lost them.
- **Undo.** A save is followed by a toast with Undo (fifteen seconds): `resetEdit` for an edit in place (the `base` is kept),
  the deletion of the copy for the others.

## Where the edit is kept: the scope

Four reaches, from the widest. The person chooses (as the cue editor chooses "Just me" or "Everyone"); **only the
scopes the person may use are offered, and the widest of them is never a dead end**: whoever cannot fix a chart for
everyone can always keep the change for a setlist, and the last slice (below) is for those who cannot even do that.

| Scope | What is written | Who |
|---|---|---|
| **Fix the song** | an edited version, made the default; the app offers to change the upcoming setlists that still play the import | **worship leader** and admin (in a Personal space, its owner) |
| **New version** | a copy as a proper version (`copyAsVersion`), named by the person; the setlist's entry is switched to it, keeping its key and tempo | **worship leader** and admin |
| **This setlist only** | a *hidden* version (below); the entry is switched to it | those who control the setlist (`docs/PERSONAL_LAYER.md`, `docs/CHURCHES.md`: the leader, a worship leader, an admin) |
| **Just me** | not decided: the last slice | anyone |

**The default scope** is the narrowest the person may use when the editor is opened from a setlist (a stray edit then
reaches one setlist, and mid-service nothing changes under the band), and "Fix the song" from the library. After a save for
a narrower scope the toast offers the wider one: "Saved for this setlist. Make it the song's fix" (friction in the helpful
direction: the person asks again, with their role checked).

**A worship leader reaches everyone** (the owner, 2026-12-26): they may make an edited version the song's default, as an admin may.

**An edited version** may be changed in place by a worship leader or an admin, whoever made it, and whether or not it is the default.

### The hidden version (this setlist only)

A "this setlist only" edit is a **row of `library_songs` that is scoped to a setlist**: a version (`version_of` names the
chart it was made from, the label is made by the app) that belongs to one setlist and is not listed anywhere else. The
entry names it with `songUuid`, as it names any version, so what already works for a version works for it with no new
path: the bundle in R2, sync, the detector and the lead-sheet gate, share links (which read a setlist's songs by uuid),
the export, and keeping an edit when the original changes (`editedFrom`, `keepEdits`).

- **Schema:** one nullable column naming the setlist (a foreign key; NULL for every row there is), and its index if it is
  queried. This is a migration: **read `docs/SCHEMA_RULES.md`, draw it with `just schema-diagram` and get approval first.**
- **Hidden** means: not in the library list or the song picker, not found by search, skipped by the library repair
  (`chartFingerprint` would merge it into the chart it came from), not counted as a version in "Versions", and not the song's
  "last played".
- **Promotion** (a worship leader chooses "keep this for the library") clears the column: it is then a normal version. This
  is why the scope is cheap to widen.
- **Deleting the setlist deletes it** (cascade). A setlist already played keeps its chart: the text is a record of what was
  played, not of the song as it is now.
- **When the original is fixed later** the hidden version does not follow. The setlist's song info says "the original was
  fixed since", with compare, keep my edits, or drop them (the flag that row B has when it is made again under edits).
- A hidden version is not a copy of anyone's licence: its CCLI number and song id are the original's, so the usage report
  counts the song once.

### The permissions are checked by the Worker

A church's roles are known to the Worker, and the library is shared by every team, so **the Worker enforces the table above**
for writes to a library song: changing a version, making one and making one the default need a worship leader or an admin, which
it checks today (`canWrite`, `worker/src/library-songs.ts`); a hidden version needs control of its setlist, which is to be built. This differs from the
song delete and the setlist's key, which are advisory (`docs/SPACES.md`, "Roles"), because those are accidents of the
interface and this changes what every musician sees. An offline edit made when the person was allowed and sent after they were not is
refused with a toast (and kept as a copy on the device: nothing is lost).

## Slices

Each its own branch and pull request, with its tests (`docs/TESTING.md`). **1 and 2 are replaced** by the table in "Decided 2026-12-26", above; 3 and 4 stand.

| # | Slice | Needs approval | Done when |
|---|---|---|---|
| 1 | **The core.** Source ranges from the parser; the splice and its checks, as a pure module; the whole-file editor in the song info dialog; *Fix the song* and *New version* through the existing plumbing; one role-check function, used by the page and the Worker; the toast with Undo | - | a chart is edited, saved, undone, reset, and refused for a role that may not |
| 2 | **Section and line.** The section pencil, long press and its menu, the line editor, the chord picker, the stored-key writing | a drawing of the menu and the picker | a typo is fixed from a long press, in any key |
| 3 | **This setlist only.** The migration, the hidden version, its hiding in lists and search, promotion, the "original was fixed" flag | the schema diagram, then the migration | an edit stays with its setlist, is shared and exported with it, and is promoted |
| 4 | **Just me.** To be decided *after* 1 to 3 have been used (below) | - | - |

Slices 1 and 2 need no migration.

## The last slice: Just me (undecided)

`CLAUDE.md` says read-only must never stop a local edit and a last-minute change must work for everyone, which a church
member with no worship leader role cannot do with the three scopes above. Whether the cost is worth it is for later. Two
shapes:

- **In the setlist's personal layer:** the text and the hash it was based on, in the setlist's local state (`setlist_local`),
  which already syncs privately through the person's own account (`overlay-sync.ts`). Small, no schema change, a second way
  of keeping a chart's text that the page must apply.
- **As a version in the person's own Personal space** (the user's suggestion, 2026-12-05): the edit is a copy of the song in
  their Personal library, and the personal layer says "for this setlist entry, play that song". It reuses everything a
  version is (the bundle, sync, the detector, versions), survives on every device, and is private by construction. Open
  points: a shared setlist's entries must name songs of its own library (the Worker's rule), so the personal layer needs a
  *substitution* (entry id to a personal song uuid) and the page must read a song from another library; the copy would show in
  the person's library unless hidden in the same way as above. Whether a church's chart may be copied into a personal
  library is **answered: it may** (user, 2026-12-05): a person with access through their church's CCLI licence may store and
  change songs for their own use. What they may not do is give them to another church. So the copy stays in the person's
  own library and account, is never offered to a church library except by the existing explicit promotion
  (`docs/CENTRAL_STORAGE.md`, where the receiving church's own licence is the question), and its provenance
  (`import_source`, CCLI number, `version_of`) is kept so the rule can be applied. **Leaving the church:** removing
  any personal copies is the person's own responsibility (user, 2026-12-05). The app does not remove them when a membership
  ends, and says so where it makes the copy ("a copy for your own use while you have access through your church's licence;
  remove it if you leave").

## Decisions (2026-12-05)

- A person with access through a church's licence may keep a personal copy of a church chart for their own use; it may not go
  to another church.

- One editor over a range of the source, at whole file, section, line and chord; a long press on the chart to reach it.
- Four scopes. (Fixing a song was to be an admin's alone. **Changed on 2026-12-26**: "Who may", above.)
- A setlist-only edit is a hidden `library_songs` row, promoted by clearing its column.
- The Worker enforces the roles for library song writes.
- Just me is a final slice, to be decided later; the version in a Personal space is the shape to weigh against the
  personal layer's.
