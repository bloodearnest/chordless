# Derived charts: what is made from a lead sheet

A song from SongSelect comes as a ChordPro and a lead sheet PDF. From the PDF Chordless makes the score (LEAD_SHEETS.md), and from the score a **generated ChordPro**, which is what the lead sheet version of the song shows as words and chords. The **detector** says where that and SongSelect's
ChordPro disagree. How the two are kept as versions, and which is listed, is SONG_VERSIONS.md; this page is how they are made. **Built.**

(It was once one row with both on it where they agreed, and two where they did not, with a review of the differences at import. Both are gone.)

## The problem

A song from SongSelect arrives as two things that are not made together: a **ChordPro chart** (words and chords as the arranger
wrote them) and a **lead sheet PDF** (notation, from which we keep the score as MusicXML: `docs/LEAD_SHEETS.md`). They can
disagree on words, chords and structure. Two musicians on one setlist can see different chords if one reads the
ChordPro and the other the sheet. So each version has one source, and the detector says whether it matters which is used.

## What is stored

All of it is on the song's row, `library_songs`, and in its bundle (CENTRAL_STORAGE.md).

| Column | What it says | NULL means |
|---|---|---|
| `import_source` | where the chart came from (`songselect`, `file`, …); `songselect-lead-sheet` for a generated one | not recorded |
| `has_score` | the row has a score, so it can offer the lead sheet and the bar grid. **The Worker sets it from the bundle on every write**, so the two cannot disagree | not recorded |
| `generator` | the version of the generator that made this row's ChordPro | a person's or SongSelect's |
| `detection` | what the detector found: its version, the hashes of what it compared, whether the keys agree, and the differences and variations in each section | not checked |

A generated chart is a function of the score, SongSelect's ChordPro where there is one, and the generator's version: the same three give the same text. **It is not made again by itself** when the generator improves, but when its lead sheet is imported again, or by
`scripts/move-song-versions.ts --remake` (SONG_VERSIONS.md).

## Editing

The bundle can hold `base`, the text before an edit, and `editedFrom`, its hash then, so that an edit can be taken off and survives its chart being made again (`src/js/library/chart-edit.ts`). Nothing writes them yet: the editor is not built (CHART_EDITOR.md).

## Who makes what

The Worker reads the PDF (`worker/src/library-pdf.ts`) and answers with the score as MusicXML. The generator and the detector are plain modules of `src/js`. The Worker runs them too, and its answer has what they made (`derived`), but the device makes its rows itself from the staged score
(`attachLeadSheet`, `src/js/library/derived-rows.ts`): songs are written on the device and sent by the sync, so there is one copy of that logic.

**The import is staged, and it is online only.** An import is an online activity: it does not work offline, and nothing about it is built to
(the import view says so and takes no files; a lone device with no connection has no import, only its setlists). So the PDF is read
by the Worker, never by the browser, and the app does not carry pdf.js.

1. **The files wait** under the person's account (`/api/v2/song-imports`, `worker/src/song-imports.ts`: IMPORT_WIZARD.md, "Where it is kept"), and the Worker reads the lead sheet as MusicXML when the song is opened.
2. **Saving** writes the rows on the device from that MusicXML (`attachLeadSheet`), and `PUT .../songs/<uuid>/pdf?import=<id>` makes the PDF the song's, with nothing sent again.

"Add lead sheet", for a song the library has, still stages its PDF under the library (`POST .../import/pdfs`, then `PUT .../pdf?stage=<id>`, `worker/src/library-pdf.ts`): only the account that staged it may use it, and one nobody used is swept after
three days. So does a PDF chart that is only to be read for its song's title.

**An import of what the song has is no import.** The same ChordPro is "the same song again" and asks nothing. The Worker keeps a PDF only if it says
something new: the SHA-256 of the PDF and of the MusicXML read from it are kept with each stored PDF (object metadata), and a PDF with the same
bytes, or another with the same MusicXML (a sheet printed again), is not kept, and the answer says `unchanged`. On the device the same lead
sheet again writes nothing (`attachLeadSheet`): neither a row, a score nor a detection is rewritten, so nothing is marked changed. A PDF
kept before the hashes were recorded is compared by none, so the first import of it again keeps one more.

What the import wrote is on the device first, and reaches the server when the space is synced; the import asks for that sync itself, then
moves the PDFs, and says so when it could not ("saved on this device, but not on the server yet", with Try again). Nothing is
lost, and importing the song again is the same song. Songs are not written by the Worker: that would be a second copy of the row logic, and
would make songs online-first to create and offline-first to edit.

The reading is not slow (23 to 177 ms a sheet), so stage is an ordinary request and the batch of a hundred and thirty-seven is sent
four at a time. `unpdf` stays a dependency (the Worker and the email Worker read PDFs with it) but leaves the browser bundle.

## The audit

`just chart-audit` (over `test-data/export/` of the data folder, DATA_FOLDER.md, or the folder given) compares each chart, as it is shown, with SongSelect's ChordPro of the song, section by section (`src/js/chart/chart-audit.ts`): words a section has more or
less, one word too, and where (its start, middle or end), words the ChordPro has nowhere, brackets and full stops. **Run it before and after every change to how a chart is made**, and raise nothing with
the owner that it could have said. It exits with 1 where there is anything that is not known.

- It is not the detector (below), which asks whether the two are the same *arrangement*, and so passes what matters here: it looks for a section's words anywhere in the song, wants about five in a row, and reads
  `toChordPro`'s text, which nobody sees. It said nothing of the faults the owner found by reading on 2026-12-30 and 31.
- **What is known is not checked** (`scripts/chart-audit-known.json`, `--accept`): it is what was there when it was last accepted. The rest is mostly a singer's words on the recording, and repeats the ChordPro writes another way.
  The file has hashes, never words.
- **An import says the likeliest of it** (`likelyFaults`; IMPORT_WIZARD.md, step 3): few enough that they are read.
- It is run by hand on the owner's computer: the exports are copyrighted, and CI has none.

## The detector

Compares a ChordPro with the generated ChordPro made from the same score, **section by section**, and gives two results for each:
the **differences**, which decide whether both versions are listed, and the **variations**, which are described and change nothing. Order and repeats do not
count: bands rearrange a song, and a leader can set the structure for a setlist (RECONCILE.md). Wording goes in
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

**"They agree"** is: no section with a difference, and the same key. Variations do not count.

**What it found, in 137 songs** (the song's SongSelect ChordPro against the generator's chart from its lead sheet): the same key in
all 137; of about 730 sections, two with a run of five words missing (a verse in the sheet's small type, and a Zulu a cappella
bridge); of 727, one chord clash. **134 songs agree.** Reading the sheet is where most of what went wrong was
found (the first words of a numbered verse, a pickup, a second part under the melody, a chord row above a first staff), so the
detector also finds reader mistakes, and runs on every import.

## The generator

`src/js/chart/derive-chordpro.ts` makes ChordPro from a score alone: the sheet's sections, a verse for each line of words under the notes,
the chords on the words they fall on, a lead-in kept with the section it leads into, a word that a section box cuts in two ended in the
section it began in, and lines chosen over the whole verse (where a sentence ends, the melody rests or breathes; lines of 2, 4 or 8
bars cost a little less, a light preference that agreed with the SongSelect charts' own lines no worse than none and better than a
strong one; more than ten words costs more). It uses no stored data, and the same score always gives the same text.

**There are two readings of a sheet, for two uses** (2026-12-23):

- **What the detector compares** (`deriveSections` and `toChordPro`): it leaves out what a chart leaves out (chords between two words
  that a chart would not write, bars with nothing sung), and is what the detector was measured with. Nobody sees it.
- **What is stored and shown** (`sheetChart`, `src/js/chart/sheet-chart.ts`; `GENERATOR_VERSION` 21): the lead sheet's version of the song is the
  lead sheet. It has:
  - **every chord the sheet has**, those between words and at the end of a line too;
  - **the sheet's own names** for its sections, never the ChordPro's, unless the sheet names none at all (docs/RECONCILE.md, "A sheet that
    names no sections"). A box with a row of words for each verse is a section for each:
    "VERSE 2 & 3" is VERSE 2 and VERSE 3, "VERSE" with two rows VERSE 1 and VERSE 2, and "VERSE 2" with two VERSE 2 (1) and VERSE 2 (2)
    (`rowNames`, `src/js/chart/section-label.ts`). "CHORUS 1 & 2" with one row and an ending each is each chorus, where they do not sing the same;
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
  - **an ending for some of the times through that has a row of words for each** ("2,3", with two rows, after three verses) gives its first row to the first of those verses, not to the
    first verse (`GENERATOR_VERSION` 14; the owner, 2026-12-29: Man Of Sorrows ended verse 2 "a crown of tree" and verse 3 "to that thorns"). Not where verses are sung more times than there are rows
    (Spirit Break Out), nor for words in it that lead into the next section, which are in that one's rows (All Hail King Jesus);
  - **words that lead back into the repeat** (in an ending that goes back, after a rest) are the start of the section that is sung again, and no line at its end, whatever chords are
    on them: Holy Forever (Christmas) had "Hear Your people sing" at both ends of its CHORUS 2 (`GENERATOR_VERSION` 14; the owner, 2026-12-29);
    Where they are the last words of the section's own pickup they are left out whatever the ChordPro says: I Stand In Awe's CHORUS begins "And I stand" and goes back with "I", which was
    a line at its end (`GENERATOR_VERSION` 16; the owner, 2026-12-31). Not where the box has more rows of words, or one row read for two sections;
  - **the bracket of a verse number** ("(2. You are) beautiful") is not of the words: its "(" goes with the number, and its ")" is taken off whichever word it is on
    (`GENERATOR_VERSION` 16; the owner, 2026-12-31);
  - **an ending that the next section follows, with nothing that sends it back,** leads into that section, though another is for a later time: after the chorus's "1,3" goes back, its
    2nd has the "Your" of the PRE-CHORUS (the same song);
  - **an ending nobody sings** (a 2nd ending, where the box has one row of words): its last words, after a rest, are the start of the next section;
  - **a word that ends in the first bar of the next box** is whole, in the section it began in (`GENERATOR_VERSION` 15): its first syllable may be held over the bar line by a tied
    note, which has no words and does not end it (Holding Nothing Back had "I give ev" and then "’Rything for You"). Only the row of words that began it has its end; where it begins
    in an ending nobody sings, that ending's words lead into the next section (There Is No Striving's intro). The chords of that bar are in both sections, and are written once where
    the ChordPro puts the words together in one of them (`DerivedWord.shared`);
  - **a coda is not of the section it happens to be printed under** (`codaWords`, `GENERATOR_VERSION` 18; the owner, 2026-12-31). A sheet jumps to its coda from the chorus, and has it after
    the bridge or a verse, whose box it is then in, often with a bar or two before a box of its own:
    - what it says again of the line it is jumped to from is left out, with its chords where they are the same: some 30 of 137 songs ended a bridge or a verse with the chorus's last line. Only up
      to the end of a phrase (a mark, or a beat's rest), or of a word where the jump cuts one (Holding Nothing Back's "’rything for me");
    - where it says only that, or nothing, **to other chords** (the last time, on the home chord: Refiner's Fire), it is a section, **CODA**, with its words and chords: they are in no other section;
    - **a line of its own** (four words or more, with no box within two bars of the sign) is one too: Who You Say I Am. One of eight bars was one already (`sheetSections`, `FORM_VERSION` 14);
    - **where it finishes a verse** that has no words where the others go on, it is that verse's end: Cornerstone's third verse is "before the throne", and had the second's "the veil" (`codaVerseOf`);
  - **a word cut by the repeat** ("Christ a-", back to "lone") is not finished with a word after the endings: Cornerstone's INTERLUDE had "Christ aall";
  - **a word the sheet joins** ("nev-er-fail-ing") is two where the ChordPro has the two side by side and never has it whole, each of three letters or more (a chart has "un til" where a
    chord is in the word). A bar line in the ChordPro (`Singing[|]oh`) is between two words;
  - **the ChordPro says which words a section ends with, and the sheet where they are** (`settleEdges`, `GENERATOR_VERSION` 19; the owner, 2026-12-31): the last word of a verse is often in the first bar of
    the turnaround after it, and the first words of the next verse in its last (Here Is Love's "blood" and "Here is"). They go to their sections where all the words over those chords are such words, and
    their chords stay. With any others they are a singer's, and stay. A few words after all of a section's own, that only start another or are cut ("I will pro"), are left out;
  - **a 1st ending marked over its first bar only** goes as far as the repeat sign (`withWholeEndings`): Forever (We Sing Hallelujah)'s second verse ended with the first's "curse upon Him", for "forever broken";
  - **a word the sheet prints in two pieces, or three** ("king dom"; Remain's "For ev er", `GENERATOR_VERSION` 20) is one where the ChordPro has it whole and never has the two side by side, though a line was ended between them as the
    first is held long: To The One had "it is fin" and then "Ished, Stormed" (`GENERATOR_VERSION` 13; the owner, 2026-12-28). The ChordPro writes such a word "fin   -   ished", with any number of spaces;
  - **a hyphen that is part of a word** ("Three-in-One") is kept where the ChordPro has it (`keepHyphens`, `GENERATOR_VERSION` 21; the owner, 2026-12-31): the sheet has one between any two syllables, and He Is Yahweh had "ThreeinOne";
  - **the ChordPro's capitals**, and one at the start of every line (a sheet has them where a sentence starts);
  - **a new line where the sheet starts a new sentence** (a full stop, ! or ?, then a capital), only between two words the ChordPro never has next to each
    other: it says nothing about those, and everything else is laid out as it is. A capital alone is not enough (names of God have one), and a word
    sung again and again ("Oh. Oh.") stays on its line. Also where only *another* section of the ChordPro has the two next to each other, but not to leave a word alone on a
    line: Nothing Else's bridge had "nothing else will do. I just want You" on one line because its chorus has "that You can do I just want You" (`GENERATOR_VERSION` 17);
  - **commas within a line, not full stops or semicolons** (`commasWithin`, `GENERATOR_VERSION` 17; the owner, 2026-12-31: that is the convention in ChordPro). A sheet writes prose, and a chart has its
    lines: "I just want You. nothing else" was the sheet's stop and the ChordPro's small letter. A full stop is not a new line by itself: of 192 within a line, the ChordPro always kept the words of 144 on one.
    A capital that was only for the start of the sentence goes too, where the ChordPro has the word with a small letter somewhere;
  - **no marks at the end of a line** (a full stop, comma, semicolon, colon, dash, ! or ?; the owner, 2026-12-24): the sheet has them because its words
    run on, and a new line says the same. Commas and the like within a line stay, and so do a closing quotation mark or bracket and an apostrophe (`trimMarks`);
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

Each version of the generator and what it changed is in the git history of this page and of `src/js/chart/derived-chart.ts`.

**Measured over the 137 songs, against the SongSelect ChordPro** (version 11):

| | authored lines reproduced exactly | line ends in the right place (F1) | section names found |
|---|---|---|---|
| the generator alone (the score only) | 58% | 0.72 | 3% |
| + each section aligned with its ChordPro section: its line ends, spelling, near-miss words | 95% | 0.95 | 3% |
| the chart that is stored and shown (`sheetChart`) | 96% | 0.95 | 4% |

The names are found so seldom because the sheet writes them in capitals and in its own way, and they are kept so. (Until 2026-12-23 the
ChordPro's were taken, and 82% were found: a song read by its lead sheet had the ChordPro's sections.) Of the 137 songs, 113 gained chords with
`sheetChart`, and what the detector finds did not change in any.

What is left is mostly cues and directions only the ChordPro has, and lines cut or worded a little differently. It is measured by `node scripts/derived-charts-report.ts <folder of exports>` (`src/js/chart/chart-layout-score.ts`), on the songs the rules were tuned on. The exports are copyrighted, so this runs on the
owner's computer and not in CI: **a change to the generator runs it again, and the numbers go in the pull request.**

## The bar grid

It is drawn from the lead sheet, always, and a generated chart's sections have the very bars they were made from (JAZZ_CHARTS.md, "A chart made from the lead sheet"). What the detector found does not decide what is drawn.

## Not built

- A PDF with no ChordPro is skipped by the import. (Someone adds one to a song that is there with "Add lead sheet".)
- Checking a chart against its lead sheet again after an edit (`refreshDetection`, `src/js/library/detection-gate.ts`) waits for the editor.
