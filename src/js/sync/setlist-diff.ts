/**
 * What differs between two versions of a setlist, in words, for a message: the songs added and
 * removed, a different order, and a song's version, key, tempo, notes, annotations or structure. Pure, so a setlist that arrives some
 * other way (a future live push from the leader) can be described the same way.
 */
import { isAnnotation } from '../annotations/validate.ts'
import type { Setlist, SetlistEntry } from '../data-types.ts'
import { setlistNote } from '../setlist/setlist-note.ts'

/** A song's notes (annotations on the whole of it) or its cues (the others) as one string, so the same ones in any order are the same */
const annotationsOf = (entry: SetlistEntry, which: 'notes' | 'cues') =>
  JSON.stringify(
    (entry.annotations ?? [])
      .filter(each => (isAnnotation(each) && each.anchor.kind === 'song') === (which === 'notes'))
      .map(each =>
        isAnnotation(each)
          ? [each.id, JSON.stringify(each.anchor), JSON.stringify(each.body)]
          : JSON.stringify(each)
      )
      .sort()
  )

/** A song's structure in the setlist (docs/RECONCILE.md, "Structures") as one string */
const structureOf = (entry: SetlistEntry) => JSON.stringify(entry.structure ?? null)

const DETAILS = ['date', 'time', 'type', 'name', 'leaderId', 'leaderName'] as const

/** A song is the same song whichever chart (variant) the setlist uses of it */
const keyOf = (entry: SetlistEntry) => entry.songId

/**
 * What `after` has that `before` does not, as short phrases: "+ Song" (added), "− Song"
 * (removed), "order changed", "Song: key G → A", "Song: 90 → 100 BPM", "Song: note changed",
 * "Song: cues changed", "Song: structure changed", "Song: version changed", "details changed", "note changed".
 * Empty if the two are the same.
 */
export function describeSetlistChange(
  before: Setlist,
  after: Setlist,
  titleOf: (entry: SetlistEntry) => string
): string[] {
  const changes: string[] = []
  const was = new Map(before.songs.map(entry => [keyOf(entry), entry]))
  const now = new Map(after.songs.map(entry => [keyOf(entry), entry]))

  for (const entry of after.songs) if (!was.has(keyOf(entry))) changes.push(`+ ${titleOf(entry)}`)
  for (const entry of before.songs) if (!now.has(keyOf(entry))) changes.push(`− ${titleOf(entry)}`)

  const common = (entries: SetlistEntry[], other: Map<string, SetlistEntry>) =>
    entries.filter(entry => other.has(keyOf(entry))).map(keyOf)
  if (common(before.songs, now).join('\n') !== common(after.songs, was).join('\n')) {
    changes.push('order changed')
  }

  for (const entry of after.songs) {
    const earlier = was.get(keyOf(entry))
    if (!earlier) continue
    // (an entry from before entries named the version says only the song)
    if (earlier.songUuid && entry.songUuid && earlier.songUuid !== entry.songUuid) {
      changes.push(`${titleOf(entry)}: version changed`)
    }
    if ((earlier.key ?? null) !== (entry.key ?? null)) {
      changes.push(`${titleOf(entry)}: key ${earlier.key ?? '—'} → ${entry.key ?? '—'}`)
    }
    if ((earlier.tempo ?? null) !== (entry.tempo ?? null)) {
      changes.push(`${titleOf(entry)}: ${earlier.tempo ?? '—'} → ${entry.tempo ?? '—'} BPM`)
    }
    if (
      (earlier.notes ?? '') !== (entry.notes ?? '') ||
      annotationsOf(earlier, 'notes') !== annotationsOf(entry, 'notes')
    ) {
      changes.push(`${titleOf(entry)}: note changed`)
    }
    if (annotationsOf(earlier, 'cues') !== annotationsOf(entry, 'cues')) {
      changes.push(`${titleOf(entry)}: cues changed`)
    }
    if (structureOf(earlier) !== structureOf(entry)) {
      changes.push(`${titleOf(entry)}: structure changed`)
    }
  }

  if (DETAILS.some(field => (before[field] ?? '') !== (after[field] ?? ''))) {
    changes.push('details changed')
  }
  if (setlistNote(before) !== setlistNote(after)) changes.push('note changed')
  return changes
}
