/** Church library charts sync as one versioned ChordPro/MusicXML bundle. PDFs stay out of this path. */

import { callWorker, TeamError, type WorkerConnection } from '../account/worker-call.ts'
import { ChordProParser } from '../chart/parser.ts'
import { tempoBpm } from '../chart/tempo.ts'
import type { DataChange } from '../data-changes.ts'
import type {
  ChordProRecord,
  LibraryClash,
  LibraryClashKind,
  ScoreRecord,
  SongRecord,
} from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { NO_CHANGE } from '../db.ts'
import { copyAsVariant } from '../library/chart-edit.ts'
import { chartFields } from '../library/song-add.ts'
import {
  detailsHere,
  detailsThere,
  firstDetails,
  recordFrom,
  sentAsTheyAre,
} from '../library/song-fields.ts'
import { FROM_LIBRARY, songSource } from '../library/song-source.ts'
import { normalizeTitle } from '../library/song-title.ts'
import { recordSpan, tally } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { ulid } from '../ulid.ts'
import { sha256Hex } from '../utils/bytes.ts'
import { hashText } from '../utils/hash.ts'
import { eachThenTell, PartlySynced } from './partly-synced.ts'
import {
  agreedByUpload,
  decideDeletion,
  decideSong,
  type SongDecision,
  whatToTrust,
} from './song-sync-decision.ts'
import type { ReportSongs } from './song-sync-progress.ts'
import type { SpaceSong } from './space-data-types.ts'
import { unknownIn, withUnknown } from './unknown-fields.ts'

export interface SongBundle {
  format: 1
  chordpro: string
  musicxml: string | null
  /** The text before an edit, and its hash then: only on an edited chart */
  base?: string
  editedFrom?: string
  /** The score before an edit: only of an edited one */
  baseMusicxml?: string
}

/** The fields of a bundle that this version of the app knows. The hash goes by their order, so a new one goes last (docs/CENTRAL_STORAGE.md) */
const BUNDLE_FIELDS = {
  format: true,
  chordpro: true,
  musicxml: true,
  base: true,
  editedFrom: true,
  baseMusicxml: true,
} as const satisfies Record<keyof SongBundle, true>

/** Whether a chart was taken by a version of the app that did not know a field of its bundle that this one does: it is taken again, to be read */
const isFromBefore = (chart: ChordProRecord | undefined) =>
  Object.keys(chart?.unknown ?? {}).some(field => Object.hasOwn(BUNDLE_FIELDS, field))

/** Who added a song to the library (null: no name given, or gone) and when (null: not known) */
interface SongCreator {
  songUuid: string
  at: string | null
  by: string | null
}
interface SongIndex {
  songs: SpaceSong[]
}
interface BundleResponse {
  song: SpaceSong
  bundle: SongBundle
}

/** The most songs of one pass given a span of their own: the rest are in the list on the pass's span */
const MAX_CLASH_SPANS = 25

/** A fact for a span, which has no null: nothing is an empty string */
const fact = (value: string | number | null | undefined): string | number => value ?? ''

/** A song's bundle that this version of the app cannot read: the song stays as it is here, and in the library */
class UnreadableBundle extends Error {}

/** Songs that could not be taken or sent, each for a reason of its own: all the others were synced */
export class LibrarySongsNotSynced extends PartlySynced {
  constructor(reasons: ReadonlyMap<string, string>) {
    const each = [...new Set(reasons.values())].join('; ')
    super(`${t('library-songs-not-synced', { count: reasons.size })} (${each})`)
    this.name = 'LibrarySongsNotSynced'
  }
}

export class LibrarySongSyncConflict extends PartlySynced {
  /** Which songs clashed and why (ids and reason codes, never titles or chart text): so a conflict that does not clear can be found */
  readonly songs: string[]
  constructor(songs: string[] = []) {
    super(
      songs.length
        ? `${t('library-song-sync-conflict')} (${songs.join('; ')})`
        : t('library-song-sync-conflict')
    )
    this.name = 'LibrarySongSyncConflict'
    this.songs = songs
  }
}

async function chartAndBundle(db: ChordlessDB, song: SongRecord) {
  tally('chordless.sync.song_bundle_reads')
  const [chart, score] = await Promise.all([
    db.getChordPro(song.chordproFileId),
    db.getScore(song.uuid),
  ])
  return { bundle: bundleOf(chart, score), isFromBefore: isFromBefore(chart) }
}

const localBundle = async (db: ChordlessDB, song: SongRecord): Promise<SongBundle | null> =>
  (await chartAndBundle(db, song)).bundle

function bundleOf(
  chart: ChordProRecord | undefined,
  score: ScoreRecord | undefined
): SongBundle | null {
  if (!chart) return null
  const known: SongBundle = {
    format: 1,
    chordpro: chart.content,
    musicxml: score?.xml ?? null,
    // (only an edited chart has them, so the bundle of every other is what it was, and so is its hash)
    ...(chart.base !== undefined && chart.editedFrom !== undefined
      ? { base: chart.base, editedFrom: chart.editedFrom }
      : {}),
    ...(score?.base !== undefined ? { baseMusicxml: score.base } : {}),
  }
  return withUnknown(known, chart.unknown)
}

const bundleHash = (bundle: SongBundle) => sha256Hex(JSON.stringify(bundle))

/** Whether this device uploaded this chart (or these details) to its library with no answer */
function sentBefore(song: SongRecord, field: 'hash' | 'metadata', value: string | null): boolean {
  for (const attempt of song.libraryAttempts ?? []) if (attempt[field] === value) return true
  return false
}

/** How many uploads sent with no answer a song remembers */
const MAX_ATTEMPTS = 5

/** What a song says it came from, not how it reached this device */
function originOf(song: SongRecord): string | null {
  const source = songSource(song.importSource)
  return /^[a-z][a-z0-9-]{0,31}$/.test(source) ? source : null
}

/** The details of a song that are compared with the library's, and hashed: a stored format (see `docs/SYNC_ARCHITECTURE.md`) */
export const metadata = (song: SongRecord) => detailsHere(song, originOf(song))

export const remoteMetadata = detailsThere

export const metadataHash = (value: ReturnType<typeof metadata>) => sha256Hex(JSON.stringify(value))

/**
 * The hash the details had before they said where a chart came from, how it was made and what was found of it: the same
 * fields, in the same order, without those. A device that last agreed with the library before that remembers this one, so a
 * song it has not touched hashes differently now, and looks changed here. It is the same song: told apart by this.
 */
export const legacyMetadataHash = (value: ReturnType<typeof metadata>) =>
  sha256Hex(JSON.stringify(firstDetails(value)))

/** Apply remote metadata in the same local IndexedDB transaction that checks the compared version. */
function applyRemoteMetadata(
  db: ChordlessDB,
  snapshot: SongRecord,
  remote: SpaceSong,
  metadataDigest: string
): Promise<SongRecord | undefined> {
  const compared = (song: SongRecord) =>
    JSON.stringify([song.version, song.libraryHash, song.libraryMetadataHash, metadata(song)])
  const seen = compared(snapshot)
  return db.updateSong(snapshot.uuid, current => {
    if (compared(current) !== seen) return NO_CHANGE
    Object.assign(current, recordFrom(remote), {
      titleNormalized: normalizeTitle(remote.title),
      version: remote.version,
      libraryHash: remote.contentHash,
      libraryMetadataHash: metadataDigest,
    })
    // (an upload from before this has not arrived, and the library would refuse it now: were it remembered, another device that puts the
    // details back to what they were then would be taken for it)
    delete current.libraryAttempts
  })
}

/**
 * Record the library's version of a song that this device has as it is. A song that already says so is left alone: a
 * write would rewrite its search index and tell every page and tab it changed, for every song of the library, at every
 * sync (`known` is the song as this sync read it, and spares the database a transaction)
 */
async function saveVersion(
  db: ChordlessDB,
  id: string,
  version: number,
  hash: string,
  sharedMetadataHash: string,
  known?: SongRecord
) {
  const isSaved = (song: SongRecord) =>
    song.version === version &&
    song.libraryHash === hash &&
    song.libraryMetadataHash === sharedMetadataHash &&
    !song.libraryAttempts
  if (known && isSaved(known)) return
  await db.updateSong(id, song => {
    if (isSaved(song)) return NO_CHANGE
    song.version = version
    song.libraryHash = hash
    song.libraryMetadataHash = sharedMetadataHash
    // (what the library holds is known now: nothing sent before is waiting for an answer)
    delete song.libraryAttempts
  })
}

async function download(
  db: ChordlessDB,
  response: BundleResponse,
  previous?: SongRecord,
  expectedLocalHash?: string | null,
  preserveMetadata = false,
  expectedLocalMetadataHash?: string
) {
  tally('chordless.sync.songs_down')
  const { song: remote, bundle } = response
  if (
    bundle.format !== 1 ||
    typeof bundle.chordpro !== 'string' ||
    !(bundle.musicxml === null || typeof bundle.musicxml === 'string') ||
    !(bundle.base === undefined || typeof bundle.base === 'string') ||
    !(bundle.editedFrom === undefined || typeof bundle.editedFrom === 'string') ||
    !(bundle.baseMusicxml === undefined || typeof bundle.baseMusicxml === 'string')
  )
    throw new UnreadableBundle('The library returned an invalid song bundle')
  if ((await bundleHash(bundle)) !== remote.contentHash)
    throw new UnreadableBundle('The library song bundle failed its integrity check')
  const parser = new ChordProParser()
  const parsed = parser.parse(bundle.chordpro)
  const now = remote.modifiedAt
  const chordproFileId = previous?.chordproFileId ?? `chordpro-${ulid()}`
  const chartHash = hashText(bundle.chordpro)
  const unknown = unknownIn(bundle, BUNDLE_FIELDS)
  const fields = chartFields(parsed.metadata)
  const sharedMetadataHash = await metadataHash(remoteMetadata(remote))
  // (the library's details, unless this device's own are being kept)
  const theirs = recordFrom(remote)
  const details =
    preserveMetadata && previous ? previous : { ...theirs, key: theirs.key ?? fields.key ?? null }
  const record: SongRecord = {
    ...previous,
    ...details,
    uuid: remote.songUuid,
    chordproFileId,
    titleNormalized: normalizeTitle(details.title),
    author: fields.author ?? null,
    copyright: fields.copyright ?? null,
    originalKey: fields.originalKey ?? null,
    tempo: previous?.tempo ?? tempoBpm(fields.tempo),
    originalTempo: previous?.originalTempo ?? tempoBpm(fields.originalTempo),
    time: fields.time ?? null,
    importDate: previous?.importDate ?? now,
    importUser: previous?.importUser ?? null,
    importSource: details.importSource ?? previous?.importSource ?? FROM_LIBRARY,
    sourceUrl: previous?.sourceUrl ?? null,
    modifiedDate: now,
    contentHash: chartHash,
    version: remote.version,
    ...(remote.deletedAt ? { deletedAt: remote.deletedAt } : {}),
    libraryHash: remote.contentHash,
    libraryMetadataHash: sharedMetadataHash,
  }
  delete record.libraryAttempts
  // (the library's version is what this device has now: nothing clashes)
  delete record.libraryClash
  const chart: ChordProRecord = {
    id: chordproFileId,
    content: bundle.chordpro,
    contentHash: chartHash,
    ...(bundle.base !== undefined && bundle.editedFrom !== undefined
      ? { base: bundle.base, editedFrom: bundle.editedFrom }
      : {}),
    ...(unknown ? { unknown } : {}),
    ...(previous ? {} : { createdDate: now }),
    modifiedDate: now,
  }
  const oldScore = await db.getScore(remote.songUuid)
  const score: ScoreRecord | null =
    bundle.musicxml === null
      ? null
      : {
          uuid: remote.songUuid,
          xml: bundle.musicxml,
          ...(bundle.baseMusicxml !== undefined ? { base: bundle.baseMusicxml } : {}),
          key: fields.key ?? null,
          createdDate: oldScore?.createdDate ?? now,
          modifiedDate: now,
          contentHash: hashText(bundle.musicxml),
        }
  const current = await db.getSong(remote.songUuid)
  const currentChart = current ? await db.getChordPro(current.chordproFileId) : undefined
  if (previous) {
    const currentBundle = bundleOf(currentChart, oldScore)
    if (
      !current ||
      current.modifiedDate !== previous.modifiedDate ||
      (expectedLocalHash !== undefined &&
        (currentBundle ? await bundleHash(currentBundle) : null) !== expectedLocalHash) ||
      (expectedLocalMetadataHash !== undefined &&
        (await metadataHash(metadata(current))) !== expectedLocalMetadataHash)
    )
      throw new LibrarySongSyncConflict()
  } else if (current) {
    throw new LibrarySongSyncConflict()
  }
  const saved = await db.saveLibraryBundle(record, chart, score, {
    song: current,
    chart: currentChart,
    score: oldScore,
  })
  if (saved === false) throw new LibrarySongSyncConflict()
  return { chart: chordproFileId, hash: remote.contentHash }
}

/** Pull remote updates and push local additions/edits. D1 versions prevent either side overwriting unseen work. */
export async function syncLibrarySongs(
  teamId: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  options: SongSyncOptions = {}
): Promise<void> {
  await syncLibrarySongsAt(
    `/api/teams/${encodeURIComponent(teamId)}/library/songs`,
    db,
    connection,
    options
  )
}

/** The songs of the person's own library (a Personal space that has moved to the server) */
export async function syncPersonalLibrarySongs(
  libraryId: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  options: SongSyncOptions = {}
): Promise<void> {
  await syncLibrarySongsAt(
    `/api/libraries/${encodeURIComponent(libraryId)}/songs`,
    db,
    connection,
    options
  )
}

export interface SongSyncOptions {
  /** Songs processed in this pass, including downloads, updates and new uploads. */
  report?: ReportSongs
  /** Told how many of the songs to send have been sent, as they go (a move shows it) */
  progress?: (sent: number, total: number) => void
}

/** Bound concurrent bundle transfers and local comparisons on a full library sync. */
const SONGS_AT_ONCE = 4

/** Run `work` on each item, up to `limit` at once; the first failure stops it taking more and is what is thrown */
async function inParallel<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
  completed: () => void
): Promise<void> {
  let next = 0
  let failure: unknown
  let failed = false
  const worker = async () => {
    while (!failed && next < items.length) {
      const item = items[next++]
      try {
        await work(item)
        completed()
      } catch (error) {
        if (!failed) failure = error
        failed = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (failed) throw failure
}

/** A bundle whose contents we verified on this page. Never keep chart text or MusicXML here. */
interface VerifiedBundle {
  chart: string
  hash: string
}

interface Comparison {
  etag: string | null
  verified: Map<string, VerifiedBundle>
  changedCharts: Set<string>
}

/** A new index can change one song. Check metadata from both sides before reusing any bundle. */
function unchangedBundle(
  pass: Comparison | undefined,
  song: SongRecord | undefined,
  server: SpaceSong
) {
  if (!pass || !song) return
  const checked = pass.verified.get(song.uuid)
  if (
    checked &&
    !pass.changedCharts.has(checked.chart) &&
    checked.chart === song.chordproFileId &&
    checked.hash === song.libraryHash &&
    checked.hash === server.contentHash &&
    song.version === server.version &&
    (song.deletedAt ?? null) === (server.deletedAt ?? null) &&
    !song.deletionChange &&
    !song.libraryAttempts &&
    !song.libraryClash &&
    JSON.stringify(metadata(song)) === JSON.stringify(remoteMetadata(server))
  )
    return checked
}

// A reload must still check everything for edits made while this page wasn't listening.
const compared = new Map<string, Comparison>()
let changes = 0

/** Require a fresh index after a local write. A chart can be shared by several songs. */
export function songsChangedHere(change?: Pick<DataChange, 'kind' | 'ids'>): void {
  changes++
  if (!change?.ids) {
    compared.clear()
    return
  }
  for (const pass of compared.values()) {
    pass.etag = null
    for (const id of change.ids) {
      if (change.kind === 'chart') pass.changedCharts.add(id)
      else pass.verified.delete(id)
    }
  }
}

/** The syncs of each library that are running or waiting, newest last: one goes at a time (see `syncLibrarySongsAt`) */
const running = new Map<string, { turn: Promise<void>; root: string; changes: number }>()

/**
 * One sync of a library's songs at a time. A move to the server sends a hundred songs one after another, which takes a
 * minute, and the app syncs by itself (a tick, a return to the page, a button) in that time: a second sync that lists
 * the library while the first is part way sends the songs the first has not reached yet, and the first then finds them
 * already there and is refused (409). The second waits for the first, then finds nothing to do. Another tab waits too,
 * where the browser has Web Locks.
 */
async function syncLibrarySongsAt(
  root: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  options: SongSyncOptions = {}
): Promise<void> {
  const key = db.teamId ? db.dbName : `${root}:${db.dbName ?? ''}`
  const active = running.get(key)
  // Two team routes can reach the same church library on this device. Its setlists still
  // sync independently. An edit during the pass always gets another comparison.
  if (active && active.root !== root && active.changes === changes && !options.progress)
    return active.turn
  const previous = active?.turn ?? Promise.resolve()
  const asked = performance.now()
  const turn = previous
    // (told by whoever asked for that sync: this one goes whatever became of it)
    .catch(() => undefined)
    /* v8 ignore next 7 -- Web Locks is the browser's, for a second tab; Node has none, and the queue above is what the tests hold */
    .then(() =>
      navigator.locks
        ? navigator.locks.request(`chordless-library-songs-${key}`, () => {
            tally('chordless.sync.songs_wait_ms', Math.round(performance.now() - asked))
            return syncLibrarySongsNow(root, key, db, connection, options)
          })
        : syncLibrarySongsNow(root, key, db, connection, options)
    )
  running.set(key, { turn, root, changes })
  try {
    await turn
  } finally {
    if (running.get(key)?.turn === turn) running.delete(key)
  }
}

/** One pass over a library's songs: what it is of, and what it has found so far */
interface SongPass {
  readonly root: string
  readonly db: ChordlessDB
  readonly connection: WorkerConnection
  /** The songs when it began, here (those deleted too) and in the library's index */
  readonly local: ReadonlyMap<string, SongRecord>
  readonly remote: ReadonlyMap<string, SpaceSong>
  /** The songs whose charts are known to be the library's */
  readonly verified: Map<string, VerifiedBundle>
  /** The charts written over by the library's */
  readonly replacedCharts: Set<string>
  /** Each clash, as it is told */
  readonly conflicts: string[]
  /** The songs that clash, by what the clash is: recorded on each at the end of the pass */
  readonly found: Map<string, LibraryClash>
  /** Songs where a clash was only a race with a change made here while the pass ran: neither recorded nor cleared */
  readonly racing: Set<string>
  /** Everything the compare knew of a song when it found it clashing: hashes and versions, never titles or chart text */
  readonly clashes: Record<string, string | number | boolean>[]
  /** Why each song that could not be taken or sent could not (ids and reasons, never titles or chart text) */
  readonly notSynced: Map<string, string>
  /** Whether it left something of this device's to send (a song's details kept while its chart was taken from the library) */
  unfinished: boolean
}

async function syncLibrarySongsNow(
  root: string,
  key: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  { progress, report }: SongSyncOptions,
  second = false
): Promise<void> {
  const changesBefore = changes
  const previous = compared.get(key)
  const known = previous?.etag
  const indexStarted = performance.now()
  const response = await callWorker(
    {
      path: root,
      headers: known ? { 'If-None-Match': known } : undefined,
      allowNotModified: true,
    },
    connection
  )
  if (response.status === 304) {
    // (nothing new: no song is read, which is what a sync with nothing to do should cost)
    tally('chordless.sync.songs_index_ms', Math.round(performance.now() - indexStarted))
    tally('chordless.sync.songs_not_modified')
    return
  }
  compared.delete(key)
  const index = (await response.json()) as SongIndex
  if (!Array.isArray(index.songs)) throw new Error('The library returned an invalid song index')
  const pass: SongPass = {
    root,
    db,
    connection,
    remote: new Map(index.songs.map(song => [song.songUuid, song])),
    local: new Map((await db.getAllSongs({ includeDeleted: true })).map(song => [song.uuid, song])),
    verified: new Map(),
    replacedCharts: new Set(),
    conflicts: [],
    found: new Map(),
    racing: new Set(),
    clashes: [],
    notSynced: new Map(),
    unfinished: false,
  }
  const { local, remote, verified } = pass
  // (what this device spends on the songs itself, apart from the calls: the numbers a slow sync is looked at by)
  tally('chordless.sync.songs_index_ms', Math.round(performance.now() - indexStarted))
  tally('chordless.sync.song_index_rows', remote.size)
  if (!previous) tally('chordless.sync.song_full_comparisons')
  // Count the songs that need work. Reusing a verified bundle should not move the bar.
  const pending = [...remote].filter(([id, server]) => {
    const checked = unchangedBundle(previous, local.get(id), server)
    if (!checked) return true
    verified.set(id, checked)
    return false
  })
  tally('chordless.sync.songs_skipped', verified.size)
  tally('chordless.sync.songs_compared', pending.length)
  const additions = [...local.values()].filter(song => !remote.has(song.uuid))
  const total = pending.length + additions.length
  let done = 0
  const completed = () => report?.(++done, total)
  if (total) report?.(0, total)

  // Each UUID occurs once. Finish reconciling these songs before sending any new local ones.
  await inParallel(
    pending,
    SONGS_AT_ONCE,
    song => aloneIfItFails(pass, song[0], () => reconcileSong(pass, song)),
    completed
  )
  const { sent, merged } = await sendNewSongs(pass, additions, completed, progress)
  await recordClashes(db, pass.found, pass.racing, local, remote)
  // (a library with no songs has nobody to name)
  if ((remote.size || sent) && !(await recordCreated(root, db, local, connection)))
    pass.unfinished = true
  if (pass.conflicts.length) {
    tellOfClashes(pass, pending.length, second)
    throw new LibrarySongSyncConflict(pass.conflicts)
  }
  // (songs that were the church's already are downloaded in place of this device's own, once more through)
  if (merged && !second) return syncLibrarySongsNow(root, key, db, connection, { report }, true)
  if (pass.notSynced.size) {
    for (const [id, reason] of pass.notSynced)
      recordSpan('chordless.sync.song_not_synced', {
        'chordless.sync.library_root': root,
        'chordless.sync.song.id': id,
        'chordless.sync.reason': reason,
        'chordless.sync.songs_local': local.size,
        'chordless.sync.songs_compared': pending.length,
      })
    throw new LibrarySongsNotSynced(pass.notSynced)
  }
  const next = whatToTrust({
    etag: response.headers.get('ETag'),
    settled: changes === changesBefore && !pass.unfinished,
    charts: [...verified.values()].map(bundle => bundle.chart),
    replacedCharts: pass.replacedCharts,
  })
  if (next) compared.set(key, { etag: next.etag, verified, changedCharts: pass.replacedCharts })
}

/**
 * Take or send a song. Where that fails for what the song is (this version of the app cannot read it, or the library will not have it), it is
 * noted, to be told at the end, and the others go on. Any other failure is of the connection, the account, or a race with another device
 */
async function aloneIfItFails(pass: SongPass, id: string, work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    const isOfTheSong =
      error instanceof UnreadableBundle ||
      (error instanceof TeamError && (error.status === 400 || error.status === 413))
    if (!isOfTheSong) throw error
    pass.notSynced.set(id, error.message)
    pass.unfinished = true
  }
}

/** The library's chart and lead sheet of a song */
async function bundleThere({ root, connection }: SongPass, id: string): Promise<BundleResponse> {
  const result = await callWorker({ path: `${root}/${encodeURIComponent(id)}/bundle` }, connection)
  return (await result.json()) as BundleResponse
}

/** Bring a song that the library has, and this device may have, to be the same in both, or find that it clashes */
async function reconcileSong(pass: SongPass, [id, indexed]: [string, SpaceSong]): Promise<void> {
  const { db } = pass
  const here = pass.local.get(id)
  if (!here) {
    pass.verified.set(id, await download(db, await bundleThere(pass, id)))
    return
  }
  const agreed = await settleDeletion(pass, here, indexed)
  if (!agreed) return
  const { song, server } = agreed
  const localStarted = performance.now()
  const spent = () =>
    tally('chordless.sync.songs_local_ms', Math.round(performance.now() - localStarted))
  const { bundle, isFromBefore } = await chartAndBundle(db, song)
  if (!bundle) {
    spent()
    const response = await bundleThere(pass, id)
    pass.replacedCharts.add(song.chordproFileId)
    await download(db, response, song, null)
    return
  }
  const [chart, details, detailsThere] = await Promise.all([
    bundleHash(bundle),
    metadataHash(metadata(song)),
    metadataHash(remoteMetadata(server)),
  ])
  spent()
  await carryOut(
    pass,
    await compareSong(pass, song, server, indexed.version, {
      bundle,
      isFromBefore,
      chart,
      details,
      detailsThere,
    })
  )
}

/**
 * Have a song deleted, or not, in both places: a deletion or restore made here is sent, and one made in the library taken.
 * Null where it was deleted or restored here again meanwhile: that is for the next pass
 */
async function settleDeletion(
  { root, db, connection }: SongPass,
  song: SongRecord,
  indexed: SpaceSong
): Promise<{ song: SongRecord; server: SpaceSong } | null> {
  const change = song.deletionChange
  const decision = decideDeletion({
    here: song.deletedAt,
    there: indexed.deletedAt,
    changedHere: Boolean(change),
  })
  if (decision === 'settled') return { song, server: indexed }
  let server = indexed
  let refused: TeamError | undefined
  if (decision === 'send') {
    try {
      const result = await callWorker(
        {
          path: `${root}/${encodeURIComponent(song.uuid)}`,
          method: 'PATCH',
          body: { deleted: Boolean(song.deletedAt), baseVersion: server.version },
        },
        connection
      )
      server = ((await result.json()) as { song: SpaceSong }).song
    } catch (error) {
      if (!(error instanceof TeamError) || error.status !== 403) throw error
      refused = error
    }
  }
  const updated = await db.updateSong(song.uuid, current => {
    if (current.deletionChange !== change) return NO_CHANGE
    current.deletedAt = server.deletedAt ?? null
    if (change && !current.deletedAt) current.isDefault = server.isDefault
    delete current.deletionChange
  })
  if (refused) throw refused
  return updated ? { song: updated, server } : null
}

/** What a song's chart and details are here, and its details in the library, as they are compared */
interface SongHashes {
  bundle: SongBundle
  isFromBefore: boolean
  chart: string
  details: string
  detailsThere: string
}

/** A song compared with the library's, and what is to be done with it */
interface SongComparison extends SongHashes {
  song: SongRecord
  server: SpaceSong
  detailsKept: { here: boolean; there: boolean }
  decision: SongDecision
}

/** @param indexedVersion The version the index gave: a deletion or restore sent from here has raised the library's own, which says nothing of others */
async function compareSong(
  { db }: SongPass,
  before: SongRecord,
  server: SpaceSong,
  indexedVersion: number,
  hashes: SongHashes
): Promise<SongComparison> {
  let song = before
  // (what the library holds may be an upload of this device's whose answer was lost)
  const learnt = agreedByUpload(
    { chart: song.libraryHash, details: song.libraryMetadataHash },
    { chart: server.contentHash, details: hashes.detailsThere },
    {
      chart: sentBefore(song, 'hash', server.contentHash),
      details: sentBefore(song, 'metadata', hashes.detailsThere),
    }
  )
  if (learnt) {
    await saveVersion(db, song.uuid, server.version, learnt.chart, learnt.details)
    const { libraryAttempts: _answered, ...settled } = song
    song = {
      ...settled,
      version: server.version,
      libraryHash: learnt.chart,
      libraryMetadataHash: learnt.details,
    }
  }
  const agreed = song.libraryMetadataHash
  // (not changed since the two last agreed: by the hash they had then, or by the one the details had before they said where the chart came from)
  // (by the old hash, the origin is not seen: so a song that differs only in that, with the library as it was when they agreed,
  // is one that was changed here; and with the library moved on, the difference is taken to be the library's)
  const here =
    Boolean(agreed) &&
    (hashes.details === agreed ||
      (indexedVersion !== song.version && (await legacyMetadataHash(metadata(song))) === agreed))
  const there =
    Boolean(agreed) &&
    (hashes.detailsThere === agreed ||
      (await legacyMetadataHash(remoteMetadata(server))) === agreed)
  const decision = decideSong({
    chart: { here: hashes.chart, there: server.contentHash },
    details: { here: hashes.details, there: hashes.detailsThere, hereKept: here, thereKept: there },
    agreed: { chart: song.libraryHash, details: agreed },
  })
  return { ...hashes, song, server, detailsKept: { here, there }, decision }
}

/** Do what was decided of a song */
async function carryOut(pass: SongPass, comparison: SongComparison): Promise<void> {
  const { root, db, connection } = pass
  const { song, server, bundle, chart, details, detailsThere, decision } = comparison
  const id = song.uuid
  switch (decision.do) {
    case 'settle':
      if (comparison.isFromBefore) {
        pass.replacedCharts.add(song.chordproFileId)
        await download(db, await bundleThere(pass, id), song, chart, false, details)
        return
      }
      // (the charts are the same, so the library's hash is this one)
      await saveVersion(db, id, server.version, chart, detailsThere, song)
      pass.verified.set(id, { chart: song.chordproFileId, hash: chart })
      return
    case 'take-details':
      if (await applyRemoteMetadata(db, song, server, detailsThere))
        pass.verified.set(id, { chart: song.chordproFileId, hash: chart })
      else noteClash(pass, comparison, `details changed here meanwhile`, null)
      return
    case 'upload': {
      const toSend = decision.takeDetails
        ? await applyRemoteMetadata(db, song, server, detailsThere)
        : song
      if (toSend) await upload(root, db, toSend, bundle, server.version, connection)
      else noteClash(pass, comparison, `details changed here meanwhile (chart edited here)`, null)
      return
    }
    case 'download': {
      const response = await bundleThere(pass, id)
      // (this device's details are kept, and sent by the next pass: which must not be told that the library is as it was)
      if (decision.keepDetails) pass.unfinished = true
      pass.replacedCharts.add(song.chordproFileId)
      await download(db, response, song, chart, decision.keepDetails, details)
      return
    }
    case 'clash':
      noteClash(pass, comparison, decision.reason, decision.kind)
  }
}

/**
 * A song clashes. `kind` is null for what is a moment's race with this device's own change, which the next sync will not find again: it is
 * told, and is not recorded on the song
 */
function noteClash(
  pass: SongPass,
  { song, server, bundle, chart, details, detailsThere, detailsKept }: SongComparison,
  reason: string,
  kind: LibraryClashKind | null
): void {
  const id = song.uuid
  const agreed = song.libraryMetadataHash
  pass.conflicts.push(`${id}: ${reason}`)
  if (kind) pass.found.set(id, { kind, version: server.version, found: new Date().toISOString() })
  else pass.racing.add(id)
  pass.clashes.push({
    'song.id': id,
    'conflict.reason': reason,
    'local.chart_hash': chart,
    'local.details_hash': details,
    'local.version': fact(song.version),
    'local.library_hash': fact(song.libraryHash),
    'local.library_details_hash': fact(agreed),
    'local.deleted': Boolean(song.deletedAt),
    'local.deletion_pending': Boolean(song.deletionChange),
    'local.has_unanswered_upload': Boolean(song.libraryAttempts),
    'local.is_default': Boolean(song.isDefault),
    'local.has_score': bundle.musicxml !== null,
    'server.chart_hash': fact(server.contentHash),
    'server.details_hash': detailsThere,
    'server.version': server.version,
    'server.deleted': Boolean(server.deletedAt),
    'server.is_default': Boolean(server.isDefault),
    'chart.same_as_server': chart === server.contentHash,
    'chart.same_as_base': chart === song.libraryHash,
    'chart.server_same_as_base': server.contentHash === song.libraryHash,
    'details.same_as_server': details === detailsThere,
    'details.same_as_base': details === agreed,
    'details.server_same_as_base': detailsThere === agreed,
    'details.local_kept': detailsKept.here,
    'details.server_kept': detailsKept.there,
  })
}

/** Send the songs the library does not have. `merged`: it had one of them already, under another id */
async function sendNewSongs(
  pass: SongPass,
  songs: SongRecord[],
  completed: () => void,
  progress: SongSyncOptions['progress']
): Promise<{ sent: number; merged: boolean }> {
  const { root, db, connection } = pass
  const toSend: [SongRecord, SongBundle][] = []
  const started = performance.now()
  for (const song of songs) {
    const bundle = await localBundle(db, song)
    if (bundle) toSend.push([song, bundle])
    else completed()
  }
  tally('chordless.sync.songs_local_ms', Math.round(performance.now() - started))
  let sent = 0
  let merged = false
  progress?.(sent, toSend.length)
  await inParallel(
    toSend,
    SONGS_AT_ONCE,
    async ([song, bundle]) => {
      await aloneIfItFails(pass, song.uuid, async () => {
        if (await upload(root, db, song, bundle, null, connection)) merged = true
      })
      progress?.(++sent, toSend.length)
    },
    completed
  )
  return { sent: toSend.length, merged }
}

/** Record the clashes of a pass, for whoever looks into them: one that does not clear comes back every sync, and which songs, and why, is what finds it */
function tellOfClashes(
  { root, local, conflicts, clashes }: SongPass,
  songsCompared: number,
  second: boolean
): void {
  const where = {
    'chordless.sync.library_root': root,
    'chordless.sync.conflict_count': conflicts.length,
    'chordless.sync.songs_compared': songsCompared,
    'chordless.sync.songs_local': local.size,
    'chordless.sync.second_pass': second,
  }
  recordSpan('chordless.sync.song_conflict', {
    ...where,
    'chordless.sync.conflicts': conflicts.join('; '),
  })
  // (one span for each, so each is a row to group and filter on)
  for (const clashing of clashes.slice(0, MAX_CLASH_SPANS))
    recordSpan('chordless.sync.song_clash', {
      ...where,
      ...Object.fromEntries(
        Object.entries(clashing).map(([key, value]) => [`chordless.sync.${key}`, value])
      ),
    })
}

/**
 * The songs of a library are synced, and then what goes with them (a space's setlists). A song changed in two places ends the
 * sync of the songs with `LibrarySongSyncConflict`, and must not hold the rest up: it waits for a choice, and the setlists are
 * synced meanwhile (they were not, and a clash that was not resolved stopped them for as long as it lasted). Nor must a song that
 * cannot be read or is refused (`LibrarySongsNotSynced`). It is thrown after, so that it is told as it always was.
 */
export const syncSongsThen = (
  songs: () => Promise<void>,
  then: () => Promise<void>
): Promise<void> => eachThenTell(songs, then)

/** The library's version of a song is not the one the person chose over: what there is now has to be looked at again */
export class LibraryClashChanged extends Error {
  constructor() {
    super(t('library-clash-changed'))
    this.name = 'LibraryClashChanged'
  }
}

/**
 * How a song that was changed here and in the library is put right (docs/SONG_CLASH.md): `device` sends this device's version to
 * the library, which keeps the one it had in the song's history; `library` takes the library's, and by default (`keepDevice`)
 * keeps this device's chart as another version of the song, so that nothing the person wrote is lost: it is dropped only when
 * they say so. `shownVersion` is the library's version of the song that the person was shown: if it is not the one the library
 * has now, nothing is done, and `LibraryClashChanged` says so.
 */
export interface ClashResolution {
  choice: 'device' | 'library'
  keepDevice?: boolean
  shownVersion?: number
}

/** Where a library's songs are asked for: a Personal space's own, and a church team's */
export const libraryRoot = {
  personal: (libraryId: string) => `/api/libraries/${encodeURIComponent(libraryId)}/songs`,
  team: (teamId: string) => `/api/teams/${encodeURIComponent(teamId)}/library/songs`,
}

/** What the page that asks the person to choose shows of a song that clashes: this device's, and the library's as it is now */
export interface SongClashView {
  song: SongRecord
  /** The ChordPro text of this device's chart */
  deviceChart: string
  library: { song: SpaceSong; chart: string }
}

/** The song as this device has it and as the library has it now, or nothing if it does not clash (any longer) */
export async function viewSongClash(
  root: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  uuid: string
): Promise<SongClashView | undefined> {
  const song = await db.getSong(uuid)
  if (!song?.libraryClash) return undefined
  const library = (await (
    await callWorker({ path: `${root}/${encodeURIComponent(uuid)}/bundle` }, connection)
  ).json()) as BundleResponse
  return {
    song,
    deviceChart: (await db.getChordPro(song.chordproFileId))?.content ?? '',
    library: { song: library.song, chart: library.bundle.chordpro },
  }
}

export function resolvePersonalSongClash(
  libraryId: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  uuid: string,
  resolution: ClashResolution
): Promise<void> {
  return resolveSongClash(libraryRoot.personal(libraryId), db, connection, uuid, resolution)
}

export async function resolveSongClash(
  root: string,
  db: ChordlessDB,
  connection: WorkerConnection,
  uuid: string,
  { choice, keepDevice = true, shownVersion }: ClashResolution
): Promise<void> {
  const song = await db.getSong(uuid)
  const clash = song?.libraryClash
  // (nothing to put right: another sync found that it no longer clashes, or it was chosen already)
  if (!song || !clash) return
  const library = (await (
    await callWorker({ path: `${root}/${encodeURIComponent(uuid)}/bundle` }, connection)
  ).json()) as BundleResponse
  if (shownVersion !== undefined && library.song.version !== shownVersion)
    throw new LibraryClashChanged()
  const mine = (await db.getChordPro(song.chordproFileId))?.content
  const sameChart = mine === library.bundle.chordpro
  let keptAsVersion = false
  try {
    if (choice === 'device') {
      const bundle = await localBundle(db, song)
      if (!bundle) throw new Error('This device has no chart of the song to send')
      await upload(root, db, song, bundle, library.song.version, connection)
      await db.updateSong(uuid, current => {
        delete current.libraryClash
      })
    } else {
      // (before the chart is replaced: what was written here is a version of the song of its own, then)
      if (keepDevice && mine !== undefined && !sameChart) {
        await copyAsVariant(db, uuid, t('library-clash-kept-version'))
        keptAsVersion = true
      }
      await download(db, library, (await db.getSong(uuid)) ?? song)
    }
  } catch (error) {
    // (the library, or this device, changed while the choice was being made)
    if (error instanceof LibrarySongSyncConflict) throw new LibraryClashChanged()
    throw error
  }
  songsChangedHere()
  recordSpan('chordless.sync.song_clash_resolved', {
    'chordless.sync.library_root': root,
    'chordless.sync.song.id': uuid,
    'chordless.sync.clash.kind': clash.kind,
    'chordless.sync.clash.found': clash.found,
    'chordless.sync.clash.version_found': clash.version,
    'chordless.sync.clash.version_now': library.song.version,
    'chordless.sync.clash.version_shown': shownVersion ?? -1,
    'chordless.sync.clash.choice': choice,
    'chordless.sync.clash.keep_device': keepDevice,
    'chordless.sync.clash.same_chart': sameChart,
    'chordless.sync.clash.kept_as_version': keptAsVersion,
  })
}

/**
 * Write what this pass found of the songs that clash onto the songs themselves (so that the person can be told, and can choose:
 * docs/SONG_CLASH.md), and take it off a song that no longer does. A song already recorded as it is now is not written, as a
 * write tells every page and tab that the song changed.
 */
async function recordClashes(
  db: ChordlessDB,
  found: Map<string, LibraryClash>,
  racing: Set<string>,
  local: ReadonlyMap<string, SongRecord>,
  remote: ReadonlyMap<string, unknown>
): Promise<void> {
  for (const [id, clash] of found) {
    await db.updateSong(id, song => {
      const was = song.libraryClash
      if (was && was.kind === clash.kind && was.version === clash.version) return NO_CHANGE
      song.libraryClash = { ...clash, found: was?.found ?? clash.found }
    })
  }
  for (const [id, song] of local) {
    if (!song.libraryClash || !remote.has(id) || found.has(id) || racing.has(id)) continue
    await db.updateSong(id, current => {
      delete current.libraryClash
    })
  }
}

/** Where who added each song is asked for: beside the songs, whose own answers do not say it */
const creatorsPath = (root: string) => root.replace(/songs$/, 'song-creators')

/**
 * Keep who added each song to the library, and when: written once a song, with no part in what is compared or sent. The songs do not
 * wait on it: whether it could be asked is given back, so that the next sync tries again. A Worker without the route (404) has
 * nothing to say.
 */
async function recordCreated(
  root: string,
  db: ChordlessDB,
  local: ReadonlyMap<string, SongRecord>,
  connection: WorkerConnection
): Promise<boolean> {
  let creators: SongCreator[]
  try {
    const response = await callWorker({ path: creatorsPath(root) }, connection)
    creators = ((await response.json()) as { creators: SongCreator[] }).creators
    if (!Array.isArray(creators)) return false
  } catch (error) {
    return error instanceof TeamError && error.status === 404
  }
  for (const { songUuid, at, by } of creators) {
    const known = local.get(songUuid)?.created
    if (known?.at === at && known.by === by) continue
    await db.updateSong(songUuid, song => {
      song.created = { at, by }
    })
  }
  return true
}

async function upload(
  root: string,
  db: ChordlessDB,
  snapshot: SongRecord,
  bundle: SongBundle,
  baseVersion: number | null,
  connection: WorkerConnection
): Promise<boolean> {
  tally('chordless.sync.songs_up')
  const id = snapshot.uuid
  try {
    // (noted before it is sent: if the library applies it and the answer is lost, this is what says that what it holds is ours)
    const [sentHash, sentMetadata] = [
      await bundleHash(bundle),
      await metadataHash(metadata(snapshot)),
    ]
    await db.updateSong(id, song => {
      const before = song.libraryAttempts ?? []
      if (before.some(attempt => attempt.hash === sentHash && attempt.metadata === sentMetadata))
        return NO_CHANGE
      song.libraryAttempts = [{ hash: sentHash, metadata: sentMetadata }, ...before].slice(
        0,
        MAX_ATTEMPTS
      )
    })
    const response = await callWorker(
      {
        method: 'PUT',
        path: `${root}/${encodeURIComponent(id)}`,
        body: {
          baseVersion,
          song: { ...metadata(snapshot), ...sentAsTheyAre(snapshot) },
          bundle,
          ...(baseVersion === null && snapshot.deletedAt ? { deleted: true } : {}),
        },
      },
      connection
    )
    const saved = (await response.json()) as { song: SpaceSong; mergedInto?: string }
    // The church's library has this chart already, under another id (two teams that kept the same songs): the song that is
    // there is the one, so this device's setlists name it, and its own copy goes (the next pass brings the one there)
    if (saved.mergedInto && saved.mergedInto !== id) {
      await remapSong(db, id, saved.mergedInto)
      return true
    }
    const current = await db.getSong(id)
    if (current) {
      // Only acknowledge the sent version. Changes made while R2 was writing remain dirty for the next tick.
      await saveVersion(
        db,
        id,
        saved.song.version,
        /* v8 ignore next -- the Worker always returns contentHash; this protects against a nonconforming response */
        saved.song.contentHash ?? (await bundleHash(bundle)),
        await metadataHash(metadata(snapshot))
      )
    }
    return false
  } catch (error) {
    if (error instanceof TeamError && error.status === 403) return false
    if (error instanceof TeamError && error.status === 409) throw new LibrarySongSyncConflict()
    throw error
  }
}

/** Point every setlist of this device that names a song at another song of the same chart, and drop the song it had */
export async function remapSong(db: ChordlessDB, from: string, to: string): Promise<void> {
  await db.updateLibrarySetlists(setlist => {
    const entries = setlist.songs.filter(entry => entry.songUuid === from)
    for (const entry of entries) entry.songUuid = to
    return entries.length > 0
  })
  await db.deleteSong(from)
}
