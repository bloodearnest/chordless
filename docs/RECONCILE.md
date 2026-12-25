# One song, many views: a canonical form for the chart and the lead sheet

Status: **a design to react to; an experiment under way** (below, "The experiment"), nothing in the app. Written 2026-12-19 from the song-structure work
(the branch `claude/song-structure-model`, not merged; its design is `docs/STRUCTURE.md` there), which found the problem and stopped short of solving it. It is meant to be picked up whole in a
fresh conversation: it says what is known, what is not, and what to decide first.

## What is wanted

For each single song, the most options available at once: **chords, bars, lead sheet, melody and section ordering**,
from the two things a song may have: a ChordPro chart and a MusicXML lead sheet (`docs/LEAD_SHEETS.md`,
`docs/JAZZ_CHARTS.md`). A person should be able to look at a song as words and chords, as bars, as the notated sheet or
as its melody, and to say in what order it is sung in a setlist (the song-structure work), without caring which file a
thing came from.

## Why it is hard

1. **The two can differ in what they mean, not only in how they look.** A ChordPro chart is a linear flow with its
   returns copied out (SongSelect writes a chorus again where it comes back, as "Chorus 1a", "Chorus 1b"). A MusicXML
   sheet can loop: repeats, endings, D.S., D.C., codas, "play 3 times". Neither is a complete picture of the song. The
   chart has the words as sung; the sheet has the notes, the bars and the arrangement the publisher wrote. Where they
   differ enough (a different key, arrangement or words), they are two versions, not one song seen two ways.
2. **The mapping between their sections is ambiguous.** The chart names a section `Chorus 1a`; the sheet boxes it
   `CHORUS`; the sheet writes one verse of music with the other stanzas under it, so "Verse 2" has no measures of its
   own; an instrumental has no words to match by; a chart places an intro or an interlude loosely.
3. **Nothing says which part of one is which part of the other, so every feature re-derives it.**

## What the library showed

A backup of the library (2026-12-19, from `just backup`; the song bundles hold `chordpro` and `musicxml`; the
analysis scripts were throwaway and are described below so they can be written again). 306 songs with a chart; 273 of
them also have a lead sheet.

**These counts are about twice the songs there are.** The backup holds 318 bundles in two libraries (the owner's
Personal space and the church's) that are mostly the same songs: 161 distinct charts, 154 distinct titles. The figures
below count a song once per library; the percentages may stand, the counts are to be measured again with copies folded
(the experiment's harness does).

- The sheet's played order equalled the chart's order in **under 4%** of songs. They are not expected to be the same.
- Counting only the order sections first appear in, with wordless sections ignored, and a copy of a section counted
  as that section, the two were **compatible in 83%** (88 of 106) of the songs where every step of the sheet could be
  matched. Matching, not the data, is the limit.
- **Only 106 of 273 songs matched every step** (lyrics matching, `score-structure.ts`: `matchChart`). 337 of 3,126
  steps (11%) were left unplaced, across 167 songs. The main cause is a sheet that writes one verse of music and puts
  the other stanzas underneath: later verses match back to the first. Strophic hymns match worst.
- Exact copies are rare: 2,031 written sections come to 1,984 when identical ones are folded. A "Chorus 1b" is usually
  a variation of "Chorus 1a": the same words with other chords (31 of 115 pairs of sections sharing a label family),
  a few words different (53), or clearly different words (31).
- **3 songs** are the ones the detector (`docs/DERIVED_CHARTS.md`) says differ, run as import runs it (over the exported
  ChordPro and lead sheet PDFs, the PDF's text included: `scripts/derived-charts-report.ts`, "134 of 137 songs with none"):
  When I Survey (a chord clash in a verse), You Are Good and Greater Than It All (words missing: a bridge in another
  language, a verse in the sheet's small type). Two of the three are what the sheet's reader misses, not another version;
  all three are kept as two versions in the church's library (the import split them: an "Original", with the detector's
  result stored, and a "SongSelect Leadsheet" made from the sheet), so its form asks nothing of them. Run over the stored MusicXML alone the detector says 11, the
  8 more all words missing (5 of a later verse of the chart, 3 of a chorus of the sheet): the small type is in the PDF, not
  the MusicXML, so the detector is to be run with the PDF. Reconciling is the
  exception's opposite: most songs are one song.
- Three songs are kept as two versions with the lead sheet on one, in another key than the chart with none (Ancient of
  Days, In Christ Alone, and Awesome God, the Newday arrangement: the chorus twice and two bridges of its own, no verses,
  are variants the owner made by hand). Paired with the other's sheet
  as if one song, each is in another key than the sheet (no real pair of the 141 is), and Awesome God's chart binds
  nothing of it. The one with the sheet is SongSelect's, and is to be named so ("SongSelect Leadsheet", as a split
  names it).

Where matching is done today, each in its own way:

| Feature | Matches sheet section to chart section | By |
| --- | --- | --- |
| Sheet shown in a chart section (`cueMeasures`, `score-section.ts`) | boxed name against label | name, ignoring case and marks |
| Chords as bars (`section-bars.ts`) | `matchChart` | lyrics, then name |
| Play order (`score-structure.ts`) | `matchChart`, `matchVerses` | lyrics, then name |
| Annotations (`docs/ANNOTATIONS.md`) | a note to the chart | label, occurrence, line text, healed after edits |

## The idea: one form, two views

Give a song **one canonical list of sections, its form**, and make the chart and the sheet each *say which part of the
form each of their parts is*, once, instead of every feature guessing again.

```
song
  form: [ section { id, name, kind, hasWords } ... ]     one list, in the order sections first appear
  chart: ChordPro text, each of its sections bound to a section id
  sheet: MusicXML, each of its boxed sections (and measure ranges) bound to a section id
  flow:  the order the song is sung: steps of { section id, times }, derived or set
  differences: where a bound pair is not the same thing (below)
```

- **A section has a stable id** (a ULID, assigned once, `docs/SCHEMA_RULES.md`), a name, a kind (verse, chorus,
  pre-chorus, bridge, intro, instrumental, outro, tag) and whether it has words. The id never changes when a chart or
  sheet is edited; a rename or a move changes nothing.
- **The chart and the sheet are views onto the form.** A song shown as its chart takes its chords and words from the chart's section, and bars,
  the notated sheet and the melody from the sheet's. A feature asks
  the form for "the bars of the chorus" and gets the sheet's measures of whichever part is bound to that id, or nothing.
- **Order is a property of the form, not of either file.** The `flow` is the order sung. A chart mostly writes each
  section once, so its own order is not the order sung (stage 2, below). The default is proposed, and confirmed by a person
  when the song is imported: the sheet's unrolled order (`playOrder`, `playSteps`) where there is a sheet, else a guess from
  the chart (`guessFlow`). A setlist overrides it (song-structure work: order and repeat counts are the leader's; show and hide is each person's).
  A setlist structure names the ids of parts (version 3, below), so it survives renames. This replaces the hash ids and label hints in the
  structure work.
- **A difference is recorded, not hidden.** Where the bound parts disagree (the sheet's chorus has other chords, or a
  different number of lines, or the chart's has a tag line the sheet lacks) the pairing says so per section, and the
  views can say which wins for which thing. Where the disagreement is the whole song (key, arrangement), the pair is
  split into two versions (`docs/VARIANTS.md`), as now.

## Pairing: how the bindings are made

Once, at the time a chart and a sheet become one song (an import from SongSelect brings both, or a person adds a sheet
to a chart), and again if either is replaced.

1. **Propose automatically**, cheapest and most reliable first: the boxed name against the chart's label (SongSelect
   uses the same words); then the lyrics, by what is already built (`matchChart`, `matchVerses`); then position, for
   what has neither. Each proposal carries how sure it is.
2. **Accept what is sure; ask about what is not.** A confident pairing is stored with no question. An ambiguous one
   (a verse the sheet has only as stanzas, an instrumental, two choruses that could swap) is a short list for a person
   to confirm, in the pairing view, never mid-service. A person can leave a section unbound, which is a valid answer:
   some sections only one file has.
3. **Store the result** (see Storage). Nothing downstream re-matches. A feature that finds no binding for a section
   shows less (no bars for that part), not something wrong. This is the main cost saved: the fuzzy matching runs once,
   where a person can see and fix it, and is not re-run in each view.
4. **Say when it is not one song.** If too little binds, or the order is incompatible beyond repair, offer the split
   into two versions instead of an unreliable pairing. The detector's 3 cases (above) and the hand-made variants, each
   chart paired with the other's sheet, are the test.

## Edits and drift

The chart is a text file anyone can fix ("fixed in place", `docs/VARIANTS.md`), and a sheet can be replaced. The
bindings must not rot:

- **Chart edit.** A binding is a section id held against the chart's section, found again after an edit the way an
  annotation finds its line (`annotations/anchor.ts`: the closest line of what was kept, healed when found for sure,
  never dropped, orphaned and shown when lost). That machinery exists and is the model to follow. Open: whether the id
  lives in the chart text (a directive or a comment, surviving any edit but visible and fragile to a copy and paste) or
  beside it (a record keyed by label and content, healed). Beside it is the safer start.
- **Sheet replaced.** Re-pair, and keep the ids of sections that still match, so a setlist's structure stays valid.
- **A section with no match after an edit** keeps its id with no binding, as an orphan, and says so.

## Storage and sync (approved 2026-12-20)

**Where: a JSON document on the song's row, `library_songs.form`**, drawn in [D1_SCHEMA_0038.svg](D1_SCHEMA_0038.svg) (the
new column in orange; the migration, `0038_song_form.sql`, is written when this is approved). It is what
`docs/SCHEMA_RULES.md` calls a document: read and written whole with its song, never filtered or joined by, as
`library_songs.detection` (migration 0032) is. So, as `detection` does:

- it is additive (a column with no default): the Worker and the apps running before it ignore it;
- it travels with the song's details, not its bundle: a device sends it with the song's next write, and a write that
  does not send it leaves it as it is (an older app cannot wipe it); the row's `version` refuses a stale write;
- the Worker checks it is an object of a sensible size (32 KB, as `detection`; measured on the church's library, a form
  is 1.8 KB for the middle song and 3.8 KB for the largest);
- on a device it is a field of the song's record in the local IndexedDB database (`SongRecord.form`), which has no index,
  so the database's version does not change.

**Not in the bundle** (approved 2026-12-20). A bundle (`{ format, chordpro, musicxml }` in R2) is a pristine copy of
what was imported and parsed; the form is metadata about it, which may be worked out again (a better reader, a better
binding) or changed by a person. It is also checked strictly (`format !== 1` is refused), so putting the form there would
need `format: 2` and every older app refused.

**The document:**

```
{
  "v": 1,                                   the shape of this document
  "made": { "chart": "<sha256>", "sheet": "<sha256> | null", "by": 3 },
                                            what it was worked out from, and by which version of the code: a form whose
                                            chart, sheet or code has changed since is stale, and is worked out again
  "sections": [                             the song's form: the chart's sections, then those only the sheet has
    { "id": "<ULID>", "kind": "chorus", "name": "Chorus 1", "words": true,
      "chart": [ { "label": "Chorus 1a", "at": 2, "relation": "first" },          its variants in the chart, by place
                 { "label": "Chorus 1b", "at": 5, "relation": "some-words" } ],
      "sheet": [ { "box": 3, "name": "CHORUS 1a", "row": 0, "by": "name", "sure": true } ] } ],
                                            the parts of the lead sheet bound to it, and how sure each is ("by": name,
                                            words, lead-in, intro, alternate, pickup, within, or person)
  "flow": { "steps": ["<id>", ...], "from": "sheet | guess | person", "confirmed": false },
                                            the order sung: the sheet's, or the guess, until a person confirms or sets it
  "split": null | { "why": "detector | key | little-bound" }
                                            where the chart and the sheet may be two versions, the question to ask
}
```

A section's **id is a ULID**, given when the form is first worked out, and kept when it is worked out again: a section of
the new form takes the id of the old one with the same kind, number and labels (and one only the sheet has, of the same
box name). A setlist's structure and a person's answers name sections by it, so they survive a reading of the sheet
again. What a person decides (an answer to a question, the order confirmed) is in the same document (`"by": "person"`, `"confirmed": true`), and is
kept when the form is worked out again.

**Working it out, and now for every song.** It is pure code that runs on the device and offline (`chart-read.ts`,
`song-form.ts`, `form-binding.ts`, made into the document by `song-form-document.ts`). It is worked out:

1. **for every song, once, by a task run by hand** (the owner's decision, 2026-12-20: a move from before forms were kept,
   not a feature, so no screen): `scripts/backfill-song-forms.ts` works out the form of every song of a library from a
   backup (`just backup`), prints the report (the songs bound with no question, the questions song by song, the sections
   only the sheet has, "one song or two?", the order each is sung in) as a dry run, and with `--apply` writes them to the
   Cloudflare D1 database, each naming the version it was worked out from and taking it up, so every device takes it at
   its next sync. Run again, it works out only what is stale;
2. **at import**, with the lead sheet (a new song, or a new sheet for one);
3. **when a song is opened with none, or a stale one**, so a song no one has worked out still has one.

A feature reads the form; where a song has none it does what it does today, until one is worked out.

**The order of work, each step its own pull request:**

1. The migration, the Worker's check and answer of `form`, the sync carrying it, and `SongRecord.form`. Nothing makes one
   yet. **Built** (migration 0038).
2. The one-off task: `scripts/backfill-song-forms.ts`, and the document it writes (`song-form-document.ts`). A screen
   for it was drawn (#666) and dropped: it is a move, not a feature.
   **Applied to the church's library, 2026-12-20**: 163 of 163 songs have a form (0.4 to 3.9 KB); a dry run after finds
   every one current. 119 with a lead sheet bound with no question, 21 with a question, 23 with no lead sheet (the order a
   guess); 123 sung in the order their sheet plays, 40 in the guess; "one song or two?" asked of one (Our God He Reigns).
3. Import works it out.
4. The first features read it: the lead sheet's notes in a section (`cueMeasures`, by name today), the bar grid
   (`section-bars.ts`), and the song-structure work's order (`claude/song-structure-model`), naming sections by id.

## Structures: the sheet's, the chart's, and an edited one (approved 2026-12-21)

Reconciling one order sung out of a chart and a lead sheet is full of cases a reader gets wrong (a coda bar inside a box, a
section repeated with endings counted once, a sheet with two ways through the same bars). So instead of one order, **the form
keeps each order it can make (a structure), and a person chooses**; it defaults to the one it is most sure of. The owner's decisions:

1. **The chart's order is the guess** (`song-form.ts`: the verses and choruses in turn, then the bridge, then a last chorus),
   not the chart as it is written, which is often one verse and one chorus.
2. **The choice is the library's, per song**, and a setlist has one order for each song in it: **a copy** of one of the
   song's orders in the library, which the setlist's author can edit, or copy again from the library.
3. **The document's shape changes** (`"v": 2`), and every form is worked out again by the backfill.
4. **An edited order**: a person can fix a song's order in the library. It is kept when the form is worked out again, and
   becomes the default.

**The document, version 2** (`flow` gives way to `structures` and `default`; the rest is as in version 1):

```
{
  "v": 2,
  "made": { ... }, "sections": [ ... ], "split": ...,      as in version 1
  "structures": {
    "sheet": { "steps": ["<id>", ...], "sure": true } | { "steps": [...], "sure": false, "why": ["coda-bar", ...] } | null,
                                            the order the lead sheet plays, through its bindings; null with no sheet, or a step
                                            bound to no section. Not sure where the reading met a case it is known to get
                                            wrong (below)
    "chart": { "steps": ["<id>", ...] },    the guess from the chart: always there
    "edited": { "steps": ["<id>", ...], "by": "<account id>", "at": "<ISO time>" } | null
                                            an order a person set in the library: kept when the form is worked out again
                                            (as far as its sections are still there)
  },
  "default": { "order": "edited | sheet | chart", "by": "code | person" }
                                            the order a setlist uses where it chooses none
}
```

**The document, version 3: a step is the exact part sung** (the owner, 2026-12-23). Version 2's steps named sections ("Chorus 1"),
so a structure could not say which of a section's places was sung, Chorus 1a or Chorus 1b, though the reading had matched each:
`song-form.ts` knows each step's variant, and `form-binding.ts` each row's. What a section is and what a part is:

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
- A form of an older version keeps nothing (`FORM_VERSION` 8): there were no edited structures, and the setlists' were cleared.
- Measured on the church's library (162 songs, 2026-12-23, from the backup of 2026-12-22): every structure is the same section by
  section as version 2's (299 of 299), now with its exact parts; 42 songs' default structures sing a later part of a section
  (Chorus 1b, Pre-Chorus 1b), which version 2 could not say. A form is 3.2 KB in the middle and 6.7 KB at most.

**Which are offered** (the owner, 2026-12-24; `offersChart`, `src/js/song-structures.ts`). A song with a structure from its lead sheet offers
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
  setlist for that, and the song is still drawn as its chart is written.)
- **Copied again from the library only when asked**: a fix to a song's structure in the library does not move one a team has
  rehearsed.
- The leader can **edit it for this setlist** (`"edited": true`, a section repeated, left out or moved), without changing the
  library's, or take it away (the song is unstructured again). A step names a part by its lasting id (version 3, above); a part that is no
  longer in the song's form is left out.

**Setting it (built)**: in a setlist's edit mode, a leader sets it from the song itself: the structure button in the bar under
the song's header (highlighted once the song has one, with its short codes on a tablet: "V1 PC1 C×2 B"; `src/components/song-bar.ts`;
not from the overview, which offers a song's key alone, as a convenience: the owner). It opens a dialog (`src/components/song-structure-dialog.ts`): with none,
the leader starts from one of the song's structures (the default marked) and edits it in the same editor as the library's
(`src/components/structure-editor.ts`); with one, they edit it, start again from the song's structures, or remove it. Saving it
is a change to the setlist, as a key is, and it is `"edited": true` once its steps differ from the copy. The live setlist
lists it beside the song at once. Having the setlist play another version of the song takes its structure off (`docs/SONG_VERSIONS.md`).

**The song is drawn as its chart is written, whatever its structure** (the owner, 2026-12-24). A structure is shown as a list beside the song ("The
structure viewer", below), and never moves, repeats or leaves out a section of it. Drawing a song in its structure was built (2026-12-23: each
section again wherever it is sung, or once where it is first sung, from the chart or from the lead sheet) and taken out before it was used. The list says the
order in one look, the words stay where people know them, and what came with the drawing goes: annotations placed in two texts, a lead sheet that did not
agree with the page, and a corrected chart whose correction was not seen.

An instrumental part with words (a singer's ad-libs on the recording the sheet was written from) keeps them in the chart made from the lead sheet, but is shown as its
chords to start with (`ChartSection.chordsOnly`); anyone can show the words.

**The chart made from the sheet (built)** (`bindMade`, `src/js/form-binding.ts`; 2026-12-23). Each of its sections says which part of the sheet it was
made from, the bar its box starts at and its row of words (`{x_chordless_part: 17/2}`, docs/DERIVED_CHARTS.md, "The generator"), and is bound by that
(`"by": "made"`), always sure. Its words and its name are not compared with anything, so a person can change both.

- A section a person took out is not sung; one they added is not of the sheet; one they copied is the part once.
- If a section names a bar where no box starts (another sheet, or one read differently since), the whole chart is bound by its names and
  words, as any chart is.
- Measured on the church's library (2026-12-23, from the backup of 2026-12-22), making the chart of each of the 140 songs with a lead sheet:
  all 140 are bound this way, every box has a section, and 137 have a structure from the sheet (134 sure, 3 with `ending-mark`), its
  parts the chart's own sections. The other three (All Hail The Lamb, I Love You Lord, Our God He Reigns) are sheets that name no sections, and
  had none by either version until the chart's names were put on them (next). Bound by words, 134 had one.

**A sheet that names no sections (built)** (`namedByChart`, `src/js/sheet-names.ts`; `FORM_VERSION` 10, `GENERATOR_VERSION` 4; the owner,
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
- Measured on the church's library (2026-12-23, from the backup of 2026-12-22): all 140 songs with a lead sheet have a structure from the sheet,
  137 of them sure (3 with `ending-mark`), and no song but those three changes. Our God He Reigns is Verse 1, Chorus, Instrumental, Verse 2,
  Chorus, Instrumental, Verse 3, Chorus, Ending, by its SongSelect chart and by the one made from the sheet.

From #680 until this was decided a song added to a setlist was given a copy of its default, and the church's ten newest setlists
were given them by a backfill: nobody chose those, and `scripts/clear-setlist-structures.ts` takes them out.

Choosing or editing it is an edit of the setlist (edit mode). On the device it is the entry's `structure`
(`src/js/setlist-structure.ts`); in the Cloudflare D1 database it is kept in the entry's `extra`, which an older app keeps as it
came on a round trip, so this needs no change to a table or to the Worker. One this app cannot read stays in `extra` as it came. A
share link does not carry it: the receiver's charts are new songs with no form, so its steps would name nothing.

**What the backfill does**: works every form out again, as version 3 now (`FORM_VERSION` 8); a form of an older version keeps
nothing.

Measured on the church's library (162 songs, its stored sheets, 2026-12-21): the sheet's structure is the default for 134 of the
140 songs with a lead sheet; of the other 6, 3 have a 1st ending marked on its first bar only (`ending-mark`), and 3 had no
structure from the sheet at all (a sheet that names no sections: since built, "A sheet that names no sections" above).

**The order of work, each its own pull request**: (1) the document's version 2 and the reasons the sheet's order is not sure (built),
(2) the backfill run again (done, `FORM_VERSION` 5, 2026-12-21), (3) the setlist's `structure`, kept and synced (built; set by a leader, not
copied in on adding a song), (4) a screen to see a song's orders in the library and
choose or edit one (with the import wizard's "confirm the order").

**The library's part of (4) (built)**: the song's info dialog has a "Structure" part (`src/components/song-structures.ts`, the
changes in `src/js/song-structures.ts`), closed at first with the default in one line; opened, the structures side by side, a column each ("SongSelect lead sheet", "SongSelect ChordPro chart", "Edited"; `src/components/structure-columns.ts`, which the setlist's "Song structure" dialog shows too), each by its sections' names (one sung again straight after itself once, with its times: "Chorus ×2"), the default marked, and why the
sheet's may be wrong. In the library (not from a setlist's song info, where they are shown but not changed: a setlist keeps its own), a writer or above (anyone, in their own space) makes another the default ("Make default", a person's
choice), edits one (its sections moved up or down, taken out or added, and how many times each is sung in a row, "Chorus ×2", set with − and +; saved as the edited one, the default from then on), or
removes the edited one (the default goes back to the person's choice, or the code's). The change is made to the song's form on the
device and sent by the library's sync, as any change to a song's details: the Worker already takes a song's `form`. A setlist's
copy is edited as above.

**The structure viewer (built)** (the owner, 2026-12-24): the order a song's sections are sung in, listed beside the song in a setlist. It is there for every
song that has one, with nothing to turn on; a preference, "Show the structure beside each song" (`structure-viewer` in localStorage: the device's
own, not synced), turns it off.

- **Which order** (`structureOf`, `src/js/setlist-page.ts`): the leader's for this setlist where they set one, else the library's default
  (`libraryStructure`, `src/js/structure-viewer.ts`): the lead sheet's, or one a person edited or chose. A leader sets one only to sing the song differently that week.
- **Not a guess.** The order suggested from a chart is one: tried on the songs whose lead sheet says the order, it was wrong for more than half. So a song with
  only that has no list until a person has checked it, in the library ("Structure" in the song's info: Edit, then Save, changed or not, which keeps it as the edited one).
  In the backup of 2026-12-24 that is 14 of the 154 songs. Nor is there a list where a step is not in the song's form: an order with a section left out is a wrong one.
- **The names are the chart's**, as that is what is on the screen: a step that is a part of the lead sheet goes by the section of the chart it is bound to.
- **The list** (`src/components/structure-viewer.ts`): the short codes in the order sung, "C×2" for one sung again straight after
  itself (V, C and B are one letter, "V1", a pre-chorus is "PC", "PC1"; Intro, Instrumental, Interlude and Turnaround are "Intro", "Inst", "Inter" and "Turn", "Inst1", as three letters were too alike or hard to read;
  and every other kind is three, as "End", "Tag", "Out", with a number in the third one's place, "Ta2", and "Ta2a" for a part of it.
  The list is about three characters wide in any case, so shorter ones saved nothing: `codeOf`; the owner, 2026-12-25), in a tab on the right edge of the screen at the top of the song, where it stays as the song scrolls. On a phone it moves up with the
  header as the song is scrolled down, stays at the top of the screen once the header is away, and moves down with it as it comes back (`src/js/setlist/header-autohide.ts`; the owner, 2026-12-24). A tap goes to the section (one that is hidden, to the next that is not);
  where the chart was changed and the section is not found, there is nothing to tap. On a screen narrower than 48rem the tab is
  closed to a button with an arrow, and the list folds out under it, in the one block. It then stays open, in every song, until that button closes it (the owner,
  2026-12-24): scrolling, choosing a section or a touch elsewhere does not. The device remembers it (`structure-viewer-open` in localStorage). It takes no room from the song.
  A list too long for the screen (a phone on its side) scrolls by itself, without the song going on from its end, and fades at an end that has more. Its background is a little see-through (75%), open or closed, so that the
  words and chords under it can be read, with no blur (the owner, 2026-12-24).
  Its text is small, light and grey, so that it does not draw the eye from the words and chords (the owner), and its rows are close together (28px; 24px was a little too close), so that a long order is
  seen whole and covers less of the song: less exact to tap than 44px, but one section off is near the place (the owner, 2026-12-24).
- **The lead sheet is always offered**, whatever the order. It is shown as printed, and says its own order, so over it the list is there only where the leader set one, to be read and not tapped.
- It is not shown in edit mode.
- **Print** has the order as a line of codes under the title, by the same rules (docs/PRINTING.md).
- A song's own page in the library is as it was.

Not built: marking the section the song is at. Where that is, from a scroll position, is not clear on a screen that shows several sections
or two columns, or for a section that is sung more than once and written once.

## What it replaces and what it keeps

- **Replaces** the per-feature matching: `cueMeasures` by name, `section-bars`' `matchChart` call, and the structure
  work's hash ids and label hints. They become lookups through a binding.
- **Keeps** `playOrder` and `playSteps` (unrolling the sheet), `matchChart` and `matchVerses` (as the proposal step),
  `shortCode` (the strip's letters and numbers), and the per-person section visibility. Section visibility already
  hides by section; it would hide by id.
- **Changes what structure is.** The song-structure design describes a setlist structure as steps naming sections. Under this
  design that is true, with the section being a form id. The structure feature can ship first on the chart alone, naming
  sections as the chart does, and move to ids when this lands.

## Alternatives weighed

- **A. No mapping.** Chart and sheet stay independent. Least machinery; the bars, cues and play order get worse or go,
  and the sheet's order can never help. Right if the features it serves are not worth the cost.
- **B. A stored mapping and no form.** The pairing is saved, but there is no canonical list: the chart's sections are
  the reference and the sheet's are bound to them. Cheaper than this design, and enough for bars and cues. It cannot
  hold a section only the sheet has (a coda), or an order the chart cannot write, which is the case that started this.
- **C. This design.** A form, with both as views. The most to build; it is the only one in which the sheet can add
  something the chart cannot say without breaking anything.

## Risks

- **Pairing quality is the whole product.** If most songs need a person to confirm, nobody will. Most of the library
  should pair without a question; measure that first (see the harness).
- **Two sources of truth if the bindings are not healed.** The annotation healing is the template; it must be a
  first-class part of this, not a later fix.
- **Weight on the person who owns the library.** Anything shown mid-service must work with nothing confirmed.
- **A lyrics-matching ceiling.** The strophic-hymn case (one verse of music, the rest under it) needs `matchVerses` to
  be much better than it is; the library says today about 40% of songs pair fully by lyrics.

## Deciding first, before any code

1. Is it worth being the foundation, or is B enough? What must a song with a chart and a sheet be able to do that B
   cannot, in a real setlist? **Decided (2026-12-20): C, built on the chart.** The form is the chart's sections and a
   section for each part only the sheet has (7 of 140 songs have one: a turnaround, an instrumental, an outro), and the
   order sung names them; B could hold neither.
2. Where does a section's id live: in the chart text, or beside it? **Decided: beside it** (a record keyed by label and
   content, healed after an edit). The experiment uses ids worked out from the content; stored ids, and where they
   are kept, come with the storage design, drawn and approved first.
3. What does a person see when a pairing is ambiguous, and where (import, the song's edit page, a library check)?
   **Decided: nothing mid-service.** First a library check (the report, under Storage), then the import wizard (stage 5).
4. What is a section that only one file has: a section of the form with one binding, or no section? **Decided: a
   section of the form with one binding** (a coda only the sheet has, a tag only the chart has).
5. When does a difference become a split? A rule a person can predict, not a score. **Proposed:** ask "one song or
   two?" where the detector finds a difference, the chart and the sheet are in other keys, or less than half the chart's
   sections with words bind; it asks of none of the church's 140 real pairs, and of each of the owner's three hand-made
   variants paired with the other's sheet.

## The experiment

Agreed 2026-12-19. Four stages, each measured on the library, by a script run on the owner's computer (as
`scripts/derived-charts-report.ts` is): it reads `.backups/`, folds the libraries' copies of a song into one, and
prints counts, titles and section labels only. Nothing is stored and neither database is touched.

The doc above goes straight to pairing the chart with the sheet, as if the chart's own sections were already
understood. They are not: `ChordProParser` gives a label back as its text and every bracket as a chord, and each feature
reads them again in its own way (`transpose.ts` and `section-bars.ts` each know `|`, `||:` and `N.C.`). That is the
re-deriving this design is against, one step lower, so it is the first stage.

1. **The chart read once into a typed form**, needing no sheet. A label is a kind, a number, a variant letter, a note,
   and the parts of a label that names two (`Intro / Turnaround`, `Chorus 1 and 2 (sung together)`); a bracket is a
   chord, a chord in brackets (optional), no chord, a bar line, or a repeat's start or end; a line is sung or a line of
   bars. What the library has: of 24,075 brackets about 3,400 are not plain chords (2,433 bar lines, 136 of each repeat
   sign, `N.C.`, `(no3)` chords, chords in brackets); 509 lines are chords only. Measured by: the share of labels given a
   kind (towards all, the rest listed), of brackets given a type, and **a round trip**: the typed form written out gives
   back the chart, for every song. The round trip is what makes it robust, and becomes a property test
   (`docs/PROPERTY_TESTS.md`). It sits beside `ChordProParser`, with today's `ParsedChart` made from it, so the 22
   modules that read a chart move to it one at a time, or not at all.
2. **The form from the chart alone**: copies and lettered variants folded into one section, a `Chorus 1b` against its
   `Chorus 1a` said to be the same, the same words with other chords, a few words different, or other words; and a guess
   at the order sung, for a song with no sheet. Measured against the order the sheets play.
3. **The sheet's sections bound to the form**, proposed in the order the library suggests is cheapest: the boxed name
   (the charts are nearly all SongSelect's, 284 of 318 with its CCLI lines, and its sheets box the same names), then the
   sheet's order aligned to the chart's flow, then the words of each verse row, then position. A sheet that writes one
   verse of music with the other stanzas under it binds that one range to each of the chart's verses, by its row
   (`stepWords` takes the verse): a binding to many, not a failed match. Each binding says how sure it is. **The measure
   that decides the design: the share of songs whose every section binds with no question**, and the list of what is left.
4. **A set of right answers**, about 20 songs written by hand (song ids and section labels, no words, so it may be
   committed), with the 3 songs known to be two versions and strophic hymns among them. A wrong binding called sure is
   worse than a question; this is where "sure" is checked, and the rule for a split is tested.

5. **An import wizard** (later, once the stages above say what can be proposed with confidence): importing a song walks
   the person through the decisions this design leaves to a person, one at a time, each with what the app proposes. Is
   there a lead sheet (where the song has none, a way to add one)? One song or two (where the detector finds the chart
   and the sheet differ, `docs/VARIANTS.md`)? Which sections of the sheet are which of the chart, where the pairing is not
   sure? And the order it is sung in: the sheet's order or the guess, to confirm or change. Online, as import is
   (`docs/EMAIL_IMPORT.md`, the Worker does the work); the same steps reachable later from the song's page.

**Stage 1, first results** (`src/js/chart-read.ts`, measured by `scripts/chart-read-report.ts`; 161 distinct charts):

- Written back, every chart is its file exactly (161 of 161), and any text at all is (a property test, with one that it reads
  ChordPro as `ChordProParser` does).
- 157 of 161 read as `ChordProParser` read them. The other 4 were the charts with a key change, and each a bug of the
  old parser (fixed in #652): a line of two directives was read as one, so `{keychange: F#}{comment: Verse 3}` lost the
  label (the verse was shown as part of the chorus before it), and `{comment: Chorus 2} {keychange: D}` showed
  `{keychange: D}` as a note. Nothing in the app read `{keychange}` (8 sections in the library are in another key than their
  chart says); now a section has its key, and is transposed in it. All 161 now read as `ChordProParser` does.
- 1,033 of 1,036 labels are given a kind for every section they name. `~~` (5) is no section: SongSelect breaks a long
  section into stanzas so, and it is read as the section before going on. `Yoruba` and `Ukrainian` (a verse in another
  language) are left as other.
- 12,313 of 12,317 brackets are of a known kind: 10,801 chords (52 of them in brackets, optional), 1,243 bar lines, 69 of
  each repeat sign, 70 beats (`[.]`), 59 no chord, 2 footnote marks (`[*]`, and `Ab/C**`). The 4 not read are mistakes in
  the charts (`G#m7/D#m` twice; an optional chord split over two brackets, `[(]` and `[(Asus]`). `parseChord` alone would
  call "Ancient of" a chord: a chord is checked against a grammar of chord names first.
- 3,454 lines are sung, 262 are lines of bars.

**Stage 2, first results** (`src/js/song-form.ts`, measured by `scripts/song-form-report.ts`):

- **A chart is a list of its parts, not the order sung.** Of 161 charts, 97 have a chorus and write it once; 49 write one
  more than once, nearly always as a lettered variant. Exact copies are 3 in the library. The chart's written order is the
  order the sheet plays for 9 of the 55 songs whose sheet matches the chart at every step (by kind of section).
- **The guess** (`guessFlow`) adds a chorus after each run of verses where the chart writes none before the next verse or
  bridge, with the pre-chorus before it, and a chorus after the last bridge. Verses written one after another are sung
  together (the owner's rule: `Verse 1 · Verse 2 · Chorus` is two verses to a chorus; Way Maker's `Verse 2 · Verse 3`). A
  pre-chorus written after a verse is the chart saying what follows. It gives the sheet's order for 19 of the 55, with 83
  changes in all to make them the sheets' (the written order, 108), nearer in 21 songs and further in 4. Singing a lone
  unnumbered verse twice was tried and dropped: as many songs wrong as right.
- **A song with no chorus** (the owner's rule, 2026-12-24, for hymns mostly; `FORM_VERSION` 11): its instrumental section (an instrumental,
  interlude or turnaround, not an intro) is played between each verse and the next, where the chart writes nothing between them, and not
  after the last. "Be Thou My Vision" writes it once and plays it four times.
- The sheets are no clean answer: matching still sends later verses back to the first (stage 3), and a sheet is one
  arrangement (Ancient of Days is sung V C V C B V C B on its sheet). The guess is for the 20 songs with no sheet, and
  for where matching is not sure: a proposal confirmed at import, or in a setlist.
- Of 61 later variants: 31 a few words different, 17 other chords, 10 other words, 3 the same.

**Stage 3, first results** (`src/js/form-binding.ts`, measured by `scripts/form-binding-report.ts`; 141 songs with a chart and
a sheet):

- **The sheets' box names are the charts' labels**: 731 of 925 boxes name a section the chart has. A box that names more
  (`VERSE 1 & 2`, 16; `CHORUS 1 & 2`, 9) or a plain `VERSE` (73) often has a verse a row under its notes (84 songs have a
  box of two or more rows). Every unnamed box (76) is the sheet's first: a bar or two of lead-in (43), an intro with no
  words (13), or the first verses, unboxed (17).
- Binding by name first, then the words: **106 of 141 songs bind every part of the sheet with no question** (75%). Of
  1,077 rows of boxes, 1,024 bind sure (936 by name, 32 by words, 43 lead-ins, 13 intros).
- What is left is mostly real: an `INSTRUMENTAL` with the bridge's words under it (the box goes on where the sheet should
  have boxed the bridge), a sheet whose rows under a verse are not the chart's verses, a box named nothing the chart has.
- **Rows of other words sure of the same verse are put to a person**: 14 rows in 4 songs that would have been bound sure,
  and at least one of each pair wrong, the way the sheet matching sent every verse back to the first.
- Through its bindings, the order each sheet plays is the stage 2 guess's for 29 of the 106 songs by kind of section (14
  by section): a sheet is one arrangement, and a published one plays more than a congregation sings.
- Two rules were tried and dropped: a plain `VERSE` taking a verse a row by number (the words say it as well, and a number
  can be sure and wrong), and a later row of a box being another section by its words alone.

**Stage 3, after the owner's checks** (2026-12-20):

- **A name cut short is the kind it begins**: `INSTR` is Instrumental, `TURNAROUN` Turnaround (four letters or more, one
  kind's name only).
- **A box that opens with no words, under a name with none, is that section** whatever words come later in it: the sheet
  goes on from an instrumental into a section it did not box (Adonai's bridge, under its INSTRUMENTAL). The section those
  words are is then bound by nothing, and that is the question. **And a pickup in a box's last bar** (the next section's
  first words) does not call its name in question.
- The measure is now the design's own: **every part of the sheet bound sure, and every section of the chart with words
  bound by one**: 119 of 140 songs in the church's library, which has today's readings (every part of the sheet alone: 123).
- **Against the owner's answers** (`scripts/form-binding-answers.json`: 15 songs, 115 parts, checked in the app against
  the stored sheet): **115 bound sure and right, 0 sure and wrong**, none asked.
- **Measure the current library, not the bucket, and each library on its own.** The bucket keeps every revision of a song's
  bundle; only the Cloudflare D1 database says which is current (`scripts/current-bundles.ts` takes the current bundles out of
  the newest backup run, and the reports are given that folder, or one library's part of it). Until 2026-12-20 the reports read
  every bundle of a backup of 2026-11-28, both libraries together. Measured again (2026-12-20):
  - **The church's library has today's readings**: its songs were imported again from the SongSelect downloads, 2026-12-09 to
    17, with their 137 PDFs, now kept. On it: every part of the sheet bound sure for 123 of 140 songs, and every section with
    words bound too for **119 of 140** (85%: a known kind of section the chart does not have, with no words but a pickup in
    its last bar, is the sheet's own, as When I Survey's turnarounds are, by the owner's answer); the owner's answers, 107 sure and right, 0 wrong (8 parts are boxes the
    reading now names otherwise).
  - **The owner's Personal library is old and is left out** (the owner's decision): it has the older readings (52 of its
    sheets have other box names than the church's copy of the same song) and no PDFs. The experiment measures the church's
    library only: `node scripts/current-bundles.ts`, then the reports on `.backups/current/<the church's library id>`.
  - The answers are found on a sheet by box name, which of the boxes of that name, and row: not by place, which a reading that
    finds one box more moves.

**Stage 3, the questions gone through one at a time** (2026-12-20; the owner checked each against the PDF): the 21 songs
with a question, then 3 more, read again from their PDFs. Their bindings are now in the answers (39 songs). What they taught:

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
  kind is that last (CHORUS 3, where the chart stops at Chorus 2); an unboxed coda of 8 bars or more is a section of its own.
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
- **All 140 of the church's songs bind with no question** read again from their PDFs. Left for later, all in the order sung: a
  section repeated with a short body and its endings counts once (the 75% rule: Way Maker's bridge); a coda bar inside a box is
  another go of it; one jump only (Great Are You Lord's second D.S.); a 1st ending marked on its first bar only (Hungry).

Then: most songs binding with no question, none wrong and sure on the answers, and the 3 versions found, is design C
as written. Bindings that are good with no section only the sheet has (no coda) is option B. Stage 1 is kept either way.

## How to measure it

The harness that produced the numbers above is throwaway code, not in the repository; this is how to write it again.

1. `just backup` writes the library's song bundles to `.backups/server/r2/library/<church>/songs/<song>/<hash>.json`
   (the database export needs a Cloudflare token with D1, which the R2 token lacks; the bundles are enough). It is
   git-ignored and is never committed, uploaded or put in a prompt: it holds copyrighted charts.
2. For each song with both a `chordpro` and a `musicxml`: read the chart (`ChordProParser`) and the sheet
   (`readMusicXml`), run `playSteps` and `matchChart`, and count: steps matched, steps unplaced, order compatible with
   the chart's, a copy of a section counted as that section. Print counts and titles only, never words or chords.
3. The measure that matters for this design: **the share of songs whose every section binds with no question asked**,
   and which sections are left for a person. The next version of the harness reports that, with the proposal step as
   built.

The song-structure branch adds `src/js/song-structure.ts` and `docs/STRUCTURE.md`. The modules this touches: `src/js/score-structure.ts`, `src/js/score-section.ts`, `src/js/section-bars.ts`,
`src/js/annotations/anchor.ts` (the healing to follow),
`src/js/data-types.ts` (`ChartSection`).
