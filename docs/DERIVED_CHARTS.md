# Derived charts: a chart made from the lead sheet, and telling it from SongSelect's

Status: **design, nothing built.** Decisions are the user's, recorded 2026-12-03 in conversation; the open
questions at the end are still open. The measurements are from a spike over 137 songs of the user's export
(the spike's code is not in the repo).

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

`docs/DERIVED_CHARTS.svg` draws it, and `docs/D1_SCHEMA_0031.svg` is the migration it needs (orange). Nothing is built on it
until it is approved (`docs/SCHEMA_RULES.md`). In words:

- **A variant is a row of `library_songs`**, as now (`uuid`, `variant_of`, `is_default`, label), with its chart and lead sheet
  in an R2 bundle `{chordpro, musicxml | null}`. The bundle format does not change: `musicxml` is already nullable.
- **Three new columns, all NULL for every song there is** (migration 0031, additive):
  - `import_source`: where the chart came from, as a device's `importSource` already says it (`songselect`, `file`, `paste`,
    `manual`, `share`), plus `songselect-lead-sheet` for a generated chart. D1 does not have this at all today: a church
    library's songs lose their origin on the way. This is what the badge reads.
  - `generator`: the version of the generator that made the chart; NULL for every chart a person made or imported, which
    is nearly all of them (decision 18). A higher version on a device makes a generated chart again, **in place**
    (decision 16).
  - `detection`: **on the chart it is about** (any chart that has a lead sheet): what the detector found between that chart
    and the chart the generator makes from the same lead sheet, which is worked out when it is needed and not kept. A
    compact JSON document (the `detector` version, the hash of the chart and of the lead sheet it compared, whether the keys
    agree, and per section the number of differences and variations). It is only read with the chart, never filtered or
    joined by, so a document (`SCHEMA_RULES.md`, rule 6). The full list of differences is run on the device when the song
    info opens. It is written again when the chart, the lead sheet or the detector changes.
- **A generated chart is rare** (decision 18): a lead sheet with no authored chart, or one where the detector found the
  two really differ. **The chart a generated chart is made from is its `variant_of`.** There is no `derived_from`: the generated chart is
  a variant of the SongSelect chart, so a person's edit of it (`variant_of` = the generated chart, or the chart) shows
  "based on SongSelect" by following `variant_of` to a `songselect` row. A generated chart has no `musicxml` of its own: its
  lead sheet is its `variant_of`'s (the bar grid takes the score from the chart itself, or else its `variant_of`). Where a PDF
  was uploaded with no chart, the generated chart has no `variant_of`, is the default, and keeps the `musicxml` itself.
- **Regenerating in place keeps the uuid,** so nothing is re-pointed: a setlist entry's `songUuid`, a key change, and an
  edit's `variant_of` all stay valid. (Decision 5's "re-pointed" is then only for the rare case of a generated chart that is
  deleted and made new.)
- **Who writes `detection`:** the device that saves a chart or a lead sheet, and any device after an update to the
  detector, with the row's `version` (a stale write is refused). **Who makes a generated chart:** the same device, where it is
  wanted, and it writes both rows. After an update,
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

18. **The chart as authored is the default, and the detector gates the views.** The SongSelect chart stays what a song
    opens with, and the difference detector decides, section by section, whether the bar grid and the notation are on for it
    (decision 8). A chart is **not** made from every lead sheet. A generated chart exists only where there is no authored
    chart (a lead sheet alone) or where the detector finds the authored chart and the sheet really differ, and then it is one
    of the choices on the grouped card, never the default. Decisions 2 and 9 are superseded; 16 and 17 (made again in
    place, stored and synced) apply to those few generated charts only.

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

**What it means for the build:** the generator (and, where a chart exists, taking its layout from that chart) is for the
cases above, not for every song. The detector is the main piece.

## Build order, in small steps

1. The detector and the generator as tested modules. They touch no stored data. (Built: #484, #487, #490.)
2. The data-model drawing, and the user's approval. (#489.)
3. **The detector's result kept with each chart that has a lead sheet** (`detection`), worked out when a chart or a lead sheet is
   saved, and **the per-section gate**: the bar grid and the notation follow what the detector found, so a section whose
   chart and sheet differ does not get them. This is the main piece.
4. The badge, the icons and the help text.
5. The generated chart, for a lead sheet with no authored chart and where the two really differ: stored as a variant, on the
   grouped card, never the default. Taking its layout from the authored chart (a prototype of that is in decision 18's
   measurements) is part of this step, and a detector check of the result.
