import { answerOf } from '../account/api-answer.ts'
import { announceDataChange } from '../data-changes.ts'
import type { Setlist, SongRecord } from '../data-types.ts'
import { requestResult, transactionDone } from '../utils/idb.ts'
import { toLocalDateString } from '../utils/local-date.ts'
import { refreshCharts } from './background-charts.ts'
import type { Delivery } from './background-setlists.ts'
import { DATA_VERSION, DATA_VERSION_HEADER } from './data-version.ts'
import { localRecord } from './space-data-records.ts'
import { type SpaceDataState, SpaceDataStore, validRecord } from './space-data-store.ts'
import type { SpaceSetlist } from './space-data-types.ts'

/** Refresh only playable upcoming sets. The page still owns initial sync and full reconciliation. */
export async function refreshUpcoming(
  db: IDBDatabase,
  delivery: Delivery,
  send: typeof fetch,
  today = toLocalDateString(new Date())
) {
  const { spaceId, account } = delivery
  const teamId = delivery.teamId ?? undefined
  const state = await new SpaceDataStore({ db, spaceId, teamId }).state()
  if (state.probing) return
  const response = await send(
    teamId ? `/api/teams/${encodeURIComponent(teamId)}/data` : '/api/account/setlists',
    {
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: {
        [DATA_VERSION_HEADER]: String(DATA_VERSION),
        ...(state.etag ? { 'If-None-Match': state.etag } : {}),
      },
      signal: AbortSignal.timeout(15000),
    }
  )
  if (response.headers.get('X-Chordless-Account') !== account) return
  if (response.status === 304) return refreshCharts(db, delivery, send, today)
  if (response.status !== 200) return
  const answer = await answerOf(
    teamId ? 'GET /api/teams/{teamId}/data' : 'GET /api/account/setlists',
    response
  )
  const { setlists } = answer
  const from = 'from' in answer ? answer.from : undefined
  // Absence is evidence of deletion only for a complete, well-formed snapshot.
  if (
    (teamId ? from !== null : from != null) ||
    !Array.isArray(setlists) ||
    setlists.some(row => !validRecord('setlist', row) || row.songs.some(song => !song.extra))
  )
    return
  const incoming = new Map(setlists.map(row => [row.setlistId, row]))
  if (incoming.size !== setlists.length) return

  // The first sync can be interrupted before setlists have ever been applied.
  try {
    await refreshCharts(db, delivery, send, today, setlists)
  } catch {
    // An unavailable library must not prevent a setlist using charts already here.
  }
  if (!state.enabled || !state.complete) return
  const tx = db.transaction(
    ['space_data', 'space_outbox', 'setlists', 'songs', 'chordpro'],
    'readwrite'
  )
  const states = tx.objectStore('space_data')
  const current = await requestResult<SpaceDataState | undefined>(states.get(state.id))
  if (!current?.enabled || !current.complete || current.probing || current.etag !== state.etag)
    return
  const lists = tx.objectStore('setlists')
  const pending = tx.objectStore('space_outbox').index('record')
  const upcoming: Setlist[] = await requestResult(
    lists.index('date').getAll(IDBKeyRange.lowerBound(today))
  )
  // Include moves in both directions, sorting by the earlier of the two service dates.
  const existing = new Map(upcoming.map(row => [row.id, row]))
  const dates = new Map<string, string>()
  for (const row of upcoming) if (row.teamId === teamId) dates.set(row.id, row.date)
  for (const row of setlists) {
    const old = dates.get(row.setlistId)
    if (row.date >= today && (!old || row.date < old)) dates.set(row.setlistId, row.date)
  }
  const charts = new Map<string, boolean>()
  async function playable(row: SpaceSetlist) {
    for (const { songUuid } of row.songs) {
      if (!charts.has(songUuid)) {
        const song = await requestResult<SongRecord | undefined>(
          tx.objectStore('songs').get(songUuid)
        )
        charts.set(
          songUuid,
          Boolean(
            song &&
              !song.deletedAt &&
              (await requestResult(tx.objectStore('chordpro').getKey(song.chordproFileId)))
          )
        )
      }
      if (!charts.get(songUuid)) return false
    }
    return true
  }
  const changes = new Map<string, Setlist | null>()
  for (const [id] of [...dates].sort((a, b) => a[1].localeCompare(b[1]))) {
    const old = existing.get(id) ?? (await requestResult<Setlist | undefined>(lists.get(id)))
    if (old && (old.teamId !== teamId || !old.version || old.received)) continue
    const row = incoming.get(id)
    if (row && old?.version === row.version && old.modifiedDate === row.modifiedAt) continue
    if (await requestResult(pending.getKey(['setlist', id]))) continue
    if (!row) changes.set(id, null)
    else if (await playable(row)) {
      const next = localRecord('setlist', row, old) as Setlist
      if (teamId) next.teamId = teamId
      changes.set(id, next)
    }
    if (changes.size === 50) break
  }
  if (!changes.size) return
  for (const [id, row] of changes) {
    if (row) lists.put(row)
    else lists.delete(id)
  }
  // Never advance the foreground validator past omitted history, people or missing charts.
  states.put({ ...current, etag: null })
  await transactionDone(tx)
  announceDataChange({ spaceId, kind: 'setlist', ids: [...changes.keys()], origin: 'sync' })
}
