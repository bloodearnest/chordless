/**
 * Reads MusicXML into a `Score`: the other half of `score-musicxml.ts`, which writes it. This is how
 * a melody is kept (a MusicXML file beside the chart, docs/LEAD_SHEETS.md) and how one from another
 * program comes in. It reads partwise scores, the first part, and what a lead sheet has: pitches and
 * lengths, voices (with `<backup>` and `<forward>`), chords, ties, tuplets, lyrics, chord symbols,
 * rehearsal marks, tempo, key and time changes, repeats and endings, and the jump signs.
 *
 * What it does not read: grace notes (they have no length and are skipped), a second staff, and
 * anything that makes the music other than notes and rests. A file with no part is null.
 */

import { midiOf } from '../chart/pitch.ts'
import type {
  Score,
  ScoreChord,
  ScoreDirection,
  ScoreEnding,
  ScoreEvent,
  ScoreMeasure,
  ScoreNote,
} from './score.ts'
import { parseDirection } from './score-directions.ts'
import { FIXES_FIELD, type SheetFixes } from './sheet-fixes.ts'
import { type El, parseXml } from './xml.ts'

const child = (e: El, name: string) => e.children.find(c => c.name === name)
const kids = (e: El, name: string) => e.children.filter(c => c.name === name)
const textOf = (e: El | undefined) => (e?.text ?? '').trim()
const numberOf = (e: El | undefined, fallback: number) => {
  const n = Number(textOf(e))
  return textOf(e) !== '' && Number.isFinite(n) ? n : fallback
}

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']

/** What a `<kind>` is called when the file does not say (no `text`) */
const KIND_NAMES: Record<string, string> = {
  major: '',
  minor: 'm',
  augmented: 'aug',
  diminished: 'dim',
  dominant: '7',
  'major-seventh': 'maj7',
  'minor-seventh': 'm7',
  'diminished-seventh': 'dim7',
  'augmented-seventh': 'aug7',
  'half-diminished': 'm7b5',
  'major-minor': 'm(maj7)',
  'major-sixth': '6',
  'minor-sixth': 'm6',
  'dominant-ninth': '9',
  'major-ninth': 'maj9',
  'minor-ninth': 'm9',
  'dominant-11th': '11',
  'dominant-13th': '13',
  'suspended-second': 'sus2',
  'suspended-fourth': 'sus',
  power: '5',
}

/**
 * What a `<kind>` says to put after the root. A file that writes `text` (ours, SongSelect's) means that text,
 * whole. With `use-symbols="yes"` (a jazz lead sheet from a notation program) the kind is what a sign stands
 * for (minor is "-", major seventh a triangle) and `text` is only the number after it, so `minor` with no text
 * is "m", and `major-seventh` with the text "7" is "maj7". With neither, the kind's own name.
 */
function kindText(kind: El | undefined): string {
  const name = textOf(kind)
  const text = kind?.attrs.text
  if (name === 'other' && text) return text
  if (kind?.attrs['use-symbols'] === 'yes') {
    if (name === 'half-diminished') return 'm7b5'
    const sign: Record<string, string> = {
      minor: 'm',
      'minor-sixth': 'm',
      'minor-seventh': 'm',
      'minor-ninth': 'm',
      diminished: 'dim',
      'diminished-seventh': 'dim',
      augmented: 'aug',
      'augmented-seventh': 'aug',
      'major-seventh': 'maj',
      'major-ninth': 'maj',
    }
    // (a kind the file gives no number for is the whole name: a plain "minor" is "m")
    return `${sign[name] ?? ''}${text ?? (sign[name] === undefined ? (KIND_NAMES[name] ?? '') : '')}`
  }
  return text ?? KIND_NAMES[name] ?? ''
}

/** The alterations a harmony adds to the chord ("b9", "#11"); an added or subtracted plain degree is in the text already */
function alterations(h: El): string {
  return kids(h, 'degree')
    .flatMap(d => {
      const type = textOf(child(d, 'degree-type'))
      const alter = Math.round(numberOf(child(d, 'degree-alter'), 0))
      if (type === 'subtract' || alter === 0) return []
      return [
        `${alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter)}${textOf(child(d, 'degree-value'))}`,
      ]
    })
    .join('')
}

/** The chord symbol a `<harmony>` writes: the root, what follows it, and the bass */
function chordText(h: El): string {
  const kind = child(h, 'kind')
  // (a symbol that was not a chord of our naming is written whole, as the text of kind "other")
  if (textOf(kind) === 'other' && kind?.attrs.text) return kind.attrs.text
  const name = (step: El | undefined, alter: El | undefined) => {
    const a = Math.round(numberOf(alter, 0))
    return `${textOf(step)}${a > 0 ? '#'.repeat(a) : 'b'.repeat(-a)}`
  }
  const root = child(h, 'root')
  const bass = child(h, 'bass')
  return (
    name(child(root ?? h, 'root-step'), child(root ?? h, 'root-alter')) +
    kindText(kind) +
    alterations(h) +
    (bass ? `/${name(child(bass, 'bass-step'), child(bass, 'bass-alter'))}` : '')
  )
}

/** The text of a note's lyric for a verse: the syllable with its hyphen or extender, as the sheet gives it */
function syllableOf(lyric: El): string {
  const text = kids(lyric, 'text')
    .map(t => t.text)
    .join('')
  const syllabic = textOf(child(lyric, 'syllabic'))
  return `${text}${syllabic === 'begin' || syllabic === 'middle' ? '-' : ''}${child(lyric, 'extend') ? '_' : ''}`
}

/** An ending's label as the sheet prints it: "1", "2,3" (MusicXML writes "2, 3") */
const endingLabel = (number: string | undefined) => (number ?? '').replace(/\s*,\s*/g, ',')

/** What the measure's own barlines say */
interface Edges {
  repeatStart: boolean
  repeatEnd: boolean
  style: string
  endingStart: string | null
  endingStop: 'stop' | 'discontinue' | null
}

function readBarline(b: El, edges: Edges) {
  const location = b.attrs.location ?? 'right'
  const style = textOf(child(b, 'bar-style'))
  const repeat = child(b, 'repeat')?.attrs.direction
  const ending = child(b, 'ending')
  if (location === 'left') {
    if (repeat === 'forward') edges.repeatStart = true
    if (ending?.attrs.type === 'start') edges.endingStart = endingLabel(ending.attrs.number)
  } else {
    edges.style = style
    if (repeat === 'backward') edges.repeatEnd = true
    if (ending?.attrs.type === 'stop' || ending?.attrs.type === 'discontinue')
      edges.endingStop = ending.attrs.type
  }
}

function barlineOf(edges: Edges): ScoreMeasure['barline'] {
  if (edges.repeatEnd) return 'repeat-end'
  if (edges.style === 'light-light') return 'double'
  if (edges.style === 'light-heavy') return 'final'
  if (edges.style === 'dashed') return 'dashed'
  return 'single'
}

/**
 * The title of the score: the work's, else the movement's, else the credit printed as the title (a
 * `credit-type` of title, or failing that the largest words on the page), which is where MuseScore
 * puts it when the score was not given a work title
 */
function titleOf(root: El): string | null {
  const named =
    textOf(child(child(root, 'work') ?? root, 'work-title')) ||
    textOf(child(root, 'movement-title'))
  if (named) return named
  const credits = kids(root, 'credit').flatMap(credit => {
    const words = child(credit, 'credit-words')
    const text = textOf(words)
    if (!words || !text) return []
    const isTitle = kids(credit, 'credit-type').some(type => textOf(type) === 'title')
    return [{ text, isTitle, size: Number(words.attrs['font-size']) || 0 }]
  })
  const best = credits.find(credit => credit.isTitle) ?? credits.sort((a, b) => b.size - a.size)[0]
  return best?.text ?? null
}

/** The fixes that were put in a sheet (`writeMusicXml`): none where there are not any, or not in a form that is known here */
function fixesIn(root: El): SheetFixes | null {
  const kept = child(child(root, 'identification') ?? root, 'miscellaneous')
  const field =
    kept && kids(kept, 'miscellaneous-field').find(each => each.attrs.name === FIXES_FIELD)
  if (!field) return null
  const fixes = JSON.parse(field.text) as SheetFixes
  return fixes.v === 1 || fixes.v === 2 ? fixes : null
}

/** The melody of a MusicXML document, or null if it is not a partwise score with a part */
export function readMusicXml(xml: string): Score | null {
  const root = parseXml(xml)
  const part = root?.name === 'score-partwise' ? child(root, 'part') : undefined
  if (!root || !part) return null
  const title = titleOf(root)
  const notice = kids(child(root, 'identification') ?? root, 'rights').map(r => r.text.trim())
  const fixes = fixesIn(root)

  const measures: ScoreMeasure[] = []
  let divisions = 1
  let fifths = 0
  let beats = 4
  let beatType = 4
  let open: { label: string; of: ScoreMeasure[] } | null = null

  part.children
    .filter(m => m.name === 'measure')
    .forEach((m, index) => {
      const voices = new Map<number, ScoreEvent[]>()
      const chords: ScoreChord[] = []
      const directions: ScoreDirection[] = []
      const edges: Edges = {
        repeatStart: false,
        repeatEnd: false,
        style: '',
        endingStart: null,
        endingStop: null,
      }
      let section: string | null = null
      let tempo: number | null = null
      let cursor = 0 // in divisions
      let lastStart = 0
      let events = 0

      for (const e of m.children) {
        if (e.name === 'attributes') {
          divisions = numberOf(child(e, 'divisions'), divisions)
          const key = child(e, 'key')
          if (key) fifths = numberOf(child(key, 'fifths'), fifths)
          const time = child(e, 'time')
          if (time) {
            const unit = numberOf(child(time, 'beat-type'), beatType)
            // (a unit that is not a note value, `24/44`, is two signs of a PDF read as one: the bar keeps the meter before it, rather than a bar of 24 beats)
            if ([1, 2, 4, 8, 16, 32, 64].includes(unit)) {
              beats = numberOf(child(time, 'beats'), beats)
              beatType = unit
            }
          }
        } else if (e.name === 'barline') {
          readBarline(e, edges)
        } else if (e.name === 'forward') {
          cursor += numberOf(child(e, 'duration'), 0)
        } else if (e.name === 'backup') {
          cursor -= numberOf(child(e, 'duration'), 0)
        } else if (e.name === 'harmony') {
          // (an `<offset>` moves the chord from where its element sits, as a jazz lead sheet with only
          // chord symbols does to place several in one bar)
          const offset = numberOf(child(e, 'offset'), 0)
          chords.push({ start: (cursor + offset) / divisions, text: chordText(e) })
        } else if (e.name === 'direction') {
          const sound = child(e, 'sound')
          if (sound?.attrs.tempo) tempo = Number(sound.attrs.tempo)
          for (const t of kids(e, 'direction-type').flatMap(d => d.children)) {
            if (t.name === 'rehearsal') section = textOf(t)
            else if (t.name === 'segno' || t.name === 'coda')
              directions.push({ kind: t.name, al: null, time: null, text: '' })
            else if (t.name === 'words' && textOf(t)) {
              const d = parseDirection(textOf(t))
              if (d) directions.push(d)
            }
          }
        } else if (e.name === 'note' && !child(e, 'grace')) {
          const duration = numberOf(child(e, 'duration'), 0)
          const chord = !!child(e, 'chord')
          const start = chord ? lastStart : cursor
          const voice = numberOf(child(e, 'voice'), 1)
          const modification = child(e, 'time-modification')
          const ratio = modification
            ? numberOf(child(modification, 'normal-notes'), 1) /
              numberOf(child(modification, 'actual-notes'), 1)
            : 1
          const bracket = kids(child(e, 'notations') ?? e, 'tuplet')[0]?.attrs.type
          const tuplet: 'start' | 'stop' | undefined =
            bracket === 'start' || bracket === 'stop' ? bracket : undefined
          const base = {
            id: `m${index + 1}n${events++}`,
            start: start / divisions,
            duration: duration / divisions,
            tupletRatio: ratio,
            cue: !!child(e, 'cue'),
            ...(tuplet ? { tuplet } : {}),
          }
          const pitch = child(e, 'pitch')
          let event: ScoreEvent
          if (pitch) {
            const step = textOf(child(pitch, 'step')) as ScoreNote['step']
            const alter = Math.round(numberOf(child(pitch, 'alter'), 0))
            const octave = numberOf(child(pitch, 'octave'), 4)
            const syllables: string[] = []
            for (const [i, lyric] of kids(e, 'lyric').entries()) {
              const verse = Math.max(1, Math.round(Number(lyric.attrs.number ?? i + 1))) - 1
              while (syllables.length < verse) syllables.push('')
              syllables[verse] = syllableOf(lyric)
            }
            const ties = kids(e, 'tie').map(t => t.attrs.type)
            event = {
              kind: 'note',
              ...base,
              step: STEPS.includes(step) ? step : 'C',
              alter,
              octave,
              midi: midiOf(step, alter, octave),
              tieStart: ties.includes('start'),
              tieStop: ties.includes('stop'),
              syllables,
              withPrevious: chord,
            }
          } else {
            event = {
              kind: 'rest',
              ...base,
              wholeMeasure: child(e, 'rest')?.attrs.measure === 'yes',
            }
          }
          const events_ = voices.get(voice) ?? []
          events_.push(event)
          voices.set(voice, events_)
          if (!chord) {
            lastStart = start
            cursor += duration
          }
        }
      }

      const lists = [...voices.values()]
      const end = (v: ScoreEvent[]) => v.reduce((x, e) => Math.max(x, e.start + e.duration), 0)
      const lengths = lists.map(end)
      const length = Math.max(0, ...lengths)
      const measureLength = (beats * 4) / beatType
      // the sung line, or the whole timeline where there are several, has to fill the measure
      const main = lists.length > 1 ? length : (lengths[0] ?? 0)
      const full =
        lists.length > 0 &&
        Math.abs(main - measureLength) < 1e-6 &&
        lengths.every(l => l <= measureLength + 1e-6)

      const measure: ScoreMeasure = {
        number: numberOf(
          { text: m.attrs.number ?? '', name: '', attrs: {}, children: [] },
          index + 1
        ),
        voices: lists,
        chords,
        section,
        barline: barlineOf(edges),
        directions,
        repeatStart: edges.repeatStart,
        ending: null,
        length,
        full,
        fifths,
        beats,
        beatType,
        tempo,
      }
      // An ending is a bracket over the measures from its start to its stop (the barlines only name those two)
      if (edges.endingStart !== null) open = { label: edges.endingStart, of: [] }
      if (open) {
        const ending: ScoreEnding = {
          label: open.label,
          start: edges.endingStart !== null,
          stop: edges.endingStop !== null,
          closed: false,
        }
        measure.ending = ending
        open.of.push(measure)
        if (edges.endingStop) {
          for (const x of open.of) (x.ending as ScoreEnding).closed = edges.endingStop === 'stop'
          open = null
        }
      }
      measures.push(measure)
    })

  return { title, measures, notice, ...(fixes ? { fixes } : {}) }
}
