/**
 * Reads the melody out of the tree of a SongSelect lead sheet as Verovio engraves it (`docs/LEAD_SHEETS.md`). The
 * tree comes from the PDF (`score-pdf.ts` rebuilds it from the drawing) and, in development, from the SVG of
 * `GetSongLeadPreview` (`scripts/melody-xml.ts`), which is the oracle the PDF's reading is checked against.
 *
 * Verovio draws every symbol as a reference to a named music font glyph (SMuFL code points) and
 * wraps them in groups named for what they are (`measure`, `note`, `rest`, `beam`, `harm`...), so
 * this is a walk of the tree: a note's length is its head glyph, its beams or flags and its dots; a
 * rest's is its glyph; its pitch is the head's height against the staff lines, the clef and the key
 * signature, and the sheet's accidentals. Every measure is then added up against the time signature,
 * which is how a wrong reading shows.
 */

import { keyAlters as alterationsOf, midiOf, STEPS, type Step } from '../chart/pitch.ts'
import type {
  Score,
  ScoreChord,
  ScoreDirection,
  ScoreEvent,
  ScoreMeasure,
  ScoreNote,
} from './score.ts'
import type { El } from './xml.ts'

const classes = (e: El) => (e.attrs.class ?? '').split(/\s+/)
const is = (e: El, cls: string) => classes(e).includes(cls)

/** Every descendant (not the element itself), in document order, that the test accepts */
function all(e: El, test: (c: El) => boolean, out: El[] = []): El[] {
  for (const c of e.children) {
    if (test(c)) out.push(c)
    all(c, test, out)
  }
  return out
}

const byClass = (e: El, cls: string) => all(e, c => is(c, cls))
const firstByClass = (e: El, cls: string) => byClass(e, cls)[0]

/**
 * A chord symbol's text. The flat after a root ("Eb") is drawn in the music font as a private use
 * character: U+EA64 is the flat and U+EA66 the sharp (seen in the PDFs' text; the preview SVG only has flats)
 */
const CHORD_ACCIDENTAL: Record<string, string> = {
  '\uea64': 'b',
  '\uea66': '#',
  '\ue260': 'b',
  '\ue262': '#',
}
const chordText = (s: string) => s.replace(/[\ue000-\uf8ff]/g, c => CHORD_ACCIDENTAL[c] ?? '?')

/** The text of an element, tspans joined */
function textOf(e: El): string {
  return (e.text + e.children.map(textOf).join('')).replace(/\s+/g, ' ').trim()
}

/**
 * What follows a syllable: a short drawn bar is a hyphen (the word goes on), a long one the extender
 * of a syllable held over several notes. The extender is the word's own last syllable, so it is '_'
 */
function connectorOf(verse: El): string {
  const bar = all(verse, c => c.name === 'rect')[0]
  if (!bar) return ''
  return Number(bar.attrs.width) > 150 ? '_' : '-'
}

/** A `<use>`d glyph: its SMuFL code ("E0A4") and where it is placed */
interface Glyph {
  code: string
  x: number
  y: number
  scale: number
}

function glyphOf(use: El): Glyph | null {
  const href = use.attrs['xlink:href'] ?? use.attrs.href ?? ''
  const t = /translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*\)/.exec(use.attrs.transform ?? '')
  const s = /scale\(\s*(-?[\d.]+)/.exec(use.attrs.transform ?? '')
  if (!href.startsWith('#') || !t) return null
  return {
    code: (href.slice(1).split('-')[0] as string).toUpperCase(),
    x: Number(t[1]),
    y: Number(t[2]),
    scale: s ? Number(s[1]) : 1,
  }
}

const glyphs = (e: El) => all(e, c => c.name === 'use').flatMap(u => glyphOf(u) ?? [])

/** The numbers in a path ("M0 3237 L4939 3237", "M3641,4362 C...") */
const nums = (d: string) => (d.match(/-?\d*\.?\d+/g) ?? []).map(Number)

const FLAT = 'E260'
const NATURAL = 'E261'
const SHARP = 'E262'
const DOUBLE_SHARP = 'E263'
const DOUBLE_FLAT = 'E264'
const ACCIDENTAL: Record<string, number> = {
  [FLAT]: -1,
  [NATURAL]: 0,
  [SHARP]: 1,
  [DOUBLE_SHARP]: 2,
  [DOUBLE_FLAT]: -2,
}

/** Notehead glyphs: whole, half, and the filled head of a quarter and shorter */
const HEAD: Record<string, number> = { E0A2: 4, E0A3: 2, E0A4: 1, E0A9: 1 }
/** Rest glyphs: whole, half, quarter, 8th, 16th, 32nd, 64th */
const REST: Record<string, number> = {
  E4E3: 4,
  E4E4: 2,
  E4E5: 1,
  E4E6: 0.5,
  E4E7: 0.25,
  E4E8: 0.125,
  E4E9: 0.0625,
}
/** Flags: 8th up/down, 16th up/down, 32nd up/down, 64th up/down */
const FLAGS: Record<string, number> = {
  E240: 1,
  E241: 1,
  E242: 2,
  E243: 2,
  E244: 3,
  E245: 3,
  E246: 4,
  E247: 4,
}

/** The diatonic number (octave * 7 + step) of the bottom staff line for a clef sitting on staff line `line` (1 is the bottom) */
function bottomLine(clef: string, line: number): number | null {
  if (clef === 'E050') return 4 * 7 + 4 - 2 * (line - 1) // G clef: the line is G4
  if (clef === 'E062') return 3 * 7 + 3 - 2 * (line - 1) // F clef: the line is F3
  if (clef === 'E05C') return 4 * 7 + 0 - 2 * (line - 1) // C clef: the line is C4
  return null
}

export interface ReadStats {
  measures: number
  /** Measures whose voices all add up to the time signature */
  full: number
  /** Measures that do not (the pickup and the last may be short legitimately) */
  short: ScoreMeasure[]
  notes: number
  rests: number
  warnings: string[]
}

/** One bar of one staff as it sits on the page, before it is turned into time */
interface Raw {
  m: El
  systemIndex: number
}

function lengthOf(beats: number, beatType: number): number {
  return (beats * 4) / beatType
}

/** A digit of a time signature, where it is drawn: a code point of the music font, and its place */
export interface MeterGlyph {
  code: string
  x: number
  y: number
}

/** A sign of a numerator over a denominator, two rows of digits: its beats and its unit */
function stacked(digits: MeterGlyph[], rows: number[]): [beats: number, beatType: number] {
  const num = (y: number | undefined) =>
    digits
      .filter(g => g.y === y)
      .sort((a, b) => a.x - b.x)
      .map(g => parseInt(g.code, 16) - 0xe080)
  return [Number(num(rows[0]).join('')), Number(num(rows[1]).join(''))]
}

/** One time signature from its digits: the beats and the unit, or null. A numerator and a denominator are two rows; common and cut time are one sign */
function readSign(digits: MeterGlyph[]): [beats: number, beatType: number] | null {
  const rows = [...new Set(digits.map(g => g.y))].sort((a, b) => a - b)
  if (rows.length === 2) return stacked(digits, rows)
  if (digits[0]?.code === 'E08A') return [4, 4] // common time
  if (digits[0]?.code === 'E08B') return [2, 2] // cut time
  return null
}

/** The notes a beat can be: a time signature over any other is two signs read as one */
const UNITS = new Set([1, 2, 4, 8, 16, 32, 64])

/**
 * Two signs read as one, where they are drawn close together (a short bar: the new meter at its start and the next bar's at its end):
 * `2/4` then `4/4` have the digits `24` over `44`. Each row is cut in half, and each half is a sign. Null where it is not two signs.
 */
function splitSigns(
  digits: MeterGlyph[]
): [[beats: number, beatType: number], [beats: number, beatType: number]] | null {
  // (a sign that was read as two rows, and had a unit that is no note)
  const rows = [...new Set(digits.map(g => g.y))].sort((a, b) => a - b)
  const row = (y: number | undefined) => digits.filter(g => g.y === y).sort((a, b) => a.x - b.x)
  const top = row(rows[0])
  const bottom = row(rows[1])
  if (top.length < 2 || top.length !== bottom.length || top.length % 2) return null
  const half = top.length / 2
  const part = (from: number, to: number) => {
    const these = [...top.slice(from, to), ...bottom.slice(from, to)]
    return stacked(these, rows)
  }
  return [part(0, half), part(half, top.length)]
}

/**
 * The time signatures a bar draws. A bar can carry two: the new meter at its start, and the same sign again at the end of the line,
 * before the barline, for the bar that begins the next line (`3/4` at the start of a bar and `4/4` at its end: the bar is in 3/4, and
 * the next is in 4/4). Read together their digits were one number, `34/44`. The digits are told apart by where they are along the bar
 * (`left` to `right` are its staff lines): a sign in the first half of it is this bar's, and one in the second half the next bar's.
 */
export function meterSigns(
  digits: MeterGlyph[],
  left: number,
  right: number
): { now: [number, number] | null; next: [number, number] | null } {
  const sorted = [...digits].sort((a, b) => a.x - b.x)
  // (the digits of one sign are within a digit or two of one another, and signs are far apart)
  const groups: MeterGlyph[][] = []
  for (const g of sorted) {
    const last = groups[groups.length - 1]
    if (last && g.x - (last[last.length - 1] as MeterGlyph).x < 1200) last.push(g)
    else groups.push([g])
  }
  let now: [number, number] | null = null
  let next: [number, number] | null = null
  for (const group of groups) {
    const sign = readSign(group)
    if (!sign) continue
    // (a unit that is not a note, `24/44`: this bar's sign and the next bar's, close together)
    if (!UNITS.has(sign[1])) {
      const pair = splitSigns(group)
      if (pair) {
        ;[now, next] = pair
        continue
      }
    }
    const trailing = (group[0] as MeterGlyph).x > (left + right) / 2
    if (trailing) next = sign
    else now = sign
  }
  return { now, next }
}

/**
 * Read pages already parsed. The PDF reader (`score-pdf.ts`) builds the same tree from the page's
 * drawing, so everything from here on is shared.
 */
export function readScoreTrees(roots: El[], stats?: ReadStats): Score {
  const warnings: string[] = stats?.warnings ?? []
  const raws: Raw[] = []
  const notice: string[] = []
  let title: string | null = null
  let systemIndex = 0
  for (const root of roots) {
    // (what every page says is kept once; what one page says twice, "Music by" over two people, is said twice)
    const earlier = new Set(notice)
    for (const head of byClass(root, 'pgHead')) {
      const t = firstByClass(head, 'text')
      if (t && title === null) title = textOf(t)
    }
    for (const foot of [...byClass(root, 'pgHead'), ...byClass(root, 'pgFoot')]) {
      for (const t of foot.children.flatMap(x => (x.name === 'text' ? [x] : []))) {
        const s = textOf(t)
        if (s && !earlier.has(s)) notice.push(s)
      }
    }
    for (const sys of byClass(root, 'system')) {
      for (const m of sys.children.filter(c => is(c, 'measure'))) raws.push({ m, systemIndex })
      systemIndex++
    }
  }

  const measures: ScoreMeasure[] = []
  let fifths = 0
  let beats = 4
  let beatType = 4
  let tempo: number | null = null
  let keyAlters = alterationsOf(0)
  let clef = { code: 'E050', line: 2 }
  let n = 0

  const heads: Head[] = []
  for (const { m, systemIndex } of raws) {
    n++
    const staff = firstByClass(m, 'staff')
    if (!staff) continue

    // The staff lines are the five paths directly in the staff
    const lineYs = staff.children
      .filter(c => c.name === 'path')
      .map(c => nums(c.attrs.d ?? ''))
      .filter(v => v.length === 4 && v[1] === v[3])
      .map(v => v[1] as number)
      .sort((a, b) => b - a)
    if (lineYs.length !== 5) {
      warnings.push(`measure ${n}: ${lineYs.length} staff lines`)
      continue
    }
    const bottomY = lineYs[0] as number
    const half = ((lineYs[0] as number) - (lineYs[4] as number)) / 8

    const clefEl = staff.children.find(c => is(c, 'clef'))
    const clefGlyph = clefEl ? glyphs(clefEl)[0] : undefined
    if (clefGlyph)
      clef = { code: clefGlyph.code, line: Math.round((bottomY - clefGlyph.y) / (2 * half)) + 1 }
    const bottomDia = bottomLine(clef.code, clef.line)
    if (bottomDia === null) {
      warnings.push(`measure ${n}: clef ${clef.code} not read`)
      continue
    }

    const keySig = staff.children.find(c => is(c, 'keySig'))
    if (keySig) {
      const accs = glyphs(keySig)
      const flats = accs.filter(g => g.code === FLAT).length
      const sharps = accs.filter(g => g.code === SHARP).length
      fifths = sharps - flats
      keyAlters = alterationsOf(fifths)
    }
    const meter = staff.children.find(c => is(c, 'meterSig'))
    // (the sign at the end of the bar is the next bar's: it is taken after this one)
    let nextMeter: [number, number] | null = null
    if (meter) {
      const staffLines = staff.children
        .filter(c => c.name === 'path')
        .map(c => nums(c.attrs.d ?? ''))
        .filter(v => v.length === 4 && v[1] === v[3])
      const left = Math.min(...staffLines.map(v => v[0] as number))
      const right = Math.max(...staffLines.map(v => v[2] as number))
      const signs = meterSigns(glyphs(meter), left, right)
      if (signs.now) [beats, beatType] = signs.now
      else if (!signs.next) warnings.push(`measure ${n}: time signature not read`)
      nextMeter = signs.next
    }
    const measureLen = lengthOf(beats, beatType)

    // The tempo mark: the number after the "="
    const tempoEl = firstByClass(m, 'tempo')
    let measureTempo: number | null = null
    if (tempoEl) {
      const mm = /=\s*(\d+)/.exec(textOf(tempoEl))
      if (mm) {
        measureTempo = Number(mm[1])
        tempo = measureTempo
      }
    }

    // Notes and rests, voice by voice, in the order they are drawn
    const measureAlters = new Map<number, number>()
    const voices: ScoreEvent[][] = []
    /** Where an event is on the page, when the source says (the PDF's drawing does): lines of different voices are lined up by it */
    const xOf = new Map<ScoreEvent, number>()
    const headXs: { x: number; ev: ScoreEvent }[] = []
    for (const layer of byClass(staff, 'layer')) {
      const events: ScoreEvent[] = []
      let t = 0
      voices.push(events)
      const walk = (parent: El, tupletRatio: number, beams: El | null) => {
        for (const c of parent.children) {
          if (is(c, 'beam')) walk(c, tupletRatio, c)
          else if (is(c, 'tuplet')) {
            const before = events.length
            walk(c, tupletRatio * tupletFactor(c), beams)
            // the bracket runs from its first event to its last (a chord is one event: its first head)
            const under = events.slice(before).filter(e => e.kind === 'rest' || !e.withPrevious)
            const [first, last] = [under[0], under[under.length - 1]]
            if (first && last && first !== last) {
              first.tuplet = 'start'
              last.tuplet = 'stop'
            }
          } else if (is(c, 'graceGrp')) continue
          else if (is(c, 'rest') || is(c, 'mRest')) {
            const g = glyphs(c)[0]
            const dots = dotCount(c)
            const whole = is(c, 'mRest') || g?.code === 'E4E3'
            if (!g) {
              warnings.push(`measure ${n}: rest ${c.attrs.id} has no glyph`)
              continue
            }
            let dur = REST[g.code]
            if (dur === undefined) {
              warnings.push(`measure ${n}: rest glyph ${g.code}`)
              continue
            }
            if (whole && dur === 4) dur = measureLen
            else dur = dur * dotFactor(dots) * tupletRatio
            events.push({
              kind: 'rest',
              id: c.attrs.id ?? '',
              start: t,
              duration: dur,
              tupletRatio,
              wholeMeasure: whole,
              cue: g.scale < 0.65,
            })
            if (c.attrs['data-x'])
              xOf.set(events[events.length - 1] as ScoreEvent, Number(c.attrs['data-x']))
            headXs.push({ x: g.x, ev: events[events.length - 1] as ScoreEvent })
            t += dur
          } else if (is(c, 'chord') || is(c, 'note')) {
            const notes = is(c, 'chord') ? byClass(c, 'note') : [c]
            const owner = c
            let first = true
            let dur = 0
            for (const note of notes) {
              const head = firstByClass(note, 'notehead')
              const hg = head ? glyphs(head)[0] : undefined
              if (!hg) {
                warnings.push(`measure ${n}: note ${note.attrs.id} has no head`)
                continue
              }
              const base = HEAD[hg.code]
              if (base === undefined) {
                warnings.push(`measure ${n}: head glyph ${hg.code}`)
                continue
              }
              const stemEl = firstByClass(owner, 'stem')
              const stemX = stemEl ? (nums(firstPath(stemEl)?.attrs.d ?? '')[0] ?? null) : null
              let d = base
              if (base === 1) {
                const flag = firstByClass(owner, 'flag')
                const fg = flag ? glyphs(flag)[0] : undefined
                let levels = fg ? (FLAGS[fg.code] ?? 0) : 0
                if (beams && stemX !== null) levels = beamLevels(beams, stemX)
                d = 1 / 2 ** levels
              }
              const dots = dotCount(owner)
              d = d * dotFactor(dots) * tupletRatio
              dur = d

              // Pitch: the head's height on the staff, then the key and the sheet's accidentals
              const dia = bottomDia + Math.round((bottomY - hg.y) / half)
              const stepIndex = ((dia % 7) + 7) % 7
              const octave = Math.floor(dia / 7)
              // (the key signature has a value for every letter: 0 for one it does not alter)
              let alter = measureAlters.get(dia) ?? keyAlters[STEPS[stepIndex] as Step]
              const acc = firstByClass(note, 'accid')
              const ag = acc ? glyphs(acc)[0] : undefined
              if (ag && ACCIDENTAL[ag.code] !== undefined) {
                alter = ACCIDENTAL[ag.code] as number
                measureAlters.set(dia, alter)
              }
              const sylls = byClass(note, 'verse').map(
                v => textOf(v).replace(/^\d+\.\s*/, '') + connectorOf(v)
              )
              const step = STEPS[stepIndex] as Step
              events.push({
                kind: 'note',
                id: note.attrs.id ?? '',
                step,
                alter,
                octave,
                midi: midiOf(step, alter, octave),
                start: first ? t : t,
                duration: d,
                tupletRatio,
                tieStart: false,
                tieStop: false,
                cue: hg.scale < 0.65,
                syllables: sylls,
                withPrevious: !first,
              })
              if (owner.attrs['data-x'])
                xOf.set(events[events.length - 1] as ScoreEvent, Number(owner.attrs['data-x']))
              headXs.push({ x: hg.x, ev: events[events.length - 1] as ScoreEvent })
              heads.push({
                sys: systemIndex,
                x: hg.x + (HEAD_WIDTH * hg.scale) / 2,
                y: hg.y,
                note: events[events.length - 1] as ScoreNote,
              })
              first = false
            }
            t += dur
          } else if (c.children.length && !is(c, 'verse') && !is(c, 'accid') && !is(c, 'dots'))
            walk(c, tupletRatio, beams)
        }
      }
      walk(layer, 1, null)
    }

    // A bar whose sung line adds up is timed by it alone: cue notes there are an alternative melody (or an instrumental line) and
    // say nothing of the bar's length. A sung line that stops short (a held note and a rest, the rest of the melody in cue size) is
    // timed with the cue line that takes over from it, and a bar of cue notes only by them.
    const sungVoices = voices.filter(v => v.some(e => !e.cue))
    const sungAdds =
      sungVoices.length > 0 && sungVoices.some(v => Math.abs(end(v) - measureLen) < 1e-6)
    const timed = sungAdds ? sungVoices : voices
    const aligned =
      timed.length > 1 && timed.every(v => v.every(e => xOf.has(e)))
        ? alignVoices(timed, xOf)
        : null
    if (sungAdds)
      for (const v of voices.filter(o => !sungVoices.includes(o)))
        placeBeside(v, sungVoices.flat(), xOf, measureLen)
    const timedLengths = timed.map(v => end(v))
    const total = Math.max(0, ...timedLengths)
    const sung = timed.findIndex(v => v.some(e => !e.cue))
    const main = aligned ?? timedLengths[Math.max(0, sung)] ?? 0
    const full =
      timedLengths.length > 0 &&
      Math.abs(main - measureLen) < 1e-6 &&
      timedLengths.every(l => l <= measureLen + 1e-6)

    // Chord symbols sit above the beat they belong to: the nearest head along the staff
    const placed = byClass(m, 'harm').flatMap(h => {
      const text = chordText(textOf(h))
      const tx = firstByClass(h, 'text')
      const x = Number(h.children[0]?.attrs.x ?? tx?.attrs.x ?? 0)
      if (!text) return []
      const near = headXs.reduce<{ x: number; ev: ScoreEvent } | null>(
        (b, c) => (!b || Math.abs(c.x - x) < Math.abs(b.x - x) ? c : b),
        null
      )
      return [{ x, text, ev: near?.ev ?? null }]
    })
    // The right edge of the measure, from its staff lines: where chords that share a head are told apart
    const right = staffRight(staff)
    const chords: ScoreChord[] = placed.map(c => {
      const start = c.ev ? c.ev.start : 0
      // Two chords over the one head (a bar of one rest, "Am" on the first beat and "F" on the third) are
      // not on the same beat: the later one is as far along the rest of the measure as it is across the room
      // the first has to the barline, to the nearest half beat
      const first = placed.find(o => o.ev === c.ev && o.x < c.x - CHORD_APART)
      const lead = placed.filter(o => o.ev === c.ev).reduce((a, o) => Math.min(a, o.x), c.x)
      if (!first || !c.ev || !(right > lead)) return { start, text: c.text }
      const along = ((c.x - lead) / (right - lead)) * (measureLen - start)
      return {
        start: start + Math.min(measureLen - start, Math.round(along * 2) / 2),
        text: c.text,
      }
    })

    const reh = firstByClass(m, 'reh')
    const barLines = byClass(m, 'barLine')
    measures.push({
      number: n,
      voices,
      chords,
      section: reh ? textOf(reh) : null,
      barline: barlineOf(barLines[barLines.length - 1]),
      directions: byClass(m, 'dir').map(directionOf),
      repeatStart: !!firstByClass(m, 'repeatStart'),
      ending: endingOf(firstByClass(m, 'ending')),
      length: total,
      full,
      fifths,
      beats,
      beatType,
      tempo: measureTempo ?? (measures.length === 0 ? tempo : null),
    })
    // (the sign at the end of this bar is the meter of the bars after it)
    if (nextMeter) [beats, beatType] = nextMeter
  }

  // Ties and the sheet's own lines: a tie is a curve from one head to the next of the same pitch
  tieNotes(raws, heads, warnings)

  const mm: ReadStats = {
    measures: measures.length,
    full: measures.filter(x => x.full).length,
    short: measures.filter(x => !x.full),
    notes: measures.reduce((s, x) => s + x.voices.flat().filter(e => e.kind === 'note').length, 0),
    rests: measures.reduce((s, x) => s + x.voices.flat().filter(e => e.kind === 'rest').length, 0),
    warnings,
  }
  if (stats) Object.assign(stats, mm)
  return { title, measures, notice }
}

function end(events: ScoreEvent[]): number {
  return events.reduce((m, e) => Math.max(m, e.start + e.duration), 0)
}

function firstPath(e: El): El | undefined {
  return e.children.find(c => c.name === 'path')
}

/** The dots after a head or rest: its ellipses (a chord's dots group has one row of them for each head, so count a row) */
function dotCount(e: El): number {
  const rows = new Map<string, number>()
  for (const g of byClass(e, 'dots'))
    for (const d of all(g, x => x.name === 'ellipse'))
      rows.set(d.attrs.cy ?? '', (rows.get(d.attrs.cy ?? '') ?? 0) + 1)
  return Math.max(0, ...rows.values())
}

const dotFactor = (dots: number) => 2 - 1 / 2 ** dots

/** 3:2 for a triplet, and so on: the notes inside last `normal / actual` of what they are written */
function tupletFactor(t: El): number {
  const num = glyphs(t)
    .filter(g => /^E08[0-9]$/.test(g.code))
    .sort((a, b) => a.x - b.x)
    .map(g => parseInt(g.code, 16) - 0xe080)
  const actual = Number(num.join('')) || 3
  let normal = 1
  while (normal * 2 <= actual) normal *= 2
  return normal / actual
}

/**
 * How many beams join a stem at `x`: the beam polygons that run across it. A sloped secondary beam
 * is drawn in pieces, one between each pair of stems, that meet end to end; they are one beam.
 */
function beamLevels(beam: El, x: number): number {
  interface P {
    x0: number
    x1: number
    yLeft: number
    yRight: number
    chain: number
  }
  const polys: P[] = beam.children
    .filter(c => c.name === 'polygon')
    .flatMap(p => {
      /* v8 ignore next -- Verovio's beams are polygons with points */
      const pts = (p.attrs.points ?? '')
        .split(/\s+/)
        .map(pt => pt.split(',').map(Number) as [number, number])
      /* v8 ignore next -- a beam polygon has four points */
      if (pts.length < 4) return []
      const [tl, tr] = pts as [[number, number], [number, number]]
      return [
        {
          x0: Math.min(tl[0], tr[0]),
          x1: Math.max(tl[0], tr[0]),
          yLeft: tl[1],
          yRight: tr[1],
          chain: 0,
        },
      ]
    })
  polys.sort((a, b) => a.x0 - b.x0)
  polys.forEach((p, i) => {
    p.chain = i
  })
  /* v8 ignore start -- a secondary beam drawn in pieces is how SongSelect's own sheets are made; the
     sheets made for the tests (Verovio's own) draw each beam as one polygon */
  for (const a of polys)
    for (const b of polys)
      if (a !== b && Math.abs(a.x1 - b.x0) < 8 && Math.abs(a.yRight - b.yLeft) < 12)
        b.chain = a.chain
  /* v8 ignore stop */
  const chains = new Set<number>()
  for (const p of polys) if (p.x0 - 25 <= x && x <= p.x1 + 25) chains.add(p.chain)
  return chains.size
}

/** A direction the page reader found over this measure, as it said what it is */
function directionOf(e: El): ScoreDirection {
  return {
    kind: e.attrs['data-kind'] as ScoreDirection['kind'],
    al: (e.attrs['data-al'] || null) as ScoreDirection['al'],
    time: e.attrs['data-time'] ? Number(e.attrs['data-time']) : null,
    text: e.attrs['data-text'] ?? '',
  }
}

/** A numbered ending the page reader found over this measure (the preview's SVG has no such element) */
function endingOf(e: El | undefined): ScoreMeasure['ending'] {
  if (!e) return null
  return {
    label: e.attrs['data-label'] ?? '',
    start: e.attrs['data-start'] === '1',
    stop: e.attrs['data-stop'] === '1',
    closed: e.attrs['data-closed'] === '1',
  }
}

function barlineOf(b: El | undefined): ScoreMeasure['barline'] {
  if (!b) return 'none'
  // (the page reader says what it saw: lines and dots by their places, not by their kind)
  const said = b.attrs['data-bar']
  if (said) return said as ScoreMeasure['barline']
  const lines = all(b, c => c.name === 'path').length
  const dots = all(b, c => c.name === 'ellipse' || c.name === 'circle').length
  if (dots) return 'repeat-end'
  const dashed = all(b, c => c.name === 'path' && !!c.attrs['stroke-dasharray']).length
  if (dashed) return 'dashed'
  if (lines >= 2) return 'final'
  return 'single'
}

/** A notehead's centre on its system, and the note it is */
interface Head {
  sys: number
  x: number
  y: number
  note: ScoreNote
}

/** A head drawn beside a neighbour a second away is moved sideways by this much at most */
const DISPLACED = 340
const WIDE_DISPLACED = 420

/** A solid head is about this wide, in the music font's units (an em is 1000) */
const HEAD_WIDTH = 314

/**
 * Tie curves: a tie is a crescent from the centre of one head to the centre of the next of the same
 * pitch, so the heads at its two ends are tied. A tie that runs off the end of a system has only one.
 */
function tieNotes(raws: Raw[], heads: Head[], warnings: string[]) {
  // A tie starts just after the centre of its first head and ends just before the centre of the second
  const before = (sys: number, x: number, y: number) =>
    heads
      .filter(h => h.sys === sys && h.x <= x + 40 && h.x >= x - 260 && Math.abs(h.y - y) < 400)
      .sort((p, q) => q.x - p.x)[0]
  const after = (sys: number, x: number, y: number) =>
    heads
      .filter(h => h.sys === sys && h.x >= x - 40 && h.x <= x + 260 && Math.abs(h.y - y) < 400)
      .sort((p, q) => p.x - q.x)[0]
  for (const { m, systemIndex } of raws) {
    for (const tie of byClass(m, 'tie')) {
      const v = nums(firstPath(tie)?.attrs.d ?? '')
      if (v.length < 8) continue
      const a = before(systemIndex, v[0] as number, v[1] as number)
      const b = after(systemIndex, v[6] as number, v[7] as number)
      // A curve between two different pitches is a slur
      if (a && b && a.note.midi !== b.note.midi) continue
      if (a) a.note.tieStart = true
      if (b) b.note.tieStop = true
      // A tie that runs off the end of a system goes on into the first head of the next, drawn without its own curve
      if (a && !b) {
        const next = heads.find(h => h.sys === systemIndex + 1)
        if (next && next.note.midi === a.note.midi) next.note.tieStop = true
      }
      if (!a && !b) warnings.push(`tie ${tie.attrs.id} joins no heads`)
    }
  }
}

/**
 * Lines up the voices of a measure that were drawn without spacer rests (the PDF's drawing has none),
 * by where each event is on the page: events at the same place start together, and the next place
 * is when the first of the events still sounding ends. The line that is sung and one in cue size
 * that runs with it, or takes over from its rests, come out as one timeline. Returns when it ends.
 */
function alignVoices(voices: ScoreEvent[][], xOf: Map<ScoreEvent, number>): number {
  const voiceOf = new Map<ScoreEvent, number>()
  voices.forEach((v, i) => {
    for (const e of v) voiceOf.set(e, i)
  })
  const x = (e: ScoreEvent) => xOf.get(e) as number
  const all = voices.flat().sort((a, b) => x(a) - x(b))
  // Events at one place; a head drawn beside a neighbour a second away is shifted by a head's
  // width, so the cue line and the sung line that meet there are one place too
  const places: ScoreEvent[][] = []
  for (const e of all) {
    const last = places[places.length - 1]
    const first = last?.[0]
    if (last && first && x(e) - x(first) < 40) last.push(e)
    else places.push([e])
  }
  const midiOf = (e: ScoreEvent) => (e.kind === 'note' ? e.midi : null)
  const beside = (a: ScoreEvent[], b: ScoreEvent[]) => {
    const gap = x(b[0] as ScoreEvent) - x(a[0] as ScoreEvent)
    if (gap > WIDE_DISPLACED) return false
    // from different voices only, and one of them cue size, and a second or a unison apart
    if (a.some(e => b.some(o => voiceOf.get(e) === voiceOf.get(o)))) return false
    return a.some(e =>
      b.some(o => {
        const p = midiOf(e)
        const q = midiOf(o)
        if (e.cue === o.cue || p === null || q === null) return false
        // (a unison is shifted less than a second, which has the stems to clear too)
        return Math.abs(p - q) <= 2 && gap <= (p === q ? DISPLACED : WIDE_DISPLACED)
      })
    )
  }
  for (let i = 0; i + 1 < places.length; ) {
    if (beside(places[i] as ScoreEvent[], places[i + 1] as ScoreEvent[])) {
      ;(places[i] as ScoreEvent[]).push(...(places[i + 1] as ScoreEvent[]))
      places.splice(i + 1, 1)
    } else i++
  }
  const sounding: ScoreEvent[] = []
  let time = 0
  let latest = 0
  for (const place of places) {
    for (const e of place) {
      e.start = time
      sounding.push(e)
      latest = Math.max(latest, time + e.duration)
    }
    const ends = sounding.map(e => e.start + e.duration).filter(end => end > time + 1e-9)
    time = ends.length ? Math.min(...ends) : latest
  }
  return latest
}

/**
 * Times a line of cue notes by the sung line it is drawn with, which adds up on its own: the drawing has no spacer rests, so one that
 * comes in late in the bar ("so" before a verse's next line) would be read as starting with it. A note follows the one before it where
 * that is between the sung ones it is drawn between. Where it is not, and for the first, it starts with the sung note it is drawn at, or
 * is as far between two of them as it is drawn. The line stays as it is where that does not fit in the bar.
 */
function placeBeside(
  cues: ScoreEvent[],
  sung: ScoreEvent[],
  xOf: Map<ScoreEvent, number>,
  measureLen: number
) {
  if (![...cues, ...sung].every(e => xOf.has(e))) return
  const x = (e: ScoreEvent) => xOf.get(e) as number
  const line = [...sung].sort((a, b) => x(a) - x(b))
  const starts: number[] = []
  let time = 0
  for (const [i, e] of cues.entries()) {
    // (the notes of one chord start together)
    if (e.kind === 'note' && e.withPrevious) {
      starts.push(starts[i - 1] as number)
      continue
    }
    const before = line.filter(o => x(o) <= x(e)).at(-1)
    const after = line.find(o => x(o) > x(e))
    const from = before?.start ?? 0
    const to = after?.start ?? measureLen
    const follows = i > 0 && time >= from && time <= to
    if (!follows) {
      const near = line.reduce((a, o) => (Math.abs(x(o) - x(e)) < Math.abs(x(a) - x(e)) ? o : a))
      const share = before && after ? (x(e) - x(before)) / (x(after) - x(before)) : 1 / 2
      const between = from + Math.round((to - from) * share * 4) / 4
      time = Math.max(time, Math.abs(x(near) - x(e)) < DISPLACED ? near.start : between)
    }
    starts.push(time)
    time += e.duration
  }
  if (time > measureLen + 1e-6) return
  for (const [i, e] of cues.entries()) e.start = starts[i] as number
}

/** Chord symbols this far apart (the drawing's units: a chord's own text is about 400 wide) are on different beats */
const CHORD_APART = 100

/** Where a staff ends on the page: the end of its first line ("M0 3237 L4000 3237"); not a number if it has none */
function staffRight(staff: El): number {
  const line = String(staff.children.find(c => c.name === 'path')?.attrs.d)
  return Number(
    String(line.split('L')[1])
      .trim()
      .split(/[\s,]+/)[0]
  )
}
