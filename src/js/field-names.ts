/**
 * The fields of a record in the local IndexedDB database that are called something else in everything that leaves the device: what is synced,
 * shared or put in a backup keeps the name it was released with, as older apps and files have it (docs/DATA_MODEL.md, "Names").
 */
import type { SetlistEntry, SongRecord } from './data-types.ts'

/** By the name here, the one outside */
const SONG = { versionOf: 'variantOf', versionLabel: 'variantLabel' } as const
const ENTRY = { cues: 'annotations' } as const

type Renamed<Of, Names extends Record<string, string>> = {
  [Field in keyof Of as Field extends keyof Names ? Names[Field] : Field]: Of[Field]
}
/** A song's record, and a setlist's entry, as they are named outside */
export type SongOutside<Of = SongRecord> = Renamed<Of, typeof SONG>
export type EntryOutside = Renamed<SetlistEntry, typeof ENTRY>

/** The record with its fields renamed, each where it was: the order of the fields is in a hash of some (overlay-sync.ts) */
const renamed = (record: object, names: Record<string, string>) =>
  Object.fromEntries(Object.entries(record).map(([field, value]) => [names[field] ?? field, value]))
const turned = (names: Record<string, string>) =>
  Object.fromEntries(Object.entries(names).map(([here, outside]) => [outside, here]))
const SONG_IN = turned(SONG)
const ENTRY_IN = turned(ENTRY)

export const songOutside = <Of extends object>(song: Of) => renamed(song, SONG) as SongOutside<Of>
export const songHere = <Of extends object>(song: SongOutside<Of>) => renamed(song, SONG_IN) as Of
export const entryOutside = (entry: SetlistEntry) => renamed(entry, ENTRY) as EntryOutside
export const entryHere = (entry: EntryOutside) =>
  renamed(entry, ENTRY_IN) as unknown as SetlistEntry
