# A song's form: its sections, and the orders they are sung in

A song can have a ChordPro chart and a lead sheet, and they write the song differently: a chart mostly writes each section once, and a sheet has repeats, endings and a D.S. A song's **form** is one list of its sections, with each part of the chart and of the sheet bound to one of them, and the **structures** that can be made
from it: the orders it is sung in. Worked out once and kept with the song, so that no feature guesses again. **Built**: the form, the structures, a leader's structure for a setlist, and the list of it beside a song.

What uses it: the structures and the viewer (below), printing, and what a person hid. The bar grid and the notes under a section still find their bars by words and names (`matchChart`, `cueMeasures`). Since a version has one source (SONG_VERSIONS.md), a form mostly binds a sheet to the chart made from it, which is sure.

## Why it is hard

1. **The two can differ in what they mean, not only in how they look.** A ChordPro chart is a linear flow with its
   returns copied out (SongSelect writes a chorus again where it comes back, as "Chorus 1a", "Chorus 1b"). A MusicXML
   sheet can loop: repeats, endings, D.S., D.C., codas, "play 3 times". Neither is a complete picture of the song. The
   chart has the words as sung; the sheet has the notes, the bars and the arrangement the publisher wrote. Where they
   differ enough (a different key, arrangement or words), they are two versions, not one song seen two ways.
2. **The mapping between their sections is ambiguous.** The chart names a section `Chorus 1a`; the sheet boxes it
   `CHORUS`; the sheet writes one verse of music with the other stanzas under it, so "Verse 2" has no measures of its
   own; an instrumental has no words to match by; a chart places an intro or an interlude loosely.
So a binding says how sure it is, and what is not sure is never shown as if it were. Two simpler ways were weighed: no mapping at all, and the sheet's parts bound straight to the chart's sections. Neither can hold a section that only the sheet has, or an order the chart cannot write.

## Storage and sync

**A JSON document on the song's row, `library_songs.form`** (approved 2026-12-20): read and written whole with its song, never filtered by. `SongRecord.form` is the device's copy.

- It travels with the song's details, not its bundle: a bundle is what was imported, and the form can be worked out again or changed by a person. A write that does not send it leaves it as it is, so an older app cannot wipe it.
- The Worker checks that it is an object of at most 32 KB. One is 3.2 KB in the middle and 6.7 KB at most.

```
{
  "v": 3,
  "made": { "chart": "<sha256>", "sheet": "<sha256> | null", "by": <FORM_VERSION> },
                                            what it was worked out from: if any of these has changed it is stale, and is worked out again
  "sections": [
    { "id": "<ULID>", "kind": "chorus", "name": "Chorus 1", "words": true,
      "chart": [ { "id": "<ULID>", "label": "Chorus 1a", "at": [2],    "relation": "first" },
                 { "id": "<ULID>", "label": "Chorus 1b", "at": [5, 6], "relation": "some-words" } ],
                                            each place the chart writes it, and how it differs from the first
      "sheet": [ { "id": "<ULID>", "box": 3, "name": "CHORUS 1a", "row": 0, "part": "<the chart's part's id>",
                   "by": "name", "sure": true } ] } ],
                                            each part of the sheet bound to it; "by": name, words, made, within, person, ...
  "structures": {
    "sheet":  { "steps": ["<a sheet part's id>", ...], "sure": true, "names": "chart" } | null,
                                            not sure has "why"; "names" only where the sheet names no sections
    "chart":  { "steps": ["<a chart part's id>", ...] },
    "edited": { "steps": [...], "by": "<account id>", "at": "<ISO time>" } | null },
  "default": { "order": "edited | sheet | chart", "by": "code | person" },
  "split": null | { "why": "detector | key | little-bound" }
}
```

- **A section** is the song's music, one of its form: "Chorus 1". Its kind (the short code), whether it has words (whether its
  times count), "does the structure sing every section with words?" and "one song or two?" are of sections.
- **A part** is one place the section is written: a place in the chart ("Chorus 1b", at chart section 5), or a row of words of a
  box of the lead sheet ("CHORUS 1b", or `VERSE`'s second row). A section has a part for each.

So each part has a lasting id of its own, and every structure's steps are parts: the chart's structure the chart's, the sheet's the
sheet's, an edited one those of the one it was edited from (its editor adds parts of that kind). A part of the sheet names the
chart's part it is bound to, if it is one of the chart's. Either structure can be listed exactly ("The structure viewer", below):

```
"sections": [
  { "id": "<ULID>", "kind": "chorus", "name": "Chorus 1", "words": true,
    "chart": [ { "id": "<ULID>", "label": "Chorus 1a", "at": [2],    "relation": "first" },
               { "id": "<ULID>", "label": "Chorus 1b", "at": [5, 6], "relation": "some-words" } ],
                                            each place the chart writes it: its chart sections, the one labelled and those that
                                            go on from it (`~~`), not only the first
    "sheet": [ { "id": "<ULID>", "box": 3, "name": "CHORUS 1a", "row": 0, "part": "<the chart's part's id>",
                 "by": "name", "sure": true } ] } ],
"structures": { "sheet": { "steps": ["<a sheet part's id>", ...], ..., "names": "chart" },
                                            "names" only where the sheet names no sections, and these are the chart's names
                "chart": { "steps": ["<a chart part's id>", ...] },
                "edited": { "steps": [...], ... } | null }
```

- A part's id is kept when the form is worked out again, by its section, its label (the chart's) or its box, name, row and binding
  (the sheet's): a sheet read again with its boxes moved gives new ids, and its structure is worked out again anyway.
- A box named for two sections ("INTRO / TURNAROUND") is a part for each: the sheet's structure names the one sung each time.
- Back-to-back parts of a section without words are one step, the first: Shout Of The King's two INSTRUMENTAL boxes in a row. (A chart
  made from the sheet has a section for each box, and both are steps.)

**Working it out** is pure code that runs on the device and offline: `chart-read.ts` reads the chart into typed sections, `song-form.ts` makes the form from it, `form-binding.ts` binds the sheet, and `song-form-document.ts` makes the document. It is done when a song that waited to be imported is saved (`src/js/import/save-waiting.ts`, IMPORT_WIZARD.md), and by the script below. **Opening a song with none or a stale one does not do it**: such a song (one imported before 2027, and not reached by the script) has no structure until the script is run. **After a change to how it is worked out, `FORM_VERSION` goes up** and `scripts/backfill-song-forms.ts` does a whole library from a backup: a dry run that prints a report, and with `--apply` it writes them.

## Structures: the sheet's, the chart's, and an edited one

Reading one order out of a chart and a sheet is full of cases a reader gets wrong. So the form keeps each order it can make, and a person chooses; the default is the one it is most sure of (approved 2026-12-21).

- **The sheet's** is the order it plays (`playOrder`, `playSteps`: its repeats, endings, D.S. and coda), through its bindings.
- **The chart's is a guess** (`guessFlow`): a chorus after each run of verses, with its pre-chorus, and after the last bridge. In a song with no chorus, mostly hymns, the instrumental comes between verses (the owner, 2026-12-24).
- **An edited one** is what a person set in the library. It is kept when the form is worked out again.
- **What matters is the order, more than how many times each is repeated** (the owner, 2026-12-21): people change the repeats anyway. A section with words that is sung again at once is a step each time, shown as "C×2". One without words is one step however often its music repeats.

**Which are offered** (the owner, 2026-12-24; `offersChart`, `src/js/chart/song-structures.ts`). A song with a structure from its lead sheet offers
that one, and an edited one where there is one: **not the chart's**, which stays in the form. The chart of such a song is made from the sheet,
and its structure is only the guess: in the backup of 2026-12-24 it has each part once for 79 of the 140, and another order than the sheet's
for 97 ("How Great Thou Art": V1 V2 V3 V4 C, for V1 C V2 C V3 C V4 C). A leader who wants another order edits the sheet's; someone who
wants the SongSelect ChordPro chooses that version of the song. A song with no structure from a sheet offers the chart's, shown as
"Suggested from the chart". The one exception is a sheet's structure that leaves out a section of the chart with words
(`missing-section`, below: a section a person added to the chart, say): both are offered, as only the chart's has that section.

**The default**: a person's choice (`"by": "person"`) is kept, where that structure is offered; else the edited order where there is one; else
the sheet's, sure or not, with the reason it may be wrong shown under it; else (no sheet's, or one with `missing-section`) the chart's. It is worked out as it is
shown (`songStructures`), so a form kept from before this needs no backfill. The sheet's order is **sure** where every go is bound sure to a section, it sings every section of
the chart that has words, and the play order met nothing it is known to get wrong. The reader says which (`why`):

- `ending-mark`: a 1st ending marked on its first bar only (Hungry);
- `missing-section`: a section of the chart with words that the structure never sings.

(A jump that lands partway into a box, its segno on a pickup bar or its coda in the box's last bars, is no go of that box: those
bars lead into the next one, or end the song. A go bound to no section sure leaves the sheet no structure at all.)

A fix to the reader takes a case off the list; it does not change the design. **What matters is the order sections are sung in,
not how many times each is repeated** (the owner, 2026-12-21: people change the repeats anyway), so a repeat counted once (Way
Maker's bridge, four times on its sheet, is one go) does not make the sheet's structure unsure. But the times a section with words is sung
count too (the owner, 2026-12-21), so one sung again straight after itself is a step each time, shown as one with how many ("Chorus
×2"; `FORM_VERSION` 6). A section without words (an intro, an instrumental, an ending) is one step however many times its music
repeats: it is still in the structure where it is played, a build into the next section, but its times are not what people change
(`FORM_VERSION` 7). And a box named for two sections, "INTRO /
TURNAROUND", is the first the first time the sheet comes to it and the second each time after (God Is Able's turnaround is its
intro's box, gone back to by a D.C.).

**A setlist**: each song in it (`SetlistEntry`, in the setlist's `songs` JSON in the Cloudflare D1 database) gets an optional
`structure`, **a copy** of one of the song's structures (it is not `order`, which is the song's place in the setlist):

```
"structure": { "steps": ["<a part's id>", ...], "from": "sheet | chart | edited", "edited": false }
```

- **It is a leader's choice, not given to every song** (the owner, 2026-12-21: a structure is new to leaders, who do not set one
  now, so it is adopted gradually, not put on everyone). A song added to a setlist has none, and **a song with none is
  unstructured**: the chart as it is written, with nothing a structure does. Only when a leader sets one for a song (edit mode) is
  it copied in: the song's default to start from, or another of the song's structures, which the leader can then edit.
  (Since 2026-12-24 a song with none lists the library's default beside it, "The structure viewer", below. Nothing is copied into the
  setlist for that, and the song is still drawn as its chart is written. Since 2026-12-27 one the leader has edited is drawn in its order: below.)
- **Copied again from the library only when asked**: a fix to a song's structure in the library does not move one a team has
  rehearsed.
- The leader can **edit it for this setlist** (`"edited": true`, a section repeated, left out or moved), without changing the
  library's, or take it away (the song is unstructured again). A step names a part by its lasting id; a part that is no
  longer in the song's form is left out.

**Setting it (built)**: in a setlist's edit mode, a leader sets it from the song itself: the structure button in the bar under
the song's header (with the edge that says it is for everyone, and once the song has one its short codes on a tablet: "V1 PreC1 C×2 B"; `src/components/song-bar.ts`;
not from the overview, which offers a song's key alone, as a convenience: the owner). It opens a dialog (`src/components/song-structure-dialog.ts`): with none,
the leader starts from one of the song's structures (the default marked) and edits it in the same editor as the library's
(`src/components/structure-editor.ts`); with one, they edit it, choose another of the song's where it has several, or remove it ("Use the library’s structure"). Saving it
is a change to the setlist, as a key is, and it is `"edited": true` once its steps differ from the copy. The live setlist
lists it beside the song at once. Having the setlist play another version of the song takes its structure off (`docs/SONG_VERSIONS.md`).

On the device it is the entry's `structure`
(`src/js/chart/setlist-structure.ts`); in the Cloudflare D1 database it is kept in the entry's `extra`, which an older app keeps as it
came on a round trip, so this needs no change to a table or to the Worker. One this app cannot read stays in `extra` as it came. A
share link does not carry it: the receiver's charts are new songs with no form, so its steps would name nothing.

**Drawn as the leader has it (built)** (`src/js/chart/sung-order.ts`; the owner, 2026-12-27, which changes the rule of 2026-12-24 that no structure moves or
leaves out a section). Where a leader has **edited** a song's structure for a setlist, the song is drawn in it: B1 B2 C is Bridge 1, Bridge 2, Chorus.

- **Each section once**, where it is first sung. How often, and when it comes back, is the list's to say ("The structure viewer", below): no section is
  ever repeated on the page. (But for a change of key, where that is built: KEY_CHANGES.md; the owner, 2026-12-30.)
- **A section that is not sung is hidden**, not collapsed (a row for each would take the room of the words). Nothing on the page says so but edit mode, where those
  sections come after the others, struck through as any hidden one is, with the same buttons. On paper they are printed (docs/PRINTING.md).
- **A person can show one** in edit mode, for themselves alone (`SectionState.showsNotSung`, kept with their other choices for the setlist). Without that mark it is
  hidden, whatever else they chose for it: choosing Lyrics for the whole song keeps a state for every section, which must not bring back what a leader cut
  later. What is kept is only ever the person's own choice (`SectionController.choiceFor`), so a section that is sung again is as they had it.
- **Only an edited structure.** A copy as the library has it (`"edited": false`), or the library's own where the leader set none, moves and hides nothing: a sheet's
  can leave out a section by mistake (`missing-section`).
- **Where it does not fit the chart** (changed since, or a step the form has not) the song is drawn as its chart is written, so nothing sung goes missing. A step
  only the lead sheet has (a turnaround) is passed over.
- **The lead sheet is as it is printed**, and a share link does not carry the structure, so its reader has the whole song.

**In every other case the song is drawn as its chart is written** (the owner, 2026-12-24), with its structure as a list beside it. Drawing a song in its structure was built (2026-12-23: each
section again wherever it is sung, or once where it is first sung, from the chart or from the lead sheet) and taken out before it was used. The list says the
order in one look, the words stay where people know them, and what came with the drawing goes: cues placed in two texts, a lead sheet that did not
agree with the page, and a corrected chart whose correction was not seen.

An instrumental part with words (a singer's ad-libs on the recording the sheet was written from) keeps them in the chart made from the lead sheet, but is shown as its
chords to start with (`ChartSection.chordsOnly`); anyone can show the words.

**The chart made from the sheet (built)** (`bindMade`, `src/js/chart/form-binding.ts`; 2026-12-23). Each of its sections says which part of the sheet it was
made from, the bar its box starts at and its row of words (`{x_chordless_part: 17/2}`, docs/DERIVED_CHARTS.md, "The generator"), and is bound by that
(`"by": "made"`), always sure. Its words and its name are not compared with anything, so a person can change both.

- A section a person took out is not sung; one they added is not of the sheet; one they copied is the part once.
- If a section names a bar where no box starts (another sheet, or one read differently since), the whole chart is bound by its names and
  words, as any chart is.

**A sheet that names no sections (built)** (`namedByChart`, `src/js/score/sheet-names.ts`; `FORM_VERSION` 10, `GENERATOR_VERSION` 4; the owner,
2026-12-23). Three of the church's 140 sheets have no box over any bar. Where the song's chart names at least two sections, the words of each
are found on the sheet, and a box with the chart's name is put at the bar they start at. Everything that reads the sheet's boxes for its
structure then reads those: the form, and the chart made from the sheet.

- **The order is still the sheet's own**, from its repeats, endings and coda. Only the names, and where one section ends and the next
  begins, come from the chart. The structure says so (`"names": "chart"`), and the "Structure" part has a line about it under the sheet's column.
- **All or nothing.** Every section of the chart with words must be found (70% of its letters, in order), and those found must be 85% of what
  the sheet sings. If not, the sheet is left as it is, with no names, and has a structure only if it is a song of one section. A sheet that
  names any section is never given the chart's names.
- A section without words (an instrumental, an ending) is the bars with nothing sung after the section the chart writes it after. One with
  no such bars is not on the sheet.
- **The names are of the reading, not of the sheet**: the MusicXML that is kept, the lead sheet that is shown, and what the detector compares
  have none.
- **A song of one section** that neither the chart nor the sheet names (All Hail The Lamb, I Love You Lord) has a structure of that section,
  shown as "Whole song" where the chart has no name for it.

**In the library (built)**: the song's info dialog has a "Structure" part (`src/components/song-structures.ts`, the
changes in `src/js/chart/song-structures.ts`), closed at first with the default in one line; opened, the structures side by side, a column each ("SongSelect lead sheet", "SongSelect ChordPro chart", "Edited"; `src/components/structure-columns.ts`, which the setlist's "Song structure" dialog shows too), each by its sections' names (one sung again straight after itself once, with its times: "Chorus ×2"), the default marked, and why the
sheet's may be wrong. In the library (not from a setlist's song info, where they are shown but not changed: a setlist keeps its own), a writer or above (anyone, in their own space) makes another the default ("Make default", a person's
choice), edits one (its sections moved up or down, taken out or added, and how many times each is sung in a row, "Chorus ×2", set with − and +; saved as the edited one, the default from then on), or
removes the edited one (the default goes back to the person's choice, or the code's). It says over them that this changes the song in the library, and for which
church, the button is "Save to library", and an Undo beside "Changed in the library." puts back what was there. The change is made to the song's form on the
device and sent by the library's sync, as any change to a song's details: the Worker already takes a song's `form`. A setlist's
copy is edited as above.

**The structure viewer (built)** (the owner, 2026-12-24): the order a song's sections are sung in, listed beside the song in a setlist. It is there for every
song that has one, with nothing to turn on; a preference, "Show the structure beside each song" (`structure-viewer` in localStorage: the device's
own, not synced), turns it off.

- **Which order** (`structureOf`, `src/js/setlist/setlist-page.ts`): the leader's for this setlist where they set one, else the library's default
  (`libraryStructure`, `src/js/chart/structure-viewer.ts`): the lead sheet's, or one a person edited or chose. A leader sets one only to sing the song differently that week.
- **Not a guess.** The order suggested from a chart is one: tried on the songs whose lead sheet says the order, it differed in some way for more than half (mostly in one or two steps: IMPORT_WIZARD.md, "The steps"). So a song with
  only that has no list until a person has checked it, in the library ("Structure" in the song's info: Edit, then Save, changed or not, which keeps it as the edited one).
  In the backup of 2026-12-24 that is 14 of the 154 songs. Nor is there a list where a step is not in the song's form: an order with a section left out is a wrong one.
- **The names are the chart's**, as that is what is on the screen: a step that is a part of the lead sheet goes by the section of the chart it is bound to.
- **The list** (`src/components/structure-viewer.ts`): the short codes in the order sung, "C×2" for one sung again straight after
  itself (V, C and B are one letter, and the others are long enough to be told apart at a glance: "PreC", "PostC", "Intro", "Inst", "Inter", "Turn", "End",
  "Out", "Tag"; a number goes after it, "V1", "Inst2").
  The list is about three characters wide in any case, so shorter ones saved nothing (`codeOf`; the owner, 2026-12-25). It is in a tab on the right edge of the screen at the top of the song, where it stays as the song scrolls. On a phone it moves up with the
  header as the song is scrolled down, stays at the top of the screen once the header is away, and moves down with it as it comes back (`src/js/setlist/header-autohide.ts`; the owner, 2026-12-24). A tap goes to the section (one that is hidden, to the next that is not);
  where the chart was changed and the section is not found, there is nothing to tap. On a screen narrower than 48rem the tab is
  closed to a button with an arrow, and the list folds out under it, in the one block. It then stays open, in every song, until that button closes it (the owner,
  2026-12-24): scrolling, choosing a section or a touch elsewhere does not. The device remembers it (`structure-viewer-open` in localStorage). It takes no room from the song.
  A list too long for the screen (a phone on its side) scrolls by itself, without the song going on from its end, and fades at an end that has more. Its background is a little see-through (75%), open or closed, so that the
  words and chords under it can be read, with no blur (the owner, 2026-12-24).
  Its text is small, light and grey, so that it does not draw the eye from the words and chords (the owner). It is 70% of the lyrics' size (`--font-ui-small`), so it grows with
  them on a tablet and with the text size a person sets: at a fixed 14px it was too small to read on a tablet (the owner, 2027-01-01). Its rows are close together (28px, more where the text is
  larger; 24px was a little too close), so that a long order is
  seen whole and covers less of the song: less exact to tap than 44px, but one section off is near the place (the owner, 2026-12-24).
- **Where the song changes key** (`{keychange}` in its chart) the list says so, before the section that is first in the new key: "↑D" ("↓D" where that is the nearer way), also in the line of codes
  on paper; and a setlist's card says "Key: C → D". It is read from the key each section of the chart is in (`viewerEntries`), and not stored. A part that is on the lead sheet only is taken to be in the key of the one before. What is planned is in KEY_CHANGES.md.
- **The lead sheet is always offered**, whatever the order. It is shown as printed, and says its own order, so over it the list is there only where the leader set one, to be read and not tapped.
- It is not shown in edit mode.
- **Print** has the order as a line of codes under the title, by the same rules (docs/PRINTING.md).
- A song's own page in the library is as it was.

Not built: marking the section the song is at. Where that is, from a scroll position, is not clear on a screen that shows several sections
or two columns, or for a section that is sung more than once and written once.

## What the readers learnt

From the church's songs, gone through one at a time with the owner against the PDFs (December 2026). Each is a rule in the code; do not undo one without the song it came from.

- **A sheet's box names are its chart's labels**, nearly always, so names come first and words second. A name cut short is the kind it begins (`INSTR`). A box that opens with no words under a name with none is that section, whatever words come later in it.
- **Rows of other words sure of the same verse are put to a person**: one of each pair was always wrong.
- **The reader**: a tempo mark ("♩ = 74", its note a stray character) and a mark of who sings ("Men:", "All:") are not box
  names; bold words next to each other are one name (`INSTRUMENTAL 1`); an ending's bracket can sit 2,700 over its staff (over
  chords and two rows of words), and one that reaches the end of its system goes on over the next, where it has no hook
  (a line of the staff above is not one: Thanksgiving, Great Things, See His Love and Joy had 2nd endings over the first bars of
  their next system).
- **The words**: a chart's words are read whole (a chord inside a word, "Je - sus" with a hyphen).
- **The binder**: a later row under a box named for one section is another of its kind, its halves, or a few words for a bar of
  it; a row marked "*" is alternatives for the rows above; a row with words in the box's last bar only is a pickup into the next
  box; a box named for more sections than its rows is one of them each time through (Majesty), unless the chart has them as one
  ("sung together", You Are Holy); a name the words fit well enough is the name's (Worthy Of It All); a plain name with no other
  of its kind in the chart is that one again (Saviour Of The World's bridge, twice round); a number past the chart's last of its
  kind is that last (CHORUS 3, where the chart stops at Chorus 2); an unboxed coda of 8 bars or more is a section of its own, and so is a shorter one with a line of words that the section it is jumped to from does not go on with (`FORM_VERSION` 14).
- **A section the sheet does not box is "within" the box its words are in** (`by: 'within'`, sure): the owner's decision, not
  bindings of a range of bars, which only two songs needed (Love Came Down's interludes and tag; Our God He Reigns, whose sheet
  names no sections: its boxes are now put there from the chart's words, "A sheet that names no sections" above). It is not a step of the
  order sung.
- **The order sung**: each repeat counts its own times through, on past a D.S. or D.C. (Way Maker's endings go to 6); "4th time
  to Coda" counts the times through the song; a jump lands in the repeat it falls in; endings with no repeat sign count the times
  they are come to.
- **A box that starts within a 1st ending** (2026-12-24, `FORM_VERSION` 12): the 1st ending is the chorus's last bar and then a
  turnaround, and the 2nd is only the chorus's last bar, printed after the turnaround's box, so it was taken for the turnaround a second time
  (All Hail King Jesus). As many bars of the later ending as the 1st had before the box are now the chorus's; any after them are the box's
  (Cornerstone's 2nd ending goes on into its interlude). Over the library's 150 sheets, 10 songs lose a turnaround, instrumental or tag
  that is not played there, and nothing else in any order changes.
- **A time with no ending of its own** (2026-12-24, `FORM_VERSION` 13): O Come All You Unfaithful's verses have one ending, for 1 and 3, and go straight
  on the 2nd time and the 4th. The repeat was counted as three times, by the highest number, so the fourth verse came last of all. Where a
  number below the highest is in no ending, and the last ending goes back, there is one time more. No other sheet of the library plays differently.
- **Indescribable** (2026-12-21): the import's detector read its CHORUS 1 & 2 (two rows of words, endings 1, 2 and 3) row by row,
  the second row with the 2nd ending, and asked "one song or two?"; its chart sings the first row the first and second time (Chorus
  1) and the second the third (Chorus 2). The detector now also reads a box's last row with its last ending, and keeps the reading
  the chart agrees with better (DETECTOR_VERSION 3): only Indescribable's verdict changes. The order sung cannot tell which without
  the chart (Waiting Here For You has the same endings and sings Chorus 1 once, then Chorus 2 twice), so it reads row by row and
  the person confirms. The play order takes each D.S. or D.C. once, a later one too (two jumps: Indescribable, God Is Able, Great
  Are You Lord, Man Of Sorrows, Shout Of The King), and "(Br. 2 after D.S.)" is not a jump (FORM_VERSION 3).

**How well it does**, on the church's library: all 140 songs with a lead sheet bind with no question and have a structure from the sheet, 137 of them sure (2026-12-23). `scripts/form-binding-answers.json` has the answers the owner checked, for 39 songs, with no words in it, so a wrong binding called sure is found.

**Measure the current library, not the bucket.** The bucket keeps every revision of a song's bundle. `node scripts/current-bundles.ts` takes the current ones out of the newest `just backup`, and the reports (`form-binding-report.ts`, `song-form-report.ts`, `chart-read-report.ts`) are run on the church's part of that. They print
counts, titles and labels, never words: the backup is copyrighted, and is not committed, uploaded or put in a prompt.
