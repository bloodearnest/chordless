/** Change a song that is in the library: its chart, its range, its form, which of its versions is the default */
import { keyOfChart } from '../chart/chart-details.ts'
import { chartFields } from '../chart/chart-fields.ts'
import { withoutRange, withRange } from '../chart/chart-range.ts'
import { ChordProParser } from '../chart/parser.ts'
import type { FormDocument } from '../chart/song-form-document.ts'
import { formOf } from '../chart/song-structures.ts'
import type { NoteRange } from '../chart/voice-range.ts'
import type { SetlistEntry, SongInput, SongRecord } from '../data-types.ts'
import { type ChordlessDB, NO_CHANGE } from '../db.ts'
import { libraryKey, libraryTempo } from '../setlist/setlist-entry.ts'
import { hashText } from '../utils/hash.ts'
import { addChart } from './song-add.ts'
import { identityOver, moveToIdentity } from './song-identity.ts'
import { defaultDB } from './song-read.ts'
import { songSource } from './song-source.ts'
import { versionForEntry } from './song-usage.ts'

/**
 * Replace a song's chart with new content, e.g. a fresh import of the same
 * song. The song keeps its identity (uuid, id, title, version and server
 * fields); the fields that come from the chart are updated. Sync sees the
 * changed chart and uploads it.
 *
 * @param songUuid - UUID of the song to overwrite
 * @param chordproContent - The new ChordPro content
 * @param db - Optional database instance (uses the default space's if not provided)
 * @returns The updated song
 */
export async function overwriteSong(
  songUuid: string,
  chordproContent: string,
  db: ChordlessDB | null = null
): Promise<SongRecord> {
  const database = db ?? (await defaultDB())

  const song = await database.getSong(songUuid)
  if (!song) {
    throw new Error(`Song not found: ${songUuid}`)
  }
  const chordpro = await database.getChordPro(song.chordproFileId)
  const now = new Date().toISOString()
  const contentHash = hashText(chordproContent)

  await database.saveChordPro({
    ...chordpro,
    id: song.chordproFileId,
    content: chordproContent,
    contentHash,
    modifiedDate: now,
  })

  const updated: SongInput = {
    ...song,
    ...chartFields(new ChordProParser().parse(chordproContent).metadata),
    contentHash,
    modifiedDate: now,
  }
  return database.saveSong(updated)
}

/**
 * Set a song's melody range in its chart, or take it out (null): the `{x_chordless_range:}` line
 * (docs/RANGE.md). The range is in the chart's own key. A chart with no `{key:}` is given the
 * record's, which the range is then in.
 *
 * Only the chart's text changes (and its hash and date, for sync to see): not the record's key or
 * tempo, which overwriteSong takes back from the chart, and a range edit must not undo a key the
 * person has chosen for the song.
 *
 * @returns The song, as it is after (the same one if the chart did not change)
 */
export async function setSongRange(
  songUuid: string,
  range: NoteRange | null,
  db: ChordlessDB | null = null
): Promise<SongRecord> {
  const database = db ?? (await defaultDB())
  const song = await database.getSong(songUuid)
  if (!song) throw new Error(`Song not found: ${songUuid}`)
  const chordpro = await database.getChordPro(song.chordproFileId)
  if (!chordpro) throw new Error(`The chart of the song is not there: ${song.chordproFileId}`)

  const key = keyOfChart(chordpro.content) ?? song.key ?? song.originalKey
  if (range && !key) throw new Error('The song has no key to write its range in')
  const content = range
    ? withRange(chordpro.content, range, key as string)
    : withoutRange(chordpro.content)
  if (content === chordpro.content) return song

  const now = new Date().toISOString()
  const contentHash = hashText(content)
  await database.saveChordPro({
    ...chordpro,
    id: song.chordproFileId,
    content,
    contentHash,
    modifiedDate: now,
  })
  return database.saveSong({ ...song, contentHash, modifiedDate: now })
}

/**
 * Change a song's form (its structures: docs/RECONCILE.md, "Structures") as it is stored on this device; the library's sync sends it,
 * as it does any change to a song's details. Nothing is changed for a song with no form of the version this reads
 */
export async function changeSongForm(
  songUuid: string,
  change: (form: FormDocument) => FormDocument,
  db: ChordlessDB
): Promise<SongRecord | undefined> {
  return db.updateSong(songUuid, song => {
    const form = formOf(song.form)
    if (!form) return NO_CHANGE
    song.form = change(form) as unknown as Record<string, unknown>
    song.modifiedDate = new Date().toISOString()
  })
}

/** Who made a chart that replaces or joins the library's: where it is from, and who imported it */
export interface IncomingChart {
  importSource: string
  importUser?: string | null
}

/**
 * Replace a song's chart with a newer one of the same song, and with it the song's identity:
 * the new chart's CCLI number, title, source, importer and import date (an official chart that
 * replaces a hand-made one is no longer hand-made). Every version of the song follows the new
 * id, but where the new chart has another CCLI number than the song's: that is then the chart's alone; the song keeps its uuid, so setlists carry on using it.
 *
 * The song takes the new chart's key and tempo as its own (the chart is in SongSelect's key, and
 * that is the key the song is now in by default), and the original ones the key picker marks and a
 * reset goes back to. A setlist entry with no key or tempo of its own shows the song's, so the
 * entries that would change are given the key and tempo they showed (`keepShown`): no setlist, old
 * services included, is changed by an update.
 */
export async function replaceSong(
  songUuid: string,
  chordproContent: string,
  { importSource, importUser }: IncomingChart,
  db: ChordlessDB | null = null
): Promise<SongRecord> {
  const database = db ?? (await defaultDB())
  const before = await database.getSong(songUuid)
  const replaced = await overwriteSong(songUuid, chordproContent, database)
  const now = new Date().toISOString()
  const identity = identityOver(replaced, chordproContent)
  await moveToIdentity(database, replaced.id, identity, now)
  const song = await database.saveSong({
    ...((await database.getSong(songUuid)) as SongRecord),
    id: identity.id,
    ccliNumber: identity.ccliNumber,
    title: identity.title,
    titleNormalized: identity.titleNormalized,
    importSource: songSource(importSource),
    importUser: importUser ?? null,
    importDate: now,
    metadataChangedAt: now,
  })
  if (before) await keepShown(database, before, song)
  return song
}

/**
 * Give the setlist entries that follow a song the key and tempo they showed, when the song's
 * change. An entry with no key or tempo of its own shows the song's (the version it plays: see
 * versionForEntry), so a song moved to another key, or tempo, by a new chart would move every such
 * setlist with it: the entries that would change get the old values written into them, and the
 * setlists with none are left alone. Entries with a key or tempo of their own are not touched.
 *
 * @param before The song as it was, and `after` as it is: the key shown is its key, else the chart's
 */
export async function keepShown(
  db: ChordlessDB,
  before: SongRecord,
  after: SongRecord
): Promise<void> {
  const key = libraryKey(before)
  const tempo = libraryTempo(before)
  const keyMoved = Boolean(key) && key !== libraryKey(after)
  const tempoMoved = tempo != null && tempo !== libraryTempo(after)
  if (!keyMoved && !tempoMoved) return

  const needsKey = (entry: SetlistEntry) => keyMoved && !entry.key
  const needsTempo = (entry: SetlistEntry) => tempoMoved && entry.tempo == null
  const versions = await db.getSongVersions(after.id)
  const now = new Date().toISOString()
  for (const setlist of await db.getAllSetlists()) {
    const follows = (entry: SetlistEntry) =>
      entry.songId === after.id &&
      versionForEntry(entry, versions)?.uuid === after.uuid &&
      (needsKey(entry) || needsTempo(entry))
    if (!setlist.songs.some(follows)) continue
    await db.updateSetlist(setlist.id, draft => {
      for (const entry of draft.songs.filter(follows)) {
        if (needsKey(entry)) entry.key = key
        if (needsTempo(entry)) entry.tempo = tempo
      }
      draft.modifiedDate = now
    })
  }
}

/**
 * Import a chart as the song's original (its default), and keep the library's chart as a version
 * of it, called `versionLabel`. The incoming chart has its own CCLI number, source, importer
 * and date; the library's keeps its source and date. Setlists that used the library's chart
 * keep using it.
 */
export async function importAsOriginal(
  songUuid: string,
  chordproContent: string,
  { importSource, importUser }: IncomingChart,
  versionLabel = 'Alternate chords',
  db: ChordlessDB | null = null
): Promise<{ added: SongRecord; kept: SongRecord }> {
  const database = db ?? (await defaultDB())
  const existing = await database.getSong(songUuid)
  if (!existing) throw new Error(`Song not found: ${songUuid}`)
  const now = new Date().toISOString()
  const identity = identityOver(existing, chordproContent)
  await moveToIdentity(database, existing.id, identity, now)

  const added = await addChart(database, chordproContent, {
    versionLabel: 'Original',
    importSource,
    importUser: importUser ?? null,
    makeDefault: 'newest',
    id: identity.id,
    ccliNumber: existing.ccliNumber,
    title: existing.title,
  })
  if (added.uuid === songUuid) throw new Error('The library already has this chart')
  // (addChart took the default from the old default; the old chart hangs from the new one)
  const kept = await database.saveSong({
    ...(await database.getSong(songUuid)),
    isDefault: false,
    versionOf: added.uuid,
    versionLabel,
    metadataChangedAt: now,
  } as SongInput)
  return { added, kept }
}

/**
 * Import a chart as a version, called `versionLabel`, of the library's: the library's chart stays
 * the song's original (its default).
 */
export async function importAsVersion(
  songUuid: string,
  chordproContent: string,
  { importSource, importUser }: IncomingChart,
  versionLabel = 'Alternate chords',
  db: ChordlessDB | null = null
): Promise<SongRecord> {
  const database = db ?? (await defaultDB())
  const existing = await database.getSong(songUuid)
  if (!existing) throw new Error(`Song not found: ${songUuid}`)
  const identity = identityOver(existing, chordproContent)
  await moveToIdentity(database, existing.id, identity, new Date().toISOString())
  const added = await addChart(database, chordproContent, {
    versionLabel,
    importSource,
    importUser: importUser ?? null,
    makeDefault: 'first',
    id: identity.id,
    ccliNumber: existing.ccliNumber,
    title: existing.title,
  })
  if (added.uuid === songUuid) throw new Error('The library already has this chart')
  return added
}

/**
 * Set a version as the default for its song
 *
 * @param songUuid - UUID of version to make default
 */
export async function setDefaultVersion(
  songUuid: string,
  database: ChordlessDB | null = null
): Promise<void> {
  const db = database ?? (await defaultDB())
  const now = new Date().toISOString()

  const song = await db.getSong(songUuid)
  if (!song) {
    throw new Error(`Song not found: ${songUuid}`)
  }

  // Get all versions for this song
  const versions = await db.getSongVersions(song.id)

  // Unset all defaults
  for (const version of versions) {
    if (version.isDefault && version.uuid !== songUuid) {
      version.isDefault = false
      version.modifiedDate = now
      version.metadataChangedAt = now
      await db.saveSong(version)
    }
  }

  // Set this one as default
  if (!song.isDefault) {
    song.isDefault = true
    song.modifiedDate = now
    song.metadataChangedAt = now
    await db.saveSong(song)
  }
}
