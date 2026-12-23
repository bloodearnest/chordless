/**
 * The form of a song as it is kept with the song (`library_songs.form`, `SongRecord.form`): `docs/RECONCILE.md`, "Storage and sync".
 * Worked out from the song's chart and lead sheet by `chart-read.ts`, `song-form.ts` and `form-binding.ts`, and made into one JSON
 * document: the song's sections (the chart's, then those only the sheet has), each with a lasting id, which parts of the chart and the
 * lead sheet each is and how sure each binding is, the song's structures (the orders it is sung in: the sheet's, the chart's, and one a
 * person edited) and which is the default, and whether to ask "one song or two?" (`docs/RECONCILE.md`, "Structures").
 *
 * Each place the chart writes a section is a part of it with an id of its own ("Chorus 1b"), as is each row of a box of the lead
 * sheet ("CHORUS 1a"), bound to the chart's part it is: a structure's steps are the parts sung, the chart's or the sheet's, so a
 * song is drawn in it exactly, with nothing to work out again.
 *
 * Worked out again (a chart, a sheet or this code changed: `made`), a document keeps the ids of the sections and parts it had, and
 * what a person decided (an edited structure, a default chosen). Nothing here reads or writes stored data.
 */
import { readChart } from './chart-read.ts'
import { type Binding, bindMade, bindSheet } from './form-binding.ts'
import type { Score } from './score.ts'
import { landingBars, playSteps, type SheetSection, sheetSections } from './score-structure.ts'
import { boxLabel, type LabelPart, partName } from './section-label.ts'
import { namedByChart } from './sheet-names.ts'
import { chartForm, type Relation } from './song-form.ts'
import { defaultOf } from './song-structures.ts'
import { ulid } from './ulid.ts'
import { sha256Hex } from './utils/bytes.ts'

/** The version of the code that works a form out: a form made by an older one is stale, and is worked out again */
export const FORM_VERSION = 10

/**
 * A place the chart writes a section: "Chorus 1b". `at` is the chart's sections it is (`ReadChart.sections`, the same places as
 * `ParsedChart.sections`): the one labelled and those that go on from it (`~~`)
 */
export interface ChartPart {
  id: string
  label: string
  at: number[]
  relation: Relation
}

/** A part of the lead sheet: a row of words under a boxed section of it, and the chart's part it is bound to */
export interface SheetPart {
  id: string
  box: number
  /** The box's name on the sheet ("CHORUS 1a"; "" for one with none); for a box named for two sections, the one this is ("TURNAROUND"); for a section made from it, the section's */
  name: string
  row: number
  /** The chart's part (`ChartPart.id`) it is; null for one the chart has not (an intro only the sheet has), or one not placed */
  part: string | null
  by: Binding['by'] | 'person'
  sure: boolean
}

export interface FormDocumentSection {
  id: string
  kind: string
  /** As the chart first writes it ("Chorus 1"), or the sheet's box for one only the sheet has */
  name: string
  words: boolean
  /** The places the chart writes it, in order, the first first; how each is to the first (`relation`) */
  chart: ChartPart[]
  /** The parts of the lead sheet that are it */
  sheet: SheetPart[]
}

/** Why the sheet's structure is not sure: a case the reading is known to get wrong, or one it cannot check */
export type Doubt =
  /** A 1st ending marked on its first bar only, before the repeat sign (Hungry) */
  | 'ending-mark'
  /** A section of the chart with words that the structure never sings */
  | 'missing-section'

/**
 * A structure: the order a song is sung in, each step the exact part sung, by its id: the chart's parts (`ChartPart.id`) for the
 * chart's structure, the sheet's (`SheetPart.id`) for the sheet's; an edited one, those of the one it was edited from
 */
export interface Structure {
  steps: string[]
}

export type StructureName = 'sheet' | 'chart' | 'edited'

export interface FormDocument {
  v: 3
  made: { chart: string; sheet: string | null; by: number }
  sections: FormDocumentSection[]
  /** Rows of the sheet bound to no section, and not sure of one: what a person is to place */
  unplaced: SheetPart[]
  structures: {
    /**
     * The order the lead sheet plays, its parts: none with no sheet, or a go bound to no part sure. `names`: the sheet names no
     * section, and its parts are where the chart's are on it, by the chart's names (`namedByChart`)
     */
    sheet: (Structure & { sure: boolean; why?: Doubt[]; names?: 'chart' }) | null
    /** The guess from the chart, its parts */
    chart: Structure
    /** One a person set in the library: kept when the form is worked out again */
    edited: (Structure & { by?: string; at?: string }) | null
  }
  /** The structure a setlist uses where it chooses none: chosen by a person, or by this code */
  default: { structure: StructureName; by: 'code' | 'person' }
  split: null | { why: 'detector' | 'key' | 'little-bound' }
}

/** What the difference detector found, as the song keeps it (`SongRecord.detection`): only what is read here */
interface Detection {
  key?: boolean | null
  sections?: { differences: number }[]
  sheetSections?: { differences: number }[]
}

/** Whether a form was worked out from these, by this code: if not, it is stale */
export async function isCurrent(
  form: FormDocument | null | undefined,
  chordpro: string,
  musicxml: string | null
): Promise<boolean> {
  if (!form || form.v !== 3 || form.made.by !== FORM_VERSION) return false
  if (form.made.chart !== (await sha256Hex(chordpro))) return false
  return form.made.sheet === (musicxml === null ? null : await sha256Hex(musicxml))
}

/** Keys for the parts of a form, the same each time it is worked out from the same chart and sheet: their ids are kept by them */
const sectionKey = (section: Pick<FormDocumentSection, 'kind' | 'name'>, sheetOnly: boolean) =>
  `${sheetOnly ? 'sheet:' : ''}${section.kind}:${section.name.toLowerCase()}`
const chartKey = (section: string, label: string) => `${section}/${label.toLowerCase()}`
// (by its box: a sheet that changes is read again, its structure with it)
const sheetKey = ({ box, name, row, by }: Pick<SheetPart, 'box' | 'name' | 'row' | 'by'>) =>
  `box:${box}:${name.toLowerCase()}:${row}:${by}`

/** Lasting ids: the id the form had for a key (the nth it had, the nth time the key comes), else a new one */
function lastingIds(previous: FormDocument | null, now?: number): (key: string) => string {
  const kept = new Map<string, string[]>()
  const add = (key: string, id: string) => kept.set(key, [...(kept.get(key) ?? []), id])
  for (const section of previous?.sections ?? []) {
    const key = sectionKey(section, section.chart.length === 0)
    add(key, section.id)
    for (const part of section.chart) add(chartKey(key, part.label), part.id)
    for (const part of section.sheet) add(sheetKey(part), part.id)
  }
  if (previous) for (const part of previous.unplaced) add(sheetKey(part), part.id)
  const used = new Map<string, number>()
  return key => {
    const n = used.get(key) ?? 0
    used.set(key, n + 1)
    return kept.get(key)?.[n] ?? ulid(now)
  }
}

/**
 * The form of a song, from its chart, its lead sheet (the score read from it and the MusicXML kept of it) and what the detector
 * found; `previous`, the form it had, gives the ids of the sections and parts that are still there and what a person decided
 */
export async function formDocument(
  chordpro: string,
  sheet: { score: Score; musicxml: string } | null,
  options: { detection?: Detection | null; previous?: FormDocument | null; now?: number } = {}
): Promise<FormDocument> {
  const chart = readChart(chordpro)
  const form = chartForm(chart)
  // (a sheet that names no section is read with the chart's names over them, where the chart's words place them)
  const score = sheet && namedByChart(sheet.score, chordpro)
  const made = score && bindMade(chart, form, score)
  const bindings = made ?? (score ? bindSheet(chart, form, score) : [])
  const boxes = score ? sheetSections(score) : []
  // (a form of an older version keeps nothing: its structures named sections, not the parts sung)
  const previous = options.previous?.v === 3 ? options.previous : null
  const idFor = lastingIds(previous, options.now)
  const boxName = (box: number) => (boxes[box] as SheetSection).name

  // The chart's sections, each with the places the chart writes it (its variants): a part each
  /** The section of the document each part is of, by the part's id */
  const home = new Map<string, FormDocumentSection>()
  const partIds = new Map<string, string>()
  // (a binding to a section names its variant: `Binding.variant` is null only with no section)
  const chartPart = (section: string, variant: number | null) =>
    partIds.get(`${section}:${variant}`) as string
  const byFormId = new Map<string, FormDocumentSection>()
  const sections: FormDocumentSection[] = form.sections.map(section => {
    const key = sectionKey(section, false)
    const made: FormDocumentSection = {
      id: idFor(key),
      kind: section.kind,
      name: section.name,
      words: section.words,
      chart: [],
      sheet: [],
    }
    made.chart = section.variants.map((variant, v) => {
      const id = idFor(chartKey(key, variant.label))
      partIds.set(`${section.id}:${v}`, id)
      home.set(id, made)
      return { id, label: variant.label, at: [...variant.sections], relation: variant.relation }
    })
    byFormId.set(section.id, made)
    return made
  })

  // The sheet's parts, each a row of a box, bound to the chart's part it is; a part only the sheet has, bound sure to no part of the
  // chart, is of a section of its own, one for each box name
  const place = (part: SheetPart, section: FormDocumentSection) => {
    section.sheet.push(part)
    home.set(part.id, section)
  }
  const partOf = new Map<Binding, SheetPart>()
  const sheetOnly = new Map<string, FormDocumentSection>()
  const unplaced: SheetPart[] = []
  const labelOf = ({ section, variant }: Binding) => {
    const { chart: places } = byFormId.get(section as string) as FormDocumentSection
    return (places[variant as number] as ChartPart).label
  }
  for (const binding of bindings) {
    // (made from the sheet: as the chart's own section is labelled)
    const name = binding.by === 'made' ? labelOf(binding) : boxName(binding.box)
    const part: SheetPart = {
      id: idFor(sheetKey({ ...binding, name })),
      box: binding.box,
      name,
      row: binding.row,
      part: binding.section === null ? null : chartPart(binding.section, binding.variant),
      by: binding.by,
      sure: binding.sure,
    }
    partOf.set(binding, part)
    if (binding.section !== null) {
      place(part, byFormId.get(binding.section) as FormDocumentSection)
      continue
    }
    if (!binding.sure) {
      unplaced.push(part)
      continue
    }
    // (bound sure to nothing: an intro, or a box named for a kind the chart does not have)
    const kind = binding.by === 'intro' ? 'intro' : (boxLabel(name).parts[0] as LabelPart).kind
    const key = sectionKey({ kind, name }, true)
    let section = sheetOnly.get(key)
    if (!section) {
      section = { id: idFor(key), kind, name, words: false, chart: [], sheet: [] }
      sheetOnly.set(key, section)
      sections.push(section)
    }
    place(part, section)
  }

  // The order sung: the chart's guess, its parts; the sheet's, played through its parts, where every step of it is bound
  const chartStructure: Structure = {
    steps: form.guess.map(step => chartPart(step.section, step.variant)),
  }
  const partOfRow = (box: number, row: number) => {
    // (a go names a row the box has: goesOf counts them from its bindings)
    const binding = bindings.find(each => each.box === box && each.row === row) as Binding
    return binding.sure ? (partOf.get(binding) as SheetPart) : null
  }
  /** A box named for two sections, sung as the other one: a part of its own, bound by the name */
  const named = new Map<string, SheetPart>()
  const namedPart = (of: SheetPart, label: LabelPart, target: string) => {
    const key = `${of.box}:${of.row}:${target}`
    let part = named.get(key)
    if (!part) {
      const name = partName(label)
      part = {
        id: idFor(sheetKey({ box: of.box, name, row: of.row, by: 'name' })),
        box: of.box,
        name,
        row: of.row,
        part: target,
        by: 'name',
        sure: true,
      }
      named.set(key, part)
      place(part, home.get(target) as FormDocumentSection)
    }
    return part
  }
  let sheetStructure: FormDocument['structures']['sheet'] = null
  // (a sheet that names no sections, with every section within one box, does not say the order; one of a chart with one section,
  // All Hail The Lamb's, has no other to say)
  const names = boxes.filter(box => box.name && box.name !== 'CODA').length
  const single = boxes.length === 1 && form.sections.length === 1
  if (score && (names > 0 || single)) {
    const kinds = new Map(form.sections.map(section => [section.id, section.kind]))
    const closes = (box: number) =>
      bindings.some(
        binding =>
          binding.box === box &&
          binding.section !== null &&
          ['ending', 'outro', 'tag', 'coda'].includes(kinds.get(binding.section) as string)
      )
    const doubts = new Set<Doubt>()
    // (a box of a chart made from the sheet that no section is of any more: a person took it out)
    const goes = goesOf(score, bindings, closes).filter(go =>
      bindings.some(binding => binding.box === go.box)
    )
    // (a box named for two sections, bound to one, "INTRO / TURNAROUND": the first time the sheet comes to it is the first, each
    // time after, from other boxes, the next (God Is Able's turnaround is its intro's box, gone back to by a D.C.))
    const visits = new Map<number, number>()
    const sung = goes.map((go, k) => {
      const part = partOfRow(go.box, go.row)
      const first = goes[k - 1]?.box !== go.box
      const visit = (visits.get(go.box) ?? 0) + (first ? 1 : 0)
      visits.set(go.box, visit)
      const labels = boxLabel(boxName(go.box)).parts
      const mine = bindings.filter(
        binding =>
          binding.box === go.box &&
          binding.section !== null &&
          !['pickup', 'alternate', 'within'].includes(binding.by)
      )
      // (a chart made from the sheet has a section for each already, or one that is both)
      if (part === null || made || labels.length < 2 || new Set(mine.map(b => b.section)).size > 1)
        return part
      const label = labels[Math.min(visit, labels.length) - 1] as LabelPart
      const section = form.sections.find(
        each => each.kind === label.kind && (label.number === null || each.number === label.number)
      )
      if (!section) return part
      const variant = Math.max(
        0,
        section.variants.findIndex(each => each.letter === label.variant)
      )
      const target = chartPart(section.id, variant)
      return target === part.part ? part : namedPart(part, label, target)
    })
    // (a section with words sung again straight after itself is a step again: shown as one, with how many times, "Chorus ×2"; one
    // without words, an intro or an instrumental, is played as long as it is played, and is one step however many times its music
    // repeats, the owner: the times that matter are the sung ones)
    // (two boxes of it in a row, Shout Of The King's two INSTRUMENTAL boxes, are one step too: the first. A chart made from the sheet
    // has a section for each, and both are played)
    const sectionOf = (part: SheetPart | null) => (part ? home.get(part.id) : undefined)
    const steps = sung.filter((part, k) => {
      const section = sectionOf(part)
      if (k === 0 || part === null) return true
      if (section?.words) return true
      const before = sung[k - 1] as SheetPart | null
      return made ? part.id !== before?.id : section !== sectionOf(before)
    })
    if (steps.length && steps.every(part => part !== null)) {
      for (const doubt of readingDoubts(score)) doubts.add(doubt)
      // (every section of the chart with words is sung: in a step, or within a box the structure sings)
      const singing = new Set(steps.map(part => home.get(part.id)))
      const within = new Set(
        sections.filter(section => section.sheet.some(part => part.by === 'within'))
      )
      if (
        sections.some(
          section =>
            section.chart.length && section.words && !singing.has(section) && !within.has(section)
        )
      )
        doubts.add('missing-section')
      const why = [...doubts].sort()
      const ids = steps.map(part => part.id)
      sheetStructure = {
        steps: ids,
        sure: !why.length,
        ...(why.length ? { why } : {}),
        ...(score === sheet?.score ? {} : { names: 'chart' }),
      }
    }
  }
  // (a structure a person edited is theirs: kept, as far as its parts are still there)
  const known = new Set(home.keys())
  let edited: FormDocument['structures']['edited'] = null
  if (previous?.structures.edited) {
    const steps = previous.structures.edited.steps.filter(id => known.has(id))
    if (steps.length) edited = { ...previous.structures.edited, steps }
  }
  const structures: FormDocument['structures'] = {
    sheet: sheetStructure,
    chart: chartStructure,
    edited,
  }
  // (the default: a person's choice, where that structure is still there; else the edited, the sheet's where it is sure, the chart's)
  const chosen = previous?.default.by === 'person' ? previous.default.structure : null

  return {
    v: 3,
    made: {
      chart: await sha256Hex(chordpro),
      sheet: sheet ? await sha256Hex(sheet.musicxml) : null,
      by: FORM_VERSION,
    },
    sections,
    unplaced,
    structures,
    default: defaultOf(structures, chosen),
    split: splitOf(sections, options.detection ?? null, Boolean(sheet), names >= 2),
  }
}

/** A repeat that plays this much of its box, or more, is the box sung again; less is a phrase repeated inside it */
const WHOLE = 0.75

/**
 * The goes through the sheet's boxes, in the order it plays them: a box is sung once each time the sheet comes to it from another, and
 * again for a repeat of the whole of it (or of any of it, where it has words for more than one verse); a repeat of part of it (a
 * phrase played twice, a vamp), and what follows a repeat in it, are the same go. A box with words for more than one verse, a row each, takes its next row each go (There Is A Day sings its third verse
 * after the chorus, back at the top: the pass of the repeat is 1 again, the row is the third). A lead-in is part of what it leads into.
 */
export function goesOf(
  score: Score,
  bindings: Binding[],
  closes: (box: number) => boolean
): { box: number; row: number }[] {
  const boxes = sheetSections(score)
  const leadIns = new Set(
    bindings.filter(binding => binding.by === 'lead-in').map(binding => binding.box)
  )
  // (a row of alternative words, or a pickup into the next box, is no verse to sing)
  const verses = (box: number) => {
    const sung = bindings
      .filter(
        binding =>
          binding.box === box &&
          binding.by !== 'alternate' &&
          binding.by !== 'pickup' &&
          binding.by !== 'within'
      )
      .map(binding => binding.row)
    return sung.length ? [...new Set(sung)].sort((a, b) => a - b) : [0]
  }
  const rows = (box: number) => verses(box).length
  /** The row a box sings the nth time: its last, once each has been sung */
  const rowAt = (box: number, times: number) =>
    verses(box)[Math.min(times, rows(box) - 1)] as number
  const landings = new Set(landingBars(score.measures))
  const sung = new Map<number, number>()
  const goes: { box: number; row: number }[] = []
  let last = null as { box: number; pass: number } | null
  for (const step of playSteps(score)) {
    if (leadIns.has(step.section)) continue
    const box = boxes[step.section] as SheetSection
    const played = step.spans.reduce((sum, [from, to]) => sum + to - from, 0)
    const whole = played >= WHOLE * (box.to - box.from)
    // (in a box with words for more than one verse, a repeat of any of it is the next verse: Way Maker's VERSE 2 & 3)
    const again =
      last?.box === step.section && step.pass > last.pass && (whole || rows(step.section) > 1)
    // (a jump that lands partway into a box, its segno on the pickup bar or its coda in the box's last bars, playing less of it than a
    // go: those bars lead into the next box, or end the song, and are no go of this one (God Is Able's segno is on its VERSE's last
    // bar))
    // (a step plays at least one span)
    const at = (step.spans[0] as [number, number])[0]
    if (last?.box !== step.section && at > box.from && landings.has(at) && !whole) {
      last = { box: step.section, pass: step.pass }
      continue
    }
    if (last?.box !== step.section || again) {
      const times = sung.get(step.section) ?? 0
      sung.set(step.section, times + 1)
      goes.push({ box: step.section, row: rowAt(step.section, times) })
    }
    last = { box: step.section, pass: step.pass }
  }
  // (a hymn: one verse of music with every verse's words under it and no repeat sign, so the sheet plays it once. It is sung round
  // again, from that box, for each row it has not sung: How Great Thou Art's four verses, each with its chorus)
  // (an ending, outro, tag or coda is sung once, after the last round)
  // (every box a go is of has been sung)
  const left = (box: number) => rows(box) - (sung.get(box) as number)
  const from = goes.findIndex(go => left(go.box) > 0)
  if (from < 0) return goes
  const end = goes.findIndex((go, i) => i > from && closes(go.box))
  const round = goes.slice(from, end < 0 ? goes.length : end)
  const closing = end < 0 ? [] : goes.slice(end)
  const sungThrough = goes.slice(0, end < 0 ? goes.length : end)
  for (let more = Math.max(...round.map(go => left(go.box))); more > 0; more--)
    for (const go of round) {
      const times = sung.get(go.box) as number
      sung.set(go.box, times + 1)
      sungThrough.push({ box: go.box, row: rowAt(go.box, times) })
    }
  return [...sungThrough, ...closing]
}

/**
 * What in the sheet's reading makes its structure not sure: a 1st ending marked on its first bar only, with more bars before the
 * repeat sign it goes back from (`ending-mark`)
 */
function readingDoubts(score: Score): Doubt[] {
  const ms = score.measures
  const doubts: Doubt[] = []
  // (an ending that stops at a plain barline, then bars with no ending up to a repeat sign, then the next ending: Hungry's 1st ending
  // is marked over its first bar only)
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]
    if (!m?.ending || ms[i + 1]?.ending || m.barline !== 'single') continue
    let k = i + 1
    while (k < ms.length && !ms[k]?.ending && ms[k]?.barline !== 'repeat-end') k++
    if (ms[k]?.barline === 'repeat-end' && !ms[k]?.ending && ms[k + 1]?.ending) {
      doubts.push('ending-mark')
      break
    }
  }
  return doubts
}

/**
 * Whether to ask "one song or two?" of a chart and a lead sheet (`docs/RECONCILE.md`, decision 5): the detector found a difference,
 * they are in other keys, or less than half the chart's sections with words are bound
 */
function splitOf(
  sections: FormDocumentSection[],
  detection: Detection | null,
  hasSheet: boolean,
  /** Whether the sheet names its sections: one that names none (Our God He Reigns) binds little by name, and is no other song */
  named: boolean
): FormDocument['split'] {
  if (!hasSheet) return null
  if (detection?.key === false) return { why: 'key' }
  if (
    [...(detection?.sections ?? []), ...(detection?.sheetSections ?? [])].some(
      each => each.differences > 0
    )
  )
    return { why: 'detector' }
  const sung = sections.filter(section => section.chart.length && section.words)
  const bound = sung.filter(section => section.sheet.some(part => part.sure))
  return named && sung.length && bound.length * 2 < sung.length ? { why: 'little-bound' } : null
}
