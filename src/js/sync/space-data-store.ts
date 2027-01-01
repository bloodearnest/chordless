/** Atomic server data application, queued changes and acknowledgements for space-data sync. */
import { announceDataChange } from '../data-changes.ts'
import type {
  Person,
  Setlist,
  SongIndexRecord,
  SongRecord,
  SpaceOutboxRecord,
} from '../data-types.ts'
import { t } from '../text.ts'
import { ulid } from '../ulid.ts'
import { requestResult, transactionDone } from '../utils/idb.ts'
import type { ChartProgress } from './chart-progress.ts'
import { DATA_VERSION } from './data-version.ts'
import { baseAfterAttempts, mergeSpaceRecord } from './space-data-merge.ts'
import {
  localRecord,
  recordId,
  SPACE_STORES,
  type SpaceRecord,
  sameContent,
  sharedRecord,
} from './space-data-records.ts'
import type {
  SpaceData,
  SpaceOpResult,
  SpacePadSet,
  SpaceRecordKind,
  SpaceSetlist,
  SpaceSong,
} from './space-data-types.ts'

/** A committed outbox edit is ready to send. */
export class SpaceOutboxChangedEvent extends Event {
  static readonly type = 'space-data:queued'
  readonly spaceId: string
  readonly teamId: string | undefined
  constructor(spaceId: string, teamId?: string) {
    super(SpaceOutboxChangedEvent.type)
    this.spaceId = spaceId
    this.teamId = teamId
  }
}

export interface SpaceDataState {
  chartProgress?: ChartProgress
  /** `state`, or `team:<id>` for one team's setlists in a church's library: each stream of a library is its own row */
  id: string
  enabled: boolean
  probing?: boolean
  checked?: boolean
  etag: string | null
  /** The data version of the app that last read it all (`DATA_VERSION`); none: from before there was one */
  readAs?: number
  importsChecked?: boolean
  complete: boolean
  writableKinds?: SpaceRecordKind[]
}
/** The row of `space_data` that holds where a stream stands: the space's, or one team's in a church's library */
export const stateKey = (teamId?: string): string => (teamId ? `team:${teamId}` : 'state')
export const emptyState = (teamId?: string): SpaceDataState => ({
  id: stateKey(teamId),
  enabled: false,
  etag: null,
  complete: false,
})
const kinds = ['song', 'setlist', 'person', 'pad-set'] as const
const storeNames = [
  'space_data',
  'space_outbox',
  'song_index',
  'songs',
  'setlists',
  'people',
  'pad_sets',
]

/** How many records sent with no answer are remembered for an edit */
const MAX_ATTEMPTS = 5

/** Called BEFORE replacing a record, in the very transaction that makes the local edit. */
export async function queueSpaceChange(
  tx: IDBTransaction,
  kind: SpaceRecordKind,
  id: string,
  next: unknown,
  /** The team of a setlist's edit, in a church's library (docs/DEVICE_LIBRARIES.md) */
  teamId?: string,
  spaceId = tx.db.name,
  currentTeam = teamId
): Promise<void> {
  const state: SpaceDataState | undefined = await requestResult(
    tx.objectStore('space_data').get(stateKey(teamId))
  )
  if (!state?.enabled && !state?.probing) return
  if (state.writableKinds && !state.writableKinds.includes(kind)) return
  const store = tx.objectStore(SPACE_STORES[kind])
  const previous = sharedRecord(kind, await requestResult(store.get(id)))
  const record = sharedRecord(kind, next)
  if (sameContent(previous, record)) return
  const outbox = tx.objectStore('space_outbox')
  const waiting: SpaceOutboxRecord[] = await requestResult(
    outbox.index('record').getAll([kind, id])
  )
  const first = waiting[0]
  const base = first ? first.base : previous
  for (const entry of waiting) outbox.delete(entry.id)
  const entry: SpaceOutboxRecord = {
    id: ulid(),
    base,
    ...(teamId ? { teamId } : {}),
    change: {
      kind,
      id,
      op: record ? 'put' : 'delete',
      baseVersion: first ? first.change.baseVersion : previous?.version || null,
      ...(record ? { record } : {}),
    },
    // (what was sent for the edit this one replaces may have reached the server: that is still not known)
    ...(first?.attempts ? { attempts: first.attempts } : {}),
  }
  outbox.put(entry)
  tx.addEventListener(
    'complete',
    () =>
      globalThis.dispatchEvent(
        new SpaceOutboxChangedEvent(spaceId, currentTeam === teamId ? undefined : teamId)
      ),
    { once: true }
  )
}

/** Whether a record says which one it is */
const isIdentified = (kind: SpaceRecordKind, record: SpaceRecord): boolean =>
  Boolean(record) && typeof recordId(kind, record) === 'string' && recordId(kind, record) !== ''

export function validRecord(kind: SpaceRecordKind, record: SpaceRecord): boolean {
  if (
    !isIdentified(kind, record) ||
    !Number.isInteger(record.version) ||
    record.version < 1 ||
    typeof record.modifiedAt !== 'string'
  )
    return false
  if (kind === 'setlist') {
    const row = record as import('./space-data-types.ts').SpaceSetlist
    return (
      typeof row.date === 'string' &&
      typeof row.name === 'string' &&
      typeof row.time === 'string' &&
      typeof row.type === 'string' &&
      typeof row.createdAt === 'string' &&
      !!row.body &&
      typeof row.body === 'object' &&
      Array.isArray(row.songs) &&
      row.songs.every(
        entry =>
          entry &&
          typeof entry.songUuid === 'string' &&
          typeof entry.songId === 'string' &&
          typeof entry.title === 'string' &&
          typeof entry.notes === 'string' &&
          Array.isArray(entry.annotations)
      )
    )
  }
  if (kind === 'person') {
    const row = record as import('./space-data-types.ts').SpacePerson
    return (
      typeof row.name === 'string' &&
      Array.isArray(row.emails) &&
      row.emails.every(email => typeof email === 'string')
    )
  }
  if (kind === 'song') {
    const row = record as SpaceSong
    return (
      typeof row.songId === 'string' &&
      typeof row.title === 'string' &&
      typeof row.isDefault === 'boolean'
    )
  }
  return typeof (record as SpacePadSet).name === 'string'
}

/**
 * Whether an entry is one that the first import of setlists from folders (removed 2026-10-09) made for a file with no chart in it. It names no
 * song there is, and its note is the import's, that says which file it was. One with a note of a person's own is left alone
 */
const isOfNoSong = ({ songId, notes }: SpaceSetlist['songs'][number]): boolean =>
  songId.startsWith('placeholder-hash-') && (!notes || notes.startsWith('ChordPro inline: '))

/**
 * A setlist waiting to be sent whose songs were named by id alone (an older entry: its record has the id where the uuid
 * goes) names each song the library holds by its uuid, the default version's, as saving it does now. The server refuses a
 * setlist with a song it does not know, so one refused for this is sent again; a song not held here stays as it is, but for one that is of
 * no song (`isOfNoSong`), which is taken out: the setlist is refused for as long as it is there.
 */
async function withSongUuids(
  tx: IDBTransaction,
  entry: SpaceOutboxRecord
): Promise<SpaceOutboxRecord> {
  if (entry.change.kind !== 'setlist' || entry.change.op !== 'put') return entry
  const record = entry.change.record as SpaceSetlist
  if (!record.songs.some(song => song.songUuid === song.songId)) return entry
  const index = tx.objectStore('song_index').index('songId')
  let changed = false
  const songs: SpaceSetlist['songs'] = []
  for (const song of record.songs) {
    if (isOfNoSong(song)) {
      changed = true
      continue
    }
    if (song.songUuid !== song.songId) {
      songs.push(song)
      continue
    }
    const versions: SongIndexRecord[] = await requestResult(index.getAll(song.songId))
    const held = versions.find(version => version.isDefault) ?? versions[0]
    if (!held) {
      songs.push(song)
      continue
    }
    changed = true
    songs.push({ ...song, songUuid: held.songUuid })
  }
  if (!changed) return entry
  const { refusal: _refusal, ...rest } = entry
  return { ...rest, change: { ...entry.change, record: { ...record, songs } } }
}

interface SpaceHandle {
  db: IDBDatabase | null
  spaceId: string
  teamId?: string
}

export class SpaceDataStore {
  constructor(
    db: SpaceHandle,
    options: { readKinds?: SpaceRecordKind[]; writeKinds?: SpaceRecordKind[] } = {}
  ) {
    this.#db = db
    this.#readKinds = options.readKinds ?? [...kinds]
    this.#writeKinds = options.writeKinds
  }
  readonly #db: SpaceHandle
  readonly #readKinds: SpaceRecordKind[]
  readonly #writeKinds: SpaceRecordKind[] | undefined

  /** The team this store syncs the setlists of, in a church's library (none: the whole database) */
  get #team(): string | undefined {
    return this.#db.teamId
  }

  /** Whether an edit waiting to be sent is of this stream (an edit of a team's setlist is of that team's) */
  #mine = (entry: SpaceOutboxRecord): boolean => entry.teamId === this.#team

  #tx(mode: IDBTransactionMode): IDBTransaction {
    if (!this.#db.db) throw new Error('Space database is not open')
    return this.#db.db.transaction(storeNames, mode)
  }

  async state(): Promise<SpaceDataState> {
    const state: SpaceDataState =
      (await requestResult(
        this.#tx('readonly').objectStore('space_data').get(stateKey(this.#team))
      )) ?? emptyState(this.#team)
    // Older devices may have an ETag from before imports went through a team's outbox.
    if (this.#team && !state.importsChecked) return { ...state, complete: false, etag: null }
    // The app was updated since, and knows more of a setlist: unchanged on the server is not read here yet.
    if (state.readAs !== DATA_VERSION) return { ...state, etag: null }
    return state
  }

  /** Probe first so edits made during the first request are queued too. */
  async probe({ onlyUnknown = false }: { onlyUnknown?: boolean } = {}): Promise<void> {
    const tx = this.#tx('readwrite')
    const store = tx.objectStore('space_data')
    const state: SpaceDataState =
      (await requestResult(store.get(stateKey(this.#team)))) ?? emptyState(this.#team)
    if (!state.enabled && (!onlyUnknown || !state.checked))
      store.put({ ...state, probing: true, writableKinds: this.#writeKinds })
    await transactionDone(tx)
  }

  /**
   * Queue every setlist of this space as a create, for a Personal space that is moving to the server, where none of it is yet
   * (nothing here is sent by the first read, and a read replaces what the server does not have, unless it is queued). It also
   * starts the probe, so that edits made while it goes are queued too.
   */
  async seedPersonalMove(
    change: (record: SpaceSetlist) => SpaceSetlist = record => record
  ): Promise<void> {
    const tx = this.#tx('readwrite')
    const data = tx.objectStore('space_data')
    const state: SpaceDataState =
      (await requestResult(data.get(stateKey(this.#team)))) ?? emptyState(this.#team)
    data.put({ ...state, probing: true, writableKinds: this.#writeKinds })
    const outbox = tx.objectStore('space_outbox')
    for (const current of await requestResult(tx.objectStore(SPACE_STORES.setlist).getAll())) {
      const shared = sharedRecord('setlist', current) as SpaceSetlist | null
      if (!shared) continue
      const record = change(shared)
      for (const waiting of await requestResult<SpaceOutboxRecord[]>(
        outbox.index('record').getAll(['setlist', record.setlistId])
      ))
        outbox.delete(waiting.id)
      outbox.put({
        id: ulid(),
        base: null,
        change: { kind: 'setlist', id: record.setlistId, op: 'put', baseVersion: null, record },
      })
    }
    await transactionDone(tx)
    globalThis.dispatchEvent(new SpaceOutboxChangedEvent(this.#db.spaceId))
  }

  /** Forget what the server last said, and what was waiting to be sent to it: the space is of this device alone, or starts again */
  async forgetServer(): Promise<void> {
    const tx = this.#tx('readwrite')
    tx.objectStore('space_data').put({ ...emptyState(this.#team), checked: true })
    const outbox = tx.objectStore('space_outbox')
    for (const entry of (await requestResult(outbox.getAll())) as SpaceOutboxRecord[])
      if (this.#mine(entry)) outbox.delete(entry.id)
    await transactionDone(tx)
  }

  async pending(): Promise<SpaceOutboxRecord[]> {
    const tx = this.#tx('readwrite')
    const outbox = tx.objectStore('space_outbox')
    const pending: SpaceOutboxRecord[] = (
      (await requestResult(outbox.getAll())) as SpaceOutboxRecord[]
    ).filter(this.#mine)
    for (const [i, entry] of pending.entries()) {
      const repaired = await withSongUuids(tx, entry)
      if (repaired === entry) continue
      outbox.put(repaired)
      pending[i] = repaired
    }
    await transactionDone(tx)
    return this.#writeKinds
      ? pending.filter(entry => this.#writeKinds?.includes(entry.change.kind))
      : pending
  }

  #changed(kind: SpaceRecordKind): void {
    announceDataChange({
      spaceId: this.#db.spaceId,
      kind,
      ids: null,
      origin: 'sync',
    })
  }

  /**
   * Take what the server has. A record that this version of the app cannot read (a newer one's) is left as it is here, and is not taken for
   * deleted; the others are taken all the same. Those it left are given back.
   */
  async apply(data: SpaceData, etag: string | null): Promise<{ unread: string[] }> {
    // Validate before the transaction: a malformed response must not commit a partial replacement.
    // (a record that does not say which it is could be any, so nothing is known of those that are not in the answer)
    const unread = new Set<string>()
    for (const [kind, records] of [
      ['song', data.songs],
      ['setlist', data.setlists],
      ['person', data.people],
      ['pad-set', data.padSets],
    ] as const) {
      if (!this.#readKinds.includes(kind)) continue
      if (
        !Array.isArray(records) ||
        records.some(record => !isIdentified(kind, record)) ||
        new Set(records.map(record => recordId(kind, record))).size !== records.length
      )
        throw new Error('Invalid space data response')
      for (const record of records)
        if (!validRecord(kind, record)) unread.add(recordId(kind, record))
    }
    if (data.from !== null && !/^\d{4}-\d{2}-\d{2}$/.test(data.from))
      throw new Error('Invalid space data window')
    const tx = this.#tx('readwrite')
    const pending: SpaceOutboxRecord[] = await requestResult(
      tx.objectStore('space_outbox').getAll()
    )
    const states = tx.objectStore('space_data')
    const state: SpaceDataState =
      (await requestResult(states.get(stateKey(this.#team)))) ?? emptyState(this.#team)
    for (const [kind, records] of [
      ['song', data.songs],
      ['setlist', data.setlists],
      ['person', data.people],
      ['pad-set', data.padSets],
    ] as const) {
      if (!this.#readKinds.includes(kind)) continue
      const store = tx.objectStore(SPACE_STORES[kind])
      const existing = (await requestResult(store.getAll())).filter(
        (current: { teamId?: string }) => kind !== 'setlist' || current.teamId === this.#team
      )
      const incoming = new Set(records.map(record => recordId(kind, record)))
      const repairImports = kind === 'setlist' && this.#team && !state.importsChecked
      if (repairImports) {
        const imported = new Set(existing.filter(row => !row.version).map(row => row.id))
        // An older import could also queue the create on the whole library. Its team's
        // snapshot decides whether it needs sending. Leave other teams' operations alone.
        for (let i = pending.length - 1; i >= 0; i--) {
          const entry = pending[i]
          if (
            !entry.teamId &&
            entry.change.kind === 'setlist' &&
            entry.change.op === 'put' &&
            entry.change.baseVersion === null &&
            imported.has(entry.change.id)
          ) {
            tx.objectStore('space_outbox').delete(entry.id)
            pending.splice(i, 1)
          }
        }
      }
      const protectedIds = new Set(
        pending.filter(entry => entry.change.kind === kind).map(entry => entry.change.id)
      )
      for (const current of existing) {
        const id = kind === 'setlist' || kind === 'person' ? current.id : recordId(kind, current)
        if (protectedIds.has(id) || incoming.has(id)) continue
        if (kind === 'setlist' && data.from !== null && (current as Setlist).date < data.from)
          continue
        // Older church imports saved a local setlist without a team outbox entry. Exports omit
        // the server version, whereas every setlist pulled from the server has a positive version.
        if (repairImports && !current.version && !current.deletedAt && !current.received) {
          const record = sharedRecord('setlist', current)
          if (record) {
            tx.objectStore('space_outbox').put({
              id: ulid(),
              teamId: this.#team,
              base: null,
              change: { kind, id, op: 'put', baseVersion: null, record },
            } satisfies SpaceOutboxRecord)
            continue
          }
        }
        store.delete(id)
        if (kind === 'song') tx.objectStore('songs').delete(id)
      }
      for (const record of records) {
        const id = recordId(kind, record)
        if (unread.has(id)) continue
        if (protectedIds.has(id)) {
          const held = pending.find(entry => entry.change.kind === kind && entry.change.id === id)
          if (held?.refusal && held.change.op === 'put') {
            const merged = mergeSpaceRecord(
              kind,
              held.base as SpaceRecord | null,
              held.change.record as SpaceRecord,
              record
            )
            tx.objectStore('space_outbox').put({
              ...held,
              base: record,
              change: { ...held.change, baseVersion: record.version, record: merged.record },
            })
            await this.#put(tx, kind, merged.record)
          }
          continue
        }
        await this.#put(tx, kind, record)
      }
    }
    states.put({
      ...state,
      ...(this.#team && data.from === null ? { importsChecked: true } : {}),
      enabled: true,
      checked: true,
      probing: false,
      // (asked for whole again while there is one that cannot be read: an app that can may be here next)
      etag: unread.size ? null : etag,
      readAs: DATA_VERSION,
      complete: state.complete || data.from === null,
      writableKinds: this.#writeKinds,
    })
    await transactionDone(tx)
    for (const kind of this.#readKinds) this.#changed(kind)
    return { unread: [...unread] }
  }

  async #put(tx: IDBTransaction, kind: SpaceRecordKind, record: SpaceRecord): Promise<void> {
    const id = recordId(kind, record)
    const store = tx.objectStore(SPACE_STORES[kind])
    const previous = await requestResult(store.get(id))
    const local = localRecord(kind, record, previous)
    store.put(
      kind === 'setlist' && this.#team ? { ...(local as Setlist), teamId: this.#team } : local
    )
    if (kind === 'song') {
      const song = record as SpaceSong
      const local: SongRecord | undefined = await requestResult(tx.objectStore('songs').get(id))
      if (local)
        tx.objectStore('songs').put({
          ...local,
          title: song.title,
          ccliNumber: song.ccli,
          key: song.key,
          isDefault: song.isDefault,
          variantOf: song.variantOf,
          variantLabel: song.variantLabel,
          licence: song.licence,
          version: song.version,
        })
    }
  }

  /**
   * Note what is about to be sent, on the edit that is waiting for each of these records. It is the edit now waiting, which an
   * edit made while the request is in flight replaces, that must remember it: if the answer is lost, that is the one left.
   */
  async markSent(sending: SpaceOutboxRecord[]): Promise<void> {
    const tx = this.#tx('readwrite')
    const outbox = tx.objectStore('space_outbox')
    for (const sent of sending) {
      if (sent.change.op !== 'put') continue
      const waiting: SpaceOutboxRecord[] = await requestResult(
        outbox.index('record').getAll([sent.change.kind, sent.change.id])
      )
      const current = waiting.find(this.#mine)
      if (current) {
        const before = current.attempts ?? []
        const attempts = before.some(record => sameContent(record, sent.change.record))
          ? before
          : [sent.change.record, ...before].slice(0, MAX_ATTEMPTS)
        outbox.put({ ...current, attempts })
      }
    }
    await transactionDone(tx)
  }

  /** Apply one response without erasing edits saved while the request was in flight. */
  async settle(
    sent: SpaceOutboxRecord,
    result: SpaceOpResult
  ): Promise<{ conflict: boolean; refusal?: string }> {
    const tx = this.#tx('readwrite')
    const outbox = tx.objectStore('space_outbox')
    const waiting: SpaceOutboxRecord[] = await requestResult(
      outbox.index('record').getAll([sent.change.kind, sent.change.id])
    )
    const current = waiting[0]
    if (!current) {
      await transactionDone(tx)
      return { conflict: false }
    }
    const { kind, id } = sent.change
    let conflict = false
    let refusal: string | undefined
    const there = result.status === 'conflict' ? (result.current as SpaceRecord | null) : null
    // (one that this version of the app cannot read cannot be merged into: the edit is kept, as a refused one is)
    const isUnread = there !== null && !validRecord(kind, there)
    const fresh = isUnread ? null : there
    const accepted =
      result.status === 'ok' || (result.status === 'missing' && sent.change.op === 'delete')
    if (accepted) {
      const version = result.status === 'ok' ? result.version : 0
      const server =
        sent.change.op === 'put' ? { ...(sent.change.record as SpaceRecord), version } : null
      if (current.id === sent.id) {
        outbox.delete(current.id)
        if (server) await this.#put(tx, kind, server)
      } else {
        // The newer edit already contains the accepted edit; its base is now the accepted row.
        const { attempts: _known, ...newer } = current
        outbox.put({
          ...newer,
          base: server,
          change: { ...current.change, baseVersion: version || null },
        })
        const store = tx.objectStore(SPACE_STORES[kind])
        const local = await requestResult(store.get(id))
        if (local) store.put({ ...local, version })
      }
      // A queued edit can only exist after probe/apply wrote the checkpoint.
      const state = (await requestResult(
        tx.objectStore('space_data').get(stateKey(this.#team))
      )) as SpaceDataState
      tx.objectStore('space_data').put({ ...state, etag: null })
    } else if (result.status === 'conflict' && fresh) {
      // Use the latest pending edit, which may be newer than the one that received the 409.
      // (and what was sent before, if the server's record is that: it is this device's own write, whose answer was lost)
      const merge =
        current.change.op === 'put'
          ? mergeSpaceRecord(
              kind,
              baseAfterAttempts(kind, current.base as SpaceRecord | null, current.attempts, fresh),
              current.change.record as SpaceRecord,
              fresh
            )
          : { record: fresh, conflict: !sameContent(current.base, fresh) }
      conflict = merge.conflict
      if (current.change.op === 'delete' && kind === 'setlist' && conflict) {
        // An edit beats a delete: a setlist deleted here that was edited elsewhere since is kept, as edited there.
        outbox.delete(current.id)
        await this.#put(tx, kind, fresh)
      } else if (current.change.op === 'put' && sameContent(merge.record, fresh)) {
        outbox.delete(current.id)
        await this.#put(tx, kind, fresh)
      } else {
        const record = { ...merge.record, version: fresh.version }
        const { attempts: _answered, ...unsent } = current
        outbox.put({
          ...unsent,
          id: ulid(),
          base: fresh,
          change: {
            ...current.change,
            baseVersion: fresh.version,
            ...(current.change.op === 'put' ? { record } : {}),
          },
        })
        outbox.delete(current.id)
        if (current.change.op === 'put') await this.#put(tx, kind, record)
      }
    } else if (result.status === 'missing' && current.change.op === 'put' && kind === 'setlist') {
      // An edit beats a delete: a setlist deleted elsewhere that is edited here is made again, as edited here.
      const { attempts: _unknown, ...unsent } = current
      outbox.delete(current.id)
      outbox.put({
        ...unsent,
        id: ulid(),
        base: null,
        change: { ...current.change, baseVersion: null },
      })
      conflict = true
    } else if (current.id === sent.id) {
      refusal = isUnread
        ? t('space-data-not-read', { count: 1 })
        : result.status === 'invalid' || result.status === 'forbidden'
          ? result.error
          : result.status
      // Keep the local edit, including a reader's local-only edit, and stop retrying a permanent refusal.
      outbox.put({ ...current, refusal: { status: result.status, reason: refusal } })
    }
    await transactionDone(tx)
    this.#changed(kind)
    return { conflict, refusal }
  }

  /** Have the refused edits with these ids (an outbox entry's) sent again by the next sync, and no other that was refused */
  async retryRefused(ids: readonly string[]): Promise<void> {
    const tx = this.#tx('readwrite')
    const store = tx.objectStore('space_outbox')
    const entries = ((await requestResult(store.getAll())) as SpaceOutboxRecord[]).filter(
      this.#mine
    )
    for (const entry of entries) {
      // (one edited since has another id, and is sent anyway)
      if (!ids.includes(entry.id)) continue
      const { refusal: _refusal, ...retry } = entry
      store.put(retry)
    }
    await transactionDone(tx)
  }

  /**
   * Before a church team's changes are sent: what the team cannot write is no change of this device's to send, and a
   * setlist's leader is one the server takes. A church's people, members and teams are its administration, changed on
   * Chordless first and only ever read here (docs/CENTRAL_STORAGE.md), so a person, song or pad set waiting to go is
   * dropped (the next read then puts the church's people back as they are). A setlist waiting to go whose leader is
   * not one of the church's worship leaders (`leaders`, by id) is led by their name in words instead, here and in what
   * is sent, and goes again if it had been refused for it. Devices that made such a leader before this was enforced are
   * mended by it.
   */
  async tidyForChurch(leaders: Set<string>): Promise<void> {
    const writable = this.#writeKinds ?? [...kinds]
    const tx = this.#tx('readwrite')
    const outbox = tx.objectStore('space_outbox')
    const people = new Map(
      ((await requestResult(tx.objectStore('people').getAll())) as Person[]).map(person => [
        person.id,
        person.name,
      ])
    )
    let changed = false
    for (const entry of ((await requestResult(outbox.getAll())) as SpaceOutboxRecord[]).filter(
      this.#mine
    )) {
      const { change } = entry
      if (!writable.includes(change.kind)) {
        outbox.delete(entry.id)
        changed = true
        continue
      }
      if (change.kind !== 'setlist' || change.op !== 'put') continue
      const record = change.record as SpaceSetlist
      if (!record.leaderId || leaders.has(record.leaderId)) continue
      const leaderName = people.get(record.leaderId)?.trim() || record.leaderName || null
      const mended: SpaceSetlist = { ...record, leaderId: null, leaderName }
      const { refusal: _refusal, ...waiting } = entry
      outbox.put({ ...waiting, change: { ...change, record: mended } })
      const setlists = tx.objectStore(SPACE_STORES.setlist)
      const stored = (await requestResult(setlists.get(record.setlistId))) as Setlist | undefined
      if (stored && stored.leaderId === record.leaderId) {
        const { leaderId: _leaderId, ...rest } = stored
        setlists.put({ ...rest, ...(leaderName ? { leaderName } : {}) })
      }
      changed = true
    }
    await transactionDone(tx)
    if (changed) this.#changed('setlist')
  }

  async padSets(): Promise<SpacePadSet[]> {
    return requestResult(this.#tx('readonly').objectStore('pad_sets').getAll())
  }

  async deletePadSet(id: string): Promise<void> {
    const tx = this.#tx('readwrite')
    await queueSpaceChange(tx, 'pad-set', id, null)
    tx.objectStore('pad_sets').delete(id)
    await transactionDone(tx)
    announceDataChange({ spaceId: this.#db.spaceId, kind: 'pad-set', ids: [id], origin: 'local' })
  }

  async savePadSet(pad: SpacePadSet): Promise<void> {
    const tx = this.#tx('readwrite')
    await queueSpaceChange(tx, 'pad-set', pad.padSetId, pad)
    tx.objectStore('pad_sets').put(pad)
    await transactionDone(tx)
    announceDataChange({
      spaceId: this.#db.spaceId,
      kind: 'pad-set',
      ids: [pad.padSetId],
      origin: 'local',
    })
  }
}
