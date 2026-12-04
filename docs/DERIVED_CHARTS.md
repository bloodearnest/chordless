# Derived charts: a chart made from the lead sheet, and telling it from SongSelect's

Status: **partly built.** The generator (`src/js/derive-chordpro.ts`) and the detector (`src/js/chart-diff.ts`) are built and
tested and nothing uses them yet; the data model is drawn and waits for approval; the plan (the last section) says what is next.
Decisions are the user's, recorded 2026-12-03 and 2026-12-04 in conversation, and the last ones (18, 19) change the earlier. The
measurements are from a prototype over 137 songs of the user's export; its scripts are kept in `spikes/derived-charts/` on the branch
`claude/derived-charts-spike` (not app code, not for merging).

## The problem

A song from SongSelect arrives as two things that are not made together: a **chordpro chart** (words and
chords as the arranger wrote them) and a **lead sheet PDF** (notation, from which we keep the score as
MusicXML: `docs/LEAD_SHEETS.md`). They can disagree on words, on chords and on structure. Everything that
mixes them (the bar grid of `docs/JAZZ_CHARTS.md`, the notation under a section) has to reconcile the two,
and two musicians using the same setlist can see different chords if one reads the chart and the other the
sheet.

## The four things a SongSelect song can be

| | what | made by |
|---|---|---|
| a | the lead sheet PDF | SongSelect |
| b | the chordpro chart | SongSelect |
| c | the score (MusicXML) | read from (a) |
| d | a **generated chart** (chordpro text) | made from (c) |

(c) and (d) are derived: uploading a PDF again makes both again. (a) and (b) are the originals.

## Decisions

1. **The generated chart is a variant**, an *official* one (`docs/VARIANTS.md`). A setlist entry already names
   the variant it plays (`songUuid`), so choosing between the chart and the generated chart per setlist
   needs no new mechanism. The choice is information a leader can use, and it is shown to them.
2. **(Superseded by decision 18.) The chart is always generated** for a song with a lead sheet, whether or not it differs from SongSelect's
   (decided 2026-12-03). It is stored and synced, with the version of the generator that made it: two
   devices must not each make their own, or two musicians would see different charts. The detector then
   describes how the two differ, and compares the generated chart with the imported one directly.
3. **One card in lists.** The library and the song picker show a song's official variants as **one grouped
   card** (the two choices inside it), not two results. A variant someone makes is a card of its own, as now
   (`docs/VARIANTS.md`, decision 3).
4. **Editing the generated chart makes a new variant**: copy on write. A generated chart is never changed in
   place.
5. **Uploading the PDF again makes a new generated chart.** Variants that were edited from the old one are
   **re-pointed** to the new one as their base, not left on the old. A setlist that already happened is a
   record of which *song* was played; it does not need to keep the exact variant.
6. **A badge says it came from SongSelect**, set when the chart or the PDF carries SongSelect's own markers
   (the CCLI song number, the SongSelect footer). Three states: *SongSelect* (as imported), *SongSelect,
   checked* (the detector found the chart and the sheet agree), *based on SongSelect* (an edit of either).
   An edit loses the first two.
7. **Icons say what a variant can show:** chords and lyrics; the bar grid; the notation (the lead sheet's
   view). One that is not available is dimmed, and says why on hover ("two sections differ from the lead
   sheet"). Before a leader picks a version, the picker shows what the choice turns off. Help text and an FAQ
   explain the difference.
8. **What a choice turns off is per section.** The bar grid and the notation under a section need that
   section of the chart to match a section of the sheet. The detector says which sections do, so choosing the
   chart where two sections differ turns the bar grid off for those two, not for the song.
9. **(Settled by decision 18: the chart as authored.) Which one is the default** was open. The detector's result does not decide whether the
   generated chart exists, only what it says about the two and which views are on.
10. **Differences are acknowledged, not hidden.** The two are not made the same: a different language, or a
    different voicing of a chord, is what variants are for. The detector reports them (see below).

## The difference detector

Compares the chart with the generated chart **section by section**, and gives two results for each: the
**differences** that decide which views are safe for that section, and the **variations**, which are shown to
the leader as a description and change nothing. The normalising rules (letters only, joined contractions,
a relative chord as the same) stay, because they decide what is the same. The ignoring rules below
(extra chords, quality, bass, small timing, ad-libs, extra languages) move from "not reported" to
"variations": reported, never gating. A summary per section, with the list under it: a song can have hundreds.
The wording goes in `src/text/en.ts` (`docs/COPY.md`). Order and repeats do not count: bands
rearrange a song, and a planned feature lets a leader set the structure for one setlist. The rules, from the
user:

- **Words.** Reduced to letters (no spaces, hyphens, apostrophes or punctuation) and joined contractions
  (`there is` = `there's`), compared in windows of eight letters. A difference matters only where about five
  or more words are missing from one side. A small-type (alternate) lyric in the sheet counts as present.
  Ad-libs and the words of Interludes, Tags, Turnarounds and Outros are ignored; so are the chart's
  `Alt. lyrics` lines and its bracketed cues. A whole extra section is information, not a difference, and
  where it looks like another language it says so. (Extra languages are usually only in the chart.)
- **Chords.** Only a chord clashing with the sheet's counts: a different root where the sheet has a chord
  and the chart's chord is not one of its neighbours. Quality, bass note, extra chords, small timing
  differences and a relative major or minor are all the same. The sheet is the more precise on timing.
- **Key.** The two must be in the same key (a check, not a difference).

### What it found, in 137 songs

- The chart and the sheet are in the same key in all 137 (declared key, key signature, and the chords used).
- **Words:** of about 730 chart sections, two have a run of five words missing from the sheet: a verse whose
  words are in the sheet's small type, and a Zulu a cappella bridge. The rest agree.
- **Chords:** of 727 sections, two flag and both are passing chords or a one-word offset. Almost every
  difference seen at first was extra chords, timing, or a relative chord.
- **Generation (the spike):** 95% of the chart's distinct word pairs are in the generated chart (74 songs
  have 95% or more). What it lacks: the author's cues and notes, line breaks as an author would make them,
  the section names (`VERSE`, `CHORUS` only), and a lead-in under a D.S. ending.

Reading the sheet is where most of what went wrong was found: the first words of a numbered verse, a pickup,
a second part under the melody, a chord row above a first staff. The detector should run on every import,
because it also finds reader mistakes.

## The data model (a proposal, drawn for approval)

`docs/DERIVED_CHARTS.svg` draws it. The migration it needs is **not in this change**: it comes later, as its own draft with its
diagram (`just schema-diagram`), numbered after the Drive-drop's 0031 (so 0032), once this drawing is approved. Nothing is built on
it until then (`docs/SCHEMA_RULES.md`). In words:

- **A variant is a row of `library_songs`**, as now (`uuid`, `variant_of`, `is_default`, label), with its chart and lead sheet
  in an R2 bundle `{chordpro, musicxml | null}`. The bundle format does not change: `musicxml` is already nullable.
- **Three new columns, all NULL for every song there is** (a migration, additive):
  - `import_source`: where the chart came from, as a device's `importSource` already says it (`songselect`, `file`, `paste`,
    `manual`, `share`), plus `songselect-lead-sheet` for a generated chart. D1 does not have this at all today: a church
    library's songs lose their origin on the way. This is what the badge reads.
  - `generator`: the version of the generator that made the chart; NULL for every chart a person made or imported. A
    higher version on a device makes a generated chart again, **in place** (decision 16).
  - `detection`: **on the chart it is about** (any chart that has a lead sheet): what the detector found between that chart
    and the generated chart made from the same lead sheet (stored, decision 19). A
    compact JSON document (the `detector` version, the hash of the chart and of the lead sheet it compared, whether the keys
    agree, and per section the number of differences and variations). It is only read with the chart, never filtered or
    joined by, so a document (`SCHEMA_RULES.md`, rule 6). The full list of differences is run on the device when the song
    info opens. It is written again when the chart, the lead sheet, the generated chart or the detector changes. On the generated
    chart's own row it is NULL (it agrees with the sheet by construction); on a person's edit of either chart it is that edit's.
- **A generated chart is stored for every song with a lead sheet** (decision 19). **The chart a generated chart is made from
  is its `variant_of`.** There is no `derived_from`: the generated chart is
  a variant of the SongSelect chart, so a person's edit of it (`variant_of` = the generated chart, or the chart) shows
  "based on SongSelect" by following `variant_of` to a `songselect` row. A generated chart has no `musicxml` of its own: its
  lead sheet is its `variant_of`'s (the bar grid takes the score from the chart itself, or else its `variant_of`). Where a PDF
  was uploaded with no chart, the generated chart has no `variant_of`, is the default, and keeps the `musicxml` itself.
- **Regenerating in place keeps the uuid,** so nothing is re-pointed: a setlist entry's `songUuid`, a key change, and an
  edit's `variant_of` all stay valid. (Decision 5's "re-pointed" is then only for the rare case of a generated chart that is
  deleted and made new.)
- **Who writes `detection`:** the device that saves a chart or a lead sheet, and any device after an update to the
  detector, with the row's `version` (a stale write is refused). **Who makes a generated chart:** the same device, at import or
  when a lead sheet or chart is saved, and it writes both rows. The inputs of a generated chart (the lead sheet's hash, the
  authored chart's, the generator version) are kept in its `detection`-style document so that it is known when to make it again
  (the plan, phase 2, to be settled in the migration). After an update,
  a device makes a chart again only if its generator is higher than the row's, and writes with the row's `version`
  (the trigger refuses a stale one), so two devices cannot disagree, and an older app never replaces a newer chart. The
  output is a function of the score and the generator version, so a device that loses a race has made the same chart.
- **On a device,** the song record gets `generator` and `detection` as optional fields beside `importSource`, which it has.
  They have no index and no store of their own, so the local IndexedDB database does not change version.
- **Read from the rows, never stored:** which views a section of a chart can have (from its `detection`: a section with a
  difference gets no bar grid and no notation); the three badge states; the icons; the grouped card, for a song that has a
  generated chart (a `songselect` row and the generated chart whose `variant_of` is it).
- **A setlist entry's `songUuid` is unchanged.**
- **Old data needs nothing.** Every new column is NULL, so there is no badge until a device that knows a song's origin writes it
  (its `importSource`, once, with the next write of the song), and a section's views stay as they are today (the bar grid's own
  placement rules, `docs/JAZZ_CHARTS.md`) until `detection` is written for its chart.

Questions for the approval:

1. `import_source` for existing songs: a device's `importSource` is already right (`songselect` for what SongSelect's
   bookmarklet imported), and would be sent with each song's next write. Or a one-off backfill of every device's songs.
2. `detection` as one JSON column, or `detection_clean INTEGER` (a real column, to show the badge from a list without
   parsing) beside it? The recommendation is the document alone: a list is read with its rows anyway.
3. A generated chart, where there is one, is a variant of the SongSelect chart (`variant_of`), so the versions list shows it
   as one of the variants. It should be grouped there as well, not listed alone.

## What this means for the bar grid

The bar grid (`docs/JAZZ_CHARTS.md`, built in #474) draws bars it is given and does not care where the chords
came from. What changes is how a section's bars and chords are found:

- **A generated chart** is made from the score, so each of its sections can record which sheet steps it came
  from. The grid then draws those bars and chords directly: no alignment of a chart to the sheet, no matching
  by lyrics, label or order. The generator has to record that link.
- **The SongSelect chart and a person's edited copies** have chords of their own, so they still need placing
  on the bars. That is the alignment `section-bars.ts` does now, and it stays for them.
- **The detector gates each section** (decision 8), so the thresholds `sectionPlacements` uses today (80% of
  the chart's chords placed, 90% where the lyrics did not place it, "too messy") become redundant. Replacing
  them is a later cleanup, not part of the first slice.
- The alignment code may turn out heavier than it needs to be once most songs use a generated chart. Decide
  that once we see how often the chart variant is used for the bar view.

## More decisions (2026-12-03)

11. **The clean state says only what was compared:** "Matches lead sheet". Not "verified" or "checked": the
    detector cannot promise either. The badge states are *SongSelect*, *SongSelect, matches lead sheet* and
    *based on SongSelect*.
12. **The badge is a small SongSelect mark on every card.** The three states and the detail ("two sections
    differ from the lead sheet") are in song info and the version picker only.
13. **(Moot under decision 18: the default is always the chart as authored.) An existing song's default does not change** when a generated chart is made for it. The default is only
    the generated chart for a new import (once the open question below is settled), and never changes for a song already
    in a setlist.
14. **Three icons:** chords and lyrics, the bar grid, the notation. The PDF is not one: it is a source file,
    reached from song info, not a way to play a song.
15. **Section names are the sheet's own,** numbered (`Verse 1`, `Chorus`), with "Section" where it has none.
    Repeats are not collapsed (the detector ignores order, and a leader can hide a repeated section).
16. **When the generator improves, every generated chart is made again, in place.** No old generated chart is
    kept, so a variant never has to be retained for a setlist that used it. The same rule as uploading the PDF
    again (decision 5): variants edited from a generated chart are re-pointed to the new one. A musician's
    chart can change between two services; the cost of keeping old versions (a variant for each) is worse.
    This means the generator's output is a function of the score and the generator version, and the
    version is stored with it, only so a stored chart can be found and made again.
17. **The generated chart is stored and synced** (a few KB of text per song). Copy-on-write edits need a
    stable base, and two devices must not each make their own (decision 2).

## The direction (2026-12-04): decision 18

18. **(Amended later the same day: see decision 19.) The chart as authored is the default, and the detector gates the views.**
    The SongSelect chart stays what a song opens with, and the difference detector decides, section by section, whether the
    bar grid and the notation are on for it (decision 8). The generated chart is **never the default**. Decision 9 is settled by
    this. (This first said that a chart is made only where there is no authored chart or the two differ; decision 19 reverses
    that part.)

    **Why:** generating every chart was meant to make a generated chart safe enough to be the default. It is not, and
    the measurements say it cannot be made so by cleverness alone. With MusicXML as the source and the authored chart used to
    settle the layout, the generated chart still reproduces 85% of the authored lines exactly (92% leaving out cues such as
    "(To Chorus 1a)", which a sheet cannot contain), and 63 of 137 songs reproduce 95% or more; the rest is arrangement the chart
    chose, wording that differs, and text only the chart has. The safety that was wanted (lead sheet and iReal view agree
    with the chart shown) needs the agreement checked, not a second chart: the detector finds the authored chart and the sheet
    clean (no clashing chord, no run of missing words) in at least 134 of 137 songs.

| What was measured (137 songs, SongSelect charts and their lead sheets) | Authored lines reproduced exactly | Line ends in the right place (F1) | Section names found |
|---|---|---|---|
| Generator alone (MusicXML only) | 53% | 0.69 | 3% |
| + the authored chart's line ends, spelling, split words, section names | 81% | 0.90 | 82% |
| + each section aligned with its authored section, near-miss words taken from the chart | about 85% (92% without cue lines) | not re-measured | 82% |

What is left over (453 lines): 226 cues and directions only the chart has, 79 lines with the same words in another order or
grouping, 76 cut differently, 67 with a word or two different, 5 of text only the chart has. These numbers came from a
prototype outside the repository, on the songs the rules were tuned on.

**What it means for the build:** a generated chart is not safe enough to be the default, so the default stays the chart as
authored and the detector is the main piece. The generated chart is still kept (decision 19): as a choice, and as the base of
edits.

## Decision 19 (2026-12-04): the generated chart is stored, and the user is guided through it on import

19. **A generated chart is stored for every song that has a lead sheet** (decision 2 restored; 16 and 17 apply to all of them),
    **and what is shown follows the detector.** The default stays the chart as authored (decision 18). Three needs, all the
    user's, make it necessary to keep the chart, and not only to be able to make it:

    - **A leader chooses.** Where the lead sheet or iReal view cannot be offered for the authored chart, because the two are
      too different, the leader still has to pick a version, and needs the generated ChordPro to pick it.
    - **An edit needs a base.** A person's saved edit of the generated chart, to fix a problem the generation has, is a
      variant (decision 4), and a variant needs a stored chart to be a copy of.
    - **Import guides the user.** When a chart, a lead sheet or both are imported, the generator and the detector run, and the
      user is shown what was found and the choices (below). Both charts have to be on hand for that.

    **What is shown.** A clean detection (no differences) keeps the generated chart out of the way: it is in the song's
    versions list and song info, not a second card in a list. A detection with differences makes it the grouped card's second
    choice, with what it turns on and off. A lead sheet with no authored chart has the generated chart as the only chart.

    **On import** (the plan, phase 5): the two sources come in together or one at a time. A silent import where the detection is
    clean; a review where it is not, or where there is no authored chart, that lists the differences by section, says what each
    choice turns on and off, and lets the user choose the default for this song (authored, as it is until decided; or the
    generated one), keep both, or leave it. A fix to the generated chart is an edit, made later in the chart editor, and is a
    variant.

    **The generated chart takes its layout from the authored chart where there is one** (the prototype in decision 18's
    measurements: 53% of authored lines reproduced exactly from MusicXML alone, 85% with the authored chart's line ends,
    spelling, split words and section names). It is therefore made from two inputs, and made again when either changes
    (the lead sheet, the authored chart) or the generator does (decision 16).

## The three texts (proposed 2026-12-04, to be confirmed)

The user's idea after decision 19: a song with a lead sheet has **three stored texts**, and the third is not a variant.

1. **Authored:** the SongSelect ChordPro, kept as imported.
2. **Generated:** made from the MusicXML, deterministic, made again in place when the generator, the lead sheet or the authored
   chart changes.
3. **Fixes, optional:** empty while the generated chart is fine. Once a person corrects the generated chart, the correction is
   what the lead-sheet version shows. It is a layer on that version, not a variant: one card, one uuid. (An edit of the
   *authored* chart still makes a variant, decision 4.)

**Proposed storage.** Two rows: the authored chart and the lead-sheet chart. The lead-sheet row's bundle keeps `chordpro` as the
text that is *shown*, so everything that reads a chart (shares, setlists, the library) goes on working. When there are fixes, an
optional `generated` field beside it holds the machine's text, and a column `edited_from` (the hash of the machine text the fixes
were made on) says there are fixes; reverting is taking `generated` back. The detector compares each chart with the machine text, so
a bad fix shows. This adds one column to the data model (`edited_from`) and makes slice 7 (editing) a change to the row's own text,
not a copy.

**Regenerating when there are fixes.** The fixes are kept and the new machine text stored beside them; the row says the lead sheet
version has changed since the fixes, and the user can keep them, discard them, or compare. A song with no fixes just takes the new
text.

To confirm: (1) this reading of the three texts; (2) that edits of the authored chart stay variants; (3) the rule for
regenerating; (4) that `chordpro` is always the shown text, with the machine's in `generated`, and not an `edited` field that every
reader must prefer.

## The plan (2026-12-04)

This is not a small change: it touches the library's data, the import, the song's versions, the setlist's choice of a version,
and the chart editor that does not exist yet. So it goes in slices, each its own branch and pull request, each with its tests, and
the ones that change a schema or a screen are drawn and approved first (`docs/SCHEMA_RULES.md`; the screens by a drawing).
`docs/DERIVED_CHARTS.svg` is the first drawing.

### What is decided, and what is still to confirm

Decided: decisions 1 to 19 above, in particular the default (the authored chart), the detector's gate, a stored generated chart that
is made again in place, and the guided import.

To confirm with the user before the slice that needs it:

- **D1. When the generated chart is stored.** *Recommendation: for every song with a lead sheet, at import and whenever a chart
  or a lead sheet is saved* (decision 19). One rule, one place, a base that is always there for an edit, and the same
  code path for the import review. The cost is a few KB of text a song. The alternative is to store it only when the detector finds a
  difference or the user asks, and to make it the first time an edit needs it: less stored, but a second path (made on demand, by
  whichever device, with a race to guard) and an import that cannot show the generated chart for a clean song.
- **D2. What a clean import shows.** *Recommendation: nothing new*: the generated chart is kept and hidden (in the versions list and
  song info). The user is asked only where the detector finds a difference or there is no authored chart.
- **D3. The reconciled generator** (the prototype: the layout comes from the authored chart). *Recommendation: yes, build it, as
  part of making the chart*, because a generated chart a person may choose or edit should read like the authored one. It makes the
  generated chart depend on the authored chart, so the chart is made again when either changes.
- **D4. Deleting.** Deleting a song's authored chart deletes its generated chart with it (it has no use without its base), while a
  person's edits stay, with their `variant_of` cleared. *Recommendation: as stated.*

### The slices, in order

| # | Slice | Depends on | Needs the user's approval | Done when |
|---|---|---|---|---|
| 0 | **Land what is built.** The generator and detector (#484, #487, #490), the decisions (#486), the scripts that measured them kept on a spike branch. | - | merging, theirs | #490 and #489 are merged; the scripts are on `claude/derived-charts-spike` |
| 1 | **The data model.** The migration (0032, drawn with `just schema-diagram` and approved first), the Worker accepting the three fields, the device record having them, the sync carrying them, and the inputs of a generated chart (D3) in its stored document. No behaviour. | 0 | the drawing (#489), then the migration | a song round-trips its origin, generator and detection between a device and D1; old rows read as before |
| 2 | **The reconciled generator, as a tested module** (`src/js/`, from `spikes/derived-charts/reconcile4.ts`), and a script that runs the generator and the detector over a folder of exports and prints the scores. | 0 | - | the module's tests pass on made-up scores; the script's scores on the 137 songs are at least those of decision 19's measurements (53% to 85% of authored lines, F1 0.69 to 0.90 with a chart) |
| 3 | **Making and keeping the generated chart.** At import and on each save of a chart or lead sheet, a device makes it (slice 2), writes both rows with the version guard, and makes it again, in place, when the generator, the lead sheet or the authored chart changed. Deleting (D4). | 1, 2 | - | a song with a lead sheet has the pair; a second device writing at once loses cleanly; a new generator version makes it again |
| 4 | **Detection, and the gate.** The detector's result kept on each chart (slice 3's pair), and the bar grid and the notation follow it section by section (decision 8). | 3 | - | a section whose chart and sheet differ shows neither; one that agrees does; nothing changes for a song with no detection |
| 5 | **The guided import.** A review when the detection has differences, or there is no authored chart; silent otherwise. Covers a chart alone, a lead sheet alone, both. Words in `src/text/en.ts`. | 3, 4 | a drawing of the review | each import case works; what a choice turns on and off is said; the user can leave it as it is |
| 6 | **Choosing a version.** The grouped card, the icons, the badge (decision 6, 7, 11, 12), the help text and the FAQ, and the choice per setlist entry. | 4 | a drawing of the card | a leader can pick, sees what it turns off, and a setlist keeps the version it names |
| 7 | **Editing the generated chart, as a variant.** Copy on write from the stored generated chart. Depends on the chart editor, which is not built (`docs/VARIANTS.md`): this slice is only the plumbing and the entry point until the editor exists. | 3, the editor | - | an edit of the generated chart is a variant of it and is not changed when it is made again |
| 8 | **The existing library.** Making the pair, and the detection, for the songs there already (a lead sheet is already kept for some), on a device that can write, in the background. | 3, 4 | the rule for when it runs | an existing song gets its pair without being imported again |

Slices 1 and 2 can go side by side. 4 can be built before 5 and 6 and is of use alone (the gate). 7 waits for the editor.

### How it is tested

- **In the repository:** made-up scores and charts (`tests/score-build.ts`), as for the generator and the detector now. The migration
  on rows as the old code wrote them (`tests/library-schema.node.test.ts`). The import review and the card as browser tests.
- **Outside it:** the SongSelect exports are copyrighted and are not committed, so the measurements over the 137 songs run from a
  script on the user's computer, not in CI. A change to the generator re-runs it, and the numbers go into the pull request.
- **The thresholds that decide "good enough"** (decision 19): for a generated chart that is a choice and a base for edits, the
  detector finds it clean against its sheet (by construction), and where there is an authored chart the layout scores are those
  of slice 2. It is never the default, so no stricter bar is needed to ship it; the bar for any future default is much higher
  (decision 18's measurements) and is not part of this plan.

### Risks

- **The chart editor** (slice 7) is the largest dependency and is outside this plan. Until it exists the generated chart is
  kept but cannot be edited.
- **The generated chart changes under musicians** when the generator, the lead sheet or the authored chart changes (decision 16).
  A person's variant is not changed, which is the protection, and a setlist already played is a record of the song, not of the
  text.
- **Online and offline.** The generated chart is made on the device, which has the lead sheet and the chart, and so offline. Writing the pair
  to D1 is online (a church's library is online-first). A device that makes it offline writes it later.
- **Two inputs, so a chart made again more often.** Re-importing a chart or a PDF makes the generated chart again. Variants of it are
  not touched.
- **A change that surprises a leader.** What a choice turns off is said where it is chosen (slice 6), and the import says what it found.

