/**
 * What a person keeps for themselves, synced through their account (docs/PERSONAL_LAYER.md, docs/CENTRAL_STORAGE.md):
 * the overlay of each setlist (its state and private cues, the songs added for oneself), of each
 * song (the sections and pad set chosen for it: a capo is the setlist's, in its state) and the settings that describe the person, as
 * `personal-layer.ts` lists them for an export. The media player's state is not here, nor is anything of the device.
 *
 * Nothing watches what the page writes. Each sync reads what this device keeps and sets it against what it last
 * sent or took (a hash for each item, kept beside), and sends what changed here and takes what changed
 * elsewhere. An item changed in both places keeps what is here, which is the person's latest act on this device and is
 * sent over the other. An item the server no longer shows (the person left the church) is kept here and left alone.
 * An item deleted is said in the document, not left out (a setting as `null`, an overlay with nothing in it as `{}`), so that
 * another device deletes it too rather than taking it for one the server cannot show and sending it back
 * (docs/SYNC_ARCHITECTURE.md).
 *
 * An item this device has never sent or taken, which it keeps and the server has too (a device wiped and set up again,
 * which wrote a setlist's state before its first sync of what the person keeps), is neither sent over what is there nor
 * replaced: the two are put together (`combined`), the cues of both kept, and what both have is this device's.
 *
 * What an item has that this version of the app does not know is kept beside it (`overlay-unknown-<space>`) and goes back with it
 * (docs/FORWARD_COMPATIBILITY.md).
 *
 * A church team's space syncs only its setlists' overlays (`only: 'setlists'`): the songs' and the person's settings
 * are their Personal space's to sync, as the songs of a church are shared by its teams and would be sent by each.
 * A page that is open is told when a setlist's state is taken (`SetlistStateTakenEvent`), to show it.
 */

import { callApi } from '../account/call-api.ts'
import { TeamError, type WorkerConnection } from '../account/worker-call.ts'
import type { SetlistEntry } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import '../storage-names.ts'
import { withoutRetired } from '../library/song-user-prefs.ts'
import { itemBefore } from '../old-names.ts'
import { SetlistStateTakenEvent } from '../setlist/local-state.ts'
import { sha256Hex } from '../utils/bytes.ts'
import { PERSONAL_PREFERENCE_KEYS } from './personal-preference-keys.ts'
import { stableStringify } from './setlist-hash.ts'
import { type Unknown, unknownIn, withUnknown } from './unknown-fields.ts'

/** What each item is called here: `setlist:<id>`, `song:<uuid>` or `setting:<name>` (one for each setting) */
type ItemKey = string

/** The server's document (worker/src/overlays.ts): the settings, and the overlay of each setlist and song */
interface Document {
  /** A setting's text, or null where it was deleted */
  settings: Record<string, string | null>
  setlists: Record<string, Record<string, unknown>>
  songs: Record<string, Record<string, unknown>>
}

interface Remote {
  version: number
  body: Document
}

/** What each item was when this device last sent or took it (a hash, or `DELETED`): the way to tell which side changed since */
type Snapshot = Record<ItemKey, string>

/** What the snapshot keeps for an item that was deleted when this device last sent or took it */
const DELETED = 'deleted'

/** The parts of the browser's storage this uses (a test gives its own) */
type KeyValues = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const snapshotKey = (spaceId: string) => `overlay-sync-${spaceId}`
const attemptsKey = (spaceId: string) => `overlay-attempts-${spaceId}`
const unknownKey = (spaceId: string) => `overlay-unknown-${spaceId}`
const stateKey = (setlistId: string) => `state-${setlistId}`
const songPrefsKey = (spaceId: string) => `song-prefs-${spaceId}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readJson(storage: KeyValues, key: string): unknown {
  try {
    const text = storage.getItem(key)
    return text === null ? undefined : JSON.parse(text)
  } catch {
    return undefined
  }
}

function loadSnapshot(storage: KeyValues, spaceId: string): Snapshot {
  const value = readJson(storage, snapshotKey(spaceId))
  const seen = isRecord(value) ? (value as Snapshot) : {}
  // (the settings were one item, `preferences`, before each was its own: a record of that one would read, with no such item kept
  // here now, as a deletion of every setting; dropped, each setting is put together with what is on the server as one never seen)
  delete seen.preferences
  // Older builds recorded an empty hash for settings they did not understand.
  // Once understood, these need a first sync, not a deletion.
  for (const [key, hash] of Object.entries(seen))
    if (key.startsWith('setting:') && hash === '') delete seen[key]
  return seen
}

/** What this device sent for an item with no answer (a hash for each, the last few): see `syncOverlays` */
type Attempts = Record<ItemKey, string[]>

function loadAttempts(storage: KeyValues, spaceId: string): Attempts {
  const value = readJson(storage, attemptsKey(spaceId))
  return isRecord(value) ? (value as Attempts) : {}
}

/** The fields of a setlist's overlay that this version of the app keeps where they are used. (A song's is kept whole) */
const SETLIST_OVERLAY = { state: true, local: true } as const

/** What the setlists' overlays have beside those, by item */
function loadUnknown(storage: KeyValues, spaceId: string): Record<ItemKey, Unknown> {
  const value = readJson(storage, unknownKey(spaceId))
  return isRecord(value) ? (value as Record<ItemKey, Unknown>) : {}
}

function keepUnknown(
  storage: KeyValues,
  spaceId: string,
  key: ItemKey,
  unknown: Unknown | undefined
): void {
  const { [key]: was, ...others } = loadUnknown(storage, spaceId)
  if (!was && !unknown) return
  const all = unknown ? { ...others, [key]: unknown } : others
  storage.setItem(unknownKey(spaceId), JSON.stringify(all))
}

/** How many items sent with no answer an item remembers */
const MAX_ATTEMPTS = 5

interface Local {
  body: Record<string, unknown>
  hash: string
}

export interface OverlayInput {
  db: Pick<ChordlessDB, 'spaceId' | 'getAllSetlists' | 'getSetlist' | 'saveSetlist' | 'getAllSongs'>
  connection: WorkerConnection
  storage?: KeyValues
  /** Only the setlists' overlays: a church team's space (see the top) */
  only?: 'setlists'
}

// Leave unfamiliar settings in the shared document without tracking them locally.
// Otherwise their absence on this device looks like a deletion on the next sync.
const settings = new Set<string>(PERSONAL_PREFERENCE_KEYS.map(name => `setting:${name}`))
function deals({ only }: OverlayInput, key: ItemKey) {
  if (only) return key.startsWith('setlist:')
  return !key.startsWith('setting:') || settings.has(key)
}

/** What this device keeps for the space, by item: nothing for an item it keeps nothing of */
async function collect({
  db,
  storage = localStorage,
  only,
}: OverlayInput): Promise<Map<ItemKey, Local>> {
  const items = new Map<ItemKey, Local>()
  const add = async (key: ItemKey, body: Record<string, unknown>) =>
    items.set(key, { body, hash: await sha256Hex(JSON.stringify(body)) })

  const unknown = loadUnknown(storage, db.spaceId)
  for (const setlist of await db.getAllSetlists()) {
    const key = `setlist:${setlist.id}`
    const state = readJson(storage, stateKey(setlist.id))
    const local = setlist.songs.filter(entry => entry.local)
    if (state === undefined && local.length === 0 && !unknown[key]) continue
    const known: Record<string, unknown> = {
      ...(state === undefined ? {} : { state }),
      ...(local.length > 0 ? { local } : {}),
    }
    await add(key, withUnknown(known, unknown[key]))
  }

  if (only) return items
  const prefs = readJson(storage, songPrefsKey(db.spaceId))
  if (isRecord(prefs)) {
    const uuids = songUuids(await db.getAllSongs())
    for (const [songId, kept] of Object.entries(prefs)) {
      const uuid = uuids.get(songId)
      // (not what is no longer kept for a song: song-user-prefs.ts)
      const body = isRecord(kept) ? withoutRetired(kept) : {}
      if (uuid && Object.keys(body).length > 0) await add(`song:${uuid}`, body)
    }
  }

  for (const key of PERSONAL_PREFERENCE_KEYS) {
    const value = storage.getItem(key)
    if (value !== null) await add(`setting:${key}`, { value })
  }
  return items
}

/** The song a song's id names, for the server: the default version's (the id is shared by its versions) */
function songUuids(songs: { id: string; uuid: string; isDefault: boolean }[]): Map<string, string> {
  const uuids = new Map<string, string>()
  for (const song of songs) if (song.isDefault || !uuids.has(song.id)) uuids.set(song.id, song.uuid)
  return uuids
}

/** Put what the server holds for an item here, in place of what is kept (none: deleted); false if it could not be (yet) */
async function take(
  { db, storage = localStorage }: OverlayInput,
  key: ItemKey,
  taken: Record<string, unknown> | null
): Promise<boolean> {
  const [kind, id] = [key.split(':')[0], key.slice(key.indexOf(':') + 1)]
  const body = taken ?? {}
  if (kind === 'setlist') {
    const setlist = await db.getSetlist(id)
    // (a setlist this device has not received yet: its overlay is taken when it has)
    if (!setlist) return false
    keepUnknown(storage, db.spaceId, key, unknownIn(body, SETLIST_OVERLAY))
    const before = storage.getItem(stateKey(id))
    if (body.state === undefined) storage.removeItem(stateKey(id))
    else storage.setItem(stateKey(id), JSON.stringify(body.state))
    if (storage.getItem(stateKey(id)) !== before)
      globalThis.dispatchEvent?.(new SetlistStateTakenEvent(id))
    const local = Array.isArray(body.local) ? (body.local as SetlistEntry[]) : []
    const kept = setlist.songs.filter(entry => !entry.local)
    const same =
      JSON.stringify(setlist.songs.filter(entry => entry.local)) === JSON.stringify(local)
    if (!same)
      await db.saveSetlist({
        ...setlist,
        songs: [...kept, ...local].map((entry, order) => ({ ...entry, order })),
      })
    return true
  }
  if (kind === 'song') {
    const song = (await db.getAllSongs()).find(each => each.uuid === id)
    if (!song) return false
    const all = readJson(storage, songPrefsKey(db.spaceId))
    const { [song.id]: _was, ...others } = isRecord(all) ? all : {}
    const next = taken ? { ...others, [song.id]: body } : others
    storage.setItem(songPrefsKey(db.spaceId), JSON.stringify(next))
    return true
  }
  // (a setting: only those that describe the person, and only text)
  if (taken === null) storage.removeItem(id)
  else if (typeof body.value === 'string') storage.setItem(id, body.value)
  return true
}

/** What was kept of a setlist's overlay while it was not known, and is known since an update, is put where this version of the app keeps it */
async function takeWhatIsKnownNow(input: OverlayInput): Promise<void> {
  const { db, storage = localStorage } = input
  const known = new Set(
    Object.entries(loadUnknown(storage, db.spaceId))
      .filter(([, unknown]) =>
        Object.keys(unknown).some(field => Object.hasOwn(SETLIST_OVERLAY, field))
      )
      .map(([key]) => key)
  )
  if (!known.size) return
  for (const [key, { body }] of await collect(input))
    if (known.has(key)) await take(input, key, body)
}

/**
 * The document without what an older build kept for a song and this one does not (a capo, how its sections are shown:
 * song-user-prefs.ts): a song with nothing else is one with nothing kept (`{}`)
 */
function withoutRetiredPrefs(document: Document): Document {
  const songs: Document['songs'] = {}
  for (const [id, body] of Object.entries(document.songs)) songs[id] = withoutRetired(body)
  return { ...document, songs }
}

const isEmpty = (body: Record<string, unknown>) => Object.keys(body).length === 0

/** The document's items by key (`setting:<name>`, `setlist:<id>` and `song:<uuid>`): null for one it says was deleted */
function itemsOf(document: Document): Map<ItemKey, Record<string, unknown> | null> {
  const items = new Map<ItemKey, Record<string, unknown> | null>()
  for (const [name, value] of Object.entries(document.settings))
    items.set(`setting:${name}`, value === null ? null : { value })
  for (const [id, body] of Object.entries(document.setlists))
    items.set(`setlist:${id}`, isEmpty(body) ? null : body)
  for (const [id, body] of Object.entries(document.songs))
    items.set(`song:${id}`, isEmpty(body) ? null : body)
  return items
}

/** Put an item in the document, or say it was deleted */
function place(document: Document, key: ItemKey, body: Record<string, unknown> | null) {
  if (key.startsWith('setting:')) {
    const name = key.slice('setting:'.length)
    document.settings[name] = typeof body?.value === 'string' ? body.value : null
  } else {
    const into = key.startsWith('setlist:') ? document.setlists : document.songs
    into[key.slice(key.indexOf(':') + 1)] = body ?? {}
  }
}

/** An array of things each with an id (cues): put together by id */
const byId = (value: unknown): value is { id: string; modified?: unknown }[] =>
  Array.isArray(value) && value.every(each => isRecord(each) && typeof each.id === 'string')

/**
 * Two versions of an item, neither seen before by this device, put together: what is in either, the things with ids
 * (cues) of both (the one changed later where both have it), and this device's where the two differ otherwise
 */
function combined(there: unknown, here: unknown): unknown {
  if (isRecord(there) && isRecord(here)) {
    const both: Record<string, unknown> = { ...there }
    for (const [key, value] of Object.entries(here))
      both[key] = key in there ? combined(there[key], value) : value
    return both
  }
  if (byId(there) && byId(here)) {
    const all = new Map(there.map(each => [each.id, each]))
    for (const each of here) {
      const other = all.get(each.id)
      all.set(each.id, other && String(other.modified) > String(each.modified) ? other : each)
    }
    return [...all.values()]
  }
  return here
}

const hashOf = (body: Record<string, unknown>) => sha256Hex(JSON.stringify(body))

/** Whether one of these remembered hashes is of the item as it was written before its fields had the names they have now (old-names.ts) */
async function asBefore(key: ItemKey, body: Record<string, unknown>, remembered: string[]) {
  if (!remembered.length) return false
  for (const before of itemBefore(key, body))
    if (remembered.includes(await hashOf(before))) return true
  return false
}

/** What a sync did */
export interface OverlaySyncReport {
  sent: number
  taken: number
}

/** The most times a sync goes again, when another device wrote first */
const ATTEMPTS = 3

/** Sync what the person keeps for themselves, for a moved Personal space or a church team's (see the top) */
export async function syncOverlays(input: OverlayInput): Promise<OverlaySyncReport> {
  const { db, connection, storage = localStorage } = input
  const seen = loadSnapshot(storage, db.spaceId)
  // What was sent for an item and not answered (a write the server applied whose answer was lost looks, at the next sync, like
  // another device's change: an item put back as it was since would be "unchanged here, changed there" and be taken, and the
  // change lost). If what the server holds for an item is one of these, that is what this device sent: where it began.
  const attempts = loadAttempts(storage, db.spaceId)
  const report: OverlaySyncReport = { sent: 0, taken: 0 }
  await takeWhatIsKnownNow(input)

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const remote: Remote = await callApi('GET /api/v2/account/overlays', {}, connection)
    const document = withoutRetiredPrefs(structuredClone(remote.body))
    // (a document with a song's capo in it is written again without)
    const cleaned = JSON.stringify(document) !== JSON.stringify(remote.body)
    const there = itemsOf(document)
    const local = await collect(input)
    const pushed: [ItemKey, string][] = []
    let taken = 0
    /** Items taken here, and those put together (with what was there, and what was here): read once, after */
    const takenKeys: ItemKey[] = []
    const together = new Map<ItemKey, { remoteHash: string | null; hereHash: string }>()

    for (const key of new Set([...there.keys(), ...local.keys(), ...Object.keys(seen)])) {
      if (!deals(input, key)) continue
      const here = local.get(key)
      // (none: the server does not show it, which leaves what is here alone; null: it says it was deleted)
      const remoteBody = there.get(key)
      const sentHash =
        remoteBody === undefined ? null : remoteBody === null ? DELETED : await hashOf(remoteBody)
      // (the same with its fields in another order, as a newer app writes those it knows, is no change)
      const isSame =
        here && remoteBody && stableStringify(remoteBody) === stableStringify(here.body)
      const remoteHash = isSame ? here.hash : sentHash
      const last = seen[key]
      if (last && last !== here?.hash && last !== remoteHash) {
        // (remembered by the names of before: what is the same but for them was changed by nobody)
        if (here && (await asBefore(key, here.body, [last]))) seen[key] = here.hash
        else if (remoteBody && remoteHash && (await asBefore(key, remoteBody, [last])))
          seen[key] = remoteHash
      }
      if (remoteBody && remoteHash && (await asBefore(key, remoteBody, attempts[key] ?? [])))
        attempts[key] = [remoteHash]
      if (remoteHash !== null && attempts[key]?.includes(remoteHash)) {
        seen[key] = remoteHash
        delete attempts[key]
      }
      const before = seen[key] ?? null
      // (what was kept here when last in step: nothing, for an item deleted then)
      const was = before === DELETED ? null : before
      if (here && remoteBody && before === null) {
        // (kept here and there, and never sent or taken: the two put together, here and, if it differs, there)
        if (here.hash !== remoteHash)
          await take(input, key, combined(remoteBody, here.body) as Record<string, unknown>)
        together.set(key, { remoteHash, hereHash: here.hash })
      } else if ((here?.hash ?? null) !== was) {
        // changed here (or never sent): it goes over what is there, or is said to be deleted
        place(document, key, here?.body ?? null)
        pushed.push([key, here?.hash ?? DELETED])
        if (!here) keepUnknown(storage, db.spaceId, key, undefined)
      } else if (remoteHash !== before) {
        // changed elsewhere, and not here: take it, or delete it (what the server stopped showing is kept here, and forgotten)
        if (remoteBody === undefined) delete seen[key]
        // (deleted there, and nothing kept of it here: so it is, with nothing to take)
        else if (remoteBody === null && !here) seen[key] = DELETED
        else if (await take(input, key, remoteBody)) {
          takenKeys.push(key)
          delete attempts[key]
        }
      }
    }

    if (takenKeys.length || together.size) {
      const now = await collect(input)
      for (const key of takenKeys) {
        seen[key] = now.get(key)?.hash ?? (there.get(key) === null ? DELETED : '')
        taken++
      }
      for (const [key, { remoteHash, hereHash }] of together) {
        const item = now.get(key)
        /* v8 ignore next -- what was kept here is still kept: taking a document of both leaves something */
        if (!item) continue
        if (item.hash !== hereHash) taken++
        if (item.hash === remoteHash) seen[key] = item.hash
        else {
          // (what this device had more than what was there: it goes)
          place(document, key, item.body)
          pushed.push([key, item.hash])
        }
      }
    }

    // (what was taken is kept as taken now, not after the write: if the write fails, the next sync must not find items here that
    // it has no record of, and put these, older than what is there, over what the server holds)
    storage.setItem(snapshotKey(db.spaceId), JSON.stringify(seen))
    if (!pushed.length && !cleaned) {
      storage.setItem(attemptsKey(db.spaceId), JSON.stringify(attempts))
      return { ...report, taken: report.taken + taken }
    }
    // (noted before it is sent: if the server applies it and the answer is lost, this is what says that what it holds is ours)
    for (const [key, hash] of pushed)
      if (!attempts[key]?.includes(hash))
        attempts[key] = [hash, ...(attempts[key] ?? [])].slice(0, MAX_ATTEMPTS)
    storage.setItem(attemptsKey(db.spaceId), JSON.stringify(attempts))
    try {
      await callApi(
        'PUT /api/v2/account/overlays',
        { body: { baseVersion: remote.version, body: document } },
        connection
      )
    } catch (error) {
      // (another device wrote first: read what is there now, and go again)
      if (error instanceof TeamError && error.status === 409) continue
      throw error
    }
    for (const [key, hash] of pushed) {
      seen[key] = hash
      delete attempts[key]
    }
    storage.setItem(snapshotKey(db.spaceId), JSON.stringify(seen))
    storage.setItem(attemptsKey(db.spaceId), JSON.stringify(attempts))
    return { sent: pushed.length, taken: report.taken + taken }
  }
  throw new Error('The overlays keep changing on another device')
}
