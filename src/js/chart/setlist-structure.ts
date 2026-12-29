/**
 * A song's structure in a setlist (docs/RECONCILE.md, "Structures"): **a copy** of one of the song's structures in the library, the
 * order its parts are sung in, taken when a leader sets it (a song in a setlist has none until then, and is unstructured). The
 * library changing its structures later does not move it (a team has rehearsed it); the leader may edit it for this setlist, copy
 * one from the library again, or take it away.
 *
 * Kept in the setlist entry's `extra` in the Cloudflare D1 database, which an older app keeps as it came, so it needs no change to
 * the Worker. Only types are read from `song-form-document.ts`, so the setlist does not load the code that works a form out.
 */
import type { FormDocument, StructureName } from './song-form-document.ts'

export interface SetlistStructure {
  /** The parts of the song sung, by their lasting ids in its form (the chart's or the sheet's, as the structure it is a copy of), in order */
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

/** A copy of one of a song's structures in the library, by name, for a setlist; none where the song has not that one */
export function copyOfStructure(form: unknown, name: StructureName): SetlistStructure | undefined {
  const kept = form as FormDocument | null | undefined
  const structure = kept?.v === 3 ? kept.structures?.[name] : undefined
  return isSteps(structure?.steps)
    ? { steps: [...structure.steps], from: name, edited: false }
    : undefined
}

/** A setlist's structure after a leader's edit: edited where its steps are not those it had */
export function editedStructure(base: SetlistStructure, steps: string[]): SetlistStructure {
  const same = steps.length === base.steps.length && steps.every((id, i) => id === base.steps[i])
  return { ...base, steps: [...steps], edited: base.edited || !same }
}

/** A setlist structure as it came from storage or the network, or none where it is not one */
export function readStructure(value: unknown): SetlistStructure | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { steps, from, edited } = value as Record<string, unknown>
  if (!isSteps(steps) || !NAMES.includes(from as StructureName)) return undefined
  // (with what else it has: a newer app may keep more in it)
  return { ...value, steps: [...steps], from: from as StructureName, edited: edited === true }
}
