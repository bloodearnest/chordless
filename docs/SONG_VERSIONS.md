# Song versions: one source each, chosen by song first

**Built**, but for the editor (CHART_EDITOR.md) and some tidying ("Slices", below). Settled with the user on 2026-12-23; the decisions are at the end.
(From 2026-12-25 until 2027-01-01 the app said "variant", and what leaves a device still does: `variantOf` and `variantLabel`; DATA_MODEL.md, "Names".) The same song at another time is an earlier "chart" in its history, or a "copy" (COPY.md). (`VARIANTS.md`, which came before this page, is in the git history.)

## Why

Each person chooses how they see a song (lyrics, chords, both, the bar grid, the lead sheet), and all of them must be in step. Until
December 2026 a song with a SongSelect ChordPro and a lead sheet that agreed was one version with both on it: words and chords from the ChordPro,
bars and notation from the sheet. Two people in one band could be reading two sources, and matching them was where most of the work and the faults were.

## The model

- **A version has one source.** Everything it shows comes from that source, so its views cannot disagree.
- **A setlist entry names a version** (`songUuid`, as now). The leader chooses it; each person chooses their view of it.
- **A song has one default version.** It changes only when someone makes another the default (or an import does, below), never because a chart arrived.
- **An entry plays the version it names**, everywhere: on the page, in a share, in its key and tempo, and in "last played" (`versionForEntry`, `songOfEntry`,
  `src/js/library/song-usage.ts`). If that version is not here, it plays the song's default.
- **Another key is not another version.** A version has other words, sections or chords. Two charts that differ only in key, or in what is about the song (title,
  copyright, tempo), are one: `chartFingerprint` (`src/js/library/library-repair.ts`) reduces a chart to its words, and its chords as numbers from the key.
- **Each CCLI number is its own song**, even where a hymn has several. They are not merged, unless a person does it: by "Keep both" as one is imported, or by merging.
- **What is a version's own** (the owner, 2026-12-26). Two of a hymn that are kept as versions of one song are still two works, by other people: **each keeps its CCLI number** (`ccliNumber`), which is what is
  reported, its writers, and who arranged it. They come from its own chart (`ownOf`, `src/js/chart/credits.ts`), and nothing that is done to another version changes them. A chart with no number of its own (somebody's own) is always reported as one of the song's: its default's, or, where the song has more than one, the one the person chooses as it is imported, or in the list of versions after. The song's `id`
  stays what it was when it is given one with another number, so an `id` of `ccli-111` can have versions of other numbers. A chart of the same words and chords with another number is asked about, and never put over the library's.
  - Until then the song, and all its versions, took the number of the last one kept or merged. A number that is not its chart's is put right when the song's versions are looked at (`ownDetails`, `src/js/library/song-versions.ts`).
  - **Who arranged it** is read from the chart: `{arranger:}`, or SongSelect's `{artist: Arranged by …}`, which is not then a writer. SongSelect gives several `{artist:}` lines, and all are kept (only the last was).
    It is in a song's details and its list of versions, is found by a search for an artist, is printed after the writers, and is what a new version is called to begin with.

| | Chart version | Lead sheet version |
|---|---|---|
| source | ChordPro | MusicXML |
| lyrics, chords, both | yes | yes, from the ChordPro generated from the sheet |
| notation | no | yes |
| bar grid | only where the text marks its bars | yes |
| edited | yes | not in place: an edit of the sheet makes a lead sheet version, an edit of its text a chart version |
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

The library and Add Song list **songs, not versions**: one card a song.

- A search looks in every version's words, title, artist and name, and answers with the song.
- **A song that lists one version** is added, or opened, at once: no extra step.
- **A song that lists several** says how many on its card. Choosing it shows them, **the default first (and marked), then the most
  recently used**, those never used last. Each says what it offers, who added it and when, and when it was last used.
- A version found by its own name, or by words only it has, is marked in that step, and the card says what was found.
- A song's details say when **the version shown** was played, and how many times, with how often the song was in any version (`usageOfShown`). A chart that is not listed, as its lead sheet says the same, counts as its lead sheet.
- A song was last played when any of its versions was. A version was last used in the newest setlist up to today that plays
  it; one that is only in setlists to come says when it is to be used, and one in none that it is not used yet.
- **Who added a version, and when,** is the first entry of its history in the library (`docs/LIBRARY_HISTORY.md`), which the Worker gives at
  `song-creators` and a device keeps as `created`. A version older than the history has no such entry, unless its baseline was told who added it (and when): without that, and unless this device imported it, and so knows, it says
  "Not recorded who added it", never the date it was downloaded or last changed.
- The same song in two spaces is two cards: each space has its own versions.

`src/js/library/song-choice.ts` says which songs and versions are listed, `<song-version-dialog>` asks, and the Versions list in a song's
details opens another version from an open song. Under the versions the dialog has a link, "Manage this song in the library", to the song
in the library (`/songs/<uuid>?versions`), whose details then open with its versions first: to merge, rename or delete them.

**Changing the version a setlist has (built).** A collapsed song is added to a setlist at once, as its lead sheet version: nothing is asked of
every song added. To have another version, whoever may change the song presses the version button in the bar under its header, in edit mode
(`src/components/song-bar.ts`; shown where the song lists another version on the device, or the person may edit the song, which is offered in the same dialog), and chooses from the same dialog, which marks the
one the setlist has now.

- The key and tempo stay as they were shown (`entryPlaying`, `src/js/library/song-versions.ts`). The structure is taken off: it names sections of
  the version it was set on. Undo, in the message that follows, puts back the version and the structure, and keeps a key or tempo set since.
- The song is drawn again in its place, so edit mode and the rest of the page stay as they are.
- What each person keeps on their device for the song (capo, pitch, private cues) goes with it to the new version, unless that
  version has its own (`carryToVersions`, `src/js/setlist/local-state.ts`): on this device at once, on others when they next draw the setlist.
  How sections are shown does not: it is kept by section number. It stays with the old version, and is there again after an undo.
- A version that has not reached the church's library cannot be chosen yet: nobody else could open it.

## Import (built)

A song waits, and is looked at, before it is saved: IMPORT_WIZARD.md. A SongSelect chart with its lead sheet makes two versions (`attachLeadSheet`, `src/js/library/derived-rows.ts`; `importLeadSheet`, `src/js/import/lead-sheet-import.ts`). Where the two agree nothing is asked; where they do
not, which is to be the default, with the lead sheet chosen.

| the song | what the import does |
|---|---|
| the two agree, and the chart is SongSelect's and unedited | **the song's row becomes the lead sheet version** and stays the default, so setlists that play the song play it; the chart goes to a new row, a version of it |
| they differ, or are in two keys | the lead sheet version is a new row, a version of the chart, and **becomes the default** if the chart was. The chart keeps its row, so setlists that play it go on playing it |
| the chart was typed or edited by a person | the chart stays the default, and the lead sheet version is a new row, a version of it. The step that shows the song asks which is to be the default, where they differ |
| it has a lead sheet version already | that version is made again in place, whatever the two now are to each other: which one is the default never changes. An edit of it is kept |
| one row has both, from before this, and the same lead sheet comes again | nothing. With another lead sheet it is made two, as above |

- A chart that comes again is compared with the song's **chart version**, never with what a lead sheet made, and an update is written to the
  chart version. A song with only a lead sheet version is given the chart as another version.
- The chart's new row is written before the song's own is changed, and taken away again if that fails.
- What the detector found is kept on the chart's row (`detection`).
- The repair of a library (`planMerge`) does not take a lead sheet version for a second copy of its chart.
- A chart with no lead sheet is one version, as it was.

### Songs with no lead sheet (built)

A SongSelect song now needs its lead sheet to be imported, but songs from before that, and anybody's own, may have none. To find those songs and complete them:

- The library has a toggle over its list, **"No lead sheet (N)"**, shown to an **admin of a church** where that church's library has any (`/songs?no-lead-sheet`, `lacksLeadSheet` in
  `src/js/library/song-choice.ts`). A song is one of them when none of its versions was made from a lead sheet, or has notation. A song shared by
  link is not counted, nor is one that is not all on the device, nor a Personal library's. For anyone who is no admin there is no toggle, and
  the URL is the whole library. Who may import a lead sheet is not changed by this.
- Each song listed (`<sheetless-songs>`) has a link to its page on SongSelect, or to a search there where it has no CCLI number, and
  **"Add lead sheet"**, which opens `/import-song?song=<uuid>` (`<add-lead-sheet>`). That is left out where the library is read only, or is not on the server.
- The PDF chosen there is read by the Worker and put beside the song's chart by the same `importLeadSheet`, so the table above holds for it.
- A PDF with another CCLI number (or, where either has none, another title) is asked about before anything is changed.
- **A PDF in another key than the song's ChordPro is not taken** (the owner, 2026-12-26), as an import does not take the two: the page says both keys, and how to have the song in either.
  It was taken before that, and the song was then listed as two versions, with its setlists playing the one with no lead sheet. Importing both files in one key puts such a song right.

### A chart the library already has (built)

A song is found by its CCLI number, then by its title, then by its words (below). `compareCharts` says how the two charts differ, by the same fingerprint as above, so that another key does not mark every line:

| The two charts | What happens |
|---|---|
| the same text | nothing: the library's is used |
| the same words and chords (in any key) | it is updated without a question (RANGE.md, "Re-importing a whole library", says what an update keeps). A chart from SongSelect is not replaced so by one that is not |
| the same words, other chords | asked, with "as a version" suggested |
| other words | asked, with nothing suggested |

Asking shows the two side by side (`<chart-diff>`), with who added each and when, and three choices (`src/components/import-steps.ts`): **keep both**, the library's as the default or the new one (the other is then a version of it); **replace yours** (`replaceSong`); or
do not import it. With the first, setlists go on with the chart they had. A chart a person made has no CCLI number, so SongSelect's chart of it is found by title.

### A song the library has under another name (built, 2026-12-30)

A leader's chart is often named by its first line, and has no CCLI number ("You Give Life (Great Are You Lord)"). SongSelect's own of that song has neither its number nor its title, and was saved as a second song. So a chart that is found by neither
is looked for **by its words** (`songOfWords`, `src/js/import/read-import.ts`; `closestByWords`), whatever it is: a ChordPro, SongSelect's two files, or a PDF.

- **It is the same song where half the lines of either are in the other.** Either, as many charts leave out sections; and four lines at least, as a line or two can be in many songs.
- **A song with another CCLI number is never taken for it**, as each number is a song of its own. (For a PDF it can be, as its number may have been typed by anyone.)
- **It is always asked about**, even where the same chart under the same title would be brought up to date with nothing said. "Save them all" leaves it on the list. The step says that it was found by its words, and offers "It's a different song" too.
- What is chosen to begin with is as for a song of the same title: to replace the library's where the words and chords are the same, both where the chords differ, and nothing where the words do.

Measured on 2026-12-30 with 137 of SongSelect's songs against the 111 different OnSong charts in the emails: of 76 songs in both, all are found (73 of them by the lines of SongSelect's alone), and none is taken for another. Of SongSelect's songs against each other the closest
two have 43% of their lines in common.

### Two songs of one title (built, 2026-12-26)

Two songs can have one title and nothing else in common, and only a person can tell them from two arrangements of a hymn. So an import with the title of a song
of the library, but **another CCLI number**, offers "It's a different song" beside the three choices (`separate`, `createSong`). It is then saved as a song the library lacks, with its own id and default. The id is `ccli-<number>`,
or a new one where another song has that, as a song keeps its id when its number changes. If it was the same song after all, the two can be merged.

After that, the number finds the right one of the two (`findSongsLike`). A chart with no number, or with a third one, is compared with every song of its title,
and is taken to be of the one whose chart is closest; between two as close, one that has no number is before one that has another.

## What people see (the owner, 2026-12-26)

**A version has a name only if a person gave it one.** "SongSelect Leadsheet" and "Original" were the names of 305 of the church's 313 versions, and told nobody anything; hymns, with several arrangements each, showed that. Tags beside the name say the rest
(`renderVersionName`, `src/components/version-name.ts`): **Default**, **SongSelect®** (or "Based on SongSelect®"), and **Lead sheet** or **ChordPro**.

- **On a song's card**, in the library and in a setlist, the tags are of the version it shows: the default, or the one the setlist plays. A card does not say Default.
- **A setlist's card leaves out SongSelect®** and says only the kind (the owner, 2027-01-01): the tag is wide on a phone, and where a chart is from matters little there. The library's cards have it, and a song's info says it as **Source**.
- **What is stored has not changed.** `Original` is a version with no name, and so is `SongSelect Leadsheet`, which was stored for one made from a lead sheet until then (`givenName`, `src/js/library/version-name.ts`). A search does not look in either.
- **Where there is only a word or two** (a button, a list to choose from), one with no name is "the default", or else what tells it from the default: who arranged it, its CCLI number, or its kind (`nameOf`, `saidOf`; `namesOf` for the versions of a song). Two of one name say their kind too.
- **SongSelect® is written, and is not their logo**, nor their lettering or colours: the logo is CCLI's, and we have not asked. The ® is on the tag and the About page's line on trademarks, and nowhere else. The small icon stays on the link to a song's page on SongSelect.

## The versions list, and merging (built)

In a song's details (`src/components/song-versions.ts`, `src/js/library/song-versions.ts`): each version with its source, key, who added it and when, and **Make default**, **Rename** and **Delete**.

- **Deleting** hides a version from the library. Setlists that have it keep it, marked Deleted, and "Deleted songs" in the library's edit mode restores it. A worship leader may delete one version of several; deleting the last needs an admin (CHURCHES.md).
- **Moving setlists to another version** (built; asked for by the owner, 2026-12-26). A setlist goes on naming the version it has when another becomes the default, or that one is deleted. So under the versions,
  and after a lead sheet is added, `<setlists-on-another>` lists **the setlists to come that play another version than the default**, each with a tick and what it plays, and one button moves
  those that are ticked (`playInstead`, `src/js/library/setlist-versions.ts`). **They can be moved to any version**, not only the default (2026-12-26: a hymn has several arrangements, and the one a setlist is to have is not always the default). What is suggested is the default, or, where
  all of them play a deleted one, what is in its place: a version with its CCLI number, if there is one. A setlist that plays the default is listed when another is chosen, but not ticked. The key and tempo stay as they were shown, a structure is taken off, and Undo puts them back. Setlists that have been are never offered: they say what was
  played. Only those the person may change are listed, another team's by their role in it.
- **A deleted song in a setlist** says so over its chart (`<deleted-song-note>`), and offers whoever may change it what the library has instead: another version of it, or the same song that came again, by its CCLI number
  or title (`replacementFor`). It suggests one with the CCLI number of the one deleted, or else the default, and "Choose another version" opens the list of them (`<song-version-dialog>`). It is changed as by the version button, with the same Undo.
- **Merge another song into this one** (`linkSong`): all of it is one write (`saveTogether`; IMPORT_WIZARD.md, "Saved whole"), so one that is broken off leaves the two songs as they were. every version of the other takes this song's id and title, and its CCLI number if it has none. Their details (artist, copyright, tempo, time) are shared unless that is unticked: each fills in what the other lacks. A chart from
  SongSelect is the authority on them and is never changed by this.
- **Making another version the default** (`makeDefault`) is one write too, so that a song is never left without one.
- **The library repair** (`/dev/library-repair.html`, not in the app) merges charts with one fingerprint, moving the setlists' entries to the one kept, and links a song with no CCLI number to the one CCLI song of exactly its title. It is one write.

## Editing makes a version

**An import is changed by a person only to put a mistake right** (the owner, 2026-12-28; CHART_EDITOR.md, "Fixing a mistake"): the original is kept with it to go back to, and the fixes are put on again
when it is imported again, or its chart is made again. Anything else makes a version, so importing again cannot overwrite anyone's work, and the original is always there.

- **The first edit makes a version**, named by the person, `version_of` the one it was made from.
- **Later edits change that version in place**, for those who may (the roles in `docs/CHART_EDITOR.md`). For someone who may make versions but not
  change that one, an edit makes another.
- **On saving, the app offers where to use it**: "Use in this setlist" when opened from one, and "Make this the default" for those who
  may, which then offers to change the upcoming setlists that still play the import. Without these a fix reaches nobody, as setlists go on naming the import.
- **An edit of a lead sheet version** is one of two things (the owner, 2026-12-26; CHART_EDITOR.md): new chords on the sheet make a lead sheet version, with its
  text made from the sheet again; or its text is edited, which makes a chart version, with no notation and no bar grid.
- **"This setlist only"** is a hidden version that belongs to one setlist (CHART_EDITOR.md).
- When an import is made again and its text changes, versions made from it say that their original has changed.

The layer that keeps an edit on the imported row (`base`, `editedFrom`) is what a fix is kept in.

## How the songs there were got two versions

On 2026-12-23 the church's 137 songs that had one row with both were moved by `scripts/move-song-versions.ts`, from a backup. **The existing row became the lead sheet version**, as setlists, shares and what people keep on their devices
all name it, and the SongSelect chart got a new row. The library's history has the bundles from before.

The script is still of use when the generator or the reading of a PDF improves. Each is a dry run unless told `--apply`:

- **`--remake`** makes every lead sheet version again, in place, with its form. An order a person edited is kept.
- **`--remake --read-pdfs`** first reads each lead sheet again from its newest PDF, in the backup's copy of the bucket: the newest **with its CCLI number**, as a song's versions can be other arrangements, whose PDFs are in the same folder. A song with no PDF, or one that cannot be read, is listed and left. Hidden sections are followed from the old reading to the new.

## Slices

Built: one reading of a sheet, finding by song, two versions at import, and the move. Left: **tidying** (the code that places a chart's chords on a sheet's bars goes once no song has both) and **the editor**.

## Sheet music and the structure (decided 2026-12-24)

**The lead sheet is always offered, as printed, whatever order the setlist has** (the owner). The order is a list beside the song, over the lead sheet too where a
leader set one (docs/RECONCILE.md, "The structure viewer"), and neither the chart nor the sheet is drawn in it. So two people in one team, one
with the words and one with the sheet, read the same order from the same list. What matters on a lead sheet is its chords and melody: its repeats, and 1st
and 2nd endings, may be inaccurate.

Before the list there was a rule that turned the lead sheet off where the setlist's order was another than the sheet's (slice 5a), until the sheet could be
drawn in that order (5b). The rule is taken out, and 5b is not needed. What a trial of it found is kept here, in case it is wanted.

### Can the sheet be drawn in the structure's order?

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

It is a moderate piece of work, mostly in the first three points and in checking songs by eye.

## Later: editing a lead sheet

An editor for *corrections* looks feasible; a general notation editor is not proposed. The score is plain data (`src/js/score/score.ts`) that is already
read from and written to MusicXML, and Verovio draws it again quickly: about 120 ms for a made-up sheet of 90 bars and 720 notes, on a
computer (2026-12-23; not measured on a phone or an old iPad). A note given an `id` in the MusicXML keeps it in the drawing, so a tap can be traced to its
note, and from there to its words. A chord symbol's id is not kept, so a chord would be found by its bar and its place in it.

In order of size: chords and words; section names; repeats and endings; then pitches and lengths, where each bar has to go on adding up.
Edits make a lead sheet version, by the same rules as above. Chords and words are designed: CHART_EDITOR.md, "Decided 2026-12-26".

## Decided (the owner, 2026-12-23)

1. **Edits of either source make a version**; an import is never changed by a person. (Changed on 2026-12-28: a mistake is put right in the import itself, with the original kept.)
2. **The lead sheet version is the default**, whether or not it agrees with the chart. Where it agrees, it is the one version shown: the chart is
   stored, and is not an option.
3. **Past setlists may show the lead sheet's words** after the move, with small differences from what was shown at the time.
4. **When an edited version is made the default**, the app says how many upcoming setlists still play the import and offers to change them; never
   silently.
5. ~~The names people see: "SongSelect ChordPro" and "SongSelect Leadsheet".~~ Replaced on 2026-12-26: see "What people see". An edited version has the name its maker gives it.
6. **People see "version"** (2027-01-01), where they saw "variant" from 2026-12-25.
