/**
 * A song's structure in a setlist (docs/RECONCILE.md, "Structures"): **a copy** of one of the song's structures in the library, the
 * order its sections are sung in, taken when the song is added to the setlist. The library changing its structures later does not
 * move it (a team has rehearsed it); its author may edit it for this setlist, or copy one from the library again.
 *
 * Kept in the setlist entry's `extra` in the Cloudflare D1 database, which an older app keeps as it came, so it needs no change to
 * the Worker. Only types are read from `song-form-document.ts`, so the setlist does not load the code that works a form out.
 */
import type { KeptForm, StructureName } from './song-form-document.ts'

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

/** A copy of the structure a song's form says to use (its default), or none where it has no form, or no structure to copy */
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
  const named = kept.default?.structure
  const chosen = named && NAMES.includes(named) ? kept.structures?.[named] : undefined
  const [from, structure] = isSteps(chosen?.steps)
    ? [named as StructureName, chosen]
    : (['chart', kept.structures?.chart] as const)
  if (!isSteps(structure?.steps)) return undefined
  return { steps: [...structure.steps], from, edited: false }
}

/** A setlist structure as it came from storage or the network, or none where it is not one */
export function readStructure(value: unknown): SetlistStructure | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { steps, from, edited } = value as Record<string, unknown>
  if (!isSteps(steps) || !NAMES.includes(from as StructureName)) return undefined
  return { steps: [...steps], from: from as StructureName, edited: edited === true }
}
