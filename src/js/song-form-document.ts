/**
 * The form of a song as it is kept with the song (`library_songs.form`, `SongRecord.form`): `docs/RECONCILE.md`, "Storage and sync".
 * Worked out from the song's chart and lead sheet by `chart-read.ts`, `song-form.ts` and `form-binding.ts`, and made into one JSON
 * document: the song's sections (the chart's, then those only the sheet has), each with a lasting id, which parts of the chart and the
 * lead sheet each is and how sure each binding is, the order sung, and whether to ask "one song or two?".
 *
 * Worked out again (a chart, a sheet or this code changed: `made`), a document keeps the ids of the sections it had, and what a
 * person decided (an order confirmed). Nothing here reads or writes stored data.
 */
import { type LabelPart, readChart } from './chart-read.ts'
import { type Binding, bindSheet, boxLabel } from './form-binding.ts'
import type { Score } from './score.ts'
import { playSteps, type SheetSection, sheetSections } from './score-structure.ts'
import { chartForm, type Relation } from './song-form.ts'
import { ulid } from './ulid.ts'
import { sha256Hex } from './utils/bytes.ts'

/** The version of the code that works a form out: a form made by an older one is stale, and is worked out again */
export const FORM_VERSION = 2

/** A part of the lead sheet bound to a section: a row of words under a boxed section of it */
export interface SheetPart {
  box: number
  /** The box's name on the sheet ("CHORUS 1a"; "" for one with none) */
  name: string
  row: number
  by: Binding['by'] | 'person'
  sure: boolean
}

export interface FormDocumentSection {
  id: string
  kind: string
  /** As the chart first writes it ("Chorus 1"), or the sheet's box for one only the sheet has */
  name: string
  words: boolean
  /** Its variants in the chart: the label, the place of the chart's section (`ReadChart.sections`), and how it is to the first */
  chart: { label: string; at: number; relation: Relation }[]
  sheet: SheetPart[]
}

export interface FormDocument {
  v: 1
  made: { chart: string; sheet: string | null; by: number }
  sections: FormDocumentSection[]
  /** Rows of the sheet bound to no section, and not sure of one: what a person is to place */
  unplaced: SheetPart[]
  flow: { steps: string[]; from: 'sheet' | 'guess' | 'person'; confirmed: boolean }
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
  if (!form || form.v !== 1 || form.made.by !== FORM_VERSION) return false
  if (form.made.chart !== (await sha256Hex(chordpro))) return false
  return form.made.sheet === (musicxml === null ? null : await sha256Hex(musicxml))
}

/** A key for a section of the form, the same each time it is worked out from the same parts: its ids are kept by it */
const keyOf = (section: Pick<FormDocumentSection, 'kind' | 'name'>, sheetOnly: boolean) =>
  `${sheetOnly ? 'sheet:' : ''}${section.kind}:${section.name.toLowerCase()}`

/**
 * The form of a song, from its chart, its lead sheet (the score read from it and the MusicXML kept of it) and what the detector
 * found; `previous`, the form it had, gives the ids of the sections that are still there and what a person decided
 */
export async function formDocument(
  chordpro: string,
  sheet: { score: Score; musicxml: string } | null,
  options: { detection?: Detection | null; previous?: FormDocument | null; now?: number } = {}
): Promise<FormDocument> {
  const chart = readChart(chordpro)
  const form = chartForm(chart)
  const bindings = sheet ? bindSheet(chart, form, sheet.score) : []
  const boxes = sheet ? sheetSections(sheet.score) : []
  const previous = options.previous ?? null
  const kept = new Map(
    (previous?.sections ?? []).map(section => [
      keyOf(section, section.chart.length === 0),
      section.id,
    ])
  )
  const used = new Set<string>()
  const idFor = (key: string) => {
    const id = kept.get(key)
    if (id && !used.has(id)) {
      used.add(id)
      return id
    }
    return ulid(options.now)
  }
  const part = (binding: Binding): SheetPart => ({
    box: binding.box,
    name: (boxes[binding.box] as SheetSection).name,
    row: binding.row,
    by: binding.by,
    sure: binding.sure,
  })

  const ids = new Map<string, string>()
  const sections: FormDocumentSection[] = form.sections.map(section => {
    const id = idFor(keyOf(section, false))
    ids.set(section.id, id)
    return {
      id,
      kind: section.kind,
      name: section.name,
      words: section.words,
      chart: section.variants.map(variant => ({
        label: variant.label,
        at: variant.sections[0] as number,
        relation: variant.relation,
      })),
      sheet: bindings.filter(binding => binding.section === section.id).map(part),
    }
  })
  // (a part only the sheet has, bound sure to no section of the chart: a section of its own, one for each box name)
  const sheetOnly = new Map<string, FormDocumentSection>()
  const unplaced: SheetPart[] = []
  for (const binding of bindings) {
    if (binding.section !== null) continue
    if (!binding.sure) {
      unplaced.push(part(binding))
      continue
    }
    const name = (boxes[binding.box] as SheetSection).name
    // (bound sure to nothing: an intro, or a box named for a kind the chart does not have)
    const kind = binding.by === 'intro' ? 'intro' : (boxLabel(name).parts[0] as LabelPart).kind
    const key = keyOf({ kind, name }, true)
    let section = sheetOnly.get(key)
    if (!section) {
      section = { id: idFor(key), kind, name, words: false, chart: [], sheet: [] }
      sheetOnly.set(key, section)
      sections.push(section)
    }
    section.sheet.push(part(binding))
  }

  // The order sung: the sheet's, played through its bindings, where every step of it is bound; else the guess from the chart
  const sectionOfRow = (box: number, row: number) => {
    const rows = bindings.filter(binding => binding.box === box)
    // (a go names a row the box has: goesOf counts them from its bindings)
    const binding = rows.find(each => each.row === row) as Binding
    if (!binding.sure) return null
    if (binding.section !== null) return ids.get(binding.section) as string
    return sections.find(
      section => section.chart.length === 0 && section.sheet.some(each => each.box === box)
    )?.id as string
  }
  let flow: FormDocument['flow'] = {
    steps: form.guess.map(step => ids.get(step.section) as string),
    from: 'guess',
    confirmed: false,
  }
  // (a sheet that names no sections, as Our God He Reigns' (its every section within one box), does not say the order: the guess does)
  const names = boxes.filter(box => box.name && box.name !== 'CODA').length
  if (sheet && names > 0) {
    const kinds = new Map(form.sections.map(section => [section.id, section.kind]))
    const closes = (box: number) =>
      bindings.some(
        binding =>
          binding.box === box &&
          binding.section !== null &&
          ['ending', 'outro', 'tag', 'coda'].includes(kinds.get(binding.section) as string)
      )
    const steps = goesOf(sheet.score, bindings, closes).map(go => sectionOfRow(go.box, go.row))
    if (steps.length && steps.every(id => id !== null))
      flow = { steps: steps as string[], from: 'sheet', confirmed: false }
  }
  // (an order a person set, or confirmed, is theirs: kept, as far as its sections are still there)
  const known = new Set(sections.map(section => section.id))
  if (previous && (previous.flow.from === 'person' || previous.flow.confirmed)) {
    const steps = previous.flow.steps.filter(id => known.has(id))
    if (steps.length) flow = { ...previous.flow, steps }
  }

  return {
    v: 1,
    made: {
      chart: await sha256Hex(chordpro),
      sheet: sheet ? await sha256Hex(sheet.musicxml) : null,
      by: FORM_VERSION,
    },
    sections,
    unplaced,
    flow,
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
  const rows = (box: number) =>
    Math.max(
      1,
      ...bindings
        .filter(
          binding =>
            binding.box === box &&
            binding.by !== 'alternate' &&
            binding.by !== 'pickup' &&
            binding.by !== 'within'
        )
        .map(binding => binding.row + 1)
    )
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
    if (last?.box !== step.section || again) {
      const times = sung.get(step.section) ?? 0
      sung.set(step.section, times + 1)
      goes.push({ box: step.section, row: Math.min(times, rows(step.section) - 1) })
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
      sungThrough.push({ box: go.box, row: Math.min(times, rows(go.box) - 1) })
    }
  return [...sungThrough, ...closing]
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
