/** The stores of a library's local IndexedDB database, and the steps from older versions of them (docs/MIGRATIONS.md, docs/DATA_MODEL.md) */
import type { ScoreRecord } from './data-types.ts'
import { DB_VERSION } from './release-versions.ts'

/** Make the stores and indexes that are not there, and bring what an older version stored up to date. `oldVersion` is 0 for a new database */
export function upgradeSchema(transaction: IDBTransaction, oldVersion: number): void {
  const { db } = transaction
  // Create Songs store (moved from global SongsDB)
  // Now uses uuid as keyPath instead of id
  if (!db.objectStoreNames.contains('songs')) {
    const songStore = db.createObjectStore('songs', { keyPath: 'uuid' })
    songStore.createIndex('id', 'id', { unique: false })
    songStore.createIndex('ccliNumber', 'ccliNumber', { unique: false })
    songStore.createIndex('titleNormalized', 'titleNormalized', { unique: false })
    songStore.createIndex('isDefault', 'isDefault', { unique: false })
    songStore.createIndex('importDate', 'importDate', { unique: false })
  }

  // Create ChordPro store (moved from global ChordProDB)
  if (!db.objectStoreNames.contains('chordpro')) {
    const chordproStore = db.createObjectStore('chordpro', { keyPath: 'id' })
    chordproStore.createIndex('contentHash', 'contentHash', { unique: false })
  }

  // Create/Update Setlists store
  if (!db.objectStoreNames.contains('setlists')) {
    const setlistStore = db.createObjectStore('setlists', { keyPath: 'id' })
    setlistStore.createIndex('date', 'date', { unique: false })
    setlistStore.createIndex('type', 'type', { unique: false })
  }

  // Create setlist_local store (new in v5)
  if (!db.objectStoreNames.contains('setlist_local')) {
    db.createObjectStore('setlist_local', { keyPath: 'setlistId' })
  }

  // Files whose records were deleted here and were once to go in the Drive trash (new in v9; no longer used)
  if (!db.objectStoreNames.contains('pending_deletions')) {
    db.createObjectStore('pending_deletions', { keyPath: 'ref' })
  }

  // The scores of the songs, one for a song that has its lead sheet's MusicXML (new in v13 as
  // `melodies`, renamed in v15)
  if (!db.objectStoreNames.contains('scores')) {
    db.createObjectStore('scores', { keyPath: 'uuid' })
  }

  // The space's people, who lead setlists (new in v10)
  if (!db.objectStoreNames.contains('people')) {
    db.createObjectStore('people', { keyPath: 'id' })
  }

  // D1's metadata and queued edits are separate from the content records.
  if (!db.objectStoreNames.contains('song_index')) {
    const index = db.createObjectStore('song_index', { keyPath: 'songUuid' })
    index.createIndex('songId', 'songId', { unique: false })
  }
  if (!db.objectStoreNames.contains('space_outbox')) {
    db.createObjectStore('space_outbox', { keyPath: 'id' })
  }
  if (!db.objectStoreNames.contains('pad_sets')) {
    db.createObjectStore('pad_sets', { keyPath: 'padSetId' })
  }

  if (!db.objectStoreNames.contains('space_data')) {
    db.createObjectStore('space_data', { keyPath: 'id' })
  }
  const outbox = transaction.objectStore('space_outbox')
  if (!outbox.indexNames.contains('record')) {
    outbox.createIndex('record', ['change.kind', 'change.id'], { unique: false })
  }

  if (oldVersion > 0 && oldVersion < DB_VERSION) upgradeRecords(transaction, oldVersion)
}

/**
 * Bring a database of at least `OLDEST_UPGRADABLE` up to date (what is older is not upgraded: see
 * docs/MIGRATIONS.md, "The floor"). The steps of versions before 14 were dropped when that floor was set;
 * `git log -S` finds them.
 *
 * Version 15: the `melodies` store is `scores`, and a pending deletion of a melody's file is of a score's.
 * Their files kept elsewhere keep the old name and properties until a device that can write rewrites them,
 * which `legacyFile` says.
 */
function upgradeRecords(transaction: IDBTransaction, oldVersion: number) {
  const rename = () => {
    if (oldVersion < 18) renameFields(transaction)
    renameSyncedFields(transaction)
  }
  // (the step of version 16 writes the same records, in callbacks: those of 18 and 19 are made once it has asked for all of its writes)
  if (oldVersion < 16) migrateSpaceData(transaction, rename)
  else rename()
  if (oldVersion < 15) {
    migrateMelodiesToScores(transaction)
  }
}

/** Version 16: seed metadata without changing identities, links or the local layer. `written` is called when its last write of a song or setlist is asked for. */
function migrateSpaceData(tx: IDBTransaction, written: () => void): void {
  const chartsRead = tx.objectStore('chordpro').getAll()
  const read = tx.objectStore('songs').getAll()
  read.onsuccess = () => {
    const charts = new Map(
      (chartsRead.result as { id: string; content: string }[]).map(chart => [chart.id, chart])
    )
    const songs = new Map<string, { songId: string; title: string; ccli: string | null }>()
    const defaults = new Map<string, { songId: string; title: string; ccli: string | null }>()
    // Read the v15 records directly. Keep this projection frozen when the live index changes.
    for (const song of read.result) {
      const chart = charts.get(song.chordproFileId)?.content ?? ''
      const directive = /\{\s*ccli_license\s*:\s*([^}\s]+)\s*\}/i.exec(chart)
      const trailer = /CCLI®?\s+Licen[cs]e\s*(?:#|No\.?|Number)?\s*:?\s*(\d[\d ]*\d|\d)/i.exec(
        chart
      )
      const indexed = {
        songUuid: song.uuid,
        songId: song.id,
        title: song.title,
        ccli: song.ccliNumber,
        key: song.key,
        licence: (directive?.[1] ?? trailer?.[1] ?? '').replace(/\s+/g, '') || null,
        isDefault: song.isDefault,
        variantOf: song.variantOf,
        variantLabel: song.variantLabel,
        contentHash: song.contentHash,
        version: null,
        modifiedAt: song.modifiedDate,
      }
      songs.set(song.uuid, indexed)
      if (song.isDefault || !defaults.has(song.id)) defaults.set(song.id, indexed)
      tx.objectStore('song_index').put(indexed)
      tx.objectStore('songs').put({ ...song, version: song.version ?? null })
    }
    const setlists = tx.objectStore('setlists').openCursor()
    setlists.onsuccess = () => {
      const cursor = setlists.result
      if (!cursor) return written()
      const setlist = cursor.value
      for (const entry of setlist.songs ?? []) {
        const version = songs.get(entry.songUuid)
        const song = version?.songId === entry.songId ? version : defaults.get(entry.songId)
        if (song) {
          entry.title = song.title
          entry.ccli = song.ccli
        }
      }
      cursor.update({ ...setlist, version: setlist.version ?? null })
      cursor.continue()
    }
  }
  const people = tx.objectStore('people').openCursor()
  people.onsuccess = () => {
    const cursor = people.result
    if (!cursor) return
    cursor.update({ ...cursor.value, version: cursor.value.version ?? null })
    cursor.continue()
  }
}

/**
 * Version 18: a song's `variantOf` and `variantLabel` are `versionOf` and `versionLabel`, and the `annotations` on a song of a setlist are its
 * `cues`. Each keeps its place among the fields: a person's own songs in a setlist are hashed as they are written (overlay-sync.ts).
 */
function renameFields(transaction: IDBTransaction): void {
  eachRecord(transaction, 'songs', songNamed)
  eachRecord(transaction, 'setlists', setlistNamed)
}

/**
 * Version 19: what is sent to the library has those names too, so the library's index of its songs does, and each edit that waits to be sent:
 * the record it makes, the one it was made from, and those that were sent with no answer.
 */
function renameSyncedFields(transaction: IDBTransaction): void {
  eachRecord(transaction, 'song_index', songNamed)
  eachRecord(transaction, 'space_outbox', waiting => {
    const change = waiting.change as Fields
    const named = { song: songNamed, setlist: setlistNamed }[change.kind as string]
    if (!named) return waiting
    const now = (record: unknown) => (record ? named(record as Fields) : record)
    return {
      ...waiting,
      base: now(waiting.base),
      change: { ...change, ...(change.record ? { record: now(change.record) } : {}) },
      ...(Array.isArray(waiting.attempts) ? { attempts: waiting.attempts.map(now) } : {}),
    }
  })
}

type Fields = Record<string, unknown>
const named = (record: object, names: Record<string, string>): Fields =>
  Object.fromEntries(Object.entries(record).map(([field, value]) => [names[field] ?? field, value]))
const songNamed = (song: Fields) =>
  named(song, { variantOf: 'versionOf', variantLabel: 'versionLabel' })
const setlistNamed = (setlist: Fields): Fields =>
  Array.isArray(setlist.songs)
    ? { ...setlist, songs: setlist.songs.map(entry => named(entry, { annotations: 'cues' })) }
    : setlist

function eachRecord(
  transaction: IDBTransaction,
  store: string,
  change: (record: Fields) => object
): void {
  const read = transaction.objectStore(store).openCursor()
  read.onsuccess = () => {
    const cursor = read.result
    if (!cursor) return
    cursor.update(change(cursor.value))
    cursor.continue()
  }
}

/** Version 15: the records of the `melodies` store are put in `scores`, and the old store goes */
function migrateMelodiesToScores(transaction: IDBTransaction) {
  const old = transaction.objectStore('melodies')
  const read = old.getAll()
  read.onsuccess = () => {
    const scores = transaction.objectStore('scores')
    for (const record of read.result as ScoreRecord[]) {
      scores.put(record)
    }
    transaction.db.deleteObjectStore('melodies')
  }
}
