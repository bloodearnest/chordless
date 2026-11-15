/**
 * The bars of a section of a song, from its lead sheet, and a check of the chart's chords against them:
 * `docs/JAZZ_CHARTS.md`. The score has the measures and the chords in each, with the beat; the chart has the same
 * chords, and bars only where the author marked them. A section shown as chords only is drawn from the score's
 * bars where the chart's section matches (`matchChart`), and the chart's chords are the check: where they differ
 * the score's are the ones drawn, and `checkChords` says what differed. Pure: nothing here reads the page.
 */
import type { ChartSection } from './data-types.ts'
import type { Score, ScoreMeasure } from './score.ts'
import { type ChartText, matchChart, type PlayStep, playSteps } from './score-structure.ts'
import { noteToSemitone, parseChord } from './transpose.ts'

/** A chord in a bar, at a beat counted in quarter notes from the start of the bar */
export interface BarChord {
  beat: number
  text: string
}

/** One bar of a section: the score's measure, as the grid needs it */
export interface Bar {
  /** Index into the score's measures */
  measure: number
  chords: BarChord[]
  beats: number
  beatType: number
  barline: ScoreMeasure['barline']
  repeatStart: boolean
  ending: string | null
  /** The boxed section name that starts here */
  section: string | null
}

/** The bars of the measures a step of the song plays, in the order they are played */
export function barsOf(score: Score, step: PlayStep): Bar[] {
  return step.spans.flatMap(([from, to]) =>
    score.measures.slice(from, to).map((m, i) => ({
      measure: from + i,
      chords: m.chords.map(c => ({ beat: c.start, text: c.text })),
      beats: m.beats,
      beatType: m.beatType,
      barline: m.barline,
      repeatStart: m.repeatStart,
      ending: m.ending?.label ?? null,
      section: m.section,
    }))
  )
}

/** What a chord's quality is called, in the few ways charts and lead sheets differ on: "m7", "-7", "min7" */
function quality(extension: string): string {
  let q = extension
    .replace(/[()\s]/g, '')
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
  // The major seventh: Δ, ∆, M7, maj7, ma7. Without a number, a Δ is a seventh and "maj" is the triad.
  q = q.replace(/^(maj|ma|M|Δ|∆)(\d*)/, (_all, sign: string, n: string) =>
    n ? `maj${n}` : sign === 'Δ' || sign === '∆' ? 'maj7' : ''
  )
  q = q
    .replace(/^ø7?/, 'm7b5')
    .replace(/^°/, 'dim')
    .replace(/^o(?=\d|$)/, 'dim')
  q = q.replace(/^7\+/, 'aug7').replace(/^\+/, 'aug')
  q = q.replace(/^(min|mi|−|-)(?!aj)/, 'm')
  return q
}

/**
 * What makes two chords the same chord: the root, the quality and the bass, whatever the spelling (`Eb` is
 * `D#`; `Am7`, `A-7` and `Amin7` agree; `Bbmaj7` and `BbΔ7` agree). `shift` moves the chord by that many
 * semitones first, for a lead sheet in another key than the chart. Null for what is not a chord (a rest, a
 * repeat sign, N.C.).
 */
export function chordKey(text: string, shift = 0): string | null {
  const chord = parseChord(text.trim())
  if (!chord.isValid || chord.isSpecial || chord.root === null) return null
  const root = noteToSemitone(chord.root)
  if (root < 0) return null
  const bass = chord.bass === null ? -1 : noteToSemitone(chord.bass)
  const at = (n: number) => (((n + shift) % 12) + 12) % 12
  return `${at(root)}:${quality(chord.extensions)}${bass < 0 ? '' : `/${at(bass)}`}`
}

/** The chord symbols of a chart's section, in order (not the bar signs and the dots) */
export function chartChords(section: ChartSection): string[] {
  return section.lines.flatMap(line =>
    line.segments.map(s => s.chord).filter(c => c && chordKey(c) !== null)
  )
}

/** The chord symbols of a section's bars, in order */
export function scoreChords(bars: Bar[]): string[] {
  return bars.flatMap(b => b.chords.map(c => c.text).filter(c => chordKey(c) !== null))
}

export interface ChordCheck {
  /** The chart and the score have the same chords, in the same order */
  agree: boolean
  /** Chords in both, in the same order */
  matched: number
  /** Chords the chart has and the score does not, as the chart spells them */
  onlyChart: string[]
  /** Chords the score has and the chart does not, as the score spells them */
  onlyScore: string[]
}

/** The same chord twice in a row is one: the sheet may write it in every bar and the chart once, or the other way */
function runs(chords: string[], shift: number): { text: string; key: string }[] {
  const out: { text: string; key: string }[] = []
  for (const text of chords) {
    const key = chordKey(text, shift)
    if (key !== null && out[out.length - 1]?.key !== key) out.push({ text, key })
  }
  return out
}

/**
 * Whether the chart's chords are the score's: the two lists are aligned (the longest run of chords they share, in
 * order) and what is left over on each side is the difference. `scoreShift` is the semitones from the lead sheet's key
 * to the chart's, if they are not the same.
 */
export function checkChords(chart: string[], score: string[], scoreShift = 0): ChordCheck {
  const a = runs(chart, 0)
  const b = runs(score, scoreShift)
  // longest common subsequence: table[i][j] is the length for a[i..] and b[j..]
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  )
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (table[i] as number[])[j] =
        (a[i] as { key: string }).key === (b[j] as { key: string }).key
          ? ((table[i + 1] as number[])[j + 1] as number) + 1
          : Math.max(
              (table[i + 1] as number[])[j] as number,
              (table[i] as number[])[j + 1] as number
            )
  const onlyChart: string[] = []
  const onlyScore: string[] = []
  let matched = 0
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const x = a[i]
    const y = b[j]
    if (x && y && x.key === y.key) {
      matched++
      i++
      j++
    } else if (
      x &&
      (!y || ((table[i + 1] as number[])[j] as number) >= ((table[i] as number[])[j + 1] as number))
    ) {
      onlyChart.push(x.text)
      i++
    } else if (y) {
      onlyScore.push(y.text)
      j++
    }
  }
  return { agree: !onlyChart.length && !onlyScore.length, matched, onlyChart, onlyScore }
}

// ==================== The chart's chords, in the score's bars ====================

/** How a chart's chord came to be where it is in the bar */
export type Placed = 'exact' | 'near' | 'inferred'

export interface PlacedChord {
  beat: number
  /** The chart's chord, as the chart spells it: it is what the lyric view shows too */
  text: string
  /** `exact`: the score has the same chord there. `near`: the same root, or the same chord with another quality or bass. `inferred`: the score has none, so it goes beside its neighbours */
  how: Placed
}

export interface PlacedBar extends Omit<Bar, 'chords'> {
  chords: PlacedChord[]
}

export interface Placement {
  bars: PlacedBar[]
  /** Chart chords the score had a place for (exact or near), and all of them */
  matched: number
  total: number
}

/** The root, the quality and the bass of a chord key from `chordKey` */
function partsOf(key: string): { root: string; bass: string } {
  const [head = '', bass = ''] = key.split('/')
  return { root: head.split(':')[0] ?? '', bass }
}

const MATCH = { exact: 3, sameRootAndBass: 2, sameRoot: 1 }
const MISMATCH = -2
const GAP = -1

/** How well two chords go together: 3 the same chord, 2 the same root and bass, 1 the same root, -2 not alike */
function similarity(a: string, b: string, shift: number): number {
  const ka = chordKey(a)
  const kb = chordKey(b, shift)
  if (ka === null || kb === null) return MISMATCH
  if (ka === kb) return MATCH.exact
  const pa = partsOf(ka)
  const pb = partsOf(kb)
  if (pa.root !== pb.root) return MISMATCH
  return pa.bass === pb.bass ? MATCH.sameRootAndBass : MATCH.sameRoot
}

/**
 * The chart's chords in the score's bars: each chart chord goes where the score's best-matching chord is, in
 * order (the chords of the two are aligned, with a gap costing less than a chord that is not alike), and is drawn as
 * the chart spells it. The score's chords the chart lacks are left out (their beats carry on the chord before); a chart
 * chord the score has nothing for is `inferred`, beside the chord before it. The score may be longer than the chart's
 * section at either end (a section of the chart is a part of the sheet's): the bars run from the first chord placed to
 * the last. `scoreShift` is the semitones from the lead sheet's key to the chart's.
 */
export function placeChords(chart: string[], bars: Bar[], scoreShift = 0): Placement {
  const events = bars.flatMap((bar, bi) =>
    bar.chords
      .filter(c => chordKey(c.text) !== null)
      .map(c => ({ bar: bi, beat: c.beat, text: c.text }))
  )
  const chords = chart.filter(c => chordKey(c) !== null)
  const n = chords.length
  const m = events.length
  const best: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  // leading chart chords with nothing before them are gaps; leading score chords are free
  for (let i = 1; i <= n; i++) (best[i] as number[])[0] = i * GAP
  const sim = (i: number, j: number) =>
    similarity(chords[i] as string, (events[j] as { text: string }).text, scoreShift)
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      (best[i] as number[])[j] = Math.max(
        ((best[i - 1] as number[])[j - 1] as number) + sim(i - 1, j - 1),
        ((best[i - 1] as number[])[j] as number) + GAP,
        (best[i] as number[])[j - 1] as number // (a score chord the chart does not have costs nothing)
      )
  // trailing score chords are free too: start the walk back at the best column of the last row
  let j = 0
  for (let k = 0; k <= m; k++)
    if (((best[n] as number[])[k] as number) > ((best[n] as number[])[j] as number)) j = k
  const at: (number | null)[] = new Array<number | null>(n).fill(null)
  for (let i = n; i > 0 && j >= 0; ) {
    const here = (best[i] as number[])[j] as number
    if (j > 0 && here === ((best[i - 1] as number[])[j - 1] as number) + sim(i - 1, j - 1)) {
      at[i - 1] = j - 1
      i--
      j--
    } else if (here === ((best[i - 1] as number[])[j] as number) + GAP) i--
    else j--
  }
  const matchedAt = at.flatMap((e, i) =>
    e !== null &&
    similarity(chords[i] as string, (events[e] as { text: string }).text, scoreShift) > 0
      ? [i]
      : []
  )
  const matched = matchedAt.length
  if (!matched) return { bars: [], matched: 0, total: n }
  const first = events[at[matchedAt[0] as number] as number] as { bar: number }
  const last = events[at[matchedAt[matchedAt.length - 1] as number] as number] as { bar: number }
  const out: PlacedBar[] = bars.slice(first.bar, last.bar + 1).map(b => ({ ...b, chords: [] }))
  const keep = new Set(matchedAt)
  // (a chord before the first match is at the start of the first bar; one after the last, beside the last)
  let previous: { bar: number; beat: number } = { bar: 0, beat: -1 }
  let run = 0
  for (let i = 0; i < n; i++) {
    const e =
      at[i] !== null && keep.has(i)
        ? (events[at[i] as number] as { bar: number; beat: number; text: string })
        : null
    if (e) {
      const how =
        similarity(chords[i] as string, e.text, scoreShift) === MATCH.exact ? 'exact' : 'near'
      ;(out[e.bar - first.bar] as PlacedBar).chords.push({
        beat: e.beat,
        text: chords[i] as string,
        how,
      })
      previous = { bar: e.bar - first.bar, beat: e.beat }
      run = 0
    } else {
      // (beside the chord before it, a beat on for each, no later than the bar's last beat)
      run++
      const bar = out[previous.bar] as PlacedBar
      bar.chords.push({
        beat: Math.min(previous.beat + run, Math.max(0, bar.beats - 1)),
        text: chords[i] as string,
        how: 'inferred',
      })
    }
  }
  for (const bar of out) bar.chords.sort((a, b) => a.beat - b.beat)
  return { bars: out, matched, total: n }
}

/** The share of a section's chords the score must have a place for (exact or near) for it to be drawn as bars */
export const MIN_PLACED = 0.6

/** The semitone of a key's tonic ("Bb", "F#m"), or -1 */
function tonic(key: string): number {
  const m = /^([A-G][b#♭♯]?)/.exec(key.trim())
  return m ? noteToSemitone(m[1] as string) : -1
}

/**
 * The bars of every section of a chart, from the lead sheet: the chart's chords in the score's bars
 * (`placeChords`), or null for a section that has none (the sheet has no part of its name or lyrics, or too few of
 * its chords are in the sheet: `MIN_PLACED`), which then keeps the line of chords it has always had. The sheet's
 * steps are matched to the chart's sections by the lyrics (`matchChart`). `scoreKey` is the key the lead sheet is
 * in and `chartKey` the chart's, as the page shows it; chords are compared across the difference.
 */
export function sectionPlacements(
  score: Score,
  scoreKey: string,
  chartKey: string,
  sections: ChartSection[],
  texts: ChartText[]
): (Placement | null)[] {
  const a = tonic(scoreKey)
  const b = tonic(chartKey)
  const shift = a >= 0 && b >= 0 ? b - a : 0
  const steps = playSteps(score)
  const found = matchChart(score, steps, texts)
  // the nth step with a label is the nth section of that name
  const seen = new Map<string, number>()
  const bars = new Map<number, Bar[]>()
  for (const { step, label } of found) {
    if (label === null) continue
    const of = texts.flatMap((t, i) => (t.label === label ? [i] : []))
    const n = seen.get(label) ?? 0
    seen.set(label, n + 1)
    const at = of[Math.min(n, of.length - 1)]
    if (at === undefined) continue
    bars.set(at, [...(bars.get(at) ?? []), ...barsOf(score, step)])
  }
  return sections.map((section, i) => {
    const mine = bars.get(i)
    if (!mine) return null
    const chords = chartChords(section)
    if (!chords.length) return null
    const placed = placeChords(chords, mine, shift)
    return placed.matched / placed.total >= MIN_PLACED ? placed : null
  })
}
