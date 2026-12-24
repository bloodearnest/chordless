# Song versions: one source each, chosen by song first

Status: **slices 1 to 4 are done (below), the move of the church's songs on 2026-12-23; the rest is a design.** The
direction was settled with the owner on 2026-12-23; the decisions are at the end. It replaces parts of three pages, listed under
"What it replaces". "Version" is what the app says; the code and the older pages say "variant". They are the same thing.

## Why

Each person chooses how they see a song (lyrics, chords, both, the bar grid, the lead sheet), and all of them must be in step. Today a
song with a SongSelect ChordPro and a lead sheet that agree is one version with both on it: words and chords come from the ChordPro, bars and
notation from the sheet, and code matches the sections of one to the other. Two people in one band can be reading two sources, and the
matching is where most of the work and the faults have been.

## The model

- **A version has one source.** Everything it shows comes from that source, so its views cannot disagree.
- **A setlist entry names a version** (`songUuid`, as now). The leader chooses it; each person chooses their view of it.
- **A song has one default version.**

| | Chart version | Lead sheet version |
|---|---|---|
| source | ChordPro | MusicXML |
| lyrics, chords, both | yes | yes, from the ChordPro generated from the sheet |
| notation | no | yes |
| bar grid | only where the text marks its bars | yes |
| edited | yes | not in place: an edit makes a chart version |
| section names and structure | the chart's | the sheet's |

The generated ChordPro takes its **layout** from the SongSelect chart (line breaks and spelling, `reconcileChordPro`), never its words or
chords. It is stored with the version, so the version does not need the chart afterwards.

## Collapsed: two versions shown as one

Most lead sheets agree with their chart. Where the detector finds **no difference** (`detection`; variations do not count: extra chords, other
qualities, extra sections and small changes to the words are fine, the owner), the song shows **one option, the lead sheet version**, and the
SongSelect chart is kept but not offered (the owner, 2026-12-23: it can do less, and clutters the list). In the church's library that is 134 of 137 pairs.

- It is about what is *listed*. Both versions exist, each with its own source, and nothing is mixed.
- The detector decides only this. If it is wrong, a chart that says something else is not offered; no one sees words and chords that are mixed.
- **The chart is shown where it is already in use**: in the version dialog when the setlist plays it (so there is a way back from it), and in a
  song's details when it is the one open. A search still looks in its words, and answers with the song.
- A chart that is the song's default is always listed, and so is one whose lead sheet version is deleted, or not on this device.
- Where it finds a difference (other words or chords, another key), both are listed, and the lead sheet version is the default. A person can
  make another one the default.
- Deleting the only version listed deletes the song, and the chart behind it too. Setlists keep them, as with any deleted song.
- Import does not ask "one version or two?": there are always two, and the detector says how they are listed ("Import", below).

## Finding a song

The library and Add Song list **songs, not versions**: one card a song. (This reverses decision 3 of `docs/VARIANTS.md`, a card for every
version.)

- A search looks in every version's words, title, artist and name, and answers with the song.
- **A song that lists one version** is added, or opened, at once: no extra step.
- **A song that lists several** says how many on its card. Choosing it shows them, **the default first (and marked), then the most
  recently used**, those never used last. Each says what it offers, who added it and when, and when it was last used.
- A version found by its own name, or by words only it has, is marked in that step, and the card says what was found.
- A song was last played when any of its versions was. A version was last used in the newest setlist up to today that plays
  it; one that is only in setlists to come says when it is to be used, and one in none that it is not used yet.
- **Who added a version, and when,** is the first entry of its history in the library (`docs/LIBRARY_HISTORY.md`), which the Worker gives at
  `song-creators` and a device keeps as `created`. A version older than the history has no such entry, unless its baseline was told who added it (and when): without that, and unless this device imported it, and so knows, it says
  "Not recorded who added it", never the date it was downloaded or last changed.
- The same song in two spaces is two cards: each space has its own versions.

`src/js/song-choice.ts` says which songs and versions are listed, `<song-version-dialog>` asks, and the Versions list in a song's
details opens another version from an open song. Under the versions the dialog has a link, "Manage this song in the library", to the song
in the library (`/songs/<uuid>?versions`), whose details then open with its versions first: to merge, rename or delete them.

**Changing the version a setlist has (built).** A collapsed song is added to a setlist at once, as its lead sheet version: nothing is asked of
every song added. To have another version, whoever may change the song presses the version button in the bar under its header, in edit mode
(`src/components/song-bar.ts`; shown only where the song lists another version on the device), and chooses from the same dialog, which marks the
one the setlist has now.

- The key and tempo stay as they were shown (`entryPlaying`, `src/js/song-versions.ts`). The structure is taken off: it names sections of
  the version it was set on. Undo, in the message that follows, puts back the version and the structure, and keeps a key or tempo set since.
- The song is drawn again in its place, so edit mode and the rest of the page stay as they are.
- What each person keeps on their device for the song (capo, pitch, private annotations) goes with it to the new version, unless that
  version has its own (`carryToVersions`, `src/js/setlist/local-state.ts`): on this device at once, on others when they next draw the setlist.
  How sections are shown does not: it is kept by section number. It stays with the old version, and is there again after an undo.
- A version that has not reached the church's library cannot be chosen yet: nobody else could open it.

## Import (built)

A SongSelect chart that comes with its lead sheet makes two versions, and nothing is asked (`attachLeadSheet`, `src/js/derived-rows.ts`;
`importLeadSheet`, `src/js/lead-sheet-import.ts`). The page says whether the two agree, and that the song has two versions where it lists both.

| the song | what the import does |
|---|---|
| the two agree, and the chart is SongSelect's and unedited | **the song's row becomes the lead sheet version** and stays the default, so setlists that play the song play it; the chart goes to a new row, a variant of it |
| they differ, or are in two keys | the lead sheet version is a new row, a variant of the chart, and **becomes the default** if the chart was. The chart keeps its row, so setlists that play it go on playing it |
| the chart was typed or edited by a person | the chart stays the default, and the lead sheet version is a new row, a variant of it. The import page has a button to make the lead sheet the default instead |
| it has a lead sheet version already | that version is made again in place, whatever the two now are to each other: which one is the default never changes. An edit of it is kept |
| one row has both, from before this, and the same lead sheet comes again | nothing: it waits for the move (slice 4). With another lead sheet it is made two, as above |

- A chart that comes again is compared with the song's **chart version**, never with what a lead sheet made, and an update is written to the
  chart version. A song with only a lead sheet version is given the chart as another version.
- The chart's new row is written before the song's own is changed, and taken away again if that fails.
- What the detector found is kept on the chart's row (`detection`).
- The repair of a library (`planMerge`) does not take a lead sheet version for a second copy of its chart.
- A chart with no lead sheet is one version, as it was.

### Songs with no lead sheet (built)

A person may import only a song's chart. To find those songs and complete them:

- The library has a toggle over its list, **"No lead sheet (N)"**, shown to an **admin of a church** where that church's library has any (`/songs?no-lead-sheet`, `lacksLeadSheet` in
  `src/js/song-choice.ts`). A song is one of them when none of its versions was made from a lead sheet, or has notation. A song shared by
  link is not counted, nor is one that is not all on the device, nor a Personal library's. For anyone who is no admin there is no toggle, and
  the URL is the whole library. Who may import a lead sheet is not changed by this.
- Each song listed (`<sheetless-songs>`) has a link to its page on SongSelect, or to a search there where it has no CCLI number, and
  **"Add lead sheet"**, which opens `/import-song?song=<uuid>` (`<add-lead-sheet>`). That is left out where the library is read only, or is not on the server.
- The PDF chosen there is read by the Worker and put beside the song's chart by the same `importLeadSheet`, so the table above holds for it.
- A PDF with another CCLI number (or, where either has none, another title) is asked about before anything is changed.

## Editing makes a version

**An import is never changed by a person.** So importing again cannot overwrite anyone's work, and the original is always there.

- **The first edit makes a version**, named by the person, `variant_of` the one it was made from.
- **Later edits change that version in place**, for those who may (the roles in `docs/CHART_EDITOR.md`). For someone who may make versions but not
  change that one, an edit makes another.
- **On saving, the app offers where to use it**: "Use in this setlist" when opened from one, and "Make this the default" for those who
  may, which then offers to change the upcoming setlists that still play the import. Without these a fix reaches nobody, as setlists go on naming the import.
- **An edit of a lead sheet version is a chart version**: the generated ChordPro, edited. It has no notation, and no bar grid until bar marks
  can be carried in the text of sections with words (`chartBars` reads them only in sections of chords alone).
- **"This setlist only"** stays as designed: a hidden version that belongs to one setlist.
- When an import is made again and its text changes, versions made from it say that their original has changed.

The layer that keeps an edit on the imported row (`base`, `editedFrom`, `resetEdit`) is then not needed for imports. Nothing has written it,
as the editor is not built. `editedFrom` may still serve the last point above.

## Moving what exists

**The song's existing row becomes the lead sheet version, and the SongSelect chart gets a new row.** The other way round (the chart keeps the row,
the sheet gets a new one) would take notation and bars from every setlist that has them, or need every entry rewritten, along with what
each person's devices keep under the song's uuid.

For each of the 134 songs with one row that has both:

1. a new row, the SongSelect chart: its text as imported, no score, not the default, `variant_of` the existing row;
2. the existing row keeps its uuid, its place as the default and its score. Its text becomes the generated ChordPro.
   `takeRowForSheet` (`src/js/derived-rows.ts`) does both for a new import.

| | what happens |
|---|---|
| setlist entries, shares, last played | unchanged: they name the same uuid |
| key and tempo of an entry | unchanged: a collapsed pair is in one key |
| words and chords shown | the sheet's, in past setlists too. Small differences will be visible |
| shared and private annotations | found again by the text around them (`annotations/anchor.ts`); any that cannot be placed is kept as an orphan, never dropped |
| what a person hid or folded | kept by section number, so it could land on another section. Moved by the form, which knows which part of the sheet each chart section is; cleared where it does not know |
| structures set on setlists | cleared (the owner: there are none to keep) |
| the song's form | worked out again: each version's has its own parts only |

The 3 songs that are already two rows keep them, and their lead sheet versions become the default, as a new import's do (the owner, 2026-12-23);
setlists that play the chart go on playing it. Songs with only a chart do not change.

`scripts/move-song-versions.ts` does it, from a backup: a dry run unless told `--apply`. It drives the code an import uses, tries its SQL on its
own copy of the database, and a second run finds nothing to do. A chart is moved only where it is known to be SongSelect's: its row says so, or its
sections, words and chords are those of SongSelect's own file; the others are listed. The chart's new row starts its history with a baseline that names who
added the song and when. The 3 that are two rows have their lead sheet version made again by the present generator, in place.

**Before it is run:** a dry run on a backup that reports, by title and count only, how many annotations are orphaned and how many hidden sections are
cleared; then the owner's approval; then a backup of the library. It can be undone: the chart's text is on its new row, and the library's
history keeps the old bundle.

**No new table or column is expected**: `variant_of`, `import_source`, `generator`, `has_score` and `detection` say all of it. If the build finds
otherwise, the schema is drawn and approved first (`docs/SCHEMA_RULES.md`).

## Slices

Each its own branch and pull request. The library changes only at slice 4, when everything that reads it is ready: every song's lead
sheet version is made then (the owner wants them all as soon as the app can show them), and not before, as until a song is one card (slice 2) each would be a second card.

| # | Slice | Changes data |
|---|---|---|
| 1 (built) | **One reading of a sheet.** The text generated at import and what is drawn in a structure are read by the same rules (today the later fixes are for drawing only) | no |
| 2 (built) | **Finding by song.** One card a song, the version step, the collapsed pair | no |
| 3 (built) | **Import makes two versions**, with no question asked; the setlist's version can be changed from the song | new imports only |
| 4 (done 2026-12-23) | **The move** of the existing songs, above: every song with a lead sheet gets both versions | **yes, with approval** |
| 5a (built) | **No sheet music for another order.** The lead sheet view is off where a setlist's structure has the sections in another order than the lead sheet: "Sheet music and the structure", below | no |
| 5b (later, after 6 and 7) | **Notation in the structure's order.** Today the lead sheet view is the whole sheet as printed | no |
| 6 | **Tidying.** The code that places a chart's chords on a sheet's bars goes, once nothing has both | no |
| 7 | **The editor**, as in `docs/CHART_EDITOR.md` with the rules above | as people edit |

## Sheet music and the structure (decided 2026-12-24)

The lead sheet view shows the whole sheet as printed. Where a setlist plays the song in another order, the words and chords follow that order and
the sheet does not, so two people in one team would read different songs. Two steps: the view is off there now, and the sheet is drawn in the
structure's order later. What matters on a lead sheet is its chords and melody: its repeats, and 1st and 2nd endings, may be inaccurate.

### 5a (built): the view is off where the order is not the lead sheet's

- **The rule** (`isSheetOrder`). The lead sheet view is offered when the setlist's entry has no structure, or when its steps are in the order of the
  lead sheet's own (`structures.sheet.steps`). **How often anything is repeated does not count:** one more chorus, or the chorus and bridge twice,
  keeps the sheet. A section left out, moved or put in turns it off. It compares the order, not where the structure came from: a chart's
  structure in the same order keeps the view, each of its parts being the sheet's part bound to it.
- **What a person sees.** "Lead sheet" stays in the display choice, greyed, with the reason ("Not with this song structure"). Somebody
  who had chosen it sees words and chords. Their choice is kept while the setlist is open, and the sheet comes back if the order does.
- **The same rule everywhere a setlist shows a sheet:** the page, an address that asks for the sheet, and printing.
- **Not affected.** The song in the library, where the sheet can always be read as printed. A structure that cannot be drawn: the song is shown as
  written, so the sheet still agrees with it. The bars and notes inside the words and chords, which are already drawn for each section.
- **Who it affects today:** nobody. In the backup of 2026-12-24 no setlist in the Gateway library has a structure set. It would matter as soon as they
  are used: the chart's order differs from the lead sheet's in 97 of the 140 songs, repeats aside.

### 5b, later: can the sheet be drawn in the structure's order?

**Yes.** A trial (thrown away, not in the app) took all 140 lead sheets, changed the order of each (sections moved, one sung twice), wrote the result as
a new score and drew it. All 140 were drawn, with no warning from Verovio. One song was looked at by eye: it read as proper sheet music, with
the faults listed below. The other 139 were not checked for being musically right.

How it would work: take the bars of each step from the score, put them in the order of the structure with that step's own row of words, drop the
repeat, D.S. and coda signs, and draw the new score. The stored sheet is not changed. The transposing and drawing code stays as it is.

| Measured on the 140 | |
| --- | --- |
| Time to draw, median (longest) | 99 ms (193 ms), against 115 ms for the printed sheets. On a computer, once loaded; not measured on a phone or an old iPad |
| Bars as printed, median (most) | 59 (149) |
| Bars with every repeat written out, median (most) | 92 (209), about one and a half times as long |

What is hard, most important first:

1. **Lead-ins.** The first words of a section are often sung in the last bar of the one before it, so they must move with their section. Drawing them as a
   short bar of their own at its start avoids most clashes. Today's rule finds a lead-in after a silence of a beat or more (282 of them); up to 48
   more, in 35 songs, follow a shorter rest and would be left behind. The trial had one: the "I" before the ending of Raise A Hallelujah.
2. **Which ending.** 39 songs have a part with first and second endings. A changed structure does not say which one a step takes, so a rule is needed:
   for example, the last ending on the last time through. It may be a rough one: the owner minds the chords and melody, not the endings.
3. **A structure is a summary.** It leaves out short tags, turnarounds and wordless repeats. Rebuilding the bars from the lead sheet's own steps gave exactly the
   order it is played in for only 9 of the 140. So the lead sheet's own structure should go on showing the sheet as printed, and a changed one would lose
   some short links between sections.
4. **Smaller things:** ties cut where sections are parted, a key or time change (3 and 16 sheets) that has to be stated again, and hymns with several
   verses under the same notes.

It is a moderate piece of work, mostly in the first three points and in checking songs by eye. The editor (slice 7) does not depend on it.

### Decided (the owner, 2026-12-24)

1. **Repeats do not turn the sheet off**, only another order does.
2. **In 5b a repeat is shown as "×3"** where the bars are the same, and not written out.
3. **5a now; 5b after slices 6 and 7.**

## Later: editing a lead sheet

An editor for *corrections* looks feasible; a general notation editor is not proposed. The score is plain data (`src/js/score.ts`) that is already
read from and written to MusicXML, and Verovio draws it again quickly: about 120 ms for a made-up sheet of 90 bars and 720 notes, on a
computer (2026-12-23; not measured on a phone or an old iPad). A note given an `id` in the MusicXML keeps it in the drawing, so a tap can be traced to its
note, and from there to its words. A chord symbol's id is not kept, so a chord would be found by its bar and its place in it.

In order of size: chords and words; section names; repeats and endings; then pitches and lengths, where each bar has to go on adding up.
Edits would make a lead sheet version, by the same rules as above.

## What it replaces

- `docs/VARIANTS.md`: decision 3 (a card for every version), and the fix in place under "Editing a chart".
- `docs/DERIVED_CHARTS.md`: "The model: one row, or two" (now always two, sometimes listed as one) and "Editing" (an edit as a layer on the row).
- `docs/CHART_EDITOR.md`: "Fix the song" as a change in place. It becomes an edited version made the default. The editor, the other scopes and the
  roles stand.
- `docs/RECONCILE.md`: a form that joins a chart's parts and a sheet's, and the open problem of a corrected chart, which a version with one source
  does not have.

## Decided (the owner, 2026-12-23)

1. **Edits of either source make a version**; an import is never changed by a person.
2. **The lead sheet version is the default**, whether or not it agrees with the chart. Where it agrees, it is the one version shown: the chart is
   stored, and is not an option.
3. **Past setlists may show the lead sheet's words** after the move, with small differences from what was shown at the time.
4. **When an edited version is made the default**, the app says how many upcoming setlists still play the import and offers to change them; never
   silently.
5. **The names people see: "SongSelect ChordPro" and "SongSelect Leadsheet".** An edited version has the name its maker gives it.
