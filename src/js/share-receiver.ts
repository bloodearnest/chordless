/**
 * Opening a share link (docs/SHARING.md, "Opening a link"): download the encrypted file from
 * the worker, decrypt it with the key from the link, and keep it on this device. Received
 * setlists go in one database of their own, "Shared with me" (a local-only space: it
 * is never synced), with their songs the way a space's are, so the setlist page can
 * show them.
 *
 * A setlist is kept only while its share lasts: it goes when the share ends or expires, or
 * when the user joins the space it came from. Its songs stay: everything a user has
 * seen is theirs to keep.
 */

import type { Attributes } from '@opentelemetry/api'
import type { DataOrigin } from './data-changes.ts'
import type { ReceivedShare, Setlist, SetlistEntry } from './data-types.ts'
import { ChordlessDB } from './db.ts'
import { isExpired, type ShareBundle } from './share-bundle.ts'
import { decryptBundle, matchesSetlistCode } from './share-crypto.ts'
import { addChart } from './song-utils.ts'
import { listSpaces } from './space.ts'
import { recordSpan } from './telemetry/telemetry.ts'
import { toLocalDateString } from './utils/date-utils.ts'

/** The database of received setlists and their songs (one for all shares) */
export const SHARED_DB_ID = 'shared-with-me'

/** Before there was one database for all shares, each had its own, with this prefix */
export const LEGACY_SHARE_DB_PREFIX = 'chordless-share-'

/** A share the Worker keeps (`/api/shares/sh_…`, with no key): the other kind is a Drive file's, with its key in the link */
export const isServerShareId = (id: string) => id.startsWith('sh_')

/** The id of a share's setlist in the shared database */
export const shareSetlistId = (fileId: string) => `share-${fileId}`

export type ShareOpening =
  /** `db` holds the setlist to show; `fresh` if this open downloaded it */
  | { state: 'ready'; db: ChordlessDB; setlist: Setlist; fresh: boolean }
  /** Stopped, expired or removed: the setlist is gone from this device (its songs stay) */
  | { state: 'ended' }
  /** The link has no key, and this device has none for it */
  | { state: 'needs-key' }
  /** The key doesn't open the file: the link was cut short or changed */
  | { state: 'bad-key' }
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
  for (const { songUuid } of gone.songs)
    if (!used.has(songUuid)) await db.deleteSong(songUuid, { remember: false })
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
    // Newest chart is the default for its song; the ones before stay as variants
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
    songs: entries,
    createdDate,
    modifiedDate: now,
    received: { ...received, leaderName: bundle.setlist.owner?.trim() || undefined },
  }
  await db.saveSetlist(setlist)
  return setlist
}

/**
 * Open a share: from this device if it has the copy, checking with the worker whether it
 * changed (an ETag makes that cheap); downloading it if not.
 *
 * @param keyFromLink the link's #fragment, if it has one; otherwise the key kept from before
 */
export async function openShare(
  fileId: string,
  keyFromLink: string,
  options: OpenShareOptions = {}
): Promise<ShareOpening> {
  const trail: Attributes = {}
  trail['chordless.share.kind'] = isServerShareId(fileId) ? 'server' : 'drive'
  const started = performance.now()
  const record = (outcome: string) =>
    recordSpan('chordless.share.open', {
      'chordless.share.id': fileId,
      'chordless.share.fresh': options.fresh ?? false,
      'chordless.share.key_from_link': Boolean(keyFromLink),
      'chordless.share.outcome': outcome,
      'chordless.share.open_ms': Math.round(performance.now() - started),
      ...trail,
    })
  try {
    const opening = isServerShareId(fileId)
      ? await openServerShare(fileId, options, trail)
      : await openShareUntraced(fileId, keyFromLink, options, trail)
    record(opening.state)
    return opening
  } catch (error) {
    record('error')
    throw error
  }
}

/**
 * `trail` is filled in as the open goes, for its span: `had_copy` (this device had the setlist), `via`
 * (`downloaded`; `not_modified` the worker's 304; or `local_copy` when it was shown from the device
 * for want of an answer, with `reason`: `offline`, `server_error`, `not_a_file`), `http_status`, the
 * `bytes` downloaded, `decrypt_ms`, `songs`, `expired`
 */
async function openShareUntraced(
  fileId: string,
  keyFromLink: string,
  {
    fetchFile = fetch,
    today = toLocalDateString(new Date()),
    origin,
    fresh = false,
  }: OpenShareOptions,
  trail: Attributes
): Promise<ShareOpening> {
  const db = new ChordlessDB(SHARED_DB_ID, origin)
  await db.init()
  const kept = await db.getSetlist(shareSetlistId(fileId))
  const known = kept?.received
  trail['chordless.share.had_copy'] = Boolean(kept)

  /** Nothing of this share stays (its songs do), and the database is let go */
  const ended = async (): Promise<ShareOpening> => {
    if (kept) await forgetSetlist(db, fileId)
    db.db?.close()
    return { state: 'ended' }
  }
  /** The setlist isn't going to be shown, and wasn't kept before either */
  const empty = (state: ShareOpening): ShareOpening => {
    db.db?.close()
    return state
  }

  if (known && isExpired(known.expires, today)) {
    trail['chordless.share.expired'] = true
    return ended()
  }

  const key = keyFromLink || known?.key || ''
  if (!key) return empty({ state: 'needs-key' })

  // Ask for the file again only if the key is the one it was stored with
  const etag = known && known.key === key ? known.etag : ''
  let response: Response
  try {
    response = await fetchFile(
      `/api/share/${encodeURIComponent(fileId)}${fresh ? '?fresh=1' : ''}`,
      {
        headers: etag ? { 'If-None-Match': etag } : {},
      }
    )
  } catch {
    // No connection: the copy on this device is what there is
    trail['chordless.share.via'] = kept ? 'local_copy' : 'none'
    trail['chordless.share.reason'] = 'offline'
    if (kept) return { state: 'ready', db, setlist: kept, fresh: false }
    return empty({ state: 'unavailable', offline: true })
  }

  trail['chordless.share.http_status'] = response.status
  if (response.status === 404) return ended()
  if (response.status === 304 && kept) {
    trail['chordless.share.via'] = 'not_modified'
    return { state: 'ready', db, setlist: kept, fresh: false }
  }
  if (!response.ok) {
    trail['chordless.share.via'] = kept ? 'local_copy' : 'none'
    trail['chordless.share.reason'] = 'server_error'
    if (kept) return { state: 'ready', db, setlist: kept, fresh: false }
    return empty({ state: 'unavailable', offline: false })
  }

  // Something other than the file (an error page from a proxy, say) isn't a bad key
  if (!response.headers.get('Content-Type')?.startsWith('application/octet-stream')) {
    trail['chordless.share.via'] = kept ? 'local_copy' : 'none'
    trail['chordless.share.reason'] = 'not_a_file'
    if (kept) return { state: 'ready', db, setlist: kept, fresh: false }
    return empty({ state: 'unavailable', offline: false })
  }

  let bundle: ShareBundle
  const decrypting = performance.now()
  try {
    const bytes = new Uint8Array(await response.arrayBuffer())
    trail['chordless.share.bytes'] = bytes.byteLength
    bundle = await decryptBundle(key, bytes)
    trail['chordless.share.decrypt_ms'] = Math.round(performance.now() - decrypting)
  } catch {
    // A wrong key can't have worked before: this link doesn't open it
    return empty({ state: 'bad-key' })
  }
  trail['chordless.share.songs'] = bundle.setlist.songs.length
  trail['chordless.share.via'] = 'downloaded'
  if (isExpired(bundle.expires, today)) {
    trail['chordless.share.expired'] = true
    return ended()
  }

  // (the day it was first received stays: the page compares setlists, and a new one is a change)
  const setlist = await store(
    db,
    bundle,
    {
      fileId,
      key,
      etag: response.headers.get('ETag') ?? '',
      expires: bundle.expires,
      ...(bundle.setlistId && { setlistId: bundle.setlistId }),
    },
    kept?.createdDate
  )
  return { state: 'ready', db, setlist, fresh: true }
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
    songs: {
      songUuid: string
      title: string
      key: string | null
      tempo: number | null
      notes: string
      annotations?: unknown[]
    }[]
  }
  songs: { songUuid: string; title: string; bundle: { chordpro: string } | null }[]
}

/**
 * Open a share the Worker keeps: no key, and nothing to decrypt. The Worker says whether it changed (an ETag), and 404 or 410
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
  const unreachable = (reason: string, offline: boolean): ShareOpening => {
    trail['chordless.share.via'] = kept ? 'local_copy' : 'none'
    trail['chordless.share.reason'] = reason
    if (kept) return { state: 'ready', db, setlist: kept, fresh: false }
    db.db?.close()
    return { state: 'unavailable', offline }
  }

  if (known?.expiresAt && Date.now() >= Date.parse(known.expiresAt)) {
    trail['chordless.share.expired'] = true
    return ended()
  }

  let response: Response
  try {
    response = await fetchFile(`/api/shares/${encodeURIComponent(shareId)}`, {
      headers: known?.etag && !fresh ? { 'If-None-Match': known.etag } : {},
    })
  } catch {
    return unreachable('offline', true)
  }
  trail['chordless.share.http_status'] = response.status
  if (response.status === 404 || response.status === 410) return ended()
  if (response.status === 304 && kept) {
    trail['chordless.share.via'] = 'not_modified'
    return { state: 'ready', db, setlist: kept, fresh: false }
  }
  if (!response.ok) return unreachable('server_error', false)
  if (!response.headers.get('Content-Type')?.startsWith('application/json'))
    return unreachable('not_a_file', false)

  const body = (await response.json()) as ServerShareBody
  const charts = new Map(body.songs.map(song => [song.songUuid, song]))
  // (a song the Worker has no chart for yet is left out: there is nothing to show of it)
  const songs = body.setlist.songs.flatMap(entry => {
    const chordpro = charts.get(entry.songUuid)?.bundle?.chordpro
    return chordpro
      ? [
          {
            title: entry.title,
            key: entry.key,
            tempo: entry.tempo,
            notes: entry.notes,
            chordpro,
            ...(entry.annotations?.length && { annotations: entry.annotations }),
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
 * or no key for it.
 */
export async function reloadShare(fileId: string, options: OpenShareOptions = {}): Promise<void> {
  const opening = await openShare(fileId, '', { origin: 'sync', fresh: true, ...options })
  if (opening.state === 'ready') opening.db.db?.close()
}

/**
 * The id of the setlist, in any of the device's spaces, that a link's setlist code is of, if there is one:
 * a member of the space has the real setlist, so the link has no need to be opened.
 * (Not made to look for it: a space with no local IndexedDB database yet has none.)
 */
export async function ownSetlistFor(code: string): Promise<string | null> {
  const { libraryScopeOf, databaseNameOf } = await import('./library-scope.ts')
  for (const { id } of await listSpaces()) {
    if (!(await databaseExists(await databaseNameOf(id)))) continue
    const db = new ChordlessDB(id, 'local', await libraryScopeOf(id))
    try {
      await db.init()
      const setlists = await db.getAllSetlists()
      const own = setlists.find(setlist => matchesSetlistCode(code, setlist.id))
      if (own) return own.id
    } catch (error) {
      console.error('[Share] Could not look for the setlist in the space:', error)
    } finally {
      db.db?.close()
    }
  }
  return null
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
}: {
  today?: string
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
      const { libraryScopeOf, databaseNameOf } = await import('./library-scope.ts')
      if (!(await databaseExists(await databaseNameOf(id)))) continue
      const spaceDb = new ChordlessDB(id, 'local', await libraryScopeOf(id))
      try {
        await spaceDb.init()
        for (const setlist of await spaceDb.getAllSetlists()) {
          have.add(setlist.id)
        }
      } catch (error) {
        console.error('[Share] Could not look in a space for a received setlist:', error)
      } finally {
        spaceDb.db?.close()
      }
    }

    for (const setlist of received) {
      const share = setlist.received as ReceivedShare
      if (isExpired(share.expires, today)) {
        await forgetSetlist(db, share.fileId)
        tidied.expired++
      } else if (share.setlistId && have.has(share.setlistId)) {
        await forgetSetlist(db, share.fileId)
        tidied.joined++
      }
    }
  } catch (error) {
    console.error('[Share] Could not tidy the received setlists:', error)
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
