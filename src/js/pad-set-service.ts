import type { Space } from './data-types.ts'
import { openSpace } from './db.ts'
import { wantsPads } from './media-player-loader.ts'
import { extractPadKeyFromFilename, normalizePadKey, PAD_FILE_KEYS } from './pad-keys.ts'
import { listSpaces, onChordless } from './space.ts'
import { SpaceDataStore } from './space-data-store.ts'
import { spaceTitle } from './space-label.ts'
import { serverPadsFor } from './storage/space-storage.ts'
import type { PadStorage } from './storage/types.ts'
import { t } from './text.ts'
import { UserError } from './utils/errors.ts'
import { readZip, type ZipArchive } from './utils/zip.ts'

/**
 * A set of pads: a folder of them in the storage (the app ships none: the pads are the user's own).
 * It is kept in the folder of the space it belongs to, a personal space's or a team's.
 */
export interface PadSet {
  /** D1 revision, once pad-set metadata has synced */
  version?: number | null
  id: string
  name: string
  modifiedTime?: string | null
  /** The space it is kept in (a choice made before pads were kept in spaces has none, and is dropped) */
  spaceId?: string | null
  /** That space's name, to show beside the set */
  spaceName?: string
}

/** Where pad sets are kept: a space's folder */
export interface PadSource {
  spaceId: string
  name: string
  /** Whether the space is a team's (a personal space's come first) */
  team: boolean
  storage: PadStorage
}

/** Where a pad's audio is in the storage (`fileId` is its ref; the name is what devices have kept) */
interface PadFile {
  fileId: string
  mimeType: string
}

/** What is remembered about a pad set's files */
interface PadSetMetadata {
  modifiedTime: string
  cachedAt: string
  files: Record<string, PadFile>
}

/** A different pad set was chosen (sent on window) */
export class PadSetChangedEvent extends Event {
  static readonly type = 'pad-sets:changed'
  /** The pad set now chosen, or null if the choice was cleared */
  readonly padSet: PadSet | null
  constructor(padSet: PadSet | null) {
    super(PadSetChangedEvent.type)
    this.padSet = padSet
  }
}

/** The list of pad sets changed (sent on window) */
export class PadSetListUpdatedEvent extends Event {
  static readonly type = 'pad-sets:list-updated'
  constructor() {
    super(PadSetListUpdatedEvent.type)
  }
}

const PAD_SET_SELECTION_KEY = 'padset-selection'
const PAD_SET_CACHE_STATE_KEY = 'padset-cache-state'
const PAD_CACHE_NAME = 'padsets-cache-v1'

// Where the pad sets are kept: each space's own folder, unless a test says otherwise
let sourcesGiven: PadSource[] | null = null

/** Keep the pad sets in these places (a test's); with none, the spaces on this device */
export function setPadSources(sources?: PadSource[] | null) {
  sourcesGiven = sources ?? null
  // (a list made from the sources before is not this one's)
  padSetListCache = null
}

/**
 * A space's pads: in a library on the server (a moved Personal space's own, or a church team's church's). A Personal space
 * not moved yet has none: it moves at its next sync, and nothing is read from Drive for them.
 */
function spaceSource(space: Space): PadSource | null {
  const storage = onChordless(space) ? serverPadsFor(space) : null
  return (
    storage && { spaceId: space.id, name: spaceTitle(space), team: Boolean(space.team), storage }
  )
}

/** Every place pad sets are kept: the personal spaces' first, then the teams' */
async function padSources(): Promise<PadSource[]> {
  if (sourcesGiven) return sourcesGiven
  const spaces = await listSpaces().catch(
    /* v8 ignore next 4 -- the device's own database not opening: there is nowhere to look */
    error => {
      console.warn('[PadSetService] Failed to find the spaces:', error)
      return []
    }
  )
  // (a church's teams share its library, and so its pads: listed once, for the first of its teams)
  const churches = new Set<string>()
  const sources = spaces.flatMap(space => {
    const church = space.team?.churchId
    if (church && churches.has(church)) return []
    if (church) churches.add(church)
    const source = spaceSource(space)
    return source ? [source] : []
  })
  return [...sources.filter(source => !source.team), ...sources.filter(source => source.team)]
}

/** Where a space's sets are kept */
async function sourceOf(spaceId: string | null | undefined): Promise<PadSource> {
  if (spaceId) {
    if (sourcesGiven) {
      const given = sourcesGiven.find(each => each.spaceId === spaceId)
      if (given) return given
    } else {
      const space = (await listSpaces()).find(each => each.id === spaceId)
      const source = space && spaceSource(space)
      if (source) return source
    }
  }
  throw new UserError(t('pads-space-unavailable'))
}

/** The places a pad set can be uploaded to: each space on this device that is on Chordless */
export async function listPadDestinations(): Promise<
  { spaceId: string; name: string; team: boolean }[]
> {
  return (await padSources()).map(({ spaceId, name, team }) => ({ spaceId, name, team }))
}

const PAD_SET_METADATA_CACHE = new Map<string, PadSetMetadata>()
const INFLIGHT_PAD_DOWNLOADS = new Map<string, Promise<void>>()
const PAD_PRELOAD_DELAY_MS = 50

let padSetListCache: PadSet[] | null = null
let padSetListPromise: Promise<PadSet[]> | null = null

/** The pad set chosen on this device, or null: there is none until one has been uploaded */
export function getActivePadSet(): PadSet | null {
  const stored = readLocalStorage(PAD_SET_SELECTION_KEY)
  if (stored) {
    try {
      const parsed = JSON.parse(stored)
      // (a choice made when the pad sets were the account's names no space: there is no pad set)
      return parsed?.spaceId ? parsed : null
    } catch (err) {
      console.warn('[PadSetService] Failed to parse active pad set from localStorage:', err)
    }
  }
  return null
}

export async function listPadSets(force = false): Promise<PadSet[]> {
  const moved = new Map<string, PadSet[]>()
  for (const space of (await listSpaces()).filter(space => space.team && !space.team.churchId)) {
    const db = await openSpace(space.id)
    try {
      const store = new SpaceDataStore(db)
      if (!(await store.state()).enabled) continue
      moved.set(
        space.id,
        (await store.padSets()).map(pad => ({
          id: pad.padSetId,
          name: pad.name,
          version: pad.version,
          modifiedTime: pad.modifiedAt,
          spaceId: space.id,
          spaceName: spaceTitle(space),
        }))
      )
    } finally {
      db.db?.close()
    }
  }
  if (moved.size) force = true
  if (!force && padSetListCache) {
    return padSetListCache
  }

  if (!force && padSetListPromise) {
    return padSetListPromise
  }

  padSetListPromise = (async () => {
    const sets: PadSet[] = [...moved.values()].flat()
    const sources = (await padSources()).filter(source => !moved.has(source.spaceId))
    // (each place on its own: one that cannot be reached leaves the others' sets)
    const listed = await Promise.all(
      sources.map(source =>
        source.storage.listSets().catch(error => {
          console.warn(`[PadSetService] Failed to list the pad sets of ${source.name}:`, error)
          return []
        })
      )
    )
    for (const [index, source] of sources.entries()) {
      for (const set of listed[index]) {
        sets.push({
          id: set.ref,
          name: set.name,
          modifiedTime: set.modified,
          spaceId: source.spaceId,
          spaceName: source.name,
        })
      }
    }

    await forgetChangedSets(sets)
    padSetListCache = sets
    padSetListPromise = null
    return sets
  })()

  return padSetListPromise
}

/**
 * Upload a pad set to a space's pads (`spaceId`). A set of the same name there is replaced; in a
 * team space only an admin may do that, and anyone else is told to give it another name (the
 * Worker's rule: worker/src/team-pads.ts).
 */
export async function uploadPadSet(
  zipFile: File | null | undefined,
  padSetName?: string,
  onProgress?: (uploaded: number, total: number) => void,
  spaceId?: string | null
): Promise<PadSet> {
  if (!zipFile) {
    throw new UserError(t('pads-no-file'))
  }

  const normalizedName = (padSetName || derivePadSetName(zipFile.name)).trim()
  if (!normalizedName) {
    throw new UserError(t('pads-no-name'))
  }

  const padFiles = await extractPadFiles(await readZip(zipFile))

  // Validate key coverage
  const missingKeys = PAD_FILE_KEYS.filter(key => !padFiles.has(key))
  if (missingKeys.length > 0) {
    throw new UserError(t('pads-missing-keys', { keys: missingKeys.join(', ') }))
  }

  const source = await sourceOf(spaceId)
  const padStorage = source.storage

  let folderId: string
  if (padStorage.replaceSet)
    folderId = await padStorage.replaceSet(normalizedName, padFiles, onProgress)
  else {
    // Ensure folder exists
    folderId = await padStorage.ensureSet(normalizedName)

    // Clear old contents (a set that was there: a new one has none) and cached media
    if ((await padStorage.listFiles(folderId)).length > 0) await padStorage.trashFiles(folderId)

    // Upload each file
    onProgress?.(0, PAD_FILE_KEYS.length)
    for (const [index, key] of PAD_FILE_KEYS.entries()) {
      // (every key is there: checked above)
      const data = padFiles.get(key) as Uint8Array<ArrayBuffer>
      const blob = new Blob([data], { type: 'audio/mpeg' })
      await padStorage.addFile(folderId, key, blob)
      onProgress?.(index + 1, PAD_FILE_KEYS.length)
    }
  }
  await invalidatePadSetCache(folderId)

  padSetListCache = null
  window.dispatchEvent(new PadSetListUpdatedEvent())

  const padSet: PadSet = {
    id: folderId,
    name: normalizedName,
    spaceId: source.spaceId,
    spaceName: source.name,
  }
  const db = await openSpace(source.spaceId)
  try {
    const store = new SpaceDataStore(db)
    const previous = (await store.padSets()).find(pad => pad.padSetId === folderId)
    await store.savePadSet({
      padSetId: folderId,
      name: normalizedName,
      version: previous?.version ?? 0,
      modifiedAt: new Date().toISOString(),
    })
  } finally {
    db.db?.close()
  }
  // The first set uploaded is the one to use: there is no default to fall back on
  if (!getActivePadSet()) await selectPadSet(folderId)
  return padSet
}

/** How many bytes of audio a pad set holds on the server (for an export to say how big it would be) */
export async function padSetSize(padSet: PadSet): Promise<number> {
  const files = await (await sourceOf(padSet.spaceId)).storage.listFiles(padSet.id)
  return files.reduce((total, file) => total + file.size, 0)
}

/** A pad set's audio, by key, read from the server (or what was kept of it) */
export async function readPadSetAudio(padSet: PadSet): Promise<Map<string, ArrayBuffer>> {
  const files = await ensurePadSetMetadata(padSet)
  const { storage } = await sourceOf(padSet.spaceId)
  const audio = new Map<string, ArrayBuffer>()
  for (const key of PAD_FILE_KEYS) {
    audio.set(key, await storage.read((files[key] as PadFile).fileId))
  }
  return audio
}

export async function selectPadSet(padSetId: string): Promise<PadSet> {
  const padSets = await listPadSets()
  const padSet = padSets.find(set => set.id === padSetId)
  if (!padSet) throw new UserError(t('pads-gone'))

  await ensurePadSetMetadata(padSet)

  writeLocalStorage(PAD_SET_SELECTION_KEY, JSON.stringify(padSet))
  window.dispatchEvent(new PadSetChangedEvent(padSet))
  return padSet
}

export async function ensurePadKeyCached(padSet: PadSet, key: string): Promise<void> {
  if (!key) return
  if (typeof caches === 'undefined') {
    console.warn('[PadSetService] Cache Storage is unavailable in this environment.')
    return
  }

  const normalizedKey = normalizePadKey(key)
  if (!normalizedKey) {
    throw new Error(`Invalid pad key "${key}"`)
  }

  const cache = await caches.open(PAD_CACHE_NAME)
  const request = new Request(getPadCacheUrl(padSet.id, normalizedKey))
  const cached = await cache.match(request)
  if (cached) {
    return
  }

  const inflightKey = `${padSet.id}:${normalizedKey}`
  if (INFLIGHT_PAD_DOWNLOADS.has(inflightKey)) {
    return INFLIGHT_PAD_DOWNLOADS.get(inflightKey)
  }

  const downloadPromise = (async () => {
    const metadata = await ensurePadSetMetadata(padSet)
    const entry: PadFile | undefined = metadata[normalizedKey]
    if (!entry) {
      throw new UserError(t('pads-set-missing-key', { name: padSet.name, key: normalizedKey }))
    }

    const { storage } = await sourceOf(padSet.spaceId)
    const buffer = await storage.read(entry.fileId).catch(async error => {
      // (a file this device knew of that the storage does not have: a version of the set since replaced, whose audio has
      // been cleaned away. What was kept of that version goes too, so that no key of it plays beside one of the new: the
      // set is listed again, and its file for the key read once more)
      if ((error as { status?: number }).status !== 404) throw error
      await invalidatePadSetCache(padSet.id)
      // (a set listed again has every key, or it would have thrown)
      const again = (await ensurePadSetMetadata(padSet))[normalizedKey] as PadFile
      return storage.read(again.fileId)
    })
    const blob = new Blob([buffer], { type: entry.mimeType })
    await cache.put(
      request,
      new Response(blob, {
        headers: {
          'Content-Type': entry.mimeType,
          'Cache-Control': 'public, max-age=31536000',
        },
      })
    )
  })().finally(() => {
    INFLIGHT_PAD_DOWNLOADS.delete(inflightKey)
  })

  INFLIGHT_PAD_DOWNLOADS.set(inflightKey, downloadPromise)
  return downloadPromise
}

export function getPadCacheUrl(padSetId: string, key: string): string {
  return `/pad-sets/${encodeURIComponent(padSetId)}/${encodeURIComponent(key)}.mp3`
}

export async function isPadKeyCached(
  padSet: PadSet | null | undefined,
  key: string | null | undefined
): Promise<boolean> {
  if (!padSet || !key) return false
  if (typeof caches === 'undefined') {
    return false
  }

  const normalizedKey = normalizePadKey(key)
  if (!normalizedKey) {
    return false
  }

  const cache = await caches.open(PAD_CACHE_NAME)
  const request = new Request(getPadCacheUrl(padSet.id, normalizedKey))
  const cached = await cache.match(request)
  return !!cached
}

function uniqueNormalizedPadKeys(keys: string[] = []): string[] {
  const normalized = keys.map(key => normalizePadKey(key)).filter((key): key is string => !!key)
  return Array.from(new Set(normalized))
}

/**
 * Fetch pads for these keys in the background, so they are there to play. Only if there is a
 * pad set, and the player and its pads are on and the device can play them.
 * @returns how many keys it set about fetching
 */
export function preloadPadKeys(
  keys: string[] = [],
  padSet: PadSet | null = getActivePadSet()
): number {
  if (!padSet || !wantsPads()) return 0
  const normalizedKeys = uniqueNormalizedPadKeys(keys)
  if (normalizedKeys.length === 0) return 0

  normalizedKeys.forEach((key, index) => {
    setTimeout(() => {
      ensurePadKeyCached(padSet, key).catch(error => {
        console.warn(`[PadSetService] Failed to preload pad key ${key}:`, error)
      })
    }, index * PAD_PRELOAD_DELAY_MS)
  })
  return normalizedKeys.length
}

export function preloadPadKey(key: string, padSet: PadSet | null = getActivePadSet()): void {
  preloadPadKeys([key], padSet)
}

export function preloadPadKeysForSongs(
  songs: { currentKey?: string; metadata?: { key?: string }; originalKey?: string | null }[] = [],
  padSet: PadSet | null = getActivePadSet()
): void {
  const keys = songs
    .map(song => song?.currentKey || song?.metadata?.key || song?.originalKey)
    .filter((key): key is string => !!key)
  preloadPadKeys(keys, padSet)
}

export function derivePadSetName(filename = ''): string {
  const base = filename.replace(/\.[^.]+$/, '')
  const sanitized = base.replace(/[^a-zA-Z0-9\s_-]+/g, '')
  const spaced = sanitized.replace(/[-_]+/g, ' ').trim()
  return spaced || 'New Pad Set'
}

function getCacheState(): Record<string, PadSetMetadata> {
  try {
    return JSON.parse(localStorage.getItem(PAD_SET_CACHE_STATE_KEY) ?? 'null') || {}
  } catch {
    return {}
  }
}

function saveCacheState(state: Record<string, PadSetMetadata>): void {
  writeLocalStorage(PAD_SET_CACHE_STATE_KEY, JSON.stringify(state))
}

async function clearPadSetCache(cache: Cache, padSetId: string): Promise<void> {
  const keys = await cache.keys()
  const prefix = `/pad-sets/${encodeURIComponent(padSetId)}/`
  const removals = keys
    .filter(request => request.url.includes(prefix))
    .map(request => cache.delete(request))
  await Promise.all(removals)
}

/** The files of a pad set, by key (listed from the server, and then kept) */
async function ensurePadSetMetadata(padSet: PadSet): Promise<Record<string, PadFile>> {
  const cacheEntry = PAD_SET_METADATA_CACHE.get(padSet.id)
  if (cacheEntry && metadataMatches(cacheEntry, padSet)) {
    return cacheEntry.files
  }

  const cacheState = getCacheState()
  const storedEntry = cacheState[padSet.id]
  if (storedEntry?.files && metadataMatches(storedEntry, padSet)) {
    PAD_SET_METADATA_CACHE.set(padSet.id, storedEntry)
    return storedEntry.files
  }

  const files = await (await sourceOf(padSet.spaceId)).storage.listFiles(padSet.id)
  const fileMap: Record<string, PadFile> = {}

  for (const file of files) {
    const key =
      normalizePadKey(file.padKey) || normalizePadKey(extractPadKeyFromFilename(file.name))
    if (key) fileMap[key] = { fileId: file.ref, mimeType: file.type }
  }

  const missingKeys = PAD_FILE_KEYS.filter(key => !fileMap[key])
  if (missingKeys.length > 0) {
    throw new UserError(
      t('pads-set-missing-files', { name: padSet.name, keys: missingKeys.join(', ') })
    )
  }

  const entry: PadSetMetadata = {
    modifiedTime: padSet.modifiedTime || new Date().toISOString(),
    cachedAt: new Date().toISOString(),
    files: fileMap,
  }

  cacheState[padSet.id] = entry
  saveCacheState(cacheState)
  PAD_SET_METADATA_CACHE.set(padSet.id, entry)
  return fileMap
}

/** Whether what was kept of a set is of the version of it the server has (any, if it said none) */
function metadataMatches(entry: PadSetMetadata, padSet: PadSet): boolean {
  return !padSet.modifiedTime || entry.modifiedTime === padSet.modifiedTime
}

/** Forget what was kept of a set's files, so they are listed again (the audio kept stays) */
function forgetPadSetFiles(padSetId: string): void {
  PAD_SET_METADATA_CACHE.delete(padSetId)
  const cacheState = getCacheState()
  if (cacheState[padSetId]) {
    delete cacheState[padSetId]
    saveCacheState(cacheState)
  }
}

/**
 * Sets listed with a version (`modifiedTime`) other than the one this device kept files and audio of: replaced on another
 * device. What was kept of them goes, all at once, so that the next key played is of the new version and no key of the old
 * one is left beside it; and the set chosen, if it is one, is now that version (docs/STORAGE_API.md).
 */
async function forgetChangedSets(sets: PadSet[]): Promise<void> {
  const kept = getCacheState()
  const active = getActivePadSet()
  for (const set of sets) {
    if (!set.modifiedTime) continue
    const known = PAD_SET_METADATA_CACHE.get(set.id)?.modifiedTime ?? kept[set.id]?.modifiedTime
    if (known && known !== set.modifiedTime) await invalidatePadSetCache(set.id)
    if (active?.id === set.id && active.modifiedTime !== set.modifiedTime) {
      const chosen = { ...active, ...set }
      writeLocalStorage(PAD_SET_SELECTION_KEY, JSON.stringify(chosen))
      window.dispatchEvent(new PadSetChangedEvent(chosen))
    }
  }
}

async function invalidatePadSetCache(padSetId: string): Promise<void> {
  forgetPadSetFiles(padSetId)

  if (typeof caches !== 'undefined') {
    const cache = await caches.open(PAD_CACHE_NAME)
    await clearPadSetCache(cache, padSetId)
  }
}

async function extractPadFiles(zip: ZipArchive): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const padFiles = new Map<string, { data: Uint8Array<ArrayBuffer>; pathLength: number }>()

  for (const entry of zip.entries) {
    if (!entry.fileName || entry.fileName.endsWith('/')) continue
    if (!entry.fileName.toLowerCase().endsWith('.mp3')) continue
    if (entry.flags & 0x01) {
      throw new UserError(t('pads-encrypted'))
    }

    const key = normalizePadKey(extractPadKeyFromFilename(entry.fileName))
    if (!key) continue

    const data = await zip.read(entry)
    const existing = padFiles.get(key)
    if (!existing || entry.fileName.length < existing.pathLength) {
      padFiles.set(key, { data, pathLength: entry.fileName.length })
    }
  }

  const normalized = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const [key, value] of padFiles.entries()) {
    normalized.set(key, value.data)
  }
  return normalized
}

function readLocalStorage(key: string): string | null {
  return localStorage.getItem(key)
}

function writeLocalStorage(key: string, value: string): void {
  localStorage.setItem(key, value)
}

declare global {
  interface GlobalEventHandlersEventMap {
    [PadSetChangedEvent.type]: PadSetChangedEvent
    [PadSetListUpdatedEvent.type]: PadSetListUpdatedEvent
  }
}
