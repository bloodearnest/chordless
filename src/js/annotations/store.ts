/**
 * The annotations on one song of a setlist as they are kept (docs/ANNOTATIONS.md): two places, by
 * who sees them. Pure functions over those, so a page loads and saves each as it does its other
 * state and this decides what goes where. An annotation belongs to one song in one setlist.
 *
 *   shared   the setlist's entry for the song (`annotations`; synced): everyone who has the setlist
 *   private  this device, in the setlist's local state: just the user
 *
 * One that cannot be read (`isAnnotation`) is in neither what is shown nor what is edited, and stays in its list, to be sent back as it came.
 */
import type {
  AnnotationBody,
  ChartAnnotation,
  SetlistEntry,
  SharedChartAnnotation,
} from '../data-types.ts'
import { atLeast, type TeamRole } from '../spaces/team-roles.ts'
import { ulid } from '../ulid.ts'
import { isAnnotation } from './validate.ts'

/** Who sees an annotation: just the user, or everyone who has the setlist */
export type AnnotationKind = 'private' | 'shared'

/** The default for a new annotation: just the user (never shared by surprise) */
export const DEFAULT_ANNOTATION_KIND: AnnotationKind = 'private'

export interface AnnotationSources {
  shared: SharedChartAnnotation[]
  private: ChartAnnotation[]
}

export const noSources = (): AnnotationSources => ({ shared: [], private: [] })

/** Whether an annotation can be shared with everyone: the user can write the setlist, which is not a received share */
export function canShareAnnotations(
  space: { readOnly?: boolean; team?: { role: TeamRole } } | undefined,
  setlist: { received?: unknown } | undefined
): boolean {
  if (setlist?.received) return false
  if (space?.readOnly) return false
  return space?.team ? atLeast(space.team.role, 'writer') : true
}

/** Whether an annotation can be of this kind (and so be moved to it): only text can be shared, and only by one who may */
export function kindAllowed(
  kind: AnnotationKind,
  annotation: ChartAnnotation,
  mayShare: boolean
): boolean {
  return kind === 'private' || (mayShare && annotation.body.kind === 'text')
}

/** Every annotation that can be read, with the kind it is kept as (one id shows once: the shared one if there are two) */
export function allAnnotations(
  sources: AnnotationSources
): { annotation: ChartAnnotation; kind: AnnotationKind }[] {
  const seen = new Set<string>()
  const out: { annotation: ChartAnnotation; kind: AnnotationKind }[] = []
  const kinds: [ChartAnnotation[], AnnotationKind][] = [
    [sources.shared, 'shared'],
    [sources.private, 'private'],
  ]
  for (const [annotations, kind] of kinds) {
    for (const annotation of annotations) {
      if (!isAnnotation(annotation) || seen.has(annotation.id)) continue
      seen.add(annotation.id)
      out.push({ annotation, kind })
    }
  }
  return out
}

/**
 * Whether the whole song has an annotation the person can change, and so need not add another: one of their own, or, for one
 * who may share, everyone's. (Another's does not count for somebody who can only read it: they may still write their own.)
 */
export function hasSongAnnotation(sources: AnnotationSources, mayShare: boolean): boolean {
  return allAnnotations(sources).some(
    ({ annotation, kind }) =>
      annotation.anchor.kind === 'song' &&
      annotation.body.kind === 'text' &&
      (kind === 'private' || mayShare)
  )
}

/** The sources without this annotation */
export function removeAnnotation(sources: AnnotationSources, id: string): AnnotationSources {
  const isIt = (each: ChartAnnotation) => isAnnotation(each) && each.id === id
  const keep = <T extends ChartAnnotation>(annotations: T[]) =>
    annotations.some(isIt) ? annotations.filter(each => !isIt(each)) : annotations
  return { shared: keep(sources.shared), private: keep(sources.private) }
}

/**
 * The sources with this annotation kept as `kind`: added, or changed, or moved from where it was (its
 * id is kept). Throws for a kind that cannot be: a shared annotation that is not text.
 */
export function putAnnotation(
  sources: AnnotationSources,
  annotation: ChartAnnotation,
  kind: AnnotationKind
): AnnotationSources {
  if (kind === 'shared' && annotation.body.kind !== 'text') {
    throw new Error('Only text can be shared with everyone')
  }
  const without = removeAnnotation(sources, annotation.id)
  const put = { ...annotation, modified: new Date().toISOString() }
  return kind === 'shared'
    ? { ...without, shared: [...without.shared, put as SharedChartAnnotation] }
    : { ...without, private: [...without.private, put] }
}

/** The annotation with other words, and all else it has as it was (a newer app may keep more with them) */
export function withText(annotation: ChartAnnotation, text: string): ChartAnnotation {
  return { ...annotation, body: { ...annotation.body, kind: 'text', text } as AnnotationBody }
}

/** Which places differ between two states of the sources, so only those are written */
export function changedSources(
  before: AnnotationSources,
  after: AnnotationSources
): (keyof AnnotationSources)[] {
  return (Object.keys(before) as (keyof AnnotationSources)[]).filter(
    field => before[field] !== after[field]
  )
}

/** The id the entry's note has while it is only a note (`sharedAnnotations`) */
const NOTE_ID = 'entry-note'

/**
 * The annotations of a setlist's song that everyone sees: those written in the app, and the entry's own note (`notes`: what an
 * email said of the song), as one on the whole song. Not a note that an annotation of the song says already
 */
export function sharedAnnotations(
  entry: Pick<SetlistEntry, 'notes' | 'annotations'> | undefined,
  modified = ''
): SharedChartAnnotation[] {
  const annotations = entry?.annotations ?? []
  const text = entry?.notes?.trim()
  if (!text || annotations.some(each => isAnnotation(each) && each.body.text === text))
    return annotations
  const note: SharedChartAnnotation = {
    id: NOTE_ID,
    anchor: { kind: 'song' },
    body: { kind: 'text', text },
    modified,
  }
  return [note, ...annotations]
}

/**
 * A setlist entry with these shared annotations (none: the field is left off, as it is for a setlist that never had any). They
 * are all there are: its note, if it is still among them, is an annotation like the rest from now on
 */
export function withAnnotations(entry: SetlistEntry, annotations: SharedChartAnnotation[]): void {
  if (entry.notes) entry.notes = ''
  if (annotations.length)
    entry.annotations = annotations.map(each =>
      isAnnotation(each) && each.id === NOTE_ID ? { ...each, id: ulid() } : each
    )
  else delete entry.annotations
}
