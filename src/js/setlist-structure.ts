/**
 * A song's structure in a setlist (docs/RECONCILE.md, "Structures"): **a copy** of one of the song's structures in the library, the
 * order its sections are sung in, taken when a leader sets it (a song in a setlist has none until then, and is unstructured). The
 * library changing its structures later does not move it (a team has rehearsed it); the leader may edit it for this setlist, copy
 * one from the library again, or take it away.
 *
 * Kept in the setlist entry's `extra` in the Cloudflare D1 database, which an older app keeps as it came, so it needs no change to
 * the Worker. Only types are read from `song-form-document.ts`, so the setlist does not load the code that works a form out.
 */
import type { FormDocument, KeptForm, StructureName } from './song-form-document.ts'

export interface SetlistStructure {
  /** The song's sections, by their lasting ids in its form, in the order sung */
  steps: string[]
  /** Which of the song's structures it was copied from */
  from: StructureName
  /** Changed for this setlist since it was copied */
  edited: boolean
}

const NAMES: readonly StructureName[] = ['sheet', 'chart', 'edited']

const isSteps = (steps: unknown): steps is string[] =>
  Array.isArray(steps) &&
  steps.length > 0 &&
  steps.every(step => typeof step === 'string' && step !== '')

/** A copy of the structure a song's form says to use (its default), where a leader sets one, or none where it has no form, or none to copy */
export function defaultStructure(form: unknown): SetlistStructure | undefined {
  if (!form || typeof form !== 'object') return undefined
  const kept = form as KeptForm
  if (kept.v === 1) {
    const flow = kept.flow
    if (!isSteps(flow?.steps)) return undefined
    const from =
      flow.from === 'person' || flow.confirmed
        ? 'edited'
        : flow.from === 'sheet'
          ? 'sheet'
          : 'chart'
    return { steps: [...flow.steps], from, edited: false }
  }
  if (kept.v !== 2) return undefined
  const structures: Partial<FormDocument['structures']> = kept.structures ?? {}
  const named = kept.default?.structure
  const chosen = named && NAMES.includes(named) ? structures[named] : undefined
  // (where the default names a structure the song has not: the chart's, which every form has)
  const [from, steps] = isSteps(chosen?.steps)
    ? [named as StructureName, chosen.steps]
    : (['chart', structures.chart?.steps] as const)
  return isSteps(steps) ? { steps: [...steps], from, edited: false } : undefined
}

/** A copy of one of a song's structures in the library, by name, for a setlist; none where the song has not that one */
export function copyOfStructure(form: unknown, name: StructureName): SetlistStructure | undefined {
  const kept = form as FormDocument | null | undefined
  const structure = kept?.v === 2 ? kept.structures?.[name] : undefined
  return isSteps(structure?.steps)
    ? { steps: [...structure.steps], from: name, edited: false }
    : undefined
}

/** A setlist's structure after a leader's edit: edited where its steps are not those it had */
export function editedStructure(base: SetlistStructure, steps: string[]): SetlistStructure {
  const same = steps.length === base.steps.length && steps.every((id, i) => id === base.steps[i])
  return { steps: [...steps], from: base.from, edited: base.edited || !same }
}

/** A step of a song drawn in its structure's order: the chart's section (its place in the chart), and how many times in a row */
export interface DrawnStep {
  index: number
  times: number
}

/**
 * The order to draw a song in, from its structure in the setlist: each step the chart's section it is (a section the chart writes
 * more than once, the nth time it is sung its nth place in the chart, else its last), a section sung again straight after itself
 * one step with its times. Sections the chart has not (only the lead sheet's) are left out. None with no structure, no form, or
 * nothing of the chart in it: the song is drawn as its chart is written
 */
export function structureOrder(
  structure: SetlistStructure | undefined,
  form: unknown
): DrawnStep[] | null {
  const kept = form as FormDocument | null | undefined
  if (!structure || kept?.v !== 2 || !Array.isArray(kept.sections)) return null
  const places = new Map(
    kept.sections.map(section => [section.id, (section.chart ?? []).map(variant => variant.at)])
  )
  const visits = new Map<string, number>()
  const steps: DrawnStep[] = []
  let previous: string | null = null
  for (const id of structure.steps) {
    const at = places.get(id) ?? []
    if (!at.length) continue
    const last = steps.at(-1)
    // (straight after itself, the same section again: once more, and not its next place in the chart)
    if (id === previous && last) {
      last.times++
      continue
    }
    const visit = visits.get(id) ?? 0
    steps.push({ index: at[Math.min(visit, at.length - 1)] as number, times: 1 })
    visits.set(id, visit + 1)
    previous = id
  }
  return steps.length ? steps : null
}

/** A setlist structure as it came from storage or the network, or none where it is not one */
export function readStructure(value: unknown): SetlistStructure | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { steps, from, edited } = value as Record<string, unknown>
  if (!isSteps(steps) || !NAMES.includes(from as StructureName)) return undefined
  return { steps: [...steps], from: from as StructureName, edited: edited === true }
}
