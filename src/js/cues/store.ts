/**
 * The cues on one song of a setlist as they are kept (docs/CUES.md): two places, by
 * who sees them. Pure functions over those, so a page loads and saves each as it does its other
 * state and this decides what goes where. A cue belongs to one song in one setlist.
 *
 *   shared   the setlist's entry for the song (`annotations`; synced): everyone who has the setlist
 *   private  this device, in the setlist's local state: just the user
 *
 * One that cannot be read (`isCue`) is in neither what is shown nor what is edited, and stays in its list, to be sent back as it came.
 */
import type { ChartCue, CueBody, SetlistEntry, SharedChartCue } from '../data-types.ts'
import { atLeast, type TeamRole } from '../spaces/team-roles.ts'
import { ulid } from '../ulid.ts'
import { isCue } from './validate.ts'

/** Who sees a cue: just the user, or everyone who has the setlist */
export type CueKind = 'private' | 'shared'

/** The default for a new cue: just the user (never shared by surprise) */
export const DEFAULT_CUE_KIND: CueKind = 'private'

export interface CueSources {
  shared: SharedChartCue[]
  private: ChartCue[]
}

export const noSources = (): CueSources => ({ shared: [], private: [] })

/** Whether a cue can be shared with everyone: the user can write the setlist, which is not a received share */
export function canShareCues(
  space: { readOnly?: boolean; team?: { role: TeamRole } } | undefined,
  setlist: { received?: unknown } | undefined
): boolean {
  if (setlist?.received) return false
  if (space?.readOnly) return false
  return space?.team ? atLeast(space.team.role, 'writer') : true
}

/** Whether a cue can be of this kind (and so be moved to it): only text can be shared, and only by one who may */
export function kindAllowed(kind: CueKind, cue: ChartCue, mayShare: boolean): boolean {
  return kind === 'private' || (mayShare && cue.body.kind === 'text')
}

/** Every cue that can be read, with the kind it is kept as (one id shows once: the shared one if there are two) */
export function allCues(sources: CueSources): { cue: ChartCue; kind: CueKind }[] {
  const seen = new Set<string>()
  const out: { cue: ChartCue; kind: CueKind }[] = []
  const kinds: [ChartCue[], CueKind][] = [
    [sources.shared, 'shared'],
    [sources.private, 'private'],
  ]
  for (const [cues, kind] of kinds) {
    for (const cue of cues) {
      if (!isCue(cue) || seen.has(cue.id)) continue
      seen.add(cue.id)
      out.push({ cue, kind })
    }
  }
  return out
}

/** The note on the whole song, which is for everyone: it needs no other (one of the person's own, from before those were only for everyone, does not count) */
export function songNote(sources: CueSources): { cue: ChartCue; kind: CueKind } | undefined {
  return allCues(sources).find(
    ({ cue, kind }) => kind === 'shared' && cue.anchor.kind === 'song' && cue.body.kind === 'text'
  )
}

/** The sources without this cue */
export function removeCue(sources: CueSources, id: string): CueSources {
  const isIt = (each: ChartCue) => isCue(each) && each.id === id
  const keep = <T extends ChartCue>(cues: T[]) =>
    cues.some(isIt) ? cues.filter(each => !isIt(each)) : cues
  return { shared: keep(sources.shared), private: keep(sources.private) }
}

/**
 * The sources with this cue kept as `kind`: added, or changed, or moved from where it was (its
 * id is kept). Throws for a kind that cannot be: a shared cue that is not text.
 */
export function putCue(sources: CueSources, cue: ChartCue, kind: CueKind): CueSources {
  if (kind === 'shared' && cue.body.kind !== 'text') {
    throw new Error('Only text can be shared with everyone')
  }
  const without = removeCue(sources, cue.id)
  const put = { ...cue, modified: new Date().toISOString() }
  return kind === 'shared'
    ? { ...without, shared: [...without.shared, put as SharedChartCue] }
    : { ...without, private: [...without.private, put] }
}

/** The cue with other words, and all else it has as it was (a newer app may keep more with them) */
export function withText(cue: ChartCue, text: string): ChartCue {
  return { ...cue, body: { ...cue.body, kind: 'text', text } as CueBody }
}

/** Which places differ between two states of the sources, so only those are written */
export function changedSources(before: CueSources, after: CueSources): (keyof CueSources)[] {
  return (Object.keys(before) as (keyof CueSources)[]).filter(
    field => before[field] !== after[field]
  )
}

/** The id the entry's note has while it is only a note (`sharedCues`) */
const NOTE_ID = 'entry-note'

/**
 * The cues of a setlist's song that everyone sees: those written in the app, and the entry's own note (`notes`: what an
 * email said of the song), as one on the whole song. Not a note that a cue of the song says already
 */
export function sharedCues(
  entry: Pick<SetlistEntry, 'notes' | 'annotations'> | undefined,
  modified = ''
): SharedChartCue[] {
  const cues = entry?.annotations ?? []
  const text = entry?.notes?.trim()
  if (!text || cues.some(each => isCue(each) && each.body.text === text)) return cues
  const note: SharedChartCue = {
    id: NOTE_ID,
    anchor: { kind: 'song' },
    body: { kind: 'text', text },
    modified,
  }
  return [note, ...cues]
}

/**
 * A setlist entry with these shared cues (none: the field is left off, as it is for a setlist that never had any). They
 * are all there are: its note, if it is still among them, is a cue like the rest from now on
 */
export function withCues(entry: SetlistEntry, cues: SharedChartCue[]): void {
  if (entry.notes) entry.notes = ''
  if (cues.length)
    entry.annotations = cues.map(each =>
      isCue(each) && each.id === NOTE_ID ? { ...each, id: ulid() } : each
    )
  else delete entry.annotations
}
