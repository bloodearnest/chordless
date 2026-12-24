/**
 * A song's structures in the library (docs/RECONCILE.md, "Structures"), as a person sees and changes them: the sheet's, the chart's
 * and one a person edited, which is the default, and the changes a person makes to them (choosing the default, editing one,
 * removing the edited one). Pure: the form is read and given back, and the caller keeps it. Only types are read from
 * `song-form-document.ts`, so the library does not load the code that works a form out.
 */
import { rowNames } from './section-label.ts'
import type {
  Doubt,
  FormDocument,
  FormDocumentSection,
  SheetPart,
  StructureName,
} from './song-form-document.ts'
import { t } from './text.ts'

/**
 * A part a structure can name, the exact one sung: a place the chart writes a section, by the chart's label ("Chorus 1b"), or a row
 * of a box of the lead sheet, by the sheet's name ("CHORUS 1a"; "VERSE 2" for the second row of words of a "VERSE": `rowNames`)
 */
export interface StructureSection {
  /** The part's lasting id in the form (`ChartPart.id`, `SheetPart.id`) */
  id: string
  name: string
  /** What kind of section it is a part of (`SectionKind`: "chorus"), for its short code */
  kind?: string
}

/** A section and how many times it is sung in a row: "Chorus ×2" */
export interface Run {
  section: StructureSection
  times: number
}

export interface ShownStructure {
  name: StructureName
  /** Its steps, those of its parts that are in the form, a part sung again straight after itself one with its times */
  runs: Run[]
  /** The parts that can be added to it in an editor: the sheet's for the sheet's (or one edited from it), else the chart's */
  parts: StructureSection[]
  /** The one a leader starts from when they set the song's structure in a setlist */
  isDefault: boolean
  /** Why the sheet's is not sure (none for the chart's and the edited one) */
  why: Doubt[]
  sure: boolean
  /** The sheet's, where the sheet names no section: these are the chart's names for them */
  chartNames: boolean
}

export interface SongStructures {
  structures: ShownStructure[]
  /** A person chose the default (not this code) */
  chosen: boolean
}

const NAMES: readonly StructureName[] = ['edited', 'sheet', 'chart']

/**
 * Whether the chart's structure is offered (docs/RECONCILE.md, "Which are offered"). It is only a guess from the chart, so not where
 * the song has one from its lead sheet; but where the sheet's leaves out a section of the chart with words, only the chart's has it
 */
function offersChart({ sheet }: FormDocument['structures']): boolean {
  return !sheet || (sheet.why ?? []).includes('missing-section')
}

/** The default structure: a person's choice, where that structure is offered; else the edited one, the chart's where it is, or the sheet's */
export function defaultOf(
  structures: FormDocument['structures'],
  chosen: StructureName | null
): FormDocument['default'] {
  const chart = offersChart(structures)
  if (chosen && structures[chosen] && (chosen !== 'chart' || chart))
    return { structure: chosen, by: 'person' }
  return { structure: structures.edited ? 'edited' : chart ? 'chart' : 'sheet', by: 'code' }
}

/** The structure whose tab is chosen: that one where the song has it, else its default, else its first */
export function chosenStructure(
  shown: ShownStructure[],
  name: StructureName | null
): ShownStructure | undefined {
  return (
    shown.find(structure => structure.name === name) ??
    shown.find(structure => structure.isDefault) ??
    shown[0]
  )
}

/** A form of the version this reads (3), or none */
export function formOf(form: unknown): FormDocument | null {
  const kept = form as FormDocument | null | undefined
  return kept?.v === 3 && kept.structures?.chart && Array.isArray(kept.sections) ? kept : null
}

/** A row of a box is no step of its own: words for another row, a pickup into the next box or a lead-in to it, or a section within it */
const NOT_SUNG: ReadonlySet<SheetPart['by']> = new Set(['alternate', 'pickup', 'lead-in', 'within'])

/** The parts of a form a structure can name, the chart's and the sheet's, by their ids */
export function partsOf(kept: FormDocument): {
  chart: StructureSection[]
  sheet: StructureSection[]
  byId: Map<string, StructureSection>
} {
  const sung = (section: FormDocumentSection) =>
    section.sheet.filter(part => !NOT_SUNG.has(part.by))
  // (a box with words for more than one verse, a row each: each row by a name of its own)
  const rows = new Map<string, Set<number>>()
  for (const part of kept.sections.flatMap(sung)) {
    const box = `${part.box}:${part.name}`
    rows.set(box, (rows.get(box) ?? new Set()).add(part.row))
  }
  const rowName = (part: SheetPart, name: string) => {
    // (the chart made from the sheet has a name for each row already, and the part has that name)
    if (part.by === 'made') return name
    const all = [...(rows.get(`${part.box}:${part.name}`) as Set<number>)].sort((a, b) => a - b)
    return rowNames(name, all.length)[all.indexOf(part.row)] as string
  }
  const chart = kept.sections.flatMap(section =>
    section.chart.map(part => ({
      id: part.id,
      name: part.label || section.name,
      kind: section.kind,
    }))
  )
  const sheet = kept.sections.flatMap(section =>
    sung(section)
      .filter(part => part.sure)
      .map(part => ({
        id: part.id,
        name: rowName(part, part.name || section.name),
        kind: section.kind,
      }))
  )
  return { chart, sheet, byId: new Map([...chart, ...sheet].map(part => [part.id, part])) }
}

/** The parts of a form as they are shown: `partsOf`, and a name for the one section of a song that neither the chart nor the sheet names */
function shownPartsOf(kept: FormDocument): ReturnType<typeof partsOf> {
  const parts = partsOf(kept)
  const shown = (part: StructureSection) =>
    part.name || kept.sections.length > 1 ? part : { ...part, name: t('structure-whole-song') }
  return {
    chart: parts.chart.map(shown),
    sheet: parts.sheet.map(shown),
    byId: new Map([...parts.byId].map(([id, part]) => [id, shown(part)])),
  }
}

/**
 * The structures a song offers, by its form: the edited one first, then the sheet's, and the chart's where it is offered; none with no
 * form. The default is worked out here, not read: a form may be kept from when the chart's was the default of a song with a sheet's
 */
export function songStructures(form: unknown): SongStructures | null {
  const kept = formOf(form)
  if (!kept) return null
  const { byId } = shownPartsOf(kept)
  const byDefault = defaultOf(
    kept.structures,
    kept.default.by === 'person' ? kept.default.structure : null
  )
  const structures = NAMES.flatMap(name => {
    const structure = kept.structures[name]
    if (!structure || (name === 'chart' && !offersChart(kept.structures))) return []
    const runs = runsOf(structure.steps.flatMap(id => byId.get(id) ?? []))
    const sheet = name === 'sheet' ? kept.structures.sheet : null
    return [
      {
        name,
        runs,
        parts: partsFor(structure.steps, kept),
        isDefault: byDefault.structure === name,
        why: sheet?.why ?? [],
        sure: sheet ? sheet.sure : true,
        chartNames: sheet?.names === 'chart',
      },
    ]
  })
  return { structures, chosen: byDefault.by === 'person' }
}

/** A structure's steps (part ids) as runs of the parts of a song's form, those the form has not left out; none with no form */
export function runsFor(steps: string[], form: unknown): Run[] {
  const kept = formOf(form)
  const byId = kept ? shownPartsOf(kept).byId : new Map<string, StructureSection>()
  return runsOf(steps.flatMap(id => byId.get(id) ?? []))
}

/**
 * The parts that can be added to a structure with these steps: the sheet's where it names the sheet's parts (it is the sheet's, or
 * edited from it), else the chart's
 */
export function partsFor(steps: string[], form: unknown): StructureSection[] {
  const kept = formOf(form)
  if (!kept) return []
  const { chart, sheet } = shownPartsOf(kept)
  const sheetIds = new Set(sheet.map(part => part.id))
  return steps.some(id => sheetIds.has(id)) ? sheet : chart
}

/** Steps with whatever is sung again straight after itself, a part or several in a row, there once */
function withoutRepeats(steps: string[]): string[] {
  const once: string[] = []
  for (const step of steps) {
    once.push(step)
    for (let n = 1; n * 2 <= once.length; n++) {
      if (once.slice(-n).every((id, i) => id === once[once.length - n * 2 + i])) {
        once.splice(-n)
        break
      }
    }
  }
  return once
}

/**
 * Whether steps are in the order the lead sheet has its sections in, so that the sheet can be read with them (docs/SONG_VERSIONS.md,
 * "Sheet music and the structure"). How many times anything is repeated does not count: only the order does. A chart's part is the
 * sheet's part bound to it. Not so where the song has no structure from its sheet to compare with
 */
export function isSheetOrder(steps: string[], form: unknown): boolean {
  const kept = formOf(form)
  if (!kept?.structures.sheet) return false
  const chartPart = new Map(
    kept.sections.flatMap(section => section.sheet).map(part => [part.id, part.part])
  )
  const order = (ids: string[]) => withoutRepeats(ids.map(id => chartPart.get(id) ?? id)).join()
  return order(steps) === order(kept.structures.sheet.steps)
}

/** Runs as one line, for a summary: "Verse 1 · Chorus ×2 · Bridge" */
export function summaryOf(runs: Run[]): string {
  return runs
    .map(({ section, times }) =>
      times > 1 ? `${section.name} ${t('structure-times', { times })}` : section.name
    )
    .join(' · ')
}

/** The short codes of the kinds of section: the messages are named here, so that the catalogue can be checked against the code */
const CODE_TEXT: Record<string, Parameters<typeof t>[0]> = {
  verse: 'section-code-verse',
  'pre-chorus': 'section-code-pre-chorus',
  chorus: 'section-code-chorus',
  'post-chorus': 'section-code-post-chorus',
  bridge: 'section-code-bridge',
  intro: 'section-code-intro',
  instrumental: 'section-code-instrumental',
  interlude: 'section-code-interlude',
  turnaround: 'section-code-turnaround',
  ending: 'section-code-ending',
  outro: 'section-code-outro',
  tag: 'section-code-tag',
  vamp: 'section-code-vamp',
  riff: 'section-code-riff',
  coda: 'section-code-coda',
}

/** A section's short code: its kind's ("C"), else its name's first letter, and its number ("C1", "V2a") */
export function codeOf(section: StructureSection): string {
  const text = section.kind ? CODE_TEXT[section.kind] : undefined
  const code = text ? t(text) : (section.name.trim()[0] ?? '?').toUpperCase()
  const number = /(\d+[a-z]?)\s*$/i.exec(section.name)?.[1] ?? ''
  return `${code}${number}`
}

/** Runs as one short line, for where there is little room: "V1 P1 C ×2 B" */
export function shortSummaryOf(runs: Run[]): string {
  return runs
    .map(({ section, times }) =>
      times > 1 ? `${codeOf(section)} ${t('structure-times', { times })}` : codeOf(section)
    )
    .join(' ')
}

/** Steps as runs: a part sung again straight after itself is one, with how many times */
export function runsOf(steps: StructureSection[]): Run[] {
  const runs: Run[] = []
  for (const section of steps) {
    const last = runs.at(-1)
    if (last?.section.id === section.id) last.times++
    else runs.push({ section, times: 1 })
  }
  return runs
}

/** Runs as they are to be shown after a change: one of a section straight after another of it joined into one, and none sung no times */
export function tidyRuns(runs: Run[]): Run[] {
  return runsOf(runs.flatMap(run => Array.from({ length: run.times }, () => run.section)))
}

/** Runs as steps, the ids of their parts: each as many times as it is sung */
export function stepsOf(runs: Run[]): string[] {
  return runs.flatMap(run => Array.from({ length: run.times }, () => run.section.id))
}

/** The form with this structure as its default, chosen by a person */
export function withDefault(form: FormDocument, name: StructureName): FormDocument {
  return { ...form, default: defaultOf(form.structures, name) }
}

/**
 * The form with a structure a person edited (the parts' ids, in the order sung): the default from now on, which a form worked out
 * again keeps. `by` is who, `at` when (an ISO time)
 */
export function withEdited(
  form: FormDocument,
  steps: string[],
  { by, at }: { by?: string; at: string }
): FormDocument {
  const { byId } = partsOf(form)
  const kept = steps.filter(id => byId.has(id))
  if (!kept.length) return form
  const edited = { steps: kept, ...(by ? { by } : {}), at }
  const structures = { ...form.structures, edited }
  return { ...form, structures, default: defaultOf(structures, 'edited') }
}

/** The form without its edited structure: the default goes back to the sheet's or the chart's, as this code would choose */
export function withoutEdited(form: FormDocument): FormDocument {
  const structures = { ...form.structures, edited: null }
  const chosen = form.default.by === 'person' ? form.default.structure : null
  return { ...form, structures, default: defaultOf(structures, chosen) }
}
