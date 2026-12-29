/**
 * The bars of a section of a song, from its lead sheet, and a check of the chart's chords against them:
 * `docs/JAZZ_CHARTS.md`. The score has the measures and the chords in each, with the beat; the chart has the same
 * chords, and bars only where the author marked them. A section shown as chords only is drawn from the score's
 * bars where the chart's section matches (`matchChart`), and the chart's chords are the check: where they differ
 * the score's are the ones drawn, and `checkChords` says what differed. Pure: nothing here reads the page.
 */
import type { ChartSection } from '../data-types.ts'
import type { Score, ScoreMeasure } from '../score/score.ts'
import {
  type ChartText,
  matchChart,
  type PlayStep,
  playSteps,
  sheetSections,
} from '../score/score-structure.ts'
import { barsOfMade } from './made-bars.ts'
import { noteToSemitone, parseChord, transposeChordBySemitones } from './transpose.ts'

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
  /** The slots of the bar, the pulses it is counted in: 4 in 4/4, 3 in 3/4, 5 in 5/4, and in compound time the beats of three: 2 in 6/8, 1 in 3/8 */
  beats: number
  beatType: number
  /** The bar's time signature as it is written ("6/8"), to show where it changes */
  meter?: string
  barline: ScoreMeasure['barline']
  repeatStart: boolean
  ending: string | null
  /** The boxed section name that starts here */
  section: string | null
  /** A pickup: the pulses at the start of the bar that are silent (the bar is short, and what is played is at its end) */
  lead?: number
}

/**
 * How a bar is counted. A bar of 4/4 has four beats; of 3/4, three; of 5/4, five. A bar in compound time is counted in the
 * beats of three eighths (6/8 is two, 9/8 three, 12/8 four, 3/8 one): a chart puts a chord on one of those and not on an eighth.
 * `perQuarter` is how many of its slots there are in a quarter note, to turn the places a score gives (in quarter notes) into them.
 */
export function pulsesOf(beats: number, beatType: number): { pulses: number; perQuarter: number } {
  const compound = beatType === 8 && beats % 3 === 0
  return compound
    ? { pulses: beats / 3, perQuarter: 2 / 3 }
    : { pulses: beats, perQuarter: beatType / 4 }
}

/**
 * Whether the first and second time bars of a section of the sheet play different chords. If they play the same, the
 * bracket says nothing a chart needs (the chart writes the section out again): only a second time that is not like the first
 * is worth showing. With one ending only (the music goes on after the repeat) it is shown.
 */
function endingsDiffer(score: Score, from: number, to: number): boolean {
  const groups = new Map<string, string[]>()
  for (const m of score.measures.slice(from, to)) {
    if (!m.ending) continue
    const keys = groups.get(m.ending.label) ?? []
    for (const c of m.chords) {
      const key = chordKey(c.text)
      if (key !== null && keys[keys.length - 1] !== key) keys.push(key)
    }
    groups.set(m.ending.label, keys)
  }
  if (groups.size < 2) return true
  // (an ending with no chord of its own carries on the one before it: it differs from nothing)
  const given = [...groups.values()].filter(keys => keys.length)
  return given.some(keys => keys.join() !== (given[0] as string[]).join())
}

/** The bars of the measures a step of the song plays, in the order they are played */
export function barsOf(score: Score, step: PlayStep): Bar[] {
  const section = sheetSections(score)[step.section]
  /* v8 ignore next -- a step always has its section: the fallback is for the types */
  const endings = section ? endingsDiffer(score, section.from, section.to) : true
  return step.spans.flatMap(([from, to]) =>
    score.measures.slice(from, to).map((m, i) => {
      const { pulses, perQuarter } = pulsesOf(m.beats, m.beatType)
      // A short bar that starts a run is a pickup: the music is at its end, and the beats before it are silent
      const written = (m.beats * 4) / m.beatType
      const lead =
        i === 0 && m.length >= 1 && m.length < written - 1e-6
          ? Math.round((written - m.length) * perQuarter)
          : 0
      return {
        measure: from + i,
        // (a score gives a chord's place in quarter notes, and a bar is counted in its own: eighths in 6/8 are pulses of three. A chart has a chord on
        // a beat: one a little before or after it (2.75 for the fourth beat, a change that is anticipated) is on that beat)
        chords: m.chords.map(c => ({
          beat: Math.min(Math.max(0, Math.round(c.start * perQuarter) + lead), pulses - 1),
          text: c.text,
        })),
        beats: pulses,
        beatType: m.beatType,
        meter: `${m.beats}/${m.beatType}`,
        // (the double line after a pickup is the sheet's, for the section mark that follows it: the music carries on)
        barline: lead > 0 && m.barline === 'double' ? 'single' : m.barline,
        ...(lead > 0 ? { lead } : {}),
        repeatStart: m.repeatStart,
        ending: endings ? (m.ending?.label ?? null) : null,
        section: m.section,
      }
    })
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
 * What makes two chords the same chord: the root, the quality and the bass, whatever the note names (`Eb` is
 * `D#`; `Am7`, `A-7` and `Amin7` agree; `Bbmaj7` and `BbΔ7` agree). `shift` moves the chord by that many
 * semitones first, for a lead sheet in another key than the chart. "N.C." (no chord) is one, for the bar of rest it
 * stands for; null for what is not (a bar sign, a held-beat dot).
 */
export function chordKey(text: string, shift = 0): string | null {
  // (no chord is a bar of rest, and gets its place like a chord: "N.C.", "NC", "(N.C.)")
  if (/^\(?N\.?C\.?\)?$/i.test(text.trim())) return 'N.C.'
  const chord = parseChord(text.trim())
  if (!chord.isValid || chord.isSpecial || chord.root === null) return null
  const root = noteToSemitone(chord.root)
  /* v8 ignore next -- parseChord gives a root it can name: the check is for the types */
  if (root < 0) return null
  const bass = chord.bass === null ? -1 : noteToSemitone(chord.bass)
  const at = (n: number) => (((n + shift) % 12) + 12) % 12
  // (a major triad over the bass a fifth below its root is the sus chord of that bass: Eb/Bb is Bbsus)
  if (bass >= 0 && chord.extensions === '' && (((root - bass) % 12) + 12) % 12 === 5)
    return `${at(bass)}:sus`
  return `${at(root)}:${quality(chord.extensions)}${bass < 0 ? '' : `/${at(bass)}`}`
}

/** The chord symbols of a chart's section, in order (not the bar signs and the dots) */
export function chartChords(section: ChartSection): string[] {
  return section.lines.flatMap(line =>
    line.segments.map(s => s.chord).filter(c => c && chordKey(c) !== null)
  )
}

/**
 * Which of `chartChords` a chart writes for a second or later time ending ("(2nd Ending) To You alone be-longs the [E2(no3)]praise"):
 * the sheet draws the section once, with its first ending, and a chord of a later one that it has no bar for is left out
 */
export function laterEndings(section: ChartSection): boolean[] {
  let later = false
  return section.lines.flatMap(line => {
    const lead = line.segments.map(s => s.lyrics).join('')
    const mark = /^\s*\((\d+)(?:st|nd|rd|th)?\s+(?:and\s+\d+\w*\s+)?ending\)/i.exec(lead)
    if (mark) later = Number(mark[1]) > 1
    return line.segments.filter(s => s.chord && chordKey(s.chord) !== null).map(() => later)
  })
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
  /** Chords the chart has and the score does not, as the chart writes them */
  onlyChart: string[]
  /** Chords the score has and the chart does not, as the score writes them */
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

/**
 * A bar's chords by beat, with those that share a beat spread over the free beats after it, up to the next chord's or
 * the bar's end: two chords on one beat would each get half of it, and the bar would need to be twice as wide to show
 * them (the page's bars are all as wide as the widest needs). On whole beats where there are enough, else on half beats.
 */
export function spreadChords<T extends { beat: number }>(chords: T[], beats: number): T[] {
  const sorted = [...chords].sort((a, b) => a.beat - b.beat) // (stable: the chart's order stays on one beat)
  const out: T[] = []
  for (let i = 0; i < sorted.length; ) {
    const beat = (sorted[i] as T).beat
    let j = i
    while (j < sorted.length && Math.abs((sorted[j] as T).beat - beat) < 0.01) j++
    const group = sorted.slice(i, j)
    const end = j < sorted.length ? (sorted[j] as T).beat : beats
    const room = Math.max(end - beat, 0)
    group.forEach((chord, k) => {
      if (group.length === 1 || room <= 0) {
        out.push(chord)
        return
      }
      const at =
        room >= group.length
          ? Math.round((k * room) / group.length)
          : Math.round((k * room * 2) / group.length) / 2
      out.push({ ...chord, beat: beat + at })
    })
    i = j
  }
  // (what could not be separated is moved on by a half beat, as far as the bar goes)
  for (let k = 1; k < out.length; k++) {
    const before = out[k - 1] as T
    const here = out[k] as T
    if (here.beat <= before.beat && before.beat + 0.5 < beats)
      out[k] = { ...here, beat: before.beat + 0.5 }
  }
  return out
}

/**
 * The beats of a bar that are written as a slash: the chord before goes on for that beat (docs/JAZZ_CHARTS.md,
 * "Beats and repeats"). A bar of one chord on the first beat, or of two on the first and the third (the second in the
 * middle), has none: that is what no slashes means. Any other bar is written out, so that the beats are plain: a slash on each beat
 * between two chords that is not one of theirs (`| D / / Em7 |`, `| A / B C |`), and before the bar's first chord if it is
 * not on the first beat (`| / / A/C# |`: the last chord of the bar before is held). None after the last chord, which goes on to
 * the end of the bar. Not before the first chord of the first bar of a section: there is no chord before it to hold.
 */
export function carriedBeats(chords: { beat: number }[], firstBar: boolean, beats = 4): number[] {
  const sorted = [...chords].sort((a, b) => a.beat - b.beat)
  const out: number[] = []
  const first = sorted[0]
  if (!first) return out
  // (a chord on the first beat, or two on the first and the half of an even bar, are the plain cases: no slashes means just that)
  const plain =
    sorted.length === 1
      ? first.beat === 0
      : sorted.length === 2 && first.beat === 0 && beats % 2 === 0 && sorted[1]?.beat === beats / 2
  if (!firstBar) for (let beat = 0; beat < Math.floor(first.beat); beat++) out.push(beat)
  if (plain) return out
  // (anything else is written out, so that the beats are plain: a slash on each beat between two chords that is not one of
  // theirs. After the last chord there are none: it goes on to the end of the bar)
  sorted.forEach((chord, k) => {
    const next = sorted[k + 1]
    if (!next) return
    for (let beat = Math.floor(chord.beat) + 1; beat < next.beat; beat++) out.push(beat)
  })
  return out
}

/**
 * The chord a bar with none of its own shows: the last one before it, written again. The sheet meant that chord going on,
 * and a repeat sign (`%`) would be the whole bar before again, which is not the same after a bar of several chords, and a
 * sign to learn for no gain. Nothing in the first bar of a section, which has no chord before it.
 */
export function emptyBarShows<T extends { chords: PlacedChord[] }>(
  bars: T[],
  index: number
): PlacedChord | null {
  for (let i = index - 1; i >= 0; i--) {
    /* v8 ignore next -- a bar's chord list is read at an index that is there: the fallback is for the types */
    const last = bars[i]?.chords[(bars[i]?.chords.length ?? 0) - 1]
    if (last) return last
  }
  return null
}

/**
 * Keep the repeat signs of a section that have their partner in it. The sheet's repeats can run across sections (a repeat that opens
 * the verse and closes at the end of the interlude), and a section is drawn on its own: a start with no end after it is a plain line, and
 * an end with no start before it is the end of the section, a double bar. (The chart writes each pass out, so nothing is lost.)
 * Changes the bars it is given.
 */
export function pairRepeats<T extends { repeatStart: boolean; barline: Bar['barline'] }>(
  bars: T[]
): T[] {
  let open = -1
  bars.forEach((bar, i) => {
    if (bar.repeatStart) {
      // (a start after a start: the first has no end)
      const earlier = bars[open]
      if (earlier) earlier.repeatStart = false
      open = i
    }
    if (bar.barline === 'repeat-end') {
      if (open >= 0) open = -1
      else bar.barline = 'double'
    }
  })
  const unmatched = bars[open]
  if (unmatched) unmatched.repeatStart = false
  return bars
}

/** How a chart's chord came to be where it is in the bar */
export type Placed = 'exact' | 'near' | 'inferred'

export interface PlacedChord {
  beat: number
  /** The chart's chord, as the chart writes it: it is what the lyric view shows too */
  text: string
  /** `exact`: the score has the same chord there. `near`: the same root, or the same chord with another quality or bass. `inferred`: the score has none, so it goes beside its neighbours */
  how: Placed
  /** The chord the lead sheet has there, as it writes it, for a chord that was placed by one (`exact` or `near`) */
  sheet?: string
}

export interface PlacedBar extends Omit<Bar, 'chords'> {
  chords: PlacedChord[]
  /** The chords the lead sheet has in this bar, as it writes them, for a bar that came from it (`fromSheet`) */
  sheetChords?: BarChord[]
}

export interface Placement {
  bars: PlacedBar[]
  /** Chart chords the score had a place for (exact or near), and all of them */
  matched: number
  total: number
  /** Where the bars come from: the lead sheet (the default), or the chart, where its author marked them and the sheet has no place for them */
  from?: 'chart'
}

/** The root, the quality and the bass of a chord key from `chordKey` */
function partsOf(key: string): { root: string; bass: string } {
  const [head = '', bass = ''] = key.split('/')
  /* v8 ignore next -- a chord key always has a root: the fallback is for the types */
  return { root: head.split(':')[0] ?? '', bass }
}

const MATCH = { exact: 3, sameRootAndBass: 2, sameRoot: 1 }
const MISMATCH = -2
const GAP = -1
/** A score chord between two that match, which the chart has not: a little, so that matches that are together win over matches far apart */
const SKIP = -0.5

/** How well two chords go together: 3 the same chord, 2 the same root and bass, 1 the same root, -2 not alike */
function similarity(a: string, b: string, shift: number): number {
  const ka = chordKey(a)
  const kb = chordKey(b, shift)
  /* v8 ignore next -- both are keys of chords that were placed: the check is for the types */
  if (ka === null || kb === null) return MISMATCH
  if (ka === kb) return MATCH.exact
  const pa = partsOf(ka)
  const pb = partsOf(kb)
  if (pa.root !== pb.root) return MISMATCH
  return pa.bass === pb.bass ? MATCH.sameRootAndBass : MATCH.sameRoot
}

/**
 * The alignment of a chart's chords with a score's, in order: for each chart chord, the index of the score chord it goes
 * with, or null (Needleman-Wunsch: a match scores by how alike, a chart chord with none is a gap, and a score chord
 * between two matches costs a little; those before the first and after the last cost nothing).
 */
function alignChords(chords: string[], events: string[], scoreShift: number): (number | null)[] {
  const n = chords.length
  const m = events.length
  const best: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  // leading chart chords with nothing before them are gaps; leading score chords are free
  for (let i = 1; i <= n; i++) (best[i] as number[])[0] = i * GAP
  const sim = (i: number, j: number) =>
    similarity(chords[i] as string, events[j] as string, scoreShift)
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      (best[i] as number[])[j] = Math.max(
        ((best[i - 1] as number[])[j - 1] as number) + sim(i - 1, j - 1),
        ((best[i - 1] as number[])[j] as number) + GAP,
        ((best[i] as number[])[j - 1] as number) + SKIP // (leading and trailing score chords cost nothing: the walk starts at the best of the last row)
      )
  // trailing score chords are free too: start the walk back at the best column of the last row
  let j = 0
  for (let k = 0; k <= m; k++)
    // (>=: of equal fits the last column of the reversed run, which is the earliest event of the score)
    if (((best[n] as number[])[k] as number) >= ((best[n] as number[])[j] as number)) j = k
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
  return at
}

/**
 * The chart's chords in the score's bars: each chart chord goes where the score's best-matching chord is, in
 * order (the chords of the two are aligned, with a gap costing less than a chord that is not alike), and is drawn as
 * the chart writes it. The score's chords the chart lacks are left out (their beats carry on the chord before); a chart
 * chord the score has nothing for is `inferred`, beside the chord before it. The score may be longer than the chart's
 * section at either end (a section of the chart is a part of the sheet's): the bars run from the first chord placed to
 * the last. `scoreShift` is the semitones from the lead sheet's key to the chart's.
 */
export function placeChords(
  chart: string[],
  bars: Bar[],
  scoreShift = 0,
  chartKey: string | null = null,
  later: boolean[] = []
): Placement {
  const events = bars.flatMap((bar, bi) =>
    bar.chords
      .filter(c => chordKey(c.text) !== null)
      .map(c => ({ bar: bi, beat: c.beat, text: c.text }))
  )
  // (the same chord again and again is that chord held: a chart writes it on each line or in each bar, a sheet once, and the
  // bars the sheet gives no chord show it again, so one is placed)
  const valid = chart.flatMap((c, i) =>
    /* v8 ignore next -- the chart's chord list and the flags are the same length: the fallback is for the types */
    chordKey(c) !== null ? [{ c, late: later[i] === true }] : []
  )
  const kept = valid.filter(
    (v, i) => i === 0 || chordKey(v.c) !== chordKey((valid[i - 1] as { c: string }).c)
  )
  const chords = kept.map(v => v.c)
  const n = chords.length
  const m = events.length
  // (aligned from the end, so that where the chart writes a section out twice (a first and a second ending, the same) the
  // first of them gets the bars and the second is the leftover: the walk back prefers the later match, so it is the later that
  // it takes in reverse)
  const found = alignChords([...chords].reverse(), events.map(e => e.text).reverse(), scoreShift)
  const at: (number | null)[] = new Array<number | null>(n).fill(null)
  found.forEach((j, k) => {
    if (j !== null) at[n - 1 - k] = m - 1 - j
  })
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
  const lastAt0 = matchedAt[matchedAt.length - 1] as number
  // The bars after the last chord that have none of their own, or only that chord again, are the chord held (and a pickup into what comes next): part of
  // the section, up to a bar with a chord, which is the next part's
  const heldKey = chordKey(chords[lastAt0] as string)
  let end = last.bar
  while (
    bars[end + 1] &&
    (bars[end + 1] as Bar).chords.every(c => {
      const key = chordKey(c.text, scoreShift)
      return key === null || key === heldKey
    })
  )
    end++
  const out: PlacedBar[] = bars
    .slice(first.bar, end + 1)
    .map(b => ({ ...b, chords: [], sheetChords: b.chords }))
  const keep = new Set(matchedAt)
  // A run of chords after the last one placed that is the same as the run before it is the chart writing a second ending
  // out again, which the sheet writes once: it has no bars of its own, and is left out
  const lastAt = matchedAt[matchedAt.length - 1] as number
  const tail = n - 1 - lastAt
  let dropped = 0
  if (tail > 0 && tail <= lastAt + 1) {
    const same = Array.from({ length: tail }, (_, k) => k).every(
      k =>
        chordKey(chords[lastAt - tail + 1 + k] as string) ===
        chordKey(chords[lastAt + 1 + k] as string)
    )
    if (same) dropped = tail
  }
  // (a chord before the first match is at the start of the first bar; one after the last, beside the last)
  let previous: { bar: number; beat: number } = { bar: 0, beat: -1 }
  let skipped = 0
  for (let i = 0; i < n - dropped; i++) {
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
        // (in the key of the chart, so that it reads as the chart's chords do)
        sheet: scoreShift ? transposeChordBySemitones(e.text, scoreShift, chartKey).chord : e.text,
      })
      previous = { bar: e.bar - first.bar, beat: e.beat }
    } else if (chordKey(chords[i] as string) === 'N.C.') {
      // (a rest the chart writes and the sheet has no bar of: "N.C. Bb Bbsus" before the first chord. It is not a chord to find: it neither counts against the section nor is drawn)
      skipped++
    } else {
      // (on the beat of the chord before it: the bar's chords on one beat are spread out below)
      // (a chord of a second-time ending the sheet has no bar for is not drawn: it is not in the first pass the sheet writes)
      if ((kept[i] as { late: boolean }).late) {
        skipped++
        continue
      }
      const bar = out[previous.bar] as PlacedBar
      const beat = Math.max(0, previous.beat)
      // A chord the score has no place for, written before a chord that has one (the pickup of a second-time ending), on the beat of a
      // chord that is there: it was played just before in the first-time ending, and is not crammed in beside it
      if (
        bar.chords.some(c => c.beat === beat && c.how !== 'inferred') &&
        out.some(b => b.chords.some(c => c.text === chords[i]))
      ) {
        skipped++
        continue
      }
      bar.chords.push({
        beat,
        text: chords[i] as string,
        how: 'inferred',
      })
    }
  }
  for (const bar of out) {
    bar.chords = spreadChords(bar.chords, bar.beats)
    // (the silent beats of a pickup are no chord: shown as such)
    if (bar.lead && bar.chords.length && (bar.chords[0] as PlacedChord).beat >= bar.lead)
      bar.chords.unshift({ beat: 0, text: 'N.C.', how: 'exact' })
  }
  pairRepeats(out)
  return { bars: out, matched, total: n - dropped - skipped }
}

const BAR_MARKS = new Set(['|', '||', '||:', ':||'])

/**
 * The bars a chart's author marked in a section of bars and chords only (`[|][C]  [|][G]`, `[||:]`…`[:||]` for a repeat):
 * the author's own, so they are drawn as they are and nothing is guessed from the lead sheet. A bar with several chords
 * has them spread over its beats. Null for a section with no bar marks, or with words (that is not a section of bars).
 */
export function chartBars(section: ChartSection, time = ''): PlacedBar[] | null {
  const [top, bottom] = time.split('/').map(Number)
  const written = top && top > 0 ? top : 4
  const beatType = bottom && bottom > 0 ? bottom : 4
  const beats = pulsesOf(written, beatType).pulses
  const tokens: string[] = []
  for (const line of section.lines)
    for (const segment of line.segments) {
      if (segment.lyrics.trim()) return null
      // (a `.` is a beat held, not a chord)
      if (segment.chord && segment.chord !== '.') tokens.push(segment.chord)
    }
  if (!tokens.some(t => BAR_MARKS.has(t))) return null
  const bars: PlacedBar[] = []
  let chords: string[] = []
  let repeatStart = false
  const flush = (barline: PlacedBar['barline']) => {
    if (!chords.length) return
    bars.push({
      measure: bars.length,
      chords: spreadChords(
        chords.map(text => ({ beat: 0, text, how: 'exact' as const })),
        beats
      ),
      beats,
      beatType,
      meter: `${written}/${beatType}`,
      barline,
      repeatStart,
      ending: null,
      section: null,
    })
    chords = []
    repeatStart = false
  }
  for (const token of tokens) {
    // (a double bar or the end of a repeat that comes straight after a bar line, `[E] [|] [:||]`, closes the bar that is already made)
    const closeLast = (barline: PlacedBar['barline']) => {
      const last = bars[bars.length - 1]
      if (!chords.length && last) last.barline = barline
      else flush(barline)
    }
    if (token === '|') flush('single')
    else if (token === '||') closeLast('double')
    else if (token === ':||') closeLast('repeat-end')
    else if (token === '||:') {
      flush('single')
      repeatStart = true
    } else chords.push(token)
  }
  flush('single')
  /* v8 ignore next -- a section with bar marks has a bar: the check is for the types */
  return bars.length ? bars : null
}

/** The share of a section's chords the score must have a place for (exact or near) for it to be drawn as bars */
export const MIN_PLACED = 0.8

/** The share a section's chords must have a place for where it was not matched to its part of the sheet by the lyrics: higher, as it is a guess */
export const MIN_PLACED_ELSEWHERE = 0.9

/**
 * Whether a placement is a mess: three or more of the chart's chords have no place of their own and are put together in one
 * bar (a chart section that goes on longer than the part of the sheet it was found in). It is not drawn: the old line of chords
 * is better than bars that are not the song's.
 */
function tooMessy(placed: Placement): boolean {
  return placed.bars.some(bar => bar.chords.filter(c => c.how === 'inferred').length >= 3)
}

/**
 * A placement drawn from the lead sheet: where the sheet has chords in a bar they are the bar's, as it writes them (in the chart's key),
 * and the chart's chords placed there only stand where the sheet is silent in a bar (the chord held, which the chart writes out again).
 * The chart finds the section's place in the sheet; the sheet says what is played there.
 */
export function fromSheet(
  placement: Placement,
  scoreShift: number,
  chartKey: string | null
): Placement {
  return {
    ...placement,
    bars: placement.bars.map(bar => {
      const { sheetChords, ...rest } = bar
      const own = (sheetChords ?? []).filter(c => chordKey(c.text) !== null)
      if (!own.length) return rest
      const chords: PlacedChord[] = spreadChords(
        own.map(c => {
          const text = scoreShift
            ? transposeChordBySemitones(c.text, scoreShift, chartKey).chord
            : c.text
          return { beat: c.beat, text, how: 'exact' as const, sheet: text }
        }),
        bar.beats
      )
      // (the silent beats of a pickup are no chord: shown as such)
      if (bar.lead && (chords[0] as PlacedChord).beat >= bar.lead)
        chords.unshift({ beat: 0, text: 'N.C.', how: 'exact' })
      return { ...rest, chords }
    }),
  }
}

/** The semitone of a key's tonic ("Bb", "F#m"), or -1 */
function tonic(key: string): number {
  const m = /^([A-G][b#♭♯]?)/.exec(key.trim())
  return m ? noteToSemitone(m[1] as string) : -1
}

/**
 * The bars of every section of a chart, from the lead sheet. **A chart that was made from the sheet** says which part of it each section is, and its bars
 * are that part's (`madePlacements`): nothing of the chart is compared. **Any other** is looked for: the chart's chords in the score's bars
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
  texts: ChartText[],
  time = ''
): (Placement | null)[] {
  const a = tonic(scoreKey)
  const b = tonic(chartKey)
  const shift = a >= 0 && b >= 0 ? b - a : 0
  const made = madePlacements(score, shift, sections)
  // (a search takes a tenth of a second and more: not where there is nothing to look for)
  const found = made.includes(undefined)
    ? searchedPlacements(score, shift, chartKey, sections, texts, time)
    : []
  return made.map((placement, i) => {
    const placed = placement === undefined ? found[i] : placement
    return placed ? fromSheet(placed, shift, chartKey) : null
  })
}

/** Chords as they are compared in order: the same one again is one, and what is no chord is left out */
const runOf = (chords: string[], shift: number): string =>
  chords
    .map(chord => chordKey(chord, shift))
    .filter((key, i, all) => key !== null && key !== all[i - 1])
    .join(' ')

/**
 * The bars of the sections of a chart that was made from this sheet (`made-bars.ts`): the sheet's own, with the sheet's chords. Undefined for a
 * section of no part of it, which is looked for.
 */
function madePlacements(
  score: Score,
  shift: number,
  sections: ChartSection[]
): (Placement | null | undefined)[] {
  const chordsOf = (bars: number[]) =>
    bars.flatMap(bar => (score.measures[bar] as ScoreMeasure).chords.map(chord => chord.text))
  const isLike = (section: number, bars: number[]) =>
    runOf(chartChords(sections[section] as ChartSection), 0) === runOf(chordsOf(bars), shift)
  // (a pickup with no chord, the first notes before the first bar, is no bar to count)
  const isBar = (bar: number) => {
    const { chords, length, beats, beatType } = score.measures[bar] as ScoreMeasure
    return chords.length > 0 || length > (beats * 4) / beatType - 1e-6
  }
  return barsOfMade(score, sections, isLike).map(found => {
    if (!found) return undefined
    const bars = found.slice(isBar(found[0] as number) ? 0 : 1)
    const chords = chordsOf(bars)
    if (!chords.length) return null
    // (bars that follow one another are a run: the sheet leaves some out where a row of words goes to another ending)
    const spans: [number, number][] = []
    for (const bar of bars) {
      const last = spans.at(-1)
      if (last?.[1] === bar) last[1]++
      else spans.push([bar, bar + 1])
    }
    const [from] = bars as [number]
    const section = sheetSections(score).findIndex(each => from >= each.from && from < each.to)
    const drawn = barsOf(score, { section, from, to: from + 1, spans, pass: 1 })
    return {
      // (`fromSheet` puts the sheet's chords in them)
      bars: drawn.map(({ chords: sheetChords, ...bar }) => ({ ...bar, chords: [], sheetChords })),
      matched: chords.length,
      total: chords.length,
    }
  })
}

/** The bars of every section of a chart, looked for in the sheet: a chart that was not made from it says nothing of where its sections are */
function searchedPlacements(
  score: Score,
  shift: number,
  chartKey: string,
  sections: ChartSection[],
  texts: ChartText[],
  time: string
): (Placement | null)[] {
  const steps = playSteps(score)
  const found = matchChart(score, steps, texts)
  // the nth step with a label is the nth section of that name
  const seen = new Map<string, number>()
  const matched = new Map<number, number[]>()
  for (const { step, label } of found) {
    if (label === null) continue
    const of = texts.flatMap((t, i) => (t.label === label ? [i] : []))
    const n = seen.get(label) ?? 0
    seen.set(label, n + 1)
    const at = of[Math.min(n, of.length - 1)]
    /* v8 ignore next -- the section of a label is in the list that found it: the check is for the types */
    if (at === undefined) continue
    matched.set(at, [...(matched.get(at) ?? []), steps.indexOf(step)])
  }
  // The bars of each step, and of each two that follow one another (a section of the chart can run over a jump of the
  // sheet). A section is placed in one of them, never in several: its chords found in the first and again in the last would
  // make a section of everything between.
  const parts = steps.map(step => barsOf(score, step))
  const pairs = parts.slice(1).map((bars, k) => [...(parts[k] as Bar[]), ...bars])
  // (the best is the one with the largest share of the chart's chords placed; a chart section that runs on over a jump is
  // placed in the two steps, and one that does not, in the one: the second adds bars that are not its own and gains nothing)
  const share = (p: Placement) => (p.total ? p.matched / p.total : 0)
  // (of the same share, the one whose chords are the sheet's own, not near ones)
  const exactOf = (p: Placement) =>
    p.bars.reduce((n, b) => n + b.chords.filter(c => c.how === 'exact').length, 0)
  const bestOf = (chords: string[], candidates: Bar[][], late: boolean[]): Placement | null => {
    let best: Placement | null = null
    for (const candidate of candidates) {
      const placed = placeChords(chords, candidate, shift, chartKey, late)
      if (
        !best ||
        share(placed) > share(best) + 1e-9 ||
        (Math.abs(share(placed) - share(best)) < 1e-9 &&
          (placed.matched > best.matched ||
            (placed.matched === best.matched &&
              (exactOf(placed) > exactOf(best) ||
                (exactOf(placed) === exactOf(best) && placed.bars.length < best.bars.length)))))
      )
        best = placed
    }
    return best
  }
  // The sections of a chart run in the order the sheet is played: each takes its place after the one before it. Two choruses with the
  // same words (a first and a second ending written out as two) are told apart by where they are in the song, and by their chords.
  // Each section's candidates are each step and each two that follow one another; the best run of them, in order, is chosen, with a
  // little extra for the step the lyrics gave it. A section with none that fits in order is left to the choice it would have had alone.
  interface Candidate {
    first: number
    last: number
    placed: Placement
    score: number
  }
  const candidatesOf = (i: number): Candidate[] => {
    const section = sections[i] as ChartSection
    if (chartBars(section, time)) return []
    const chords = chartChords(section)
    if (!chords.length) return []
    const late = laterEndings(section)
    const lyricSteps = new Set(matched.get(i) ?? [])
    const out: Candidate[] = []
    const consider = (first: number, last: number, bars: Bar[]) => {
      const placed = placeChords(chords, bars, shift, chartKey, late)
      if (!placed.total || share(placed) < MIN_PLACED_ELSEWHERE || tooMessy(placed)) return
      // (a part stretched over bars that hold one chord finds any chord there, and is not a place)
      const score =
        share(placed) +
        0.1 * (exactOf(placed) / placed.total) +
        (lyricSteps.has(first) ? 0.15 : 0) -
        (last > first ? 0.02 : 0) -
        0.002 * Math.max(0, placed.bars.length - placed.total)
      out.push({ first, last, placed, score })
    }
    parts.forEach((bars, k) => {
      consider(k, k, bars)
      if (pairs[k]) consider(k, k + 1, pairs[k] as Bar[])
    })
    return out
  }
  const all = sections.map((_, i) => candidatesOf(i))
  // best[i][c]: the best total of sections 0..i with section i taking its candidate c (c = -1: none); each takes a place after the last one taken
  const n = sections.length
  const total: number[][] = []
  const back: number[][] = []
  for (let i = 0; i < n; i++) {
    const cands = all[i] as Candidate[]
    const row = new Array<number>(cands.length + 1).fill(-Infinity)
    const link = new Array<number>(cands.length + 1).fill(-1)
    const prevRow = total[i - 1]
    const before = (all[i - 1] ?? []) as Candidate[]
    for (let c = -1; c < cands.length; c++) {
      const mine = c < 0 ? 0 : (cands[c] as Candidate).score
      const from = c < 0 ? -1 : (cands[c] as Candidate).first
      if (!prevRow) {
        row[c + 1] = mine
        continue
      }
      for (let d = -1; d < before.length; d++) {
        const prev = prevRow[d + 1] as number
        // (a section with none leaves the one before it as the last taken)
        if (c >= 0 && d >= 0 && (before[d] as Candidate).last >= from) continue
        if (prev + mine > (row[c + 1] as number)) {
          row[c + 1] = prev + mine
          link[c + 1] = d
        }
      }
    }
    total.push(row)
    back.push(link)
  }
  // (a section with none lets later ones take any place after what was last taken: only exact when the none's are skipped over; the walk
  // below checks the order along the chosen run, and a run that breaks it keeps the choices before the break)
  const chosen: (Candidate | null)[] = new Array<Candidate | null>(n).fill(null)
  if (n > 0) {
    let c =
      (total[n - 1] as number[]).reduce(
        (best, v, k) => (v > (total[n - 1] as number[])[best] ? k : best),
        0
      ) - 1
    for (let i = n - 1; i >= 0; i--) {
      chosen[i] = c < 0 ? null : ((all[i] as Candidate[])[c] as Candidate)
      c = (back[i] as number[])[c + 1] as number
    }
  }
  // The bars of each step the lyrics or the name gave a section, and of each of them with the one after it
  const namedBars = (i: number): Bar[][] =>
    (matched.get(i) ?? []).flatMap(k => [
      parts[k] as Bar[],
      ...(parts[k + 1] ? [[...(parts[k] as Bar[]), ...(parts[k + 1] as Bar[])]] : []),
    ])
  const placed = sections.map((section, i) => {
    const marked = chartBars(section, time)
    if (marked) {
      // The author marked the bars, so they are the fallback; where the sheet has this section (found by its name) and the chart's chords are in it,
      // it is drawn from the sheet like the others
      const found = bestOf(chartChords(section), namedBars(i), laterEndings(section))
      if (found && found.matched / found.total >= MIN_PLACED && !tooMessy(found)) return found
      const total = marked.reduce((n, b) => n + b.chords.length, 0)
      return { bars: marked, matched: total, total, from: 'chart' as const }
    }
    const chords = chartChords(section)
    if (!chords.length) return null
    // The place the lyrics point to, or failing that any place there is
    const late = laterEndings(section)
    const mine = namedBars(i)
    let alone: Placement | null = null
    let first = bestOf(chords, mine, late)
    // (where the steps the lyrics gave it do not take all its chords, or fit only near, and a part of the sheet elsewhere does better, that
    // is the place; not one that stretches over bars of one chord held, where any chord is found)
    if (first && (first.matched < first.total || exactOf(first) < first.matched)) {
      const other = bestOf(chords, [...parts, ...pairs], late)
      if (
        other &&
        other.bars.length <= 2 * first.bars.length + 2 &&
        (share(other) > share(first) + 1e-9 ||
          (share(other) >= share(first) - 1e-9 && exactOf(other) > exactOf(first)))
      )
        first = other
    }
    if (first && first.total > 0 && first.matched / first.total >= MIN_PLACED && !tooMessy(first))
      alone = first
    else {
      const best = bestOf(chords, [...parts, ...pairs], late)
      if (
        best &&
        best.total > 0 &&
        best.matched / best.total >= MIN_PLACED_ELSEWHERE &&
        !tooMessy(best)
      )
        alone = best
    }
    // Where that place has not all the chords, or only near ones, the place in order is taken if it is better
    const inOrder = chosen[i]?.placed ?? null
    if (
      alone &&
      inOrder &&
      (alone.matched < alone.total || exactOf(alone) < alone.matched) &&
      (share(inOrder) > share(alone) + 1e-9 ||
        (share(inOrder) >= share(alone) - 1e-9 && exactOf(inOrder) > exactOf(alone)))
    )
      return inOrder
    return alone ?? inOrder
  })
  return placed
}
