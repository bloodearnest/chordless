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
2. **The chart is always generated** for a song with a lead sheet, whether or not it differs from SongSelect's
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
9. **Which one is the default** is open (the open question below). The detector's result does not decide whether the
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

## The data model (a proposal, to be drawn up before anything is built)

`docs/DERIVED_CHARTS.svg` draws it. In words:

- A variant keeps what it has now (`uuid`, `variantOf`, `isDefault`, origin: `docs/VARIANTS.md`).
- **New on a variant:** where it came from (`songselect-chart`, `songselect-lead-sheet`, `user`), and, for a
  generated one, the score it was made from.
- **The score** is kept per song record (`docs/DATA_MODEL.md`, `scores`). A generated chart shares its
  source's score; it does not keep its own copy.
- **The detector's result** is kept with the pair (which sections agree), so the picker and the icons do not
  run it again.
- A setlist entry's `songUuid` is unchanged; re-pointing (decision 5) only changes which variant an edited
  variant is based on.
- Old data needs nothing: no variant has a source, so it reads as a user's, with no badge.

This will need a migration (`docs/MIGRATIONS.md`: forward only) and the user's approval of the drawing first.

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
13. **An existing song's default does not change** when a generated chart is made for it. The default is only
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

## Open question

3. **The default when the two differ:** the chart as authored (the more complete: author cues, real section
   names, line breaks) or the generated one (always agrees with the sheet, so every view works)? The
   recommendation is the chart as authored, until the generator is better. To be settled by looking at the
   generated chart in the app, side by side with the chart.

## Build order, in small steps

1. The detector and the generator as tested modules. They touch no stored data.
2. The data-model drawing, and the user's approval.
3. The generated chart stored as a variant, only where the detector says it should be, and re-pointing.
4. The grouped card, the icons and the badge, with the help text.
5. The per-section availability, so the bar grid and the notation follow what the detector found.
