# Jazz charts: chords by the bar

**Where a song has a lead sheet (MusicXML), a section shown as chords only (`hideMode: 'lyrics'`) is drawn as a grid
of bars from it.** Not every song has one, so the way chords only is drawn today stays as the fallback, unchanged: it
hides the `.lyrics` with CSS and leaves the line of chords spaced where the words were, and lines the author marked
with `|` are laid out by bar (`<bar-group>`, `src/components/bar-group.ts`). A song with no score, or a section that does
not match its score, looks as it always has: the grid is only drawn where the bars are known, and it never makes up
timing the chart does not have. (`melody`, the notes, stays as the other way to show a wordless section.) Built: the grid and the placement (`bar-grid.ts`, `section-bars.ts`, `bar-columns.ts`). What is not is at the end.

## A chart made from the lead sheet: nothing is matched

**Decided by the owner, 2026-12-26: where the chart was made from the lead sheet, what is drawn is always the lead sheet's, and never found by the chart.** Each of its sections says
which part of the sheet it is (`{x_chordless_part}`), and `barsOfMade` (`made-bars.ts`) reads the sheet again as it was read to write it, for the very bars each was written from. The
chart's words, chords and names are not looked at, so a section always has its bars: an instrumental most of all. (A pickup with no chord in it, the first notes before the first bar, is not drawn.)

Before that they were found by the matching below. Of the 137 songs exported for the church, 16 of the 157 instrumentals were drawn with bars of another part of the song (an instrumental
with the chords of the verse was given the verse's bars too), and it took a tenth of a second and more a song. It takes 2 ms.

The matching is for the other charts: a ChordPro of the song's own, which says nothing of where its sections are on the sheet.

**The sheet has to be handed to the song wherever it is drawn** (`<song-content>`'s `score`, which gives the chart its `cues`), or its sections have no bars and are lines of chords. A setlist gave it only to a song that
was opened, and not to one that was swiped to, and the import's preview never did. `tests/bar-grid.playwright.ts` swipes through a setlist. A setlist received by link has no lead sheets
(SHARING.md), and so no bars.

## Where the bars come from: the score's bars, the chart's chords

Both sources hold the chords. Only the score holds the bars. **The score is what is drawn: the bars and the chords in them, as the sheet writes them
(in the key the chart is shown in), whatever the chart says. The chart finds the section's place in the sheet, and
stands for the chords of a bar the sheet is silent in.** (It was the other way round at first: the chart's chords
were drawn, so as to agree with the lyric view. A lead sheet and a chart that differ are settled at import, where
the person chooses which versions to keep (`docs/DERIVED_CHARTS.md`); the grid does not wait on that.)

- **The score (MusicXML)** has the measures, the chords in each with their beat (`ScoreMeasure.chords`), the
  barlines, repeats, endings and section names. It has to be matched to the chart's section first (`matchChart`:
  by the lyrics); a verse the chart writes out twice is the sheet's one set of measures played twice.
- **The chart (ChordPro)** has the chords as its author writes them, with bars only where marked, mostly the
  instrumental sections. A sung section is lyrics with chords over them and no timing.

The two often differ in what they say (a lead sheet is arranged on its own: `E7` where the chart has `E°7`, `D/G` for `D/F#`,
`Ebmaj7` for `Eb`), so a chord is placed by a **fuzzy match**, not an exact one (`placeChords`):

1. Align the chart section's chords with the score's, in order (Needleman-Wunsch): the same chord scores 3, the same root
   and bass 2, the same root 1, a different root -2, and a gap -1. Score chords at either end are free, so a chart section that is a
   part of the sheet's section finds its bars, and the bars run from the first chord placed to the last.
2. A chart chord takes the bar and beat of the score chord it is aligned with: `exact` or `near`. This **finds the section's bars**;
   what is drawn in them is then the sheet's own chords (`fromSheet`), all of them, so `E7` is drawn where the sheet has `E7` and the
   chart `E°7`.
3. A bar the sheet has no chord in keeps the chart's chords placed there: one with none is `inferred`, beside the chord before it, a
   beat on for each; otherwise the bar's beats carry on the chord before (`/`).
4. **A section the chart marks in bars** (`[|] [C] [|]`, an instrumental or an ending) is looked for in the steps of the sheet that have its name, and
   drawn from the sheet where its chords are found there; the chart's own bars are drawn where they are not (`Placement.from`). **A rest the
   chart writes** (`N.C.`) that the sheet has no bar of is left out of the count, not held against the section.
5. **A section with no words** (an instrumental, an ending, an intro) is chords only whatever it is set to show, so it is drawn on the page's grid like
   the sections with words that are shown as chords, with its barlines over theirs: not as the chart's own line of bars (`bar-group`), which is
   kept only where the page has no bars for it.
6. **Too few matches: the current rendering.** A section whose chords are matched (exact or near) for under a threshold of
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

**The lyrics are a hint, and the chords and the order decide.** Two choruses can have the same words and different chords (Still In
Control's 1a and 1b), and the lyrics alone gave the second the first's bars. So where the part the lyrics point to does not take all
a section's chords, or only near ones, the whole sheet is tried, and a better fit wins (but not one stretched over bars of one chord
held, where any chord is found). The sections of a chart also run in the order the sheet is played: each section's candidates (every
step, and every two that follow one another) are chosen together, as the best run in order, with a little extra for the step the
lyrics gave; this decides only where the section's place alone is not perfect (`sectionPlacements`). Matching the words of each line
to the sheet's, syllable by syllable, was considered and not needed: the chords and the order told every case found so far.
A chord the two write differently is one: a major triad over the bass a fifth below it is that bass with a sus (`Eb/Bb` is `Bbsus`).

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
- **Barlines are drawn in a box of their own at the edge of a bar, flush with it, and every line is at the RIGHT edge of the bar it closes** (`.bl`):
  the line between two bars, and the double bar, final bar or repeat sign that ends a line. So they all end at the same place whatever kind they
  are: the single line in the middle of a line and the double bar that ends the line below it (a short last line, say) are right-aligned to
  the same edge, and the closing line of a full line is flush with the right edge as the others are. Only the **first bar of a line** has a line
  at its left (what the line opens with: a single line, or a repeat's start), flush with that. (Tried first: every line left-aligned, the
  closing line of a short line then 2 to 7 px off the line above; and a closing line anchored at the boundary going outward: its first
  line lined up, its last did not.) All are one grey. Every bar has the same padding at its sides, wide enough for the widest.
  A double bar is two thin lines close together; a repeat sign a thick line, a thin one and two dots on the side of the bars that are
  repeated. (They are drawn in CSS. SMuFL has the glyphs, `barlineDouble` U+E031, `barlineFinal` U+E032, `repeatLeft` U+E040, `repeatRight` U+E041,
  in Petaluma and Bravura, but that is a music font to ship.)
- **A repeat sign is drawn only where its partner is in the section** (`pairRepeats`). The sheet's repeats can run across sections (one that opens
  the verse and closes at the end of the interlude), and a section is drawn alone: a start with no end after it is a plain line, an end with no
  start before it is a double bar. The chart writes each pass out, so nothing is lost. (A chart's own `|: :|` marks are kept as written.)
- **No chord (`N.C.`) is a bar of rest**, and gets its place like a chord (it is one for the matching: `chordKey`), drawn muted
  and in italics, not as a chord.
- **No first and second time bracket is drawn.** It was a line over the bars with a number, and said nothing a chart section needs:
  the section is one pass of the sheet (`matchChart`: the chart writes a verse out each time), so the chords it shows are those of the
  pass it was matched to. The sheet's endings are still in the bars' data (`Bar.ending`, `endingsDiffer`) for the day a second time that
  differs has to be said.
- **Cells, and a layout for each section.** A line is 4 cells (2 on a narrow screen, 1 on a very narrow one: `barLayout`; never more than 4,
  8 was tried and looks wrong). A cell is as wide as the line has room for, up to a bar and a half of a typical one (the 75th percentile of what
  the bars of the page need to show their chords: most have one or two, and never less than five chord heights), so that a bar of two chords fits one
  cell: without that one such bar in a section made the whole section two bars to a line, and the right half of the line empty. A long chord is **squeezed across, and not up** (`squeezeOf`,
  `transform: scaleX`, to 70% at the least), as iReal's narrow chords are: the same height as every other chord, narrower. A bar that needs more
  than a cell even squeezed to 80% takes two (`spanOf`), and then **every bar of its section takes two, and the section has two bars to a line**
  (`barLines`): not a different number on each line, which looks wrong. So each section has one layout, a double bar or the end of a repeat ends
  a line wherever it falls, and the barlines of every section are on the lines of the same cells. Only a bar wider than two cells even
  squeezed has its chords fitted smaller (`fitOf`, to 60%: five chords in a bar). On a narrow screen the whole page's chords are a
  little smaller (to 88%) rather than have fewer cells.
- **Each bar is measured at full size, on its own** (the page's scale and its own fit are put to 1 for the measure and back, with no paint
  between): a measure of the chords as drawn would depend on the size it chose, and the page would never settle (a catch, in
  `test-catches.jsonl`). The grid waits for its chords to be drawn before it measures.
- Equal widths apply to every bar group, including charts that mark their bars by hand.

## Odd bars: 3/4 among 4/4, 5/4, 6/8 and 3/8

(Looked at on "Driven By Love", 4/4 with 3/4 bars among them, and "You've Already Won", 6/8 with 3/8 bars.)

- **A bar is counted in its own beats** (`pulsesOf`): 4 in 4/4, 3 in 3/4, 5 in 5/4. A bar in compound time is counted in the beats of three
  eighths: 6/8 is two, 9/8 three, 12/8 four, 3/8 one. A chart puts a chord on one of those and not on an eighth, and the slashes
  are those beats (`| Db / Gb |` in 12/8, not eleven slashes). The sheet gives a chord's place in quarter notes; it is turned into
  these beats and moved to the nearest one.
- **The bars are all the same width**, whatever their length: a 3/8 bar and a 6/8 bar are one cell each, with one and two beats
  in it. (Proportional to the music was the other way; equal is how a chart does it, and keeps the barlines on the cells.)
- **The time signature is shown where it changes**: stacked, small and grey, against the barline at the start of the bar (after the dots of a repeat sign where the bar opens one), in a gutter of its own (`.sig`). A
  page that shows a signature anywhere (in any section) has the gutter in every bar of it, reported to the page's layout like the cell size, so the chords start at the same place whether or not a bar
  shows one (a signature that took room from the first chord moved it). A bar shows its own if it is not that of the bar before; the first of a section if it is not the song's (the chart's `{time}`).
  Where the meter alternates every bar (3/4, 4/4, 3/4…) every bar shows one.
- **"Written out" for other bars**: the plain cases are one chord on the first beat, and two on the first and the half of an even bar
  (`carriedBeats`). In 3/4 two chords on the first and last beat are `| Eb(4) / Fm |`; in 5/4 every beat between chords is a slash.
- **Cue notes do not time a bar that has a sung line.** A cue line there is an alternative melody (Holy And Anointed One: a minim
  and a rest sung, two crotchets and a minim in cue size): lining the two up by position made the bar longer than it is and put its
  chords on the wrong beats. The bar is timed by the sung voices alone; a bar of cue notes only is timed by them.
- **A chart chord with no place in the score, written before one that has**: a second-time ending's pickup (Ancient of Days: `G/A` before
  the last `D`, which the sheet draws once, at the end of the bar before). If it would land on the beat of a chord that is there and the
  chart has had it already, it is left out rather than crammed in beside it.
- **The reader read a bar with two time signatures as one number** (`34/44`, `36/88`): a new meter at the start of a bar and the same sign
  at the end of the line for the next bar. `meterSigns` (`score-read.ts`) tells them apart by where along the bar they are (first
  half: this bar's; second half: the next bar's). A score that was read before the fix keeps the wrong meter in its MusicXML until it
  is read again from its PDF.

## What iReal Pro does (researched)

- **Its grid is cells, not beats.** A bar is a number of cells (four by default); the author makes it narrower by deleting cells (a four-cell bar
  becomes half as wide, so eight fit on a line) or wider by inserting them; a bar is never split over two lines. So iReal has bars of different
  widths in a chart. Ours has cells of one width, and a section whose bars take two.
- **Time signatures change playback, not the layout.** A 3/4 song still has bars of four cells; for 5/4 the advice is to keep four cells and
  set the meter, with 3+2 as the default grouping. The signature is a label (stacked at the start of the bar in the chart); the bar is
  not counted in its true beats. We count in the bar's own beats (3 slots in 3/4, 5 in 5/4), which is more exact and what a person
  reading the chart wants; the label is the same.
- **Long chords:** a Small/Normal chord font, a "narrow" button that squeezes chord symbols across, and shorter names (`X-7b5` is `Xø`).
  We squeeze across; the shorter names are the chord notation preference (later, for every rendering of a chord).

Sources: technimo.helpshift.com (insert, delete a measure, adjust bar size), the iReal Pro forum (time signature threads, "Using S/N
small-normal to make chords fit", "Fitting chords"), jazzguitar.be ("iReal font size").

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

- A chord is on a beat: the sheet gives its place in quarter notes (and a change that is anticipated, 2.75 for the fourth beat, is
  not on a beat), so it is moved to the nearest beat, and to the unit of the bar (`barsOf`: eighths in 6/8). `spreadChords` keeps two
  chords from sharing a beat.
- **A bar of one chord on the first beat, or of two on the first and the third, has no slashes** (the second chord is in the middle).
  **Every other bar is written out**: a slash on each beat between two chords that is not one of theirs (`| D / / Em7 |`,
  `| A / B C |`), and before the bar's first chord if it is not on the first beat (`| / / A/C# |`). None after the last chord, which
  goes on to the end of the bar, and none before the first chord of the first bar of a section (`carriedBeats`).
- The hover on a chord says how it was placed, and **which lead sheet chord it was placed by** (`PlacedChord.sheet`, in the key of the
  chart): "The lead sheet has D/G here".
- A bar with **no chord of its own** shows the last chord before it, written again. The sheet meant that chord going on; the
  repeat sign (`%`) was tried and dropped: it means the whole bar before again, which is not the same after a bar of several
  chords, and it is a sign to learn that a worship chart's reader may not know. If it comes back it comes with the proper
  glyph (the SMuFL bar-repeat sign in a music font such as Petaluma), never a `%` typed in a text font.

Sources: the iReal Pro forum's layout conventions (forums.irealpro.com, "Bar Repeat Signs, Slash, N.C."), the iReal Pro editor
help (technimo.helpshift.com), "Slash marks in leadsheets" (pianodiana.blogspot.com), the Chord chart article (Wikipedia),
Impro-Visor's leadsheet notation, and the MusicXML `beat-repeat` and `measure-repeat` references (w3.org).

## Notation

**Chord notation is a preference of its own, for every rendering of a chord:** normal (`Am7`, `Bbmaj7`, `Bm7b5`) or
Real Book (`A-7`, `BbΔ7`, `Bø7`, with the extension raised). It applies to chords over lyrics, to chords only, to the bar
grid and to the lead sheet alike. It is not part of the grid, and it is not the same thing as the lead sheet's
"Real Book style" (`docs/LEAD_SHEETS.md`), which also sets the handwritten music font and staff; that preference would
keep the look and give up the symbols to the new one. A later step, not part of the grid.

What the grid does now so that step is small: every chord it draws goes through `renderChord` (`src/components/chord-text.ts`), the one place that
formats a chord, so the preference is read in one place and the grid never writes a symbol itself. Today the Real Book
rules (`realBookQuality`, `realBookRun`) work on the lead sheet's SVG text only; the step moves them to a form `renderChord`
can use too, and the lead sheet then reads the same preference.

The grid's own look (section letters in a box, the time signature at the start of a section, repeat brackets and endings
on the cell edges) is part of the grid, in either notation.

## Not built

- A whole-song view (a chart with no lyrics at all).
- The chord notation preference, for every rendering of a chord (above).

## Not decided

- Whether N is also a per-song choice.
- How well the two chord sequences line up on real songs: not measured yet; step 1 finds out.
- Where a difference between the chart and the score is shown: quietly in live use; in edit mode a marker on the bar; and a count in the traces (`docs/OBSERVABILITY.md`) are the proposal.
- How an annotation anchors to a cell (`docs/ANNOTATIONS.md`): in chords only they are anchored to a lyric offset today (`has-annotation`).
