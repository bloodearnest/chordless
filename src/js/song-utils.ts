import { keyOfChart } from './chart-details.ts'
import { t } from './text.ts'
import { UserError } from './utils/errors.ts'
/**
 * Song Utilities
 *
 * Helper functions for working with the new song data model.
 * Songs are now stored per-space with a flattened variant model.
 * Each variant is a separate song document linked by variantOf field.
 */

import { withoutRange, withRange } from './chart-range.ts'
import { creditsOf } from './credits.ts'
import type {
  ChartEdit,
  ChartMetadata,
  ParsedChart,
  SetlistEntry,
  SongIndexRecord,
  SongInput,
  SongRecord,
  SongWithContent,
} from './data-types.ts'
import type { ChordlessDB, SongUsage } from './db.ts'
import { NO_CHANGE, normalizeTitle } from './db.ts'
import { ChordProParser } from './parser.ts'
import { libraryKey } from './setlist-entry.ts'
import type { FormDocument } from './song-form-document.ts'
import { songSource } from './song-source.ts'
import { formOf } from './song-structures.ts'
import { reportError } from './telemetry/telemetry.ts'
import { ulid } from './ulid.ts'
import { toLocalDateString } from './utils/date-utils.ts'
import { hashText } from './utils/hash.ts'
import type { NoteRange } from './voice-range.ts'

export { hashText }

const parser = new ChordProParser()
const parseCache = new Map<string, { content: string; parsed: ParsedChart }>()
const MAX_CACHE_SIZE = 100

/** The default space's database, for a call that was not given one (all-spaces.ts imports this file, so it is read when needed) */
async function defaultDB(): Promise<ChordlessDB> {
  return (await import('./all-spaces.ts')).openDefaultSpace()
}

/** A song whose chart is not on this device: what the library's index says of it, with nothing to read */
function songWithoutChart(song: SongIndexRecord, local?: SongRecord): SongWithContent {
  return {
    uuid: song.songUuid,
    ...(song.deletedAt ? { deletedAt: song.deletedAt } : {}),
    id: song.songId,
    variantOf: song.variantOf,
    isDefault: song.isDefault,
    variantLabel: song.variantLabel,
    ccliNumber: song.ccli,
    titleNormalized: normalizeTitle(song.title),
    importDate: local?.importDate ?? song.modifiedAt,
    importUser: local?.importUser ?? null,
    importSource: local?.importSource ?? '',
    modifiedDate: song.modifiedAt,
    title: song.title,
    artist: null,
    author: null,
    key: song.key,
    originalKey: song.key,
    tempo: null,
    originalTempo: null,
    metadata: { key: song.key, tempo: null, timeSignature: null },
    chordpro: '',
    chordproFileId: local?.chordproFileId ?? '',
    parsed: {
      metadata: { title: song.title, ...(song.key ? { key: song.key } : {}) },
      sections: [],
    },
    missing: true,
  }
}

/** A song that nothing here knows of (its setlist came before it did): what the setlist's entry says of it */
export function songNotHere(entry: SetlistEntry): SongWithContent {
  return songWithoutChart({
    songUuid: entry.songUuid,
    songId: entry.songId,
    title: entry.title ?? '',
    ccli: entry.ccli ?? null,
    key: entry.key,
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
    contentHash: null,
    version: null,
    modifiedAt: '',
  })
}

/**
 * Get full song with parsed metadata from chordpro
 *
 * @param songUuid - Song UUID (specific variant)
 * @param db - Optional database instance (uses the default space's if not provided)
 * @returns Song with parsed content and metadata
 */
export async function getSongWithContent(
  songUuid: string,
  db: ChordlessDB | null = null
): Promise<SongWithContent> {
  const database = db ?? (await defaultDB())

  const song = await database.getSong(songUuid)
  if (!song) {
    const indexed = await database.getSongIndex(songUuid)
    if (indexed) return songWithoutChart(indexed)
    throw new Error(`Song not found: ${songUuid}`)
  }

  // Get chordpro content
  const chordpro = await database.getChordPro(song.chordproFileId)
  if (!chordpro) {
    const indexed = await database.getSongIndex(songUuid)
    if (indexed?.version) return songWithoutChart(indexed, song)
    throw new Error(`ChordPro content not found: ${song.chordproFileId}`)
  }

  // Parse chordpro (with caching)
  const parsed = getCachedParsed(song.chordproFileId, chordpro.content)

  const { artist, arranger } = parsed.metadata
  const credits = artist || arranger ? { artist, arranger } : creditsOf(song.author)

  return {
    // Song identity
    uuid: song.uuid,
    ...(song.deletedAt ? { deletedAt: song.deletedAt } : {}),
    ...(song.libraryClash ? { libraryClash: song.libraryClash } : {}),
    id: song.id,
    variantOf: song.variantOf,
    isDefault: song.isDefault,
    variantLabel: song.variantLabel,

    // Metadata
    ccliNumber: song.ccliNumber,
    titleNormalized: song.titleNormalized,
    importDate: song.importDate,
    importUser: song.importUser,
    importSource: song.importSource,
    created: song.created,
    libraryHash: song.libraryHash,
    modifiedDate: song.modifiedDate,
    // (only where it has been checked, so a song that has not is what it was)
    ...(song.detection ? { detection: song.detection } : {}),
    ...(song.form ? { form: song.form } : {}),

    // Parsed from chordpro (top level for convenience)
    title: parsed.metadata.title || 'Untitled',
    artist: credits.artist ?? null,
    arranger: credits.arranger ?? null,
    author: song.author,

    // The record's own key and tempo (what the library saved), and the ones it was imported with
    key: song.key,
    originalKey: song.originalKey,
    tempo: song.tempo,
    originalTempo: song.originalTempo,

    // Metadata object (for UI components)
    metadata: {
      key: parsed.metadata.key || song.key,
      tempo: parsed.metadata.tempo || song.tempo,
      timeSignature: parsed.metadata.time || song.time,
      // The chart's copyright and CCLI lines, for the song info dialog
      copyright: parsed.metadata.copyright || song.copyright || undefined,
      ccli: parsed.metadata.ccli,
      ccliSongNumber: parsed.metadata.ccliSongNumber,
      ccliTrailer: parsed.metadata.ccliTrailer,
    },

    // ChordPro content
    chordpro: chordpro.content,
    chordproFileId: song.chordproFileId,

    // Parsed structure
    parsed: parsed,
  }
}

/**
 * The library's songs, by title: one entry for each song (its default variant, not
 * every variant), with its chart parsed. A song that can't be loaded is left out.
 * @param db the space's database
 * @param options.allVariants list every variant of a song, not only its default: the songs
 *   to choose from are made of these (song-choice.ts)
 * @param options.songId only this song's (its deterministic id)
 * @param options.withLastUsage also set lastUsageInfo on each song, from the setlist it was
 *   last played in: {date, leader, key}, and lastUsed
 */
export async function getLibrarySongs(
  db: ChordlessDB,
  {
    withLastUsage = false,
    allVariants = false,
    songId,
  }: { withLastUsage?: boolean; allVariants?: boolean; songId?: string } = {}
): Promise<SongWithContent[]> {
  const everyRecord = songId
    ? await db.getSongVariants(songId, { includeDeleted: true })
    : await db.getAllSongs({ includeDeleted: true })
  const localRecords = everyRecord.filter(song => !song.deletedAt)
  const deleted = everyRecord.filter(song => song.deletedAt)
  const usageOf = withLastUsage ? await db.getAllSongUsage() : new Map<string, SongUsage[]>()
  const records: Pick<SongRecord, 'uuid' | 'id' | 'isDefault'>[] = [...localRecords]
  const known = new Set(records.map(song => song.uuid))
  for (const indexed of await db.getAllSongIndex()) {
    if (!known.has(indexed.songUuid) && (!songId || indexed.songId === songId))
      records.push({ uuid: indexed.songUuid, id: indexed.songId, isDefault: indexed.isDefault })
  }

  // One song per deterministic id (its default), or every variant of each
  const byId = new Map<string, Pick<SongRecord, 'uuid' | 'id' | 'isDefault'>>()
  for (const record of records) {
    if (record.isDefault || !byId.has(record.id)) byId.set(record.id, record)
  }

  const songs: SongWithContent[] = []
  for (const record of allVariants ? records : byId.values()) {
    try {
      const song = await getSongWithContent(record.uuid, db)
      if (withLastUsage) {
        const usage = usageOf.get(song.id) ?? []
        // (each version says when it was played, and not when another was; the default alone
        // stands for the song, and says when any was. A deleted version is still what its setlists play)
        const versions = [...records, ...deleted].filter(each => each.id === record.id)
        const own = allVariants ? usageOfVersion(record.uuid, usage, versions) : usage
        song.lastUsed = lastUsedIn(own)
        if (own.length > 0) {
          song.lastUsageInfo = {
            date: own[0].setlistDate,
            leader: own[0].leader,
            key: own[0].playedInKey,
          }
        }
      }
      songs.push(song)
    } catch (error) {
      console.error(`Error loading song ${record.uuid}:`, error)
      reportError(error, { 'chordless.error.where': 'song.load' })
    }
  }

  // By title; the variants of a song together, the default first
  return songs.sort(
    (a, b) =>
      (a.title || '').toLowerCase().localeCompare((b.title || '').toLowerCase()) ||
      a.id.localeCompare(b.id) ||
      Number(b.isDefault) - Number(a.isDefault) ||
      (a.importDate || '').localeCompare(b.importDate || '')
  )
}

/**
 * Get all variants of a song
 *
 * @param songId - Deterministic song ID
 * @param db - Optional database instance
 * @returns Array of song variants
 */
export async function getSongVariants(
  songId: string,
  db: ChordlessDB | null = null
): Promise<SongRecord[]> {
  const database = db ?? (await defaultDB())
  return await database.getSongVariants(songId)
}

/**
 * Get default variant for a song
 *
 * @param songId - Deterministic song ID
 * @param db - Optional database instance
 * @returns Default variant or null
 */
export async function getDefaultVariant(
  songId: string,
  db: ChordlessDB | null = null
): Promise<SongRecord | null> {
  const database = db ?? (await defaultDB())
  return await database.getDefaultSongVariant(songId)
}

/**
 * The version of a song that a setlist entry plays: the one it names (`songUuid`), or, when that is
 * not among the song's versions (it is not in this library, or it is another song's now), the
 * song's default. An entry points at one version (docs/SONG_VERSIONS.md): a song's other versions are
 * not what it plays, and a version that was played is not the one that has not been.
 *
 * @param variants All the versions of the entry's song (those with its id)
 */
export function versionForEntry<T extends Pick<SongRecord, 'uuid' | 'isDefault'>>(
  entry: Pick<SetlistEntry, 'songUuid'>,
  variants: T[]
): T | undefined {
  return (
    variants.find(variant => variant.uuid === entry.songUuid) ??
    variants.find(variant => variant.isDefault) ??
    variants[0]
  )
}

/** Of the setlists a song is in, those that play this version of it (see versionForEntry) */
export function usageOfVersion(
  uuid: string,
  usage: SongUsage[],
  versions: Pick<SongRecord, 'uuid' | 'isDefault'>[]
): SongUsage[] {
  return usage.filter(entry => versionForEntry(entry, versions)?.uuid === uuid)
}

/** The date of the last of these setlists (newest first) up to today, or else of the next one; null where there is none */
export function lastUsedIn(usage: SongUsage[], now = new Date()): string | null {
  const today = toLocalDateString(now)
  const dates = usage.map(entry => entry.setlistDate).filter(Boolean)
  return dates.find(date => date <= today) ?? dates.at(-1) ?? null
}

/** The song, with its chart, that a setlist entry plays (see versionForEntry) */
export async function songOfEntry(
  entry: Pick<SetlistEntry, 'songId' | 'songUuid'>,
  db: ChordlessDB | null = null
): Promise<SongWithContent> {
  const database = db ?? (await defaultDB())
  const version = versionForEntry(
    entry,
    await database.getSongVariants(entry.songId, { includeDeleted: true })
  )
  if (!version) {
    const indexed = (await database.getAllSongIndex({ includeDeleted: true })).filter(
      song => song.songId === entry.songId
    )
    const found =
      indexed.find(song => song.songUuid === entry.songUuid) ??
      indexed.find(song => song.isDefault) ??
      indexed[0]
    if (found) return getSongWithContent(found.songUuid, database)
    // (a song that was merged into another, or was given its CCLI number, has another id now. The setlists of the church's other teams
    // still name the old one, and the version they name is still that song's)
    if ((await database.getSong(entry.songUuid)) ?? (await database.getSongIndex(entry.songUuid)))
      return getSongWithContent(entry.songUuid, database)
    throw new Error(`Song not found: ${entry.songId}`)
  }
  return getSongWithContent(version.uuid, database)
}

export async function getSongById(
  songId: string,
  db: ChordlessDB | null = null
): Promise<SongWithContent> {
  const database = db ?? (await defaultDB())

  // Get default variant for this song
  const song = await database.getDefaultSongVariant(songId)
  if (!song) {
    throw new Error(`Song not found: ${songId}`)
  }

  // Return full song with content
  return await getSongWithContent(song.uuid, database)
}

/**
 * The library's songs that a chart may be of, the likeliest first, each as its default version: the one with its CCLI number, or else those of its title. Of
 * several of one title (docs/SONG_VERSIONS.md, "Two songs of one title"), one with another CCLI number comes after one with none
 */
export async function findSongsLike(
  ccliNumber: string | null | undefined,
  title: string | null | undefined,
  db: ChordlessDB
): Promise<SongRecord[]> {
  const byNumber = ccliNumber ? await db.findSongByCCLI(ccliNumber) : []
  if (byNumber.length) return [byNumber.find(song => song.isDefault) ?? byNumber[0]]
  const found = new Map<string, SongRecord>()
  for (const song of title ? await db.findSongByNormalizedTitle(normalizeTitle(title)) : [])
    if (song.isDefault || !found.has(song.id)) found.set(song.id, song)
  // (a song whose default has another title is found by a version that is not its default)
  const after = (song: SongRecord) =>
    Number(!song.isDefault) * 2 + Number(otherNumber(song.ccliNumber, ccliNumber))
  return [...found.values()].sort((a, b) => after(a) - after(b))
}

/**
 * Find existing song by CCLI number or title
 *
 * @param ccliNumber - CCLI number
 * @param title - Song title
 * @param db - Optional database instance
 * @returns Existing song or null
 */
export async function findExistingSong(
  ccliNumber: string | null | undefined,
  title: string | null | undefined,
  db: ChordlessDB | null = null
): Promise<SongRecord | null> {
  const [song] = await findSongsLike(ccliNumber, title, db ?? (await defaultDB()))
  return song ?? null
}

/** Store a chart's text as a new chordpro file; its id */
async function saveNewChordPro(
  db: ChordlessDB,
  content: string,
  contentHash: string,
  edit?: ChartEdit
) {
  const id = `chordpro-${ulid()}`
  const now = new Date().toISOString()
  await db.saveChordPro({ id, content, contentHash, ...edit, createdDate: now, modifiedDate: now })
  return id
}

/** Who a chart is: the CCLI number and title that identify its song, and the song's id */
export interface ChartIdentity {
  ccliNumber: string | null
  title: string
  titleNormalized: string
  id: string
}

/**
 * The identity of a chart's song. The chart's own CCLI number and title win; `fallback` is what
 * to use for those it lacks, and `fallback.id` an id the song already has. The id is the CCLI
 * number's, else the title's, else (no title at all) a new one: untitled songs are not one song.
 */
export function chartIdentity(
  metadata: ChartMetadata,
  fallback: { ccliNumber?: string | null; title?: string | null; id?: string | null } = {}
): ChartIdentity {
  const ccliNumber = metadata.ccliSongNumber || metadata.ccli || fallback.ccliNumber || null
  const named = metadata.title || fallback.title
  const title = named || 'Untitled'
  const titleNormalized = normalizeTitle(title)
  const derivedId = ccliNumber
    ? `ccli-${ccliNumber}`
    : named
      ? `title-${titleNormalized}`
      : `song-${ulid()}`
  return { ccliNumber, title, titleNormalized, id: fallback.id || derivedId }
}

/** Where a new song stands among the variants of its song */
interface Placement {
  variantOf: string | null
  isDefault: boolean
  variantLabel: string
}

/** Where a new song came from */
interface Provenance extends Pick<SongRecord, 'generator' | 'detection' | 'form' | 'licence'> {
  importUser: string | null
  importSource: string
  sourceUrl: string | null
  /** When it was first imported, if that is not now (a copy keeps the original's) */
  importDate?: string
  deletedAt?: string
}

/** Store a chart as a new song (and its chordpro file) */
async function insertSong(
  db: ChordlessDB,
  chordpro: string,
  metadata: ChartMetadata,
  identity: ChartIdentity,
  placement: Placement,
  provenance: Provenance,
  edit?: ChartEdit
): Promise<SongRecord> {
  const contentHash = hashText(chordpro)
  const chordproFileId = await saveNewChordPro(db, chordpro, contentHash, edit)
  const now = new Date().toISOString()
  return db.saveSong({
    uuid: ulid(),
    id: identity.id,
    ...placement,
    chordproFileId,
    ccliNumber: identity.ccliNumber,
    title: identity.title,
    titleNormalized: identity.titleNormalized,
    ...chartFields(metadata),
    importDate: now,
    ...provenance,
    modifiedDate: now,
    contentHash,
  })
}

/** What createSong (and createVariant) can be told beyond the chart itself */
export interface CreateSongOptions {
  /** The song it is a variant of, where that is not what its own CCLI number or title says */
  id?: string
  ccliNumber?: string | null
  title?: string
  /** Make a new variant even if the song exists */
  forceNew?: boolean
  /** Make a song of its own, though the library has another of its title */
  separate?: boolean
  variantOf?: string | null
  variantLabel?: string
  importUser?: string
  importSource?: string
  sourceUrl?: string | null
}

/**
 * Create a new song from a chart in the default space's database (or `database`, another space's). Throws if the song
 * is already there, unless forceNew makes this a variant of it, or `separate` a song of its own.
 */
export async function createSong(
  chordproContent: string,
  options: CreateSongOptions = {},
  database: ChordlessDB | null = null
): Promise<SongRecord> {
  const db = database ?? (await defaultDB())
  const { metadata } = parser.parse(chordproContent)
  const identity = chartIdentity(metadata, options)

  const candidates = await db.getSongVariants(identity.id, { includeDeleted: true })
  const hash = hashText(chordproContent)
  for (const candidate of candidates.filter(song => song.deletedAt && song.contentHash === hash)) {
    if ((await db.getChordPro(candidate.chordproFileId))?.content === chordproContent)
      throw new UserError(t('import-chart-deleted'))
  }
  // (an id is a song's for good, whatever number it has since: one that is taken is not this song's)
  if (options.separate && candidates.some(song => !song.deletedAt)) identity.id = `song-${ulid()}`
  const existing = options.separate
    ? null
    : await findExistingSong(identity.ccliNumber, identity.title, db)
  if (existing && !options.forceNew) {
    throw new Error(
      `Song already exists: ${existing.title} (${existing.id}). Use forceNew option to create variant.`
    )
  }

  return insertSong(
    db,
    chordproContent,
    metadata,
    identity,
    {
      variantOf: options.variantOf || null,
      isDefault: !existing, // Only first variant is default
      variantLabel: options.variantLabel || 'Original',
    },
    {
      importUser: options.importUser || null,
      importSource: options.importSource || 'manual',
      sourceUrl: options.sourceUrl || null,
    }
  )
}

/** How addChart treats a chart of a song the database already has in another form */
export interface AddChartOptions
  extends Pick<Provenance, 'generator' | 'detection' | 'form' | 'licence'> {
  variantLabel: string
  importSource: string
  /** The new chart becomes the song's default ('newest'), or only if it is the first ('first') */
  makeDefault: 'newest' | 'first'
  /** The song it is a variant of, where that is not what its own CCLI number or title says */
  id?: string | null
  /** The title to use if the chart has none */
  title?: string
  /** The CCLI number to use if the chart has none (a chart of a song that has one) */
  ccliNumber?: string | null
  /** What a copy keeps of the song it is a copy of: when it was first imported, by whom, from where */
  importDate?: string
  importUser?: string | null
  sourceUrl?: string | null
  deletedAt?: string | null
  /** The text before the edit the chart is, where it is an edited one */
  edit?: ChartEdit
}

/** Candidates for chart deduplication during one transfer. Equal hashes still require equal text. */
export class ChartIndex {
  byHash = new Map<string | null | undefined, SongRecord[]>()
  bySong = new Map<string, SongRecord[]>()

  constructor(songs: SongRecord[]) {
    for (const song of songs) this.add(song)
  }

  add(song: SongRecord): void {
    const candidates = this.byHash.get(song.contentHash) ?? []
    candidates.push(song)
    this.byHash.set(song.contentHash, candidates)
    const variants = this.bySong.get(song.id) ?? []
    variants.push(song)
    this.bySong.set(song.id, variants)
  }
}

/**
 * Put a chart into a database as a song, unless it already has this exact chart (then that
 * song is returned). A chart of a song the database has in another form is added as a variant
 * of it. Never deletes anything.
 */
export async function addChart(
  db: ChordlessDB,
  chordpro: string,
  {
    variantLabel,
    importSource,
    makeDefault,
    id,
    title,
    ccliNumber,
    importDate,
    importUser,
    sourceUrl,
    deletedAt,
    generator,
    detection,
    form,
    licence,
    edit,
  }: AddChartOptions,
  index?: ChartIndex
): Promise<SongRecord> {
  const contentHash = hashText(chordpro)
  const known = index ?? new ChartIndex(await db.getAllSongs())
  for (const candidate of known.byHash.get(contentHash) ?? []) {
    if ((await db.getChordPro(candidate.chordproFileId))?.content === chordpro) return candidate
  }

  const { metadata } = parser.parse(chordpro)
  const identity = chartIdentity(metadata, { id, title, ccliNumber })
  const sameSong = (known.bySong.get(identity.id) ?? []).filter(song => !song.deletedAt)
  const currentDefault = sameSong.find(existing => existing.isDefault)
  const isDefault = !deletedAt && (makeDefault === 'newest' || !currentDefault)
  if (isDefault && currentDefault) {
    await db.saveSong({ ...currentDefault, isDefault: false })
    currentDefault.isDefault = false
  }

  const added = await insertSong(
    db,
    chordpro,
    metadata,
    identity,
    {
      variantOf: sameSong.length > 0 && !isDefault ? (currentDefault?.uuid ?? null) : null,
      isDefault,
      variantLabel,
    },
    {
      importUser: importUser ?? null,
      importSource: songSource(importSource),
      sourceUrl: sourceUrl ?? null,
      ...(importDate ? { importDate } : {}),
      ...(deletedAt ? { deletedAt } : {}),
      ...(generator !== undefined ? { generator } : {}),
      ...(detection !== undefined ? { detection } : {}),
      ...(form ? { form } : {}),
      ...(licence ? { licence } : {}),
    },
    edit
  )
  known.add(added)
  return added
}

/** The song fields that come from its chart's metadata */
export function chartFields(
  metadata: ChartMetadata
): Pick<
  SongInput,
  'author' | 'copyright' | 'key' | 'originalKey' | 'tempo' | 'originalTempo' | 'time'
> {
  return {
    author: metadata.artist || metadata.author || null,
    copyright: metadata.copyright || null,
    key: metadata.key || null,
    originalKey: metadata.key || null, // Preserve imported key for reset
    tempo: metadata.tempo || null,
    originalTempo: metadata.tempo || null, // Preserve imported tempo for reset
    time: metadata.time || null,
  }
}

/**
 * Replace a song's chart with new content, e.g. a fresh import of the same
 * song. The song keeps its identity (uuid, id, title, variant and server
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
    ...chartFields(parser.parse(chordproContent).metadata),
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
 * Make every variant of a song (and the setlist entries that name it) the song a chart is of:
 * its id, CCLI number and title. An official chart of a hand-made song is the same song under
 * the CCLI number, and its variants have to follow.
 */
export async function moveToIdentity(
  db: ChordlessDB,
  oldId: string,
  identity: ChartIdentity,
  now: string
): Promise<void> {
  if (oldId === identity.id) return
  for (const variant of await db.getSongVariants(oldId)) {
    await db.saveSong({
      ...variant,
      id: identity.id,
      // (a number of its own is the chart's, and stays: only one that has none takes the song's)
      ccliNumber: variant.ccliNumber ?? identity.ccliNumber,
      title: identity.title,
      titleNormalized: identity.titleNormalized,
      metadataChangedAt: now,
    })
  }
  for (const setlist of await db.getAllSetlists()) {
    if (!setlist.songs.some(entry => entry.songId === oldId)) continue
    await db.saveSetlist({
      ...setlist,
      songs: setlist.songs.map(entry =>
        entry.songId === oldId ? { ...entry, songId: identity.id } : entry
      ),
      modifiedDate: now,
    })
  }
}

/** Whether two songs have CCLI numbers that are not the same: two of a hymn, by other people */
export const otherNumber = (a: string | null | undefined, b: string | null | undefined): boolean =>
  Boolean(a && b && a !== b)

/**
 * The identity of the song an incoming chart is of, when the library already has it: the chart's
 * own CCLI number and title, else the library song's (a hand-made chart added to an official
 * song is still that song). One with another CCLI number than the song's is a variant of it with a number
 * of its own: the song stays what it is.
 */
function identityOver(existing: SongRecord, chordproContent: string): ChartIdentity {
  const identity = chartIdentity(parser.parse(chordproContent).metadata, {
    ccliNumber: existing.ccliNumber,
    title: existing.title,
  })
  return otherNumber(existing.ccliNumber, identity.ccliNumber)
    ? { ...identity, id: existing.id }
    : identity
}

/**
 * Replace a song's chart with a newer one of the same song, and with it the song's identity:
 * the new chart's CCLI number, title, source, importer and import date (an official chart that
 * replaces a hand-made one is no longer hand-made). Every variant of the song follows the new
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
  const shownTempo = (song: SongRecord) => song.tempo ?? song.originalTempo ?? null
  const key = libraryKey(before)
  const tempo = shownTempo(before)
  const keyMoved = Boolean(key) && key !== libraryKey(after)
  const tempoMoved = tempo != null && tempo !== shownTempo(after)
  if (!keyMoved && !tempoMoved) return

  const needsKey = (entry: SetlistEntry) => keyMoved && !entry.key
  const needsTempo = (entry: SetlistEntry) => tempoMoved && entry.tempo == null
  const variants = await db.getSongVariants(after.id)
  const now = new Date().toISOString()
  for (const setlist of await db.getAllSetlists()) {
    const follows = (entry: SetlistEntry) =>
      entry.songId === after.id &&
      versionForEntry(entry, variants)?.uuid === after.uuid &&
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
 * Import a chart as the song's original (its default), and keep the library's chart as a variant
 * of it, called `variantLabel`. The incoming chart has its own CCLI number, source, importer
 * and date; the library's keeps its source and date. Setlists that used the library's chart
 * keep using it.
 */
export async function importAsOriginal(
  songUuid: string,
  chordproContent: string,
  { importSource, importUser }: IncomingChart,
  variantLabel = 'Alternate chords',
  db: ChordlessDB | null = null
): Promise<{ added: SongRecord; kept: SongRecord }> {
  const database = db ?? (await defaultDB())
  const existing = await database.getSong(songUuid)
  if (!existing) throw new Error(`Song not found: ${songUuid}`)
  const now = new Date().toISOString()
  const identity = identityOver(existing, chordproContent)
  await moveToIdentity(database, existing.id, identity, now)

  const added = await addChart(database, chordproContent, {
    variantLabel: 'Original',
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
    variantOf: added.uuid,
    variantLabel,
    metadataChangedAt: now,
  } as SongInput)
  return { added, kept }
}

/**
 * Import a chart as a variant, called `variantLabel`, of the library's: the library's chart stays
 * the song's original (its default).
 */
export async function importAsVariant(
  songUuid: string,
  chordproContent: string,
  { importSource, importUser }: IncomingChart,
  variantLabel = 'Alternate chords',
  db: ChordlessDB | null = null
): Promise<SongRecord> {
  const database = db ?? (await defaultDB())
  const existing = await database.getSong(songUuid)
  if (!existing) throw new Error(`Song not found: ${songUuid}`)
  const identity = identityOver(existing, chordproContent)
  await moveToIdentity(database, existing.id, identity, new Date().toISOString())
  const added = await addChart(database, chordproContent, {
    variantLabel,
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
 * Create a variant of an existing song
 *
 * @param sourceUuid - UUID of song to copy from
 * @param variantLabel - Label for the new variant
 * @param chordproContent - ChordPro content for the variant
 * @param options - Additional options
 * @returns Created variant
 */
export async function createVariant(
  sourceUuid: string,
  variantLabel: string,
  chordproContent: string,
  options: CreateSongOptions = {}
): Promise<SongRecord> {
  const db = await defaultDB()

  const sourceSong = await db.getSong(sourceUuid)
  if (!sourceSong) {
    throw new Error(`Source song not found: ${sourceUuid}`)
  }

  return await createSong(chordproContent, {
    ...options,
    variantOf: sourceUuid,
    variantLabel: variantLabel,
    ccliNumber: sourceSong.ccliNumber,
    title: sourceSong.title,
    forceNew: true,
  })
}

/**
 * Set a variant as the default for its song
 *
 * @param songUuid - UUID of variant to make default
 */
export async function setDefaultVariant(
  songUuid: string,
  database: ChordlessDB | null = null
): Promise<void> {
  const db = database ?? (await defaultDB())
  const now = new Date().toISOString()

  const song = await db.getSong(songUuid)
  if (!song) {
    throw new Error(`Song not found: ${songUuid}`)
  }

  // Get all variants for this song
  const variants = await db.getSongVariants(song.id)

  // Unset all defaults
  for (const variant of variants) {
    if (variant.isDefault && variant.uuid !== songUuid) {
      variant.isDefault = false
      variant.modifiedDate = now
      variant.metadataChangedAt = now
      await db.saveSong(variant)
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

/**
 * Parse chordpro with caching
 */
function getCachedParsed(fileId: string, content: string): ParsedChart {
  const cached = parseCache.get(fileId)
  // (a chart's text can change, and be read here before it has)
  if (cached?.content === content) return cached.parsed

  const parsed = parser.parse(content)

  // Limit cache size
  if (parseCache.size >= MAX_CACHE_SIZE) {
    const firstKey = parseCache.keys().next().value
    if (firstKey !== undefined) parseCache.delete(firstKey)
  }

  parseCache.set(fileId, { content, parsed })
  return parsed
}

/**
 * Format artist names from a delimited string
 * Cleans up common prefixes like "Words by", "Music by", etc.
 *
 * @param artistString - Artist string (may contain multiple artists)
 * @returns Array of cleaned artist names
 */
export function formatArtistNames(artistString: string | null | undefined): string[] {
  if (!artistString) return []

  // Split by comma, semicolon, or pipe
  const artists = artistString.split(/[,;|]/).map(a => a.trim())

  // Clean up each artist name by removing "Words by", "Music by", "Music:", etc.
  const cleanedArtists = artists
    .map(artist => {
      return artist
        .replace(/^Words\s+by\s+/i, '')
        .replace(/^Music\s+by\s+/i, '')
        .replace(/^Music:\s*/i, '')
        .trim()
    })
    .filter(a => a.length > 0) // Remove empty strings

  return cleanedArtists
}
