# Jazz charts: chords by the bar

**Where a song has a lead sheet (MusicXML), a section shown as chords only (`hideMode: 'lyrics'`) is drawn as a grid
of bars from it.** Not every song has one, so the way chords only is drawn today stays as the fallback, unchanged: it
hides the `.lyrics` with CSS and leaves the line of chords spaced where the words were, and lines the author marked
with `|` are laid out by bar (`<bar-group>`, `src/components/bar-group.ts`). A song with no score, or a section that does
not match its score, looks as it always has: the grid is only drawn where the bars are known, and it never makes up
timing the chart does not have. (`melody`, the notes, stays as the other way to show a wordless section.) Designed; not built.

## Where the bars come from: the score, checked against the chart

Both sources hold the chords. Only the score holds the bars:

- **The score (MusicXML)** has the measures, the chords in each with their beat (`ScoreMeasure.chords`), the
  barlines, repeats, endings and section names. It has to be matched to the chart's section first (`matchChart`,
  `cueMeasures`: by the lyrics); a verse the chart writes out twice is the sheet's one set of measures played twice.
- **The chart (ChordPro)** has the same chords, with bars only where the author marked them, mostly the instrumental
  sections. A sung section is lyrics with chords over them and no timing: the reader is assumed to know the melody.

So for a section shown as chords only:

1. **Where the section matches the score, draw the score's measures and chords.** The score is the authority for both.
2. **Validate against the chart.** Align the chart section's chords with the score's (normalised: root, quality, bass;
   not the spelling) and note where they differ: a chord the chart has and the sheet lacks, or the reverse, or a second
   pass that differs from the first. **On a conflict the score's chord is the one drawn.** A difference is not shown
   as an error in live use; it is for whoever looks (see "Not decided").
3. **A section whose chart has its own bars** (an instrumental) is checked the same way; the score's bars are drawn.
4. **No score, or no match: the current rendering, unchanged.** Marked bars (`|`) in a chart are a `bar-group` as now;
   everything else is the line of chords as now. Where the chart's own bars are marked they are real bars, so that
   `bar-group` takes the grid's equal widths and page-wide columns (below); a line of chords with no bars is left alone.

The grid takes one `Measure[][]` whichever way it was made, extended with: the section letter, repeat start/end,
ending label, a repeated bar and, for a bar of several chords, each chord's beat. Matching and validating are pure
functions (a chart section and a slice of measures in; bars and a list of differences out), tested on real songs.

## What a real jazz lead sheet showed

Read through the reader (`Moonlight Sonata (leadsheet)`, 69 measures, from a notation program, not SongSelect):

- Chords are placed by `<offset>` where a bar holds only chord symbols: the reader ignored it, so the chords of a bar
  collapsed onto beat 0. Fixed.
- `<kind use-symbols="yes">minor</kind>` with no `text` read as major, and `major-seventh` with the text "7" as a
  dominant seventh: with `use-symbols` the kind is the quality and `text` only the number after it. `<degree>`
  alterations (`b9`) were dropped. Fixed (`kindText`, `alterations` in `score-musicxml-read.ts`).
- Bars with no chord at all are normal (the chord of the bar before goes on): the grid draws them as carried-on beats
  (`/`), it does not leave them empty.
- Not yet checked on a pair with a chart: the repo has no lead sheet next to its chart (the church export has charts
  only), so how often the two agree (`checkChords`) is measured on songs from the user's own library, in step 1's last part.

## Layout

- **Equal-width bars.** Width stands for time: a bar is the same width wherever it is, so the barlines of one row
  sit over the barlines of the next. A bar of several chords splits its own cell by beat; a bar of one chord is the whole cell.
- **One set of columns for the page.** Every bar group on the page takes its columns from one shared grid
  (`subgrid`), so alignment holds across sections, not only inside a group. A section starts a new row; its last row
  may be short.
- **Bars per line (N): 1, 2, 4 or 8.** Powers of two, so a four-bar phrase is never split across lines.
  - The smart zoom chooses the text size as now; N is then the largest value for which N of the widest bar fit the width.
  - The widest bar sets it for the whole page: one crowded bar (common in jazz, rare in worship) lowers N for every
    group, so the columns stay aligned.
  - A very narrow phone gets 2, a tablet 4 or 8. 8 only when the page's sections are long enough to fill it.
- Equal widths apply to every bar group, including charts that mark their bars by hand.

## Beats and repeats

- A bar has `beats` slots (4 in 4/4). A chord sits at its beat, so `Bb∆7 A-7` splits the cell in half and a bar of
  one chord is the whole cell.
- **`/` is a beat that carries on the previous chord.** Slots before a bar's first chord are drawn `/`: `| / / A/C#`
  is two beats of the last bar's chord, then `A/C#` on beat 3. From a score the gap is read off the chords' beats; in a
  hand-marked chart the author types `/` as a token in the bar.
- **The repeat symbol (a slash between two dots) is a bar of the same chord as the one before.** From a score it is
  drawn when a bar's chords equal the previous bar's; a hand-marked chart types `%`. With one chord in the previous bar
  this is "repeat the chord"; with several it repeats all of them, as iReal does (to confirm).
- Both need the parser to know `/` and `%` as tokens: they are neither chords nor bar markers now (`isBarMarker`).

## Notation

**Chord notation is a preference of its own, for every rendering of a chord:** normal (`Am7`, `Bbmaj7`, `Bm7b5`) or
Real Book (`A-7`, `BbΔ7`, `Bø7`, with the extension raised). It applies to chords over lyrics, to chords only, to the bar
grid and to the lead sheet alike. It is not part of the grid, and it is not the same thing as the lead sheet's
"Real Book style" (`docs/LEAD_SHEETS.md`), which also sets the handwritten music font and staff; that preference would
keep the look and give up the symbols to the new one. A later step, not part of the grid.

What the grid does now so that step is small: every chord it draws goes through `<chord-display>`, the one place that
formats a chord, so the preference is read in one place and the grid never writes a symbol itself. Today the Real Book
rules (`realBookQuality`, `realBookRun`) work on the lead sheet's SVG text only; the step moves them to a form `chord-display`
can use too, and the lead sheet then reads the same preference.

The grid's own look (section letters in a box, the time signature at the start of a section, repeat brackets and endings
on the cell edges) is part of the grid, in either notation.

## Order of work

1. Match and validate, as pure functions, tested against real songs (how often the chart and the score agree).
2. The grid: equal widths and the page-wide column count (the shared grid, N); the cell-per-chord fallback.
3. Letters, repeats, endings, `/`, the repeat symbol, split bars.
4. A whole-song view (a chart with no lyrics at all).
5. Later: the chord notation preference, for every rendering of a chord (above).

## Not decided

- Whether N is also a per-song choice.
- How well the two chord sequences line up on real songs: not measured yet; step 1 finds out.
- Where a difference between the chart and the score is shown: quietly in live use; in edit mode a marker on the bar; and a count in the traces (`docs/OBSERVABILITY.md`) are the proposal.
- How an annotation anchors to a cell (`docs/ANNOTATIONS.md`): in chords only they are anchored to a lyric offset today (`has-annotation`).
