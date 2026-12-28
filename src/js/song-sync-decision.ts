/**
 * What a sync does with a song that both this device and its library have (docs/SYNC_ARCHITECTURE.md). Only the decision, from hashes: it
 * reads and writes nothing. What follows from it is done by library-song-sync.ts.
 *
 * A song has two parts, its chart and its details, and each is compared in three places: here, there (the library), and as it was when the
 * two last agreed. A part changed in one place is taken from there; one changed in both is a clash, for a person to choose.
 */
import type { LibraryClashKind } from './data-types.ts'

/** A hash that may not be known: a song that was never synced has agreed on nothing */
type MaybeHash = string | null | undefined

/** What the two last agreed on */
export interface Agreed {
  chart: MaybeHash
  details: MaybeHash
}

export interface ComparedSong {
  chart: { here: string; there: string | null }
  details: {
    here: string
    there: string
    /** Not changed since the two agreed. More than equal hashes: the way details are hashed has changed since some songs were synced */
    hereKept: boolean
    thereKept: boolean
  }
  agreed: Agreed
}

export type SongDecision =
  /** The two are the same: note that they agree */
  | { do: 'settle' }
  /** Send this device's song, with the library's details taken first if `takeDetails` */
  | { do: 'upload'; takeDetails: boolean }
  /** Take the library's details: the chart is the same */
  | { do: 'take-details' }
  /** Take the library's song, but for the details if `keepDetails`: they are this device's to send, next time */
  | { do: 'download'; keepDetails: boolean }
  /** Changed in both places: nothing is written, and a person chooses (docs/SONG_CLASH.md) */
  | { do: 'clash'; kind: LibraryClashKind; reason: string }

/**
 * What the two last agreed on, where the library may hold an upload of this device's whose answer was lost (`sent`: whether what it holds
 * was sent from here): then that is what was agreed, and what was changed here since is this device's own to send, not a clash with
 * another's edit. Null where nothing is learnt.
 */
export function agreedByUpload(
  before: Agreed,
  there: { chart: string | null; details: string },
  sent: { chart: boolean; details: boolean }
): { chart: string; details: string } | null {
  const chart = sent.chart ? there.chart : before.chart
  if (!chart || !(sent.chart || sent.details)) return null
  // (a song that has agreed on a chart has agreed on details too: they are always saved together)
  return { chart, details: sent.details ? there.details : (before.details as string) }
}

const clash = (kind: LibraryClashKind, reason: string): SongDecision => ({
  do: 'clash',
  kind,
  reason,
})

export function decideSong({ chart, details, agreed }: ComparedSong): SongDecision {
  const sameDetails = details.here === details.there
  if (chart.here === chart.there) {
    if (sameDetails) return { do: 'settle' }
    if (agreed.details === details.there) return { do: 'upload', takeDetails: false }
    if (details.hereKept) return { do: 'take-details' }
    if (details.thereKept) return { do: 'upload', takeDetails: false }
    return clash('details', 'details changed on both, chart the same')
  }

  const changedHere = Boolean(agreed.details) && !details.hereKept
  const changedThere = Boolean(agreed.details) && !details.thereKept
  const bothChanged = changedHere && changedThere && !sameDetails

  // The chart was changed here alone
  if (agreed.chart === chart.there) {
    if (!agreed.details && !sameDetails)
      return clash('details', 'chart edited here, details differ, no common details')
    if (bothChanged) return clash('details', 'chart edited here, details changed on both')
    return { do: 'upload', takeDetails: changedThere && !changedHere }
  }

  // ...or there alone
  if (agreed.chart && agreed.chart === chart.here) {
    if (bothChanged) return clash('details', 'chart taken, details changed on both')
    return { do: 'download', keepDetails: changedHere && !changedThere }
  }

  // A new device with a chart of its own, or two edits made offline
  return agreed.chart
    ? clash('chart', 'chart edited on both')
    : clash('unsynced', 'chart here never synced and differs')
}
