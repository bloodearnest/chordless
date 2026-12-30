import { answerOf } from '../account/api-answer.ts'
import { announceDataChange } from '../data-changes.ts'
import type { ChordProRecord, ScoreRecord, Setlist, SongRecord } from '../data-types.ts'
import { commitLibraryBundle } from '../db-song-index.ts'
import { libraryRoot, librarySyncKey } from '../library/library-root.ts'
import type { BackgroundStats } from '../telemetry/background.ts'
import { requestResult } from '../utils/idb.ts'
import { type Delivery, libraryName } from './background-setlists.ts'
import { trackDownloads } from './chart-progress.ts'
import { DATA_VERSION, DATA_VERSION_HEADER } from './data-version.ts'
import { bundleHash, bundleOf, metadata, metadataHash, prepareBundle } from './library-bundle.ts'
import { validRecord } from './space-data-store.ts'
import type { SpaceSetlist, SpaceSong } from './space-data-types.ts'

/** Re-read the manifest each wake. Each verified, committed song is its own checkpoint. */
export async function refreshCharts(
  db: IDBDatabase,
  delivery: Delivery,
  send: typeof fetch,
  today: string,
  stats: BackgroundStats,
  lists?: SpaceSetlist[],
  saved?: (id: string) => Promise<void>
) {
  const batchSize = 16
  const { teamId, libraryId, spaceId, account } = delivery
  const root = teamId ? libraryRoot.team(teamId) : libraryRoot.personal(libraryId)
  const key = librarySyncKey(root, libraryName(delivery), Boolean(teamId))
  await navigator.locks.request(
    `chordless-library-songs-${key}`,
    { ifAvailable: true },
    async lock => {
      if (!lock) return stats.skip('library_busy')
      const signal = AbortSignal.timeout(15000)
      async function read(path: string) {
        const response = await send(path, {
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          headers: { [DATA_VERSION_HEADER]: String(DATA_VERSION) },
          signal,
        })
        if (response.status !== 200 || response.headers.get('X-Chordless-Account') !== account)
          return
        return response
      }
      const response = await read(root.name)
      const index = response && (await answerOf(`GET ${root.at}/songs`, response))
      if (!Array.isArray(index?.songs)) return stats.skip('index')
      const pending = new Map<string, SpaceSong>()
      for (const song of index.songs) {
        if (!validRecord('song', song) || pending.has(song.songUuid)) return stats.skip('index')
        if (!song.deletedAt && song.contentHash) pending.set(song.songUuid, song)
      }

      // On a 304 the local service dates are current. No old setlists or chart bodies are scanned.
      const upcoming =
        lists ??
        (
          await requestResult<Setlist[]>(
            db
              .transaction('setlists')
              .objectStore('setlists')
              .index('date')
              .getAll(IDBKeyRange.lowerBound(today))
          )
        ).filter(list => list.teamId === (teamId ?? undefined))
      const order = new Set<string>()
      for (const list of upcoming
        .filter(list => list.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date))) {
        for (const song of list.songs) if (song.songUuid) order.add(song.songUuid)
      }
      for (const id of pending.keys()) order.add(id)

      const local = await requestResult<SongRecord[]>(
        db.transaction('songs').objectStore('songs').getAll()
      )
      const byId = new Map(local.map(song => [song.uuid, song]))
      const owners = new Map<string, number>()
      for (const song of local)
        owners.set(song.chordproFileId, (owners.get(song.chordproFileId) ?? 0) + 1)
      const batch: SpaceSong[] = []
      for (const id of order) {
        const row = pending.get(id)
        if (!row) continue
        const old = byId.get(id)
        // Leave imports, ambiguous shared charts and any pending decisions to foreground sync.
        if (
          old &&
          (!old.libraryHash ||
            old.libraryHash === row.contentHash ||
            !old.version ||
            old.version >= row.version ||
            old.deletedAt ||
            old.deletionChange ||
            old.libraryClash ||
            old.libraryAttempts ||
            owners.get(old.chordproFileId) !== 1)
        )
          continue
        batch.push(row)
        if (batch.length === batchSize) break
      }

      async function download(row: SpaceSong) {
        const id = row.songUuid
        const song = byId.get(id)
        const tx = db.transaction(['scores', 'chordpro'])
        const [score, chart] = await Promise.all([
          requestResult<ScoreRecord | undefined>(tx.objectStore('scores').get(id)),
          song
            ? requestResult<ChordProRecord | undefined>(
                tx.objectStore('chordpro').get(song.chordproFileId)
              )
            : undefined,
        ])
        if (song) {
          const bundle = bundleOf(chart, score)
          if (
            !bundle ||
            (await bundleHash(bundle)) !== song.libraryHash ||
            (await metadataHash(metadata(song))) !== song.libraryMetadataHash
          )
            return
        } else if (score) return
        const reply = await read(`${root.name}/${encodeURIComponent(id)}/bundle`)
        const data = reply && (await answerOf(`GET ${root.at}/songs/{songId}/bundle`, reply))
        if (
          data?.song.songUuid !== id ||
          data.song.version !== row.version ||
          data.song.contentHash !== row.contentHash ||
          data.song.deletedAt
        )
          return
        const next = await prepareBundle({ song: row, bundle: data.bundle }, score, song)
        const write = db.transaction(
          ['songs', 'song_index', 'chordpro', 'scores', 'space_data'],
          'readwrite'
        )
        if (
          !(await commitLibraryBundle(write, next.record, next.chart, next.score, {
            song,
            chart,
            score,
          }))
        )
          return
        for (const kind of ['song', 'chart', 'score'] as const)
          announceDataChange({
            spaceId,
            kind,
            ids: [kind === 'chart' ? next.chart.id : id],
            origin: 'sync',
          })
        stats.charts++
        await saved?.(id)
      }
      // A missing or corrupt bundle must not hold up the other songs or the setlist refresh.
      stats.candidates = batch.length
      await trackDownloads(
        db,
        delivery.authUpdatedAt,
        pending.values(),
        byId,
        async () => {
          for (let i = 0; i < batch.length; i += 4) {
            await Promise.allSettled(batch.slice(i, i + 4).map(download))
          }
          if (stats.candidates > stats.charts) stats.skip('charts')
          return false
        },
        batchSize
      )
    }
  )
}
