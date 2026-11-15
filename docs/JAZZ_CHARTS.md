# Jazz charts: chords by the bar

A section shown as **chords only** (its lyrics hidden: `hideMode: 'lyrics'`) is drawn as a grid of bars, as a
jazz chart is, in place of a line of chords. Designed; not built. This grows `<bar-group>`
(`src/components/bar-group.ts`), which already lays out bars from a chart's own `|` markers; it is not a new view.

## Where the bars come from

1. **The chart's own bars.** Lines made only of chords and `|`, `||`, `||:`, `:||` are bars today
   (`_buildContentBlocks` in `song-section.ts`).
2. **The song's score** (`docs/LEAD_SHEETS.md`). Where the chart has no bar markers and the section matches the
   lead sheet (`cueMeasures`, `matchChart`), the bars are the score's measures: each has its chords with their beat
   (`ScoreMeasure.chords`), the barline, repeat signs, numbered endings, and the boxed section name. Preferred when both
   exist, because its bar lines are the real ones.
3. Neither: the section keeps its plain line of chords. No dead end, no error.

Both feed one `Measure[][]` for the grid, extended with: the section letter, repeat start/end, ending label,
a repeated bar (`%`) and, for a bar of several chords, each chord's beat.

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

1. Equal widths and the page-wide column count (the shared grid, N).
2. Score as a second source of bars; the section matching.
3. Letters, repeats, endings, `%`, split bars.
4. A whole-song view (a chart with no lyrics at all).
5. Later: the chord notation preference, for every rendering of a chord (above).

## Not decided

- Whether N is also a per-song choice.
- How an annotation anchors to a bar (`docs/ANNOTATIONS.md`) rather than to a chord.
