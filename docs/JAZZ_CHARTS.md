# Jazz charts: chords by the bar

**This replaces how a section shown as chords only (`hideMode: 'lyrics'`) is drawn.** Today that mode hides the
`.lyrics` with CSS and leaves the line of chords spaced where the words were; only lines the author marked with `|` are
laid out by bar (`<bar-group>`, `src/components/bar-group.ts`). Chords only becomes one renderer, the grid of bars
below, the one the app already uses for marked bars, grown to do the rest. It is not an option beside the old way. The
old chord-over-words layout is no longer used for this mode (`melody`, the notes, stays as the other way to show a wordless
section). Designed; not built.

## Where the bars come from: the chart's chords, the score's bars

The two sources hold different halves of the answer, and the grid uses both:

- **The chart (ChordPro) has the chords**, spelled as the chart's author wants them (a lead sheet's text layer loses
  flats and its symbols are the engraver's, `docs/LEAD_SHEETS.md`). It has the bars only where the author marked them,
  which is mostly the instrumental sections. A sung section is lyrics with chords over them, and no timing: the reader
  is assumed to know the melody.
- **The score (MusicXML) has the bars**: the measures, which chords fall in which (`ScoreMeasure.chords`, with the beat),
  the barlines, repeats, endings and the section names. It has to be matched to the chart's section first
  (`matchChart`, `cueMeasures`: by the lyrics), and a verse the chart writes out twice is the sheet's one set of
  measures played twice.

So for a section shown as chords only:

1. **Take the chart section's chords** in order, from its lines (chord-over-words included).
2. **Take the matched measures from the score**, with their chords.
3. **Align the two chord sequences** (normalised: root, quality, bass; not the spelling), the chart's chord for each
   score chord. A chord in both is placed in the score's bar and beat and drawn as the chart spells it. Where they
   disagree (the chart has a chord the sheet lacks, or the other way, or the sheet is one pass of a repeat and the
   chart a differing second pass) the chart's chords win and the score's bar *lengths* still set the grid: an unmatched
   chart chord goes in the bar of its neighbour.
4. **A section whose chart has its own bars** (an instrumental) is drawn from them; the score only checks them.
5. **No score, or no match: one cell per chord, no barlines.** Each chart line is a row (its breaks are the author's
   phrases), each chord an equal-width cell. A cell then means "a chord", not "a bar", and nothing suggests timing the
   chart does not have.

The grid takes one `Measure[][]` whichever way it was made, extended with: the section letter, repeat start/end,
ending label, a repeated bar and, for a bar of several chords, each chord's beat. Step 3 is the new piece (a pure
function from a chart section and a slice of measures to bars) and the one to test hardest, on real songs.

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

1. The merge, as a pure function, tested against real songs (the chart's chords placed in the score's bars).
2. The grid: equal widths and the page-wide column count (the shared grid, N); the cell-per-chord fallback.
3. Letters, repeats, endings, `/`, the repeat symbol, split bars.
4. A whole-song view (a chart with no lyrics at all).
5. Later: the chord notation preference, for every rendering of a chord (above).

## Not decided

- Whether N is also a per-song choice.
- How well the two chord sequences line up on real songs: not measured yet; step 1 finds out.
- How an annotation anchors to a cell (`docs/ANNOTATIONS.md`): in chords only they are anchored to a lyric offset today (`has-annotation`).
