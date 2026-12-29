/**
 * A song's form from its chart alone (`docs/RECONCILE.md`, "What the readers learnt"): the sections it has, each once, with the
 * times the chart writes one again (`Chorus 1a`, `Chorus 1b`) as variants of it; the order the chart writes them in; and a guess
 * at the order they are sung in, for a song with no lead sheet to say, which a person confirms (at import, or in a setlist).
 *
 * A chart mostly writes each section once ("Verse 1 · Chorus · Verse 2 · Bridge"), so the order written is not the order sung.
 * The guess (`guessFlow`) takes the written order and adds what it leaves out:
 *
 * - a chorus after each run of verses, where neither a chorus nor a pre-chorus is written before the next verse or bridge
 *   (with the pre-chorus before it, where the song has one). Verses written one after another are sung together:
 *   `Verse 1 · Verse 2 · Chorus · Verse 3 · Verse 4` is two verses to a chorus, and `Verse 1 · Chorus · Verse 2 · Verse 3`
 *   sings the last two together.
 * - a chorus after the last bridge, where none is written after it, before an ending, outro or tag.
 * - in a song with no chorus (a hymn, mostly), its instrumental section between each verse and the next, where nothing is
 *   written between them: `Verse 1 · Instrumental · Verse 2 · Verse 3` plays it before the third verse too.
 *
 * Measured against the order the lead sheets play (`scripts/song-form-report.ts`), on the 55 songs of the library whose sheet
 * matches the chart at every step: the same order, by kind of section, for 19 (the order written: 9), and 83 changes in all to
 * make them the sheets' (the order written: 108). Singing a lone unnumbered verse twice was tried: as many songs it put right
 * as it put wrong.
 *
 * Nothing here reads or writes stored data, and the same chart always gives the same form.
 */

import { lyricSimilarity } from '../score/score-structure.ts'
import { lyricWords } from '../utils/lyric-words.ts'
import type { ReadChart, ReadSection } from './chart-read.ts'
import type { SectionKind } from './section-label.ts'

/** How a later variant of a section is to its first */
export type Relation =
  | 'first'
  /** The same words and chords: a copy */
  | 'same'
  /** The same words, other chords (or, with no words, chords much alike) */
  | 'other-chords'
  /** Mostly the same words */
  | 'some-words'
  /** Other words, or other chords with no words: the same name, but not the same music */
  | 'other-words'

export interface Variant {
  /** The chart's sections it is: the one labelled, and those that go on from it (`~~`) */
  sections: number[]
  label: string
  /** The letter of `Chorus 1b`, if any */
  letter: string | null
  relation: Relation
}

export interface FormSection {
  /** Made from its kind and number (`chorus-1`, `verse`, `other-yoruba`): the same in the same chart */
  id: string
  kind: SectionKind
  number: number | null
  /** Its name as the chart first writes it, without a letter: `Chorus 1` */
  name: string
  /** Whether it has words to sing */
  words: boolean
  variants: Variant[]
}

export interface FormStep {
  /** A `FormSection.id` */
  section: string
  /** Which of its variants */
  variant: number
  /** Written there in the chart, or added by the guess */
  written: boolean
}

export interface ChartForm {
  sections: FormSection[]
  /** The order the chart writes its sections in */
  written: FormStep[]
  /** The order they are likely sung in (see the top of this file) */
  guess: FormStep[]
}

const wordsOf = (sections: ReadSection[]) =>
  lyricWords(
    sections
      .flatMap(section => section.lines)
      // (a chord sits in a word as often as between two: "Je[C]sus". Only a space parts words, and the end of a line)
      .map(line => line.pieces.map(piece => (piece.type === 'words' ? piece.text : '')).join(''))
      .join(' ')
      // (and SongSelect writes a word the chords split as "Je - sus": a hyphen on its own joins the two)
      .replace(/(\p{L})\s+-\s+(\p{L})/gu, '$1$2')
  )
const chordsOf = (sections: ReadSection[]) =>
  sections
    .flatMap(section => section.lines)
    .flatMap(line =>
      line.pieces.flatMap(piece =>
        piece.type === 'mark' && piece.mark.type === 'chord' ? [piece.mark.chord] : []
      )
    )

/** The words sung in a variant of a section: its sections' and those that go on from it */
export function variantWords(chart: ReadChart, variant: Variant): string[] {
  return wordsOf(variant.sections.map(i => chart.sections[i] as ReadSection))
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** Words alike enough to be the same section sung with a few words changed */
export const SOME_WORDS = 0.7

/** How a variant is to the first: by its words, then its chords */
export function relationOf(first: ReadSection[], later: ReadSection[]): Exclude<Relation, 'first'> {
  const [wordsA, wordsB] = [wordsOf(first), wordsOf(later)]
  const [chordsA, chordsB] = [chordsOf(first), chordsOf(later)]
  if (same(wordsA, wordsB)) {
    if (same(chordsA, chordsB)) return 'same'
    // (with no words, only chords say: much alike is the same music played otherwise)
    if (wordsA.length || lyricSimilarity(chordsA, chordsB) >= SOME_WORDS) return 'other-chords'
    return 'other-words'
  }
  return lyricSimilarity(wordsA, wordsB) >= SOME_WORDS ? 'some-words' : 'other-words'
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

/** Which section of the form a chart's section is: its first part's kind and number (another kind, by its name) */
function idOf(section: ReadSection): string {
  const part = section.label?.parts[0]
  // (a label that names no section, `{comment: }` or a `~~` with nothing before it to go on from, is no label)
  if (!part) return 'untitled'
  const base = part.kind === 'other' ? `other-${slug(part.name)}` : part.kind
  return part.number === null ? base : `${base}-${part.number}`
}

function nameOf(section: ReadSection): string {
  const part = section.label?.parts[0]
  if (!part) return ''
  return part.number === null ? part.name : `${part.name} ${part.number}`
}

/** The chart's sections, each with those that go on from it (`~~`), in order */
function written(chart: ReadChart): number[][] {
  const groups: number[][] = []
  chart.sections.forEach((section, i) => {
    const last = groups.at(-1)
    if (section.label?.continues && last) last.push(i)
    else groups.push([i])
  })
  return groups
}

export function chartForm(chart: ReadChart): ChartForm {
  const sections: FormSection[] = []
  const steps: FormStep[] = []
  const byId = new Map<string, FormSection>()
  for (const group of written(chart)) {
    const head = chart.sections[group[0] as number] as ReadSection
    const parts = group.map(i => chart.sections[i] as ReadSection)
    const id = idOf(head)
    const variant = {
      sections: group,
      label: head.label?.text ?? '',
      letter: head.label?.parts[0]?.variant ?? null,
    }
    let section = byId.get(id)
    if (!section) {
      section = {
        id,
        kind: head.label?.parts[0]?.kind ?? 'other',
        number: head.label?.parts[0]?.number ?? null,
        name: nameOf(head),
        words: false,
        variants: [],
      }
      byId.set(id, section)
      sections.push(section)
    }
    const first = section.variants[0]
    const relation: Relation = first
      ? relationOf(
          first.sections.map(i => chart.sections[i] as ReadSection),
          parts
        )
      : 'first'
    section.variants.push({ ...variant, relation })
    // (words that are not the song's, a singer's own over an instrumental, are none to sing)
    section.words ||= parts.some(
      part => !part.chordsOnly && part.lines.some(line => line.kind === 'sung')
    )
    steps.push({ section: id, variant: section.variants.length - 1, written: true })
  }
  return { sections, written: steps, guess: guessFlow(sections, steps) }
}

const ENDS: SectionKind[] = ['ending', 'outro', 'tag', 'vamp', 'coda']
/** The sections played between the verses of a song with no chorus */
const BETWEEN: SectionKind[] = ['instrumental', 'interlude', 'turnaround']

/** The order a song is likely sung in, from the order its chart writes its sections (see the top of this file) */
export function guessFlow(sections: FormSection[], written: FormStep[]): FormStep[] {
  const kindOf = (step: FormStep | undefined) =>
    sections.find(section => section.id === step?.section)?.kind
  const added = (step: FormStep): FormStep => ({ ...step, written: false })
  /** The section of a kind to sing after the step at a place: the last written before it, else the first after */
  const nearest = (kinds: SectionKind[], at: number) => {
    const isOne = (step: FormStep) => kinds.includes(kindOf(step) as SectionKind)
    return written.slice(0, at).findLast(isOne) ?? written.slice(at).find(isOne)
  }
  const hasChorus = sections.some(section => section.kind === 'chorus')

  const out: FormStep[] = []
  written.forEach((step, i) => {
    out.push(step)
    if (kindOf(step) !== 'verse') return
    if (kindOf(written[i + 1]) === 'verse') {
      const between = hasChorus ? undefined : nearest(BETWEEN, i)
      if (between) out.push(added(between))
      return
    }
    // (what follows the run of verses, up to the next verse or bridge: a chorus there is the chorus, and a pre-chorus there is
    // the chart writing what comes next, `Verse 1 · Pre-Chorus · Verse 2 · Pre-Chorus · Chorus`)
    for (const next of written.slice(i + 1)) {
      const kind = kindOf(next)
      if (kind === 'verse' || kind === 'bridge') break
      if (kind === 'chorus' || kind === 'pre-chorus') return
    }
    const chorus = nearest(['chorus'], i)
    if (!chorus) return
    const pre = nearest(['pre-chorus'], i)
    if (pre) out.push(added(pre))
    out.push(added(chorus))
  })

  const lastBridge = out.findLastIndex(step => kindOf(step) === 'bridge')
  if (lastBridge >= 0 && !out.slice(lastBridge).some(step => kindOf(step) === 'chorus')) {
    const chorus = out.findLast(step => kindOf(step) === 'chorus')
    if (chorus) {
      let at = out.length
      while (at > lastBridge + 1 && ENDS.includes(kindOf(out[at - 1]) as SectionKind)) at--
      out.splice(at, 0, added(chorus))
    }
  }
  return out
}
