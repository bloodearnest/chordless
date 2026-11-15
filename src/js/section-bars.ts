/**
 * The bars of a section of a song, from its lead sheet, and a check of the chart's chords against them:
 * `docs/JAZZ_CHARTS.md`. The score has the measures and the chords in each, with the beat; the chart has the same
 * chords, and bars only where the author marked them. A section shown as chords only is drawn from the score's
 * bars where the chart's section matches (`matchChart`), and the chart's chords are the check: where they differ
 * the score's are the ones drawn, and `checkChords` says what differed. Pure: nothing here reads the page.
 */
import type { ChartSection } from './data-types.ts'
import type { Score, ScoreMeasure } from './score.ts'
import type { PlayStep } from './score-structure.ts'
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
  return `${at(root)}${quality(chord.extensions)}${bass < 0 ? '' : `/${at(bass)}`}`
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
