/** Songs with their charts, read from the local IndexedDB database: one by its uuid, its id or a setlist's entry, or all of a library's */
import { creditsOf } from '../chart/credits.ts'
import { ChordProParser } from '../chart/parser.ts'
import type {
  ParsedChart,
  SetlistEntry,
  SongIndexRecord,
  SongRecord,
  SongWithContent,
} from '../data-types.ts'
import type { ChordlessDB, SongUsage } from '../db.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { normalizeTitle } from './song-title.ts'
import { lastUsedIn, usageOfVersion, versionForEntry } from './song-usage.ts'

const parseCache = new Map<string, { content: string; parsed: ParsedChart }>()
const MAX_CACHE_SIZE = 100

/** The default space's database, for a call that was not given one (all-spaces.ts imports this file, so it is read when needed) */
export async function defaultDB(): Promise<ChordlessDB> {
  return (await import('../spaces/all-spaces.ts')).openDefaultSpace()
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
 * @param songUuid - Song UUID (specific version)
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
 * The library's songs, by title: one entry for each song (its default version, not
 * every version), with its chart parsed. A song that can't be loaded is left out.
 * @param db the space's database
 * @param options.allVersions list every version of a song, not only its default: the songs
 *   to choose from are made of these (song-choice.ts)
 * @param options.songId only this song's (its deterministic id)
 * @param options.withLastUsage also set lastUsageInfo on each song, from the setlist it was
 *   last played in: {date, leader, key}, and lastUsed
 */
export async function getLibrarySongs(
  db: ChordlessDB,
  {
    withLastUsage = false,
    allVersions = false,
    songId,
  }: { withLastUsage?: boolean; allVersions?: boolean; songId?: string } = {}
): Promise<SongWithContent[]> {
  const everyRecord = songId
    ? await db.getSongVersions(songId, { includeDeleted: true })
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

  // One song per deterministic id (its default), or every version of each
  const byId = new Map<string, Pick<SongRecord, 'uuid' | 'id' | 'isDefault'>>()
  for (const record of records) {
    if (record.isDefault || !byId.has(record.id)) byId.set(record.id, record)
  }

  const songs: SongWithContent[] = []
  for (const record of allVersions ? records : byId.values()) {
    try {
      const song = await getSongWithContent(record.uuid, db)
      if (withLastUsage) {
        const usage = usageOf.get(song.id) ?? []
        // (each version says when it was played, and not when another was; the default alone
        // stands for the song, and says when any was. A deleted version is still what its setlists play)
        const versions = [...records, ...deleted].filter(each => each.id === record.id)
        const own = allVersions ? usageOfVersion(record.uuid, usage, versions) : usage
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

  // By title; the versions of a song together, the default first
  return songs.sort(
    (a, b) =>
      (a.title || '').toLowerCase().localeCompare((b.title || '').toLowerCase()) ||
      a.id.localeCompare(b.id) ||
      Number(b.isDefault) - Number(a.isDefault) ||
      (a.importDate || '').localeCompare(b.importDate || '')
  )
}

/**
 * Get all versions of a song
 *
 * @param songId - Deterministic song ID
 * @param db - Optional database instance
 * @returns Array of song versions
 */
export async function getSongVersions(
  songId: string,
  db: ChordlessDB | null = null
): Promise<SongRecord[]> {
  const database = db ?? (await defaultDB())
  return await database.getSongVersions(songId)
}

/**
 * Get default version for a song
 *
 * @param songId - Deterministic song ID
 * @param db - Optional database instance
 * @returns Default version or null
 */
export async function getDefaultVersion(
  songId: string,
  db: ChordlessDB | null = null
): Promise<SongRecord | null> {
  const database = db ?? (await defaultDB())
  return await database.getDefaultSongVersion(songId)
}

/** The song, with its chart, that a setlist entry plays (see versionForEntry) */
export async function songOfEntry(
  entry: Pick<SetlistEntry, 'songId' | 'songUuid'>,
  db: ChordlessDB | null = null
): Promise<SongWithContent> {
  const database = db ?? (await defaultDB())
  const version = versionForEntry(
    entry,
    await database.getSongVersions(entry.songId, { includeDeleted: true })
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

  // Get default version for this song
  const song = await database.getDefaultSongVersion(songId)
  if (!song) {
    throw new Error(`Song not found: ${songId}`)
  }

  // Return full song with content
  return await getSongWithContent(song.uuid, database)
}

/**
 * Parse chordpro with caching
 */
function getCachedParsed(fileId: string, content: string): ParsedChart {
  const cached = parseCache.get(fileId)
  // (a chart's text can change, and be read here before it has)
  if (cached?.content === content) return cached.parsed

  const parsed = new ChordProParser().parse(content)

  // Limit cache size
  if (parseCache.size >= MAX_CACHE_SIZE) {
    const firstKey = parseCache.keys().next().value
    if (firstKey !== undefined) parseCache.delete(firstKey)
  }

  parseCache.set(fileId, { content, parsed })
  return parsed
}
