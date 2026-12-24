# Derived charts: a song's ChordPro and its lead sheet, kept together

> **`docs/SONG_VERSIONS.md` (approved 2026-12-23) replaces "The model: one row, or two", "Editing" and "The import review".** An import now
> always makes two versions and asks nothing. Songs imported before that are still one row or two, as below, until they are moved.

Status: **partly built.** The generator (`src/js/derive-chordpro.ts`) and the detector (`src/js/chart-diff.ts`) are built, tested
and merged, and nothing in the app uses them yet. The rest is a design, below, with a plan in slices (the last section). It was
settled with the user on 2026-12-03 and 2026-12-04; an earlier draft of this page (a generated chart made for every song, then
three stored texts) is superseded and not described here. The measurements are from a prototype over 137 songs of the user's
SongSelect export (its scripts are on the branch `claude/derived-charts-spike`, not app code, not for merging).

## The problem

A song from SongSelect arrives as two things that are not made together: a **ChordPro chart** (words and chords as the arranger
wrote them) and a **lead sheet PDF** (notation, from which we keep the score as MusicXML: `docs/LEAD_SHEETS.md`). They can
disagree on words, chords and structure. Everything that mixes them (the bar grid of `docs/JAZZ_CHARTS.md`, the notation under a
section, the iReal view) has to reconcile the two, and two musicians on one setlist can see different chords if one reads the
ChordPro and the other the sheet.

The aim: a song's ChordPro, lead sheet and iReal view can be offered together **where they agree, and where they do not the leader
is told, and chooses.**

## Words used here

- **The SongSelect ChordPro:** the chart as imported. It is the song's **default ChordPro** (the text of the chords-and-lyrics
  view). "Default" is always said with what it is the default of: not "the default chart".
- **The lead sheet:** the PDF, and the score (MusicXML) read from it.
- **The generated ChordPro:** text made from the score alone, by the generator.
- **A view** (what a version can be played as): the **ChordPro view**, the **lead sheet view** (notation) and the **iReal view**
  (the bar grid). The last two need a score.
- **The song's default version:** the row of `library_songs` marked `is_default`. It has nothing to do with editing (below).
- **An edit:** a hand change to a row's ChordPro. The edited text is the **ChordPro that row shows**, in every view of it.

## The model: one row, or two

(Songs imported before `docs/SONG_VERSIONS.md`, slice 3. A new import always makes two rows.)

All of it is in `library_songs` and the song's bundle in R2 (`docs/CENTRAL_STORAGE.md`): **no new table.**
`docs/D1_SCHEMA_0032.svg` (made by `just schema-diagram`, the new columns in orange) shows it: four columns on one table.

**Case 1: the ChordPro and the PDF agree** (the detector finds no section with a difference, and the two are in one key). **One
row.** The SongSelect ChordPro and the score are on it; it offers every view; it is the song's default version.

**Case 2: they do not agree.** **Two rows.**

| | row A | row B |
|---|---|---|
| what | the SongSelect ChordPro | **the lead sheet version** |
| ChordPro | as imported | **generated** from the score |
| score | none | yes |
| views | ChordPro only | ChordPro, lead sheet, iReal |
| `variant_of` | none: the song's default version | row A |
| `variant_label` | as now | "SongSelect Leadsheet" (`t()`) |

Both rows are tied to **the same PDF**, so that uploading it again, or reading it again, reaches both. The leader chooses between
the rows (a setlist entry names one: `songUuid`), and is told what each turns on and off.

**Other cases.** A PDF alone: one row like B, with no `variant_of`. A ChordPro alone: one row like A. A PDF that cannot be read:
like a ChordPro alone, with the PDF kept.

What the detector says is kept on the row (`detection`, below). In case 1 it is the evidence of the match; on row A of a split it
is the differences that caused it.

## Editing

**Both kinds of row can be edited by hand,** and the same way. An edit is a layer on the row:

- the edited text is what the row shows (its ChordPro, in every view), and the text before the edit is **kept**;
- so **reset** is giving the original back, and a **proper variant** is a copy made on purpose (copy on write, `docs/VARIANTS.md`)
  that the user names;
- an edit does **not** change which row is the song's default version, and never moves a song between one row and two.

What "before the edit" is depends on the row: the SongSelect ChordPro (case 1, and row A), or the generated ChordPro (row B).

**An edit can make a row disagree with its sheet.** So the detector runs again on each save, and the lead sheet and iReal views are
gated **section by section** from its result: a section the edited text no longer agrees with gets neither. The shape of the
song (one row or two) is decided when the sources are imported, and by the user (below), not by an edit.

The chart editor is not built (designed in `docs/CHART_EDITOR.md`). Until it is, the layer exists in the data and nothing writes it.

## What is stored

| | where | what |
|---|---|---|
| a row | D1 `library_songs`, as now, with four new columns (below) | what a list needs without opening the bundle |
| the texts | the row's R2 bundle `{format: 1, chordpro, musicxml}`, with two optional fields | the ChordPro shown, the text before an edit, the score |
| the PDF | R2, **outside the bundle**, one per song | the source, immutable; every upload is kept, the newest is the song's |

**The bundle.** `chordpro` is always **the text that is shown**, so everything that reads a chart (shares, setlists, the library)
goes on working. New and optional: `base`, the text before the edit (present only when the row is edited), and `editedFrom`, its
hash when the edit was made. `musicxml` is as now (null on row A). The PDF is not in the bundle: it is up to 211 KB, immutable, and
deliberately outside the bundle and the device sync (`docs/CENTRAL_STORAGE.md`).

**The PDF is kept by song, not by row.** The Worker's route (`worker/src/library-pdf.ts`) keeps it under the song's `song_id` (the
`ccli-…` or `title-…` id that all the variants of a song share), encoded, as `library/<library>/song-pdfs/<song_id>/`, with no table
and no pointer column; the route still names one chart's uuid and finds the song from it. It used to be under the uuid, so two rows
would have had two. No PDF had been stored (the lead sheets were read and converted to MusicXML before PDFs were kept, and the app
does not send one to the route), so nothing was moved and there is no fallback to the old key.

**The import is staged, and it is online only.** An import is an online activity: it does not work offline, and nothing about it is built to
(the import view says so and takes no files; a lone device with no connection has no import, only its setlists). So the PDF is read
by the Worker, never by the browser, and the app does not carry pdf.js. Two steps:

1. **Stage** (`POST /api/libraries/<id>/import/pdfs`, or `/api/teams/<id>/library/import/pdfs`, `worker/src/library-pdf.ts`): the
   PDF goes to the library's staging prefix, `library/<library>/staging/<id>.pdf` (R2 only, no table), and the answer has what the
   Worker read from it: the lead sheet as MusicXML (null if it has none), and the PDF's own text as the import pairs it with a ChordPro
   (`title`, `textTitle`, `key`, `ccli`). Only the account that staged it may use it. A staged PDF nobody imported is swept after three
   days, by the next stage.
2. **Import** (`PUT .../songs/<uuid>/pdf?stage=<id>`): the staged PDF becomes the song's PDF, with nothing sent again, and the answer
   is the one an upload always had. The device writes the rows from the MusicXML it was given (`attachLeadSheet`), as before; only the
   reading of a PDF moved.

**An import of what the song has is no import.** The same ChordPro is "the same song again" and asks nothing. The Worker keeps a PDF only if it says
something new: the SHA-256 of the PDF and of the MusicXML read from it are kept with each stored PDF (object metadata), and a PDF with the same
bytes, or another with the same MusicXML (a sheet printed again), is not kept, and the answer says `unchanged`. On the device the same lead
sheet again writes nothing (`attachLeadSheet`): neither a row, a score nor a detection is rewritten, so nothing is marked changed. A PDF
kept before the hashes were recorded is compared by none, so the first import of it again keeps one more.

What the import wrote is on the device first, and reaches the server when the space is synced; the import asks for that sync itself, then
moves the staged PDFs, and says so when it could not ("saved on this device, but not on the server yet", with Try again). Nothing is
lost, and importing the song again is the same song. Songs are not written by the Worker: that would be a second copy of the row logic, and
would make songs online-first to create and offline-first to edit.

The reading is not slow (23 to 177 ms a sheet), so stage is an ordinary request and the batch of a hundred and thirty-seven is sent
four at a time. `unpdf` stays a dependency (the Worker and the email Worker read PDFs with it) but leaves the browser bundle.

**The four new columns,** all nullable, NULL for every song there is (`docs/SCHEMA_RULES.md`: only what is queried):

| column | for | NULL means |
|---|---|---|
| `import_source` | where the chart came from, as a device's `importSource` says it (`songselect`, `file`, …), and `songselect-lead-sheet` for a generated one | not recorded yet |
| `has_score` | the row has a score, so it can offer the lead sheet and iReal views (for the icons in a list). **The Worker sets it from the bundle on every write**, so it cannot disagree with the bundle, and no client sends it | not recorded yet |
| `generator` | the version of the generator that made this row's ChordPro; set on row B and on a PDF-only row | a person's or SongSelect's ChordPro |
| `detection` | what the detector found: its version, the hashes of what it compared, whether the keys agree, and per section the number of differences and variations. A JSON document: it is only read with the row, never filtered by | not checked |

Nothing else changes. `variant_of` and `variant_label` are used as they are. Whether a row is a case-1 row, row A or row B follows
from `has_score`, `generator` and `variant_of`. Because `has_score` and `import_source` are NULL for the songs there already, a
device (or a job on the Worker) writes them, and `detection`, with the song's next write; no icons are wrong in the meantime, they
are absent.

## Who makes what

**The Worker makes the generated ChordPro and runs the detector,** at the point it already reads the PDF into a score
(`worker/src/library-pdf.ts`). One maker, so two devices cannot make two different charts, and the answer to an upload can carry
the result for the import review (below). The generator and the detector are plain modules of `src/js` that the Worker can import,
as it does the PDF reader.

- **The generated ChordPro is a function of its inputs:** the score, the SongSelect ChordPro where there is one (the generator
  takes its line ends and spelling from it: it reproduces 95% of its lines instead of 58%, below), and the
  generator's version. Same inputs, same text.
- **It is made again, in place (same uuid),** when the PDF is uploaded again or the SongSelect ChordPro or the generator changes.
  Row B with no edit takes the new text. Row B **with** edits keeps them, takes the new text as its `base`, and is flagged: its
  `editedFrom` no longer matches, and the user may keep the edits, drop them, or compare. Row A is never made again.
- **A PDF uploaded again can change the case.** It is never moved silently. A case-1 song whose new PDF no longer agrees is offered the
  split (a row B made, the score moved off row A); a case-2 song whose new PDF now agrees is offered the merge (not offered where row B
  has edits or setlist entries). Either way the review shows it, and a setlist entry that named a row keeps it, and its views follow
  the row.

## The import review

(No longer built: the import asks nothing, `docs/SONG_VERSIONS.md`, "Import". Kept for why it was so.)

When the sources come in (a ChordPro, a PDF, or both) the detector decides the case and the user is shown it. **A clean match is
silent** and one row is made. **Where the detector finds a difference, or there is no ChordPro or no score to compare, the user is
guided:** the differences listed by section, **what each would offer** (the differing sections of each side by side with what differs marked, and
each whole song to open in the normal viewer), and **the choice, made before the lead sheet is saved** (a new song's ChordPro chart is saved as it came, so that the page has a song to be about; the choice then adds to it or replaces it): keep **both** (the ChordPro, and a
version made from the lead sheet), **only the ChordPro** (no lead sheet, so no bar grid or notation), or **only the lead sheet's version**
(the chart made from the lead sheet takes the place of the SongSelect ChordPro, with the bar grid and notation). "One version" is never
the ChordPro with the sheet attached and the differing sections switched off: when they differ, the person says which they want. The
choice replaces the song's current SongSelect versions (the song's row keeps its uuid, so setlists keep working; hand-made variants are
left alone). The user may override the detector the other way too (a song it finds in agreement can be kept as two), and that is recorded
in `detection`. Where the choice is both (or the song already had both), the page does not ask which version: pressing "Add to Setlist" or "Create New
Setlist" does, in a small question (the ChordPro chart to begin with, as the song's own), and a song kept as one version never asks. "Add to
setlist" and "Create new setlist" are for **one song** (which may make two versions): an import of several songs at once offers only "Go to the
library". **Nothing is acted on for a song that needs a choice**: the song is not saved, its PDF is not made its own, its source and its
church's licence are not recorded, and nothing is synced, until the choice is made. The page says "ChordPro chart" wherever it means that, never "chart" alone. The drawing is `docs/DERIVED_CHARTS_IMPORT_REVIEW.svg`. Gating by section (below) remains for a ChordPro that was
edited after the import and no longer agrees with its sheet, not for the import's choice. A fix to the generated ChordPro is an edit (above), made later in the editor. **In bulk** (a folder of ChordPro and PDF pairs, the songs the library has among them) the clean ones go in without asking and the others wait in a queue. This is the existing import with the case decided after its pairing and its step for a song the library has (slice 7).

## The detector

Compares a ChordPro with the generated ChordPro made from the same score, **section by section**, and gives two results for each:
the **differences**, which gate the views, and the **variations**, which are described and change nothing. Order and repeats do not
count: bands rearrange a song, and a planned feature lets a leader set the structure for one setlist. Wording goes in
`src/text/en.ts` (`docs/COPY.md`). The rules, from the user:

- **Words.** Reduced to letters (no spaces, hyphens, apostrophes or punctuation) and joined contractions (`there is` = `there's`),
  compared in windows of eight letters. A difference matters only where about five or more words are missing from one side. A
  small-type (alternate) lyric in the sheet counts as present. Ad-libs and the words of Interludes, Tags, Turnarounds and Outros are
  ignored, and so are the chart's `Alt. lyrics` lines and its bracketed cues. A whole extra section is information, and where it
  looks like another language it says so. (Extra languages are usually only in the ChordPro.)
- **Chords.** Only a chord clashing with the sheet's counts: a different root where the sheet has a chord and the chart's is not one
  of its neighbours. Quality, bass note, extra chords, small timing differences and a relative major or minor are the same. The sheet
  is the more precise on timing.
  The chords a section is compared with are those of the words it has in the other chart (and a few words either side, for
  timing), never those of the section next to them; where the other has the words twice (a chorus sung again), the nearer
  chords. A chart has no differences and no variations from itself (`tests/chart-diff.node.test.ts`; before version 2 of the
  detector, every section was told of the chords that begin the next).
- **Key.** The two must be in the same key (a check, not a difference).

**"They agree"** (case 1) is: no section with a difference, and the same key. Variations do not count.

**What it found, in 137 songs** (the song's SongSelect ChordPro against the generator's chart from its lead sheet): the same key in
all 137; of about 730 sections, two with a run of five words missing (a verse in the sheet's small type, and a Zulu a cappella
bridge); of 727, one chord clash. At least **134 songs would be case 1**. Reading the sheet is where most of what went wrong was
found (the first words of a numbered verse, a pickup, a second part under the melody, a chord row above a first staff), so the
detector also finds reader mistakes, and runs on every import.

## The generator

`src/js/derive-chordpro.ts` makes ChordPro from a score alone: the sheet's sections, a verse for each line of words under the notes,
the chords on the words they fall on, a lead-in kept with the section it leads into, a word that a section box cuts in two ended in the
section it began in, and lines chosen over the whole verse (where a sentence ends, the melody rests or breathes; lines of 2, 4 or 8
bars cost a little less, a light preference that agreed with the SongSelect charts' own lines no worse than none and better than a
strong one; more than ten words costs more). It uses no stored data, and the same score always gives the same text.

**There are two readings of a sheet, for two uses** (2026-12-23):

- **What the detector compares** (`deriveSections` and `toChordPro`): it leaves out what a chart leaves out (chords between two words
  that a chart would not write, bars with nothing sung), and is what the detector was measured with. Nobody sees it.
- **What is stored and shown** (`sheetChart`, `src/js/sheet-chart.ts`; `GENERATOR_VERSION` 12): the lead sheet's version of the song is the
  lead sheet. It has:
  - **every chord the sheet has**, those between words and at the end of a line too;
  - **the sheet's own names** for its sections, never the ChordPro's, unless the sheet names none at all (docs/RECONCILE.md, "A sheet that
    names no sections"). A box with a row of words for each verse is a section for each:
    "VERSE 2 & 3" is VERSE 2 and VERSE 3, "VERSE" with two rows VERSE 1 and VERSE 2, and "VERSE 2" with two VERSE 2 (1) and VERSE 2 (2)
    (`rowNames`, `src/js/section-label.ts`). "CHORUS 1 & 2" with one row and an ending each is each chorus, where they do not sing the same;
  - **its sections in the order the sheet first sings them**, each written once (`GENERATOR_VERSION` 7; the owner, 2026-12-24: All Hail King Jesus
    showed its three verses together, where the third is sung after the chorus: it is V1 V2 P1 C1a, then V3). A row of words of a verse's box is where
    that verse is sung, by the same walk of the repeats as the order beside the song (`goesOf`), and a hymn printed once has its chorus after the first
    verse. A section the sheet does not play as one stays after the one it is printed after. Of the library's 140 charts, 70 change order. *What a person hid
    or folded stays with its section*: it is kept by the section's place on the **sheet** (`ChartSection.place`, `section-place.ts`), which is
    the number it had when charts were written in that order, so nothing kept on a device or in an account has to be moved;
  - not a section: other words for a row (a footnote's `*`), a row with only a pickup into the next box, or with words only before its own;
  - a box of a bar or two before the first name is the first words of the section it leads into. Any other box with no name is INTRO (first,
    with no words), what the ChordPro calls the section with its words, or VERSE where it has words (a song with no names at all is its verses) and "Section" where it has none;
  - **the opening words of a section that the sheet prints at the end of another** (in the last bar of a chorus that goes back to the next verse) are
    put at the start of the section they open, where the ChordPro begins that section with them and does not sing them where the sheet has them. Where that
    section has them already they are left out, though the sheet cuts the last word short at the bar line, and a chord on the first of them stays after the
    words before it: no chord is ever lost. Words with more chords, or a full stop, are a line of the song and stay;
  - **the closing words of a section that the sheet prints at the start of the next** go back to the one they close, where the ChordPro ends it with them
    and does not start the next one with them. Their chords are played in both sections. So the ChordPro decides which of two sections the words
    at the edge between them are in, up to eight of them, and only those: a word cut between two sections is made whole, words it has in both places stay,
    and the sheet's sections, their names and their order are never changed;
  - **what the ChordPro says to play next is not sung**: "(To Chorus 1b)", "(2nd Ending)" and "(Last x)" are left out of its words before anything is
    compared with them (`DIRECTION`);
  - **the bars after a box's endings** are in the rows of words that come to them (the 2nd time through), not in one that goes back at the 1st ending;
  - **an ending nobody sings** (a 2nd ending, where the box has one row of words): its last words, after a rest, are the start of the next section;
  - **the ChordPro's capitals**, and one at the start of every line (a sheet has them where a sentence starts);
  - **a new line where the sheet starts a new sentence** (a full stop, ! or ?, then a capital), only between two words the ChordPro never has next to each
    other: it says nothing about those, and everything else is laid out as it is. A capital alone is not enough (names of God have one), and a word
    sung again and again ("Oh. Oh.") stays on its line;
  - **no marks at the end of a line** (a full stop, comma, semicolon, colon, dash, ! or ?; the owner, 2026-12-24): the sheet has them because its words
    run on, and a new line says the same. Those within a line stay, and so do a closing quotation mark or bracket and an apostrophe (`trimMarks`);
  - `{keychange}` where the sheet's key signature changes;
  - **which part of the sheet each section was made from**, after its label: the bar its box starts at and its row of words, both counted from 1:

        {comment: VERSE 2}
        {x_chordless_part: 5/2}

    The song's form binds the section by this (docs/RECONCILE.md, "The chart made from the sheet"), and what a person hid is kept by it (above). It is not shown;
  - **a singer's own words over an instrumental** (an intro, instrumental, interlude, turnaround or riff whose words the ChordPro has not got) are kept, and
    the section says that only its chords are shown to start with:

        {comment: INSTRUMENTAL}
        {x_chordless_chords_only: yes}
        [G]Oh [C]oh

    ChordPro has no such directive; the `x_` prefix is for an application's own (docs/RANGE.md), which other programs ignore. It is said of
    the section it is in, after its label, and is not one of the song's (`ChartSection.chordsOnly`).

A chart stored before this is not made again by itself: it is when its lead sheet is imported again.

Version 5 (2026-12-23) over the same songs: no word left in two pieces (5 were), and 53 openings printed at the end of another section (105 were; those
left have a chord on them, or are not certain).

Version 6 (2026-12-24): a phrase sung again and again is not given once more to a section that opens with it, nor taken from one the ChordPro
ends with it. Two of the songs change.

Version 8 (2026-12-24, from What A Beautiful Name): a word that begins before the endings and ends in the 2nd is one word (the ending that is not sung was
counted as silence), a chorus that goes back does not have the line sung after the 2nd ending, brackets that close in the middle of a word are taken off,
and openings with a chord on them are left out too (above).

Version 9 (2026-12-24): the words that were missing when the PDF was read (docs/LEAD_SHEETS.md, "Words that are easily lost"): 169 syllables over the
137 songs. A lead sheet that was read before does not have them, so its PDF has to be read again, not only its chart made again. One song reads
worse in one place: I Stand Amazed's instrumental, where the end of the verse, a pickup and the start of the coda are printed together, has a
line of those words (its words are hidden to start with, as an instrumental's are).

Version 10 (2026-12-24): the new line at a new sentence (above), in 39 of the songs. More lines are exactly the ChordPro's, and the score for line ends is a
little lower (0.92 before), since each of these is an end that the ChordPro has not got.

Version 11 (2026-12-24): the words at the edge between two sections, both ways (above), and the ChordPro’s directions left out of its words, in 63 songs. The
measure leaves them out too, which is most of the rise in the table: measured that way, version 10 is at 94.7% of lines, and version 11 at 95.7%.

Version 12 (2026-12-24): no marks at the end of a line (above), which 92% of the lines had and almost none of the ChordPro's do. 3,130 lines in all 137
songs lose theirs; nothing else in a chart changes, and no chord moves.

**Measured over the 137 songs, against the SongSelect ChordPro** (version 11):

| | authored lines reproduced exactly | line ends in the right place (F1) | section names found |
|---|---|---|---|
| the generator alone (the score only) | 58% | 0.72 | 3% |
| + each section aligned with its ChordPro section: its line ends, spelling, near-miss words | 95% | 0.95 | 3% |
| the chart that is stored and shown (`sheetChart`) | 96% | 0.95 | 4% |

The names are found so seldom because the sheet writes them in capitals and in its own way, and they are kept so. (Until 2026-12-23 the
ChordPro's were taken, and 82% were found: a song read by its lead sheet had the ChordPro's sections.) Of the 137 songs, 113 gained chords with
`sheetChart`, and what the detector finds did not change in any.

Left over, with an earlier version (453 lines): 226 cues and directions only the ChordPro has ("(To Chorus 1a)"), 79 lines with the same words in another order
or grouping, 76 cut differently, 67 with a word or two different, 5 of text only the ChordPro has. Songs by the share of their lines
reproduced exactly, with version 11: 98% or more 85, 95-98% 11, 90-95% 24, 80-90% 11, under 80% 6. This is `reconcileChordPro` (`src/js/reconcile-chordpro.ts`), measured by `node scripts/derived-charts-report.ts <folder of
exports>` (`src/js/chart-layout-score.ts`), on the songs its rules were tuned on.

**What this means:** a generated ChordPro is not good enough to replace the SongSelect ChordPro. So it is never the default
ChordPro of a song that has one; in case 2 it is the lead sheet version, a choice. Where a song has only a PDF it is the only
ChordPro there is. Taking the layout from the SongSelect ChordPro (the prototype) is part of the plan.

## What users see

- **A pair of rows** (case 2) is one **grouped card** in lists: the SongSelect ChordPro and the SongSelect Leadsheet, with the views
  each offers. A variant someone makes is a card of its own, as now.
- **Icons** say what a version can show: ChordPro, the bar grid (iReal), the notation. One that is not available is dimmed and
  says why on hover ("two sections differ from the lead sheet"); before a leader picks, the picker says what the choice turns off.
  The PDF is not an icon: it is a source, reached from song info.
- **A badge says it came from SongSelect** (the CCLI number, the footer). Its states: *SongSelect* (as imported), *SongSelect, matches
  lead sheet* (case 1), *based on SongSelect* (an edit of a SongSelect row). "Matches lead sheet" says only what was compared; not
  "verified".
- Help text and an FAQ explain the difference between the rows.

## The bar grid

The bar grid (`docs/JAZZ_CHARTS.md`, built in #474) is **drawn from the lead sheet, always**: the bars, their beats, barlines, repeats and
endings, and the chords in them, as the sheet writes them (in the key the chart is shown in). **The ChordPro chart is support:** it says which
part of the sheet a section is (its lyrics and its chords find the section's place, `section-bars.ts`), it keeps the chords of a bar the sheet is
silent in (the chord held), and a section it marks in bars itself is drawn as marked. A section whose chords are not in the sheet at all keeps the line of
chords, as before.

- **No gate.** What the detector found does not decide what is drawn: it is done at import, and the choice made there (both versions, only the
  ChordPro chart, only the lead sheet) is the decision. A version with a lead sheet has the bar grid and the notation.
- **A generated ChordPro** is made from the score, so a section could record which sheet steps it came from, and the grid would then draw those bars
  with no matching by lyrics or order. Not built; the matching finds 913 of 917 sections with chords of the 137 songs of the owner's exports
  (`scripts/bar-grid-report.ts`), so it is an optimisation and a way to the four it does not.

## The plan

This is not a small change: it touches the library's data, the PDF upload on the Worker, the import, a song's versions, and the chart
editor that does not exist yet. So it goes in slices, each its own branch and pull request with its tests, and a slice that changes
the schema or a screen is drawn first and approved (`docs/SCHEMA_RULES.md`; the schema with `just schema-diagram`, a screen with a
drawing).

| # | Slice | Depends on | Approval | Done when |
|---|---|---|---|---|
| 0 | **Land what is built.** The generator and the detector are merged; this page. | - | merging, the user's | this page is merged |
| 1 | **The data model.** The migration (0032) for the four columns, the Worker accepting them and the bundle's `base` and `editedFrom`, the device record having them, the sync carrying them. No behaviour. *(Built.)* | 0 | the diagram, then the migration | a song round-trips them; old rows read as before |
| 2 | **The PDF by song.** The Worker's key by `song_id` (encoded), instead of the uuid. Nothing is stored, so nothing is moved. *(Built.)* | 0 | - | two rows of a song reach one PDF |
| 3 | **The generator with the ChordPro's layout,** as a tested module (from `spikes/derived-charts/reconcile4.ts`), recording which sheet steps each section came from; and a script that runs generator and detector over a folder of exports and prints the scores. Safe to import into the Worker. | 0 | - | the scores on the 137 songs are at least the table above; the module's tests pass on made-up scores |
| 4 | **The Worker at PDF upload.** It reads the score, makes the generated ChordPro and runs the detector, and answers with the result and the proposed case. It writes nothing yet. Its CPU time is measured. *(Built, apart from the measuring: the answer to the PDF route has `derived`, with `generated`, `detection` and `proposal`; `src/js/derived-chart.ts`.)* | 2, 3 | - | an upload returns the score, the generated ChordPro, the detection and the case |
| 5 | **Writing the rows.** From the proposal, the client writes case 1, case 2, a PDF alone or a ChordPro alone, with the version guard; makes row B again on a new PDF, ChordPro or generator; the changes of case on a new PDF (offered, never silent). *(Built in `src/js/derived-rows.ts`: `attachLeadSheet`, which since `docs/SONG_VERSIONS.md` always makes two rows. Not yet: a PDF alone.)* | 1, 4 | - | each case round-trips; two devices writing at once lose cleanly |
| 6 | **Detection after edits.** `detection` kept and run again on save. **It no longer gates what is shown:** the detector runs at import and says where a version agrees with its sheet, and the import's choice (which versions to keep) is what settles it; the bar grid and the notation are drawn from the lead sheet whatever the chart says. *(Built: `src/js/detection-gate.ts` has `refreshDetection`, which checks a row's shown chart against its lead sheet again; nothing calls it yet: the editor (slice 9) will, on each save. The gate that took the views from a section with a difference (`sectionShowsSheet`) is removed.)* | 1 | - | the badge says whether a version agrees with its sheet; nothing is hidden for the difference |
| 7 | **The import, extended: the review.** The existing import (`src/components/song-import.ts`) is reused: it already pairs each PDF with the ChordPro chosen with it, by the CCLI number at the foot of the sheet or else the title, and it already handles a song the library has (compare, keep both, replace: `import-duplicates`). What is added is after the pairing and that step: the PDF goes to the Worker (slice 4), the case is decided, and the user is shown it where it is not a clean match. A batch of many pairs is the normal case: the clean ones go in silently, the others wait in a queue. A replace keeps the song's uuid, so setlists keep working. Words in `src/text/en.ts`. *(Built in the existing import: a lead sheet that was read is put beside the chart by `importLeadSheet` (`src/js/lead-sheet-import.ts`), where a song is new, where it is the same chart again, and where a pick replaces or adds a chart. The review itself was built and then removed: there are always two versions, and nothing is asked. The import is staged (above): the Worker reads each PDF and keeps it, `src/js/stage-pdf.ts` stages it and, once the song is on the server, makes it the song's PDF; the app reads no PDF. Not yet: a PDF alone is still skipped, and the answer's `derived` is not used by the client, which derives locally from the staged score.)* | 5, 6 | a drawing of the review | a folder of ChordPro and PDF pairs imports, the existing songs among them, and the few that differ are reviewed |
| 8 | **Choosing a version.** The grouped card, the icons, the badge, the help text and FAQ, the choice per setlist entry. *(Partly built, in the song info's list of versions: each version says where it came from (a badge: SongSelect; SongSelect, matches lead sheet; or based on SongSelect) and which views it can be played as (ChordPro, bar grid, notation), the last two struck through, with the reason on hover, where it has no lead sheet: `src/js/version-views.ts`. Not yet: the grouped card in the library and the song picker, the help text and FAQ, and saying what a choice turns off before it is made in the picker.)* | 6 | a drawing of the card | a leader can pick and sees what it turns off |
| 9 | **Editing.** The layer: `base`, reset, a copy as a proper variant, the flag when row B is made again under edits. Depends on the chart editor, which is not built: until it is, only the data and the plumbing. *(Built, as plumbing: `src/js/chart-edit.ts` has `editChart`, `resetEdit`, `editsAreBehind`, `keepEdits` and `copyAsVariant`; each edit checks the row against its lead sheet again. Nothing calls it until the editor exists.)* | 5, the editor | - | an edit survives a regeneration, and can be reset |

Slices 1, 2 and 3 can go side by side. 6 can be built before 7 and 8 and is of use alone. The user brings the ChordPro and the PDF of each song together (re-importing every song, since no PDF is kept yet and the MusicXML in the bundles was made by an older reader), so no separate path for a PDF alone is needed.

**Tested** with made-up scores and charts (`tests/score-build.ts`), the migration on rows as the old code wrote them
(`tests/library-schema.node.test.ts`), the Worker's route with its own fixtures, the review and the card as browser tests. The SongSelect
exports are copyrighted and are not committed, so the measurements over the 137 songs run from a script on the user's computer, not
in CI; a change to the generator runs it again and the numbers go in the pull request.

## Open questions and risks

- **Worker CPU.** The PDF reader already runs on the Worker; the generator and the detector are small, but the total is to be measured (slice 4).
- **The change of case on a new PDF** (slice 5): what a setlist entry that named row A sees when the song splits, and the rule for
  offering the merge.
- **When "they agree" is wrong.** The detector is lenient about chord detail and strict about words and chord roots; the user can
  override at import. Whether to tell the user afterwards how a song was decided is open.
- **The `song_id` in a path** (slice 2): ids built from a title may hold characters a path segment does not.
- **Existing songs** have no `has_score` or `import_source` until written. A song that is re-imported with its PDF gets them (slice 7); one that is not has them when it is next saved, and until then its icons are absent, not wrong.
- **A PDF alone for a song already in the library** is skipped by today's import, which pairs a PDF only with a ChordPro chosen with it. That stays as it is: it is not needed while the ChordPro and the PDF come together, and can be added later.
- **The chart editor** is the largest dependency and is outside this plan; until it exists nothing writes an edit.
- **A generated ChordPro changes under musicians** when the PDF, the SongSelect ChordPro or the generator changes: row B with no edit is
  replaced, and one with edits is not. A setlist already played is a record of the song, not of the text.
- **Copyright.** The corpus cannot be in CI; measurements are manual, by script.
