/**
 * What a change that another device made to the setlist means for the page that is showing it (docs/STATE.md): where the song being viewed is
 * now, and whether the songs' charts can stay, as only their keys are others. Pure: the page does what follows from it.
 */
import type { Setlist, SetlistEntry } from '../data-types.ts'
import { setlistContentHash } from '../sync/setlist-hash.ts'

/**
 * Where the song viewed at `index` of `before` is in `now`, or -1 where it has gone, or none was viewed. A song that is there more than once
 * is the same one of them, counted from the start, or the last there is
 */
export function placeOfViewed(before: SetlistEntry[], index: number, now: SetlistEntry[]): number {
  const viewed = before[index]
  if (!viewed) return -1
  const isIt = ({ songId }: SetlistEntry) => songId === viewed.songId
  const nth = before.slice(0, index).filter(isIt).length
  const places = now.flatMap((entry, place) => (isIt(entry) ? [place] : []))
  return places[Math.min(nth, places.length - 1)] ?? -1
}

/**
 * The places of the songs whose keys changed, where that is all that did: with the keys put back it is the setlist it was. Null where
 * anything else is another, or cannot be told: a song added for the person alone is not in the hash
 */
export function onlyKeysChanged(before: Setlist, latest: Setlist): number[] | null {
  const keys = latest.songs.flatMap(({ key }, i) => (key !== before.songs[i]?.key ? [i] : []))
  if (!keys.length || [...before.songs, ...latest.songs].some(entry => entry.local)) return null
  const songs = latest.songs.map((entry, i) => ({ ...entry, key: before.songs[i]?.key ?? null }))
  return setlistContentHash({ ...latest, songs }) === setlistContentHash(before) ? keys : null
}
