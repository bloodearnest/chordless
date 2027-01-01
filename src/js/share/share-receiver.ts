/**
 * Opening a share link (docs/SHARING.md, "On the device that receives it"): ask the Worker for the setlist the link names, and keep it on this device. Received
 * setlists go in one database of their own, "Shared with me" (a local-only space: it
 * is never synced), with their songs the way a space's are, so the setlist page can
 * show them.
 *
 * A setlist is kept only while its share lasts: it goes when the share ends or expires, or
 * when the user joins the space it came from. Its songs stay: everything a user has
 * seen is theirs to keep.
 */

import type { Attributes } from '@opentelemetry/api'
import { answerOf } from '../account/api-answer.ts'
import { ApiUpdateRequired, fetchBusinessApi } from '../account/worker-call.ts'
import { readSharedAnnotations } from '../annotations/validate.ts'
import type { DataOrigin } from '../data-changes.ts'
import type { ReceivedShare, Setlist, SetlistEntry } from '../data-types.ts'
import { ChordlessDB } from '../db.ts'
import { addChart } from '../library/song-add.ts'
import { listSpaces } from '../spaces/space.ts'
import { recordSpan, reportError } from '../telemetry/telemetry.ts'
import { toLocalDateString } from '../utils/date-utils.ts'
import { isExpired, type ShareBundle } from './share-bundle.ts'

/** The database of received setlists and their songs (one for all shares) */
export const SHARED_DB_ID = 'shared-with-me'

/** Before there was one database for all shares, each had its own, with this prefix */
export const LEGACY_SHARE_DB_PREFIX = 'chordless-share-'

/** A share the Worker keeps (`/api/shares/sh_…`): a link to a Drive file is no longer one */
export const isServerShareId = (id: string) => id.startsWith('sh_')

/** The id of a share's setlist in the shared database */
export const shareSetlistId = (fileId: string) => `share-${fileId}`

export type ShareOpening =
  /** `db` holds the setlist to show; `fresh` if this open downloaded it */
  | { state: 'ready'; db: ChordlessDB; setlist: Setlist; fresh: boolean }
  /** Stopped, expired or removed: the setlist is gone from this device (its songs stay) */
  | { state: 'ended' }
  /** Couldn't be reached, and there is no copy on this device yet */
  | { state: 'unavailable'; offline: boolean }

export interface OpenShareOptions {
  /** For tests */
  fetchFile?: typeof fetch
  today?: string
  /** What a write to the database is: a sync's (so the page showing the share follows it) or the user's */
  origin?: DataOrigin
  /** Ask the worker for the file as it is now, not as its edge cache has it (the live channel says it changed) */
  fresh?: boolean
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise(resolve => {
    const request = indexedDB.deleteDatabase(name)
    // Blocked by an open connection: it goes when that closes. Nothing more to do here.
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}

/** Whether a database exists, so that looking doesn't make it (true if the browser can't say) */
export async function databaseExists(name: string): Promise<boolean> {
  if (typeof indexedDB.databases !== 'function') return true
  return (await indexedDB.databases()).some(database => database.name === name)
}

/**
 * Remove a received setlist from this device, with its state here, and its songs that no other received setlist uses:
 * a chart received in a share stays inside the share (it is no one's to copy into a library: docs/CENTRAL_STORAGE.md)
 */
async function forgetSetlist(db: ChordlessDB, fileId: string): Promise<void> {
  const id = shareSetlistId(fileId)
  const gone = await db.getSetlist(id)
  await db.deleteSetlist(id)
  await db.deleteLocalState(id)
  if (!gone) return
  const used = new Set(
    (await db.getAllSetlists()).flatMap(setlist => setlist.songs.map(entry => entry.songUuid))
  )
  for (const { songUuid } of gone.songs) if (!used.has(songUuid)) await db.deleteSong(songUuid)
}

/**
 * Delete a share's setlist from this device (its songs stay)
 * @param db the shared database, if the caller has it open
 */
export async function forgetShare(fileId: string, db?: ChordlessDB): Promise<void> {
  if (db) return forgetSetlist(db, fileId)
  if (!(await databaseExists(SHARED_DB_ID))) return
  const own = new ChordlessDB(SHARED_DB_ID)
  await own.init()
  try {
    await forgetSetlist(own, fileId)
  } finally {
    own.db?.close()
  }
}

/**
 * Put a received bundle into the database: its setlist, replacing the earlier copy of this
 * share's, and its songs. A song this device already has the chart of is reused; one that is
 * new is added, as the default of its song if the song is already here in another form.
 */
async function store(
  db: ChordlessDB,
  bundle: ShareBundle,
  received: ReceivedShare,
  createdDate = new Date().toISOString()
) {
  const now = new Date().toISOString()
  const entries: SetlistEntry[] = []

  for (const [index, song] of bundle.setlist.songs.entries()) {
    // Newest chart is the default for its song; the ones before stay as versions
    const record = await addChart(db, song.chordpro, {
      variantLabel: 'Shared',
      importSource: 'share',
      makeDefault: 'newest',
      title: song.title,
    })
    entries.push({
      order: index,
      songId: record.id,
      songUuid: record.uuid,
      ...(song.deletedChart ? { deletedChart: true } : {}),
      key: song.key,
      tempo: song.tempo,
      notes: song.notes,
      ...(song.annotations?.length && { annotations: song.annotations }),
    })
  }

  const setlist: Setlist = {
    id: shareSetlistId(received.fileId),
    date: bundle.setlist.date,
    time: bundle.setlist.time,
    type: bundle.setlist.type,
    name: bundle.setlist.name,
    ...(bundle.setlist.note ? { note: bundle.setlist.note } : {}),
    songs: entries,
    createdDate,
    modifiedDate: now,
    received: { ...received, leaderName: bundle.setlist.owner?.trim() || undefined },
  }
  await db.saveSetlist(setlist)
  return setlist
}

/**
 * Open a share: from this device if it has the copy, checking with the Worker whether it changed (an ETag makes that cheap);
 * downloading it if not. A link to a Drive file (not a share of the Worker's) has ended: Drive is gone.
 */
export async function openShare(
  fileId: string,
  options: OpenShareOptions = {}
): Promise<ShareOpening> {
  if (!isServerShareId(fileId)) {
    recordSpan('chordless.share.open', {
      'chordless.share.kind': 'drive',
      'chordless.share.outcome': 'ended',
    })
    return { state: 'ended' }
  }
  const trail: Attributes = { 'chordless.share.kind': 'server' }
  const started = performance.now()
  const record = (outcome: string) =>
    recordSpan('chordless.share.open', {
      'chordless.share.id': fileId,
      'chordless.share.fresh': options.fresh ?? false,
      'chordless.share.outcome': outcome,
      'chordless.share.open_ms': Math.round(performance.now() - started),
      ...trail,
    })
  try {
    const opening = await openServerShare(fileId, options, trail)
    record(opening.state)
    return opening
  } catch (error) {
    record('error')
    throw error
  }
}

/** What the Worker says of a share it keeps (worker/src/shares.ts) */
interface ServerShareBody {
  expiresAt: string
  setlist: {
    setlistId: string
    date: string
    time: string
    type: string
    name: string
    leader: string | null
    note?: unknown
    songs: {
      songUuid: string
      title: string
      key: string | null
      tempo: number | null
      notes: string
      annotations?: unknown[]
    }[]
  }
  songs: {
    songUuid: string
    title: string
    deletedChart?: boolean
    bundle: { chordpro: string } | null
  }[]
}

/**
 * Open a share the Worker keeps. The Worker says whether it changed (an ETag), and 404 or 410
 * when it never was or has ended. A copy on this device is shown when the Worker cannot be reached, until the end it was
 * given, which this device knows without the Worker.
 */
async function openServerShare(
  shareId: string,
  { fetchFile = fetch, origin, fresh = false }: OpenShareOptions,
  trail: Attributes
): Promise<ShareOpening> {
  const db = new ChordlessDB(SHARED_DB_ID, origin)
  await db.init()
  const kept = await db.getSetlist(shareSetlistId(shareId))
  const known = kept?.received
  trail['chordless.share.had_copy'] = Boolean(kept)
  const ended = async (): Promise<ShareOpening> => {
    if (kept) await forgetSetlist(db, shareId)
    db.db?.close()
    return { state: 'ended' }
  }
  const expired = Boolean(known?.expiresAt && Date.now() >= Date.parse(known.expiresAt))
  if (expired) trail['chordless.share.expired'] = true
  const unreachable = (reason: string, offline: boolean): ShareOpening | Promise<ShareOpening> => {
    trail['chordless.share.via'] = kept ? 'local_copy' : 'none'
    trail['chordless.share.reason'] = reason
    if (expired) return ended()
    if (kept) return { state: 'ready', db, setlist: kept, fresh: false }
    db.db?.close()
    return { state: 'unavailable', offline }
  }

  let response: Response
  try {
    response = await fetchBusinessApi(
      `/api/shares/${encodeURIComponent(shareId)}`,
      {
        headers: known?.etag && !fresh && !expired ? { 'If-None-Match': known.etag } : {},
      },
      fetchFile
    )
  } catch (error) {
    if (error instanceof ApiUpdateRequired) return unreachable('update_required', false)
    return unreachable('offline', true)
  }
  trail['chordless.share.http_status'] = response.status
  if (response.status === 404 || response.status === 410) return ended()
  if (response.status === 304 && kept) {
    if (expired) return ended()
    trail['chordless.share.via'] = 'not_modified'
    return { state: 'ready', db, setlist: kept, fresh: false }
  }
  if (!response.ok) return unreachable('server_error', false)
  if (!response.headers.get('Content-Type')?.startsWith('application/json'))
    return unreachable('not_a_file', false)

  const body: ServerShareBody = await answerOf('GET /api/shares/{shareId}', response)
  const charts = new Map(body.songs.map(song => [song.songUuid, song]))
  // (a song the Worker has no chart for yet is left out: there is nothing to show of it)
  const songs = body.setlist.songs.flatMap(entry => {
    const chart = charts.get(entry.songUuid)
    const chordpro = chart?.bundle?.chordpro
    // (one that is not well formed is left out, not a reason to refuse the share: docs/ANNOTATIONS.md)
    const annotations = readSharedAnnotations(entry.annotations)
    return chordpro
      ? [
          {
            title: entry.title,
            key: entry.key,
            tempo: entry.tempo,
            notes: entry.notes,
            chordpro,
            ...(chart?.deletedChart ? { deletedChart: true } : {}),
            ...(annotations.length && { annotations }),
          } as ShareBundle['setlist']['songs'][number],
        ]
      : []
  })
  trail['chordless.share.songs'] = songs.length
  trail['chordless.share.via'] = 'downloaded'
  const expires = body.expiresAt.slice(0, 10)
  const bundle = {
    expires,
    setlistId: body.setlist.setlistId,
    setlist: {
      date: body.setlist.date,
      time: body.setlist.time,
      type: body.setlist.type,
      name: body.setlist.name,
      owner: body.setlist.leader ?? '',
      ...(typeof body.setlist.note === 'string' ? { note: body.setlist.note } : {}),
      songs,
    },
  } as ShareBundle
  const setlist = await store(
    db,
    bundle,
    {
      fileId: shareId,
      key: '',
      etag: response.headers.get('ETag') ?? '',
      expires,
      expiresAt: body.expiresAt,
      setlistId: body.setlist.setlistId,
    },
    kept?.createdDate
  )
  return { state: 'ready', db, setlist, fresh: true }
}

/**
 * The share was updated (the live channel says so): fetch it again as it is now, if it has changed,
 * and keep it as a sync would, so the page showing it follows. Nothing if this device has no copy
 *
 */
export async function reloadShare(fileId: string, options: OpenShareOptions = {}): Promise<void> {
  const opening = await openShare(fileId, { origin: 'sync', fresh: true, ...options })
  if (opening.state === 'ready') opening.db.db?.close()
}

/** What tidySharedWithMe did */
export interface Tidied {
  /** Setlists removed because their share had expired */
  expired: number
  /** Setlists removed because the user's space has them now */
  joined: number
}

/**
 * Tidy what has been received, at start-up and when the list is shown:
 * - delete the per-share databases from before there was one (their setlists were only ever
 *   copies of shares: opening the link again brings them back)
 * - delete received setlists whose share has expired
 * - delete received setlists the user now has in a space (they joined it, and sync
 *   gave them the setlist for good): the share's setlistId matches one of the space's setlists
 *
 * Songs are never deleted.
 *
 * @param spaceIds the spaces to look for setlists in (default: all this device has)
 */
export async function tidySharedWithMe({
  today = toLocalDateString(new Date()),
  spaceIds,
  fetchFile,
}: {
  today?: string
  fetchFile?: typeof fetch
  spaceIds?: string[]
} = {}): Promise<Tidied> {
  const tidied: Tidied = { expired: 0, joined: 0 }
  if (typeof indexedDB.databases === 'function') {
    for (const { name } of await indexedDB.databases()) {
      if (name?.startsWith(LEGACY_SHARE_DB_PREFIX)) await deleteDatabase(name)
    }
  }
  if (!(await databaseExists(SHARED_DB_ID))) return tidied

  const db = new ChordlessDB(SHARED_DB_ID)
  await db.init()
  try {
    const received = (await db.getAllSetlists()).filter(setlist => setlist.received)
    if (received.length === 0) return tidied

    const ids = spaceIds ?? (await listSpaces()).map(space => space.id)
    const have = new Set<string>()
    for (const id of ids) {
      const { libraryScopeOf, databaseNameOf } = await import('../spaces/library-scope.ts')
      if (!(await databaseExists(await databaseNameOf(id)))) continue
      const spaceDb = new ChordlessDB(id, 'local', await libraryScopeOf(id))
      try {
        await spaceDb.init()
        for (const setlist of await spaceDb.getAllSetlists()) {
          have.add(setlist.id)
        }
      } catch (error) {
        console.error('[Share] Could not look in a space for a received setlist:', error)
        reportError(error, { 'chordless.error.where': 'share.space-lookup' })
      } finally {
        spaceDb.db?.close()
      }
    }

    for (const setlist of received) {
      const share = setlist.received as ReceivedShare
      if (
        isServerShareId(share.fileId) &&
        share.expiresAt &&
        Date.now() >= Date.parse(share.expiresAt)
      ) {
        const opening = await openServerShare(share.fileId, { fetchFile }, {})
        if (opening.state === 'ready') opening.db.db?.close()
        else if (opening.state === 'ended') tidied.expired++
      } else if (!share.expiresAt && isExpired(share.expires, today)) {
        await forgetSetlist(db, share.fileId)
        tidied.expired++
      } else if (share.setlistId && have.has(share.setlistId)) {
        await forgetSetlist(db, share.fileId)
        tidied.joined++
      }
    }
  } catch (error) {
    console.error('[Share] Could not tidy the received setlists:', error)
    reportError(error, { 'chordless.error.where': 'share.tidy' })
  } finally {
    db.db?.close()
  }
  return tidied
}

/** The setlists received and still current, newest first, for the home page (tidies first) */
export async function listSharedWithMe(): Promise<Setlist[]> {
  await tidySharedWithMe()
  if (!(await databaseExists(SHARED_DB_ID))) return []
  const db = new ChordlessDB(SHARED_DB_ID)
  await db.init()
  try {
    return (await db.getAllSetlists())
      .filter(setlist => setlist.received)
      .sort((a, b) => b.date.localeCompare(a.date))
  } finally {
    db.db?.close()
  }
}
