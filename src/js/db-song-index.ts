/** The library's index of its songs in the local IndexedDB database (`song_index`), and what a setlist's entries say of their songs from it */
import { licenceOfChart } from './chart/ccli-licence.ts'
import type {
  ChordProRecord,
  ScoreRecord,
  Setlist,
  SongIndexRecord,
  SongRecord,
} from './data-types.ts'
import { chartSaved } from './sync/chart-progress.ts'
import { queueSpaceChange } from './sync/space-data-store.ts'
import { requestResult, transactionDone } from './utils/idb.ts'

/** Metadata only: never copy a parsed chart, lyrics, author or copyright into the index. */
function songIndex(
  song: SongRecord,
  previous?: SongIndexRecord,
  chart?: ChordProRecord
): SongIndexRecord {
  return {
    songUuid: song.uuid,
    songId: song.id,
    title: song.title,
    ccli: song.ccliNumber,
    key: song.key,
    licence:
      song.licence ??
      (chart
        ? licenceOfChart(chart.content) || previous?.licence || null
        : (previous?.licence ?? null)),
    isDefault: song.isDefault,
    versionOf: song.versionOf,
    versionLabel: song.versionLabel,
    contentHash: song.contentHash,
    version: previous?.version ?? song.version ?? null,
    modifiedAt: song.modifiedDate,
    ...(song.deletedAt ? { deletedAt: song.deletedAt } : {}),
  }
}

export async function writeSongIndex(tx: IDBTransaction, song: SongRecord): Promise<void> {
  const store = tx.objectStore('song_index')
  const previous = await requestResult(store.get(song.uuid))
  const chart = await requestResult(tx.objectStore('chordpro').get(song.chordproFileId))
  const next = songIndex(song, previous, chart)
  // A service worker download never queues a local edit.
  if (tx.objectStoreNames.contains('space_outbox'))
    await queueSpaceChange(tx, 'song', song.uuid, next)
  store.put(next)
}

export async function fillEntryMetadata(tx: IDBTransaction, setlist: Setlist): Promise<void> {
  const index = tx.objectStore('song_index')
  for (const entry of setlist.songs ?? []) {
    // Older entries name only the deterministic song id, or a version no longer held here.
    let song: SongIndexRecord | undefined = entry.songUuid
      ? await requestResult(index.get(entry.songUuid))
      : undefined
    if (song?.songId !== entry.songId) song = undefined
    if (!song && entry.songId) {
      const versions: SongIndexRecord[] = await requestResult(
        index.index('songId').getAll(entry.songId)
      )
      song = versions.find(version => version.isDefault) ?? versions[0]
    }
    if (!song) continue
    // An entry that names only the id is the song's default version: name it, as the server needs
    if (!entry.songUuid) entry.songUuid = song.songUuid
    entry.title = song.title
    entry.ccli = song.ccli
  }
}

/** Compare and commit together so a download cannot replace a concurrent local edit. */
export async function commitLibraryBundle(
  tx: IDBTransaction,
  song: SongRecord,
  chart: ChordProRecord,
  score: ScoreRecord | null,
  expected?: { song?: SongRecord; chart?: ChordProRecord; score?: ScoreRecord }
) {
  if (chart.id !== song.chordproFileId)
    throw new Error('A library chart must use the song’s chordproFileId')

  const previous = (await requestResult(tx.objectStore('songs').get(song.uuid))) as
    | SongRecord
    | undefined
  if (expected) {
    const currentChart = previous
      ? await requestResult(tx.objectStore('chordpro').get(previous.chordproFileId))
      : undefined
    const currentScore = await requestResult(tx.objectStore('scores').get(song.uuid))
    if (
      JSON.stringify(previous) !== JSON.stringify(expected.song) ||
      JSON.stringify(currentChart) !== JSON.stringify(expected.chart) ||
      JSON.stringify(currentScore) !== JSON.stringify(expected.score)
    )
      return false
  }
  if (previous && previous.chordproFileId !== song.chordproFileId)
    tx.objectStore('chordpro').delete(previous.chordproFileId)
  tx.objectStore('chordpro').put(chart)
  tx.objectStore('songs').put(song)
  if (score) tx.objectStore('scores').put(score)
  else tx.objectStore('scores').delete(song.uuid)
  await writeSongIndex(tx, song)
  await chartSaved(tx, song.uuid)
  await transactionDone(tx)
  return true
}
