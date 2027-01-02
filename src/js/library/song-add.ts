/** Add a chart to a library as a song, or as a version of one it has */

import { chartFields } from '../chart/chart-fields.ts'
import { ChordProParser } from '../chart/parser.ts'
import type { ChartEdit, ChartMetadata, SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { t } from '../text.ts'
import { ulid } from '../ulid.ts'
import { UserError } from '../utils/errors.ts'
import { hashText } from '../utils/hash.ts'
import { type ChartIdentity, chartIdentity, findExistingSong } from './song-identity.ts'
import { defaultDB } from './song-read.ts'
import { songSource } from './song-source.ts'

export { chartFields } from '../chart/chart-fields.ts'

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

/** Where a new song stands among the versions of its song */
interface Placement {
  versionOf: string | null
  isDefault: boolean
  versionLabel: string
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

/** What createSong (and createVersion) can be told beyond the chart itself */
export interface CreateSongOptions {
  /** The song it is a version of, where that is not what its own CCLI number or title says */
  id?: string
  ccliNumber?: string | null
  title?: string
  /** Make a new version even if the song exists */
  forceNew?: boolean
  /** Make a song of its own, though the library has another of its title */
  separate?: boolean
  /** Make it even where a song that is in Deleted songs has the same chart: it is made on purpose, as a copy of that one */
  evenIfDeleted?: boolean
  versionOf?: string | null
  versionLabel?: string
  importUser?: string
  importSource?: string
  sourceUrl?: string | null
}

/**
 * Create a new song from a chart in the default space's database (or `database`, another space's). Throws if the song
 * is already there, unless forceNew makes this a version of it, or `separate` a song of its own.
 */
export async function createSong(
  chordproContent: string,
  options: CreateSongOptions = {},
  database: ChordlessDB | null = null
): Promise<SongRecord> {
  const db = database ?? (await defaultDB())
  const { metadata } = new ChordProParser().parse(chordproContent)
  const identity = chartIdentity(metadata, options)

  const candidates = await db.getSongVersions(identity.id, { includeDeleted: true })
  const hash = hashText(chordproContent)
  const deleted = candidates.filter(song => song.deletedAt && song.contentHash === hash)
  for (const candidate of options.evenIfDeleted ? [] : deleted) {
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
      `Song already exists: ${existing.title} (${existing.id}). Use forceNew option to create version.`
    )
  }

  return insertSong(
    db,
    chordproContent,
    metadata,
    identity,
    {
      versionOf: options.versionOf || null,
      isDefault: !existing, // Only first version is default
      versionLabel: options.versionLabel || 'Original',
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
  versionLabel: string
  importSource: string
  /** The new chart becomes the song's default ('newest'), or only if it is the first ('first') */
  makeDefault: 'newest' | 'first'
  /** The song it is a version of, where that is not what its own CCLI number or title says */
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
    const versions = this.bySong.get(song.id) ?? []
    versions.push(song)
    this.bySong.set(song.id, versions)
  }
}

/**
 * Put a chart into a database as a song, unless it already has this exact chart (then that
 * song is returned). A chart of a song the database has in another form is added as a version
 * of it. Never deletes anything.
 */
export async function addChart(
  db: ChordlessDB,
  chordpro: string,
  {
    versionLabel,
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

  const { metadata } = new ChordProParser().parse(chordpro)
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
      versionOf: sameSong.length > 0 && !isDefault ? (currentDefault?.uuid ?? null) : null,
      isDefault,
      versionLabel,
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

/**
 * Create a version of an existing song
 *
 * @param sourceUuid - UUID of song to copy from
 * @param versionLabel - Label for the new version
 * @param chordproContent - ChordPro content for the version
 * @param options - Additional options
 * @returns Created version
 */
export async function createVersion(
  sourceUuid: string,
  versionLabel: string,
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
    versionOf: sourceUuid,
    versionLabel: versionLabel,
    ccliNumber: sourceSong.ccliNumber,
    title: sourceSong.title,
    forceNew: true,
  })
}
