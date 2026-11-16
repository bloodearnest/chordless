# Jazz charts: chords by the bar

**Where a song has a lead sheet (MusicXML), a section shown as chords only (`hideMode: 'lyrics'`) is drawn as a grid
of bars from it.** Not every song has one, so the way chords only is drawn today stays as the fallback, unchanged: it
hides the `.lyrics` with CSS and leaves the line of chords spaced where the words were, and lines the author marked
with `|` are laid out by bar (`<bar-group>`, `src/components/bar-group.ts`). A song with no score, or a section that does
not match its score, looks as it always has: the grid is only drawn where the bars are known, and it never makes up
timing the chart does not have. (`melody`, the notes, stays as the other way to show a wordless section.) Built as far as the grid and the placement (`bar-grid.ts`, `section-bars.ts`, `bar-columns.ts`); the rest of "Order of work" is still to do.

## Where the bars come from: the score's bars, the chart's chords

Both sources hold the chords. Only the score holds the bars. **The chart's chords are what is drawn, so a section
shows the same chords as the lyric view; the score says where the bars and beats are.**

- **The score (MusicXML)** has the measures, the chords in each with their beat (`ScoreMeasure.chords`), the
  barlines, repeats, endings and section names. It has to be matched to the chart's section first (`matchChart`:
  by the lyrics); a verse the chart writes out twice is the sheet's one set of measures played twice.
- **The chart (ChordPro)** has the chords as its author spells them, with bars only where marked, mostly the
  instrumental sections. A sung section is lyrics with chords over them and no timing.

The two often differ in what they say (a lead sheet is arranged on its own: `E7` where the chart has `E°7`, `D/G` for `D/F#`,
`Ebmaj7` for `Eb`), so a chord is placed by a **fuzzy match**, not an exact one (`placeChords`):

1. Align the chart section's chords with the score's, in order (Needleman-Wunsch): the same chord scores 3, the same root
   and bass 2, the same root 1, a different root -2, and a gap -1. Score chords at either end are free, so a chart section that is a
   part of the sheet's section finds its bars, and the bars run from the first chord placed to the last.
2. A chart chord takes the bar and beat of the score chord it is aligned with: `exact` or `near`.
3. A chart chord with none is `inferred`: beside the chord before it, a beat on for each. A score chord the chart lacks is
   left out, and its beats carry on the chord before (`/`).
4. **Too few matches: the current rendering.** A section whose chords are matched (exact or near) for under a threshold of
   the chart's chords keeps the line of chords as it is today; it is never drawn as a grid it does not fit. No score, or no
   match to the sheet's sections: the same.

A section of the chart whose chord progression the sheet does not have is the only case with nothing to say; a difference
in chord is not one. Where the chart has its own bars (an instrumental) they are checked against the score's and the
score's are drawn.

**The pass counter goes back to the first pass after the last numbered ending.** A second ending ends in a plain or a double bar,
not a repeat sign, so nothing said the repeat was over: every later bar was flagged as the second pass, later repeats were
not played again, and the lyric verse a step is matched by was the second. (Found on "Praise": its intro has a first and a second
ending, and its closing repeat was played once.)

**The order the sheet is played in matters, and jumps are followed** (`playOrder`, `docs/LEAD_SHEETS.md`, "Structure"): a repeat, a
numbered ending, a D.S. or D.C. al Coda or Fine. A sheet that says "to Coda" says where it leaves, and the coda is the **first** sign
after it: a coda is often a sign on one bar and its label ("Coda") on the next, and it starts at the first (before this the last
was taken, and the coda's first bar was skipped: in "Joy" the whole-note `C` that the chart's Chorus 1a ends on). A chart
section can run on over a jump, so a step and the one after it are tried as well as each step alone; the best is the one with the
largest **share** of the chart's chords placed (the step alone where the second adds bars that are not the section's).

**The same chord again and again in the chart is one chord, held**: a chart writes it on each line or in each bar, a sheet once, and
the bars the sheet gives no chord show it again. It is placed once (without this, the chart's eight `N.C.` for an intro could not be
found in a sheet that writes `N.C.` once for four bars of rest). **The bars after the last chord that have none of their own, or that
play the same chord again, are part of the section** (the held bar of each four-bar line, and a pickup into what follows), up to a bar
with another chord, which is the next part's.

**A section is placed in one part of the sheet, never several.** The steps the lyrics gave it are tried one at a time and the best
kept (the sheet plays a section more than once, and a chart section's chords found in the first and again in the last would
make a section of everything between: in "Joy" a Pre-Chorus got 17 bars, seven of them held `N.C.`). The chords are aligned
from the end of the section, so that where the chart writes a second ending out in full (`(1.) C G N.C.` and `(2.) C G N.C.`)
the first of them gets the bars. **A run of chords at the end that repeats the run before it is left out**: the sheet writes it
once. **A placement with three or more inferred chords in one bar, or under 80% of the chords matched (90% where the lyrics did
not place the section), is not drawn**: the old line of chords is better than bars that are not the song's (`tooMessy`).

**Where the lyrics did not give a section its part of the sheet** (a chorus the sheet writes once and the chart writes out each
time, a part with no words), its chords are tried against every step of the sheet and the whole of it, and the best fit
is kept if at least 90% of its chords are in it (`MIN_PLACED_ELSEWHERE`): a guess at which part it is, so it asks for more.
Leading and trailing chords of the sheet cost nothing in the alignment, but skipping one between two matches costs a little, so
matches that are together win over the same chords far apart.

**A section the chart author barred** (`[|][C] [|][G]`, `[||:]`…`[:||]`, with no words) is drawn from those bars, as authored,
with no guess from the sheet (`chartBars`): its bars are the author's. A bar of several chords has them spread over its beats.

**Chords on one beat** (from the sheet, or an inferred chord placed on its neighbour's beat) are spread over the beats after
it, up to the next chord or the bar's end (`spreadChords`); on one beat each would get half of it, and the page's bars would
all have to be as wide as the one that needs the most.

The grid takes one `Measure[][]` whichever way it was made, extended with: the section letter, repeat start/end,
ending label, a repeated bar and, for a bar of several chords, each chord's beat and how it was placed.

**Measured on 137 songs (a church's SongSelect export: chart and lead sheet PDF for each):** of 914 chart sections with chords, 829
had a section of the sheet (85 did not); of those, a chord is placed (exact or near) for at least 60% in 775, 80% in 730 and 90% in
674, and in 618 every chord found its place. Placed chords: 7,913 exact, 93 near, 583 inferred. Consecutive steps of the sheet
never matched one chart section, so no merging of steps is needed.

## What a real jazz lead sheet showed

Read through the reader (`Moonlight Sonata (leadsheet)`, 69 measures, from a notation program, not SongSelect):

- Chords are placed by `<offset>` where a bar holds only chord symbols: the reader ignored it, so the chords of a bar
  collapsed onto beat 0. Fixed.
- `<kind use-symbols="yes">minor</kind>` with no `text` read as major, and `major-seventh` with the text "7" as a
  dominant seventh: with `use-symbols` the kind is the quality and `text` only the number after it. `<degree>`
  alterations (`b9`) were dropped. Fixed (`kindText`, `alterations` in `score-musicxml-read.ts`).
- Bars with no chord at all are normal (the chord of the bar before goes on): the grid draws them as carried-on beats
  (`/`), it does not leave them empty.
- The lead sheet PDFs read well: no unknown glyph in any chord of 137 sheets, and the differences against the chart that
  were looked at on the printed page (`E7` against `E°7`, `D/G` against `D/F#`) are the sheet's own, not misreads.

## Layout

- **Equal-width bars.** Width stands for time: a bar is the same width wherever it is, so the barlines of one row
  sit over the barlines of the next. A bar of several chords splits its own cell by beat; a bar of one chord is the whole cell.
- **A line ends at a double bar, a final bar and the end of a repeat, and a repeat's start begins one** (`barRows`), whatever the
  number of bars to a line: a sign like that is where the eye goes, and in the middle of a line it is lost.
- **No chord (`N.C.`) is a bar of rest**, and gets its place like a chord (it is one for the matching: `chordKey`), drawn muted
  and in italics, not as a chord.
- **First and second time bars** are shown only where the second time plays other chords than the first (`endingsDiffer`):
  where they play the same, the bracket says nothing the chart needs, as the chart writes the section out again. They are a bracket over the bars they cover, with the number at its left once (`has-ending`), from the
  sheet's endings (`ScoreMeasure.ending`); the end of the first ending is a repeat's end, so it ends its line and the second
  starts the next. A chart section is one pass of the sheet (`matchChart`: the chart writes a verse out each time), so it shows the
  endings of the pass it is matched to. A chart's own `|` marks have no way to say an ending.
- **One set of columns for the page.** Every bar group on the page takes its columns from one shared grid
  (`subgrid`), so alignment holds across sections, not only inside a group. A section starts a new row; its last row
  may be short.
- **Bars per line (N): 1, 2 or 4**, never more (8 was tried on a wide screen and looks wrong: too wide to read at a glance). Powers
  of two, so a four-bar phrase is never split across lines (`barLayout`, `src/js/bar-columns.ts`).
  - The widest bar sets it for the whole page: a bar needs room for its chords (a bar with chords on adjacent beats needs
    more), and N is the most bars that fit. One crowded bar (common in jazz, rare in worship) lowers N for every group,
    so the columns stay aligned.
  - The chords may shrink to 80% of their size before N goes down a step: a bar of four chords on a phone is two bars to a
    line at 87%, not one at full size. The text is never smaller than that; below it, fewer bars.
  - A very narrow phone gets 2, anything wider 4; not more than the longest section has bars for.
  - Each grid measures its widest bar **at full size** (the scale is put to 1 for the measure and back): a measure of
    the chords as drawn would depend on the size it chose, and the page would never settle (a catch, in `test-catches.jsonl`).
- Equal widths apply to every bar group, including charts that mark their bars by hand.

## Beats and repeats: the notation (researched)

What jazz charts do, from the iReal Pro layout conventions and the usual lead sheet practice (sources at the end of this section):

- A bar is read as four spaces (the beats of 4/4). **One chord sits at the left of its bar.**
- **Two chords with no slashes are on beats 1 and 3**: the second is in the middle. A chord on any other beat needs the beats
  before it marked.
- **A slash is a beat the chord before goes on for.** A chord that starts late in a bar has a slash on each beat before it:
  `| / / A/C# |` is the last chord of the bar before held for two beats, then `A/C#` on the third. Between two chords in
  one bar the same: `C / / G` is `C` on the first beat and `G` on the fourth. (Many charts use slashes more, one for every
  beat; the iReal layout guidance is to use them only where needed, which is how the app draws them.)
- **The one-bar repeat (`%`, a slash between two dots) means the bar before again**, and sits in the middle of its bar. A
  two-bar repeat (`%%`) sits on the barline between the two bars it repeats, and is not drawn yet. The bar-repeat and the beat
  slash look alike on the page (MusicXML keeps them apart: `measure-repeat`, `beat-repeat`, `slash`), but a bar of `%` means the
  whole bar and a slash means a beat.
- `N.C.` (no chord) is written in the bar like a chord; here it is a rest, muted and in italics.

What the app does (`carriedBeats`, `emptyBarShows`, `bar-grid.ts`):

- A bar's chords are at their beats (`spreadChords` keeps two chords from sharing a beat). A chord on the second or the fourth beat
  has a slash on each beat since the chord before it (or since the bar began, if it is the first chord of the bar and not of
  the section); chords on beats 1 and 3 have none, and the second is in the middle.
- A bar with **no chord of its own** shows the last chord before it, written again. The sheet meant that chord going on; the
  repeat sign (`%`) was tried and dropped: it means the whole bar before again, which is not the same after a bar of several
  chords, and it is a sign to learn that a worship chart's reader may not know. If it comes back it comes with the proper
  glyph (the SMuFL bar-repeat sign in a music font such as Petaluma), never a `%` typed in a text font.
- A bar is never longer than about nine chord heights (`--bar-max`), however wide the page, and never narrower than the widest
  bar needs, so on a wide screen the line of bars is not as wide as the page.

Sources: the iReal Pro forum's layout conventions (forums.irealpro.com, "Bar Repeat Signs, Slash, N.C."), the iReal Pro editor
help (technimo.helpshift.com), "Slash marks in leadsheets" (pianodiana.blogspot.com), the Chord chart article (Wikipedia),
Impro-Visor's leadsheet notation, and the MusicXML `beat-repeat` and `measure-repeat` references (w3.org).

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

1. Place the chart's chords in the score's bars (`placeChords`), tested on real songs (done: see the measurement above).
2. The grid: equal widths and the page-wide column count (the shared grid, N); the cell-per-chord fallback.
3. Letters, repeats, endings, `/`, the repeat symbol, split bars.
4. A whole-song view (a chart with no lyrics at all).
5. Later: the chord notation preference, for every rendering of a chord (above).

## Not decided

- Whether N is also a per-song choice.
- How well the two chord sequences line up on real songs: not measured yet; step 1 finds out.
- Where a difference between the chart and the score is shown: quietly in live use; in edit mode a marker on the bar; and a count in the traces (`docs/OBSERVABILITY.md`) are the proposal.
- How an annotation anchors to a cell (`docs/ANNOTATIONS.md`): in chords only they are anchored to a lyric offset today (`has-annotation`).
