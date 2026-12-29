/** One song on a device and in its library, in memory: what a sync of the songs sends, asks for and keeps */
import assert from 'node:assert/strict'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, NO_CHANGE } from '../src/js/db.ts'
import { dataVersionOf } from '../src/js/sync/data-version.ts'
import type { SpaceSong } from '../src/js/sync/space-data-types.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { putBack } from '../worker/src/put-back.ts'

export const CHART = '{title: Song}\n[G]Holy'

export const song = (over: Partial<SongRecord> = {}): SongRecord => ({
  uuid: 'song-1',
  id: 'ccli-1',
  variantOf: null,
  isDefault: true,
  variantLabel: '',
  chordproFileId: 'chart-1',
  ccliNumber: '1',
  title: 'Song',
  titleNormalized: 'song',
  author: null,
  copyright: null,
  key: 'G',
  originalKey: 'G',
  tempo: null,
  originalTempo: null,
  time: null,
  importDate: '2026-12-01T00:00:00.000Z',
  importUser: null,
  importSource: 'songselect',
  sourceUrl: null,
  modifiedDate: '2026-12-01T00:00:00.000Z',
  contentHash: hashText(CHART),
  ...over,
})

/**
 * A device with one song, and the library as the Worker keeps it: what the device sends, and what it takes in
 * @param noChange What the version of the app that is tested says to leave a song as it is (`NO_CHANGE`, db.ts)
 */
export function harness(
  local: SongRecord | null,
  chart: Partial<ChordProRecord> = {},
  noChange: symbol = NO_CHANGE
) {
  let localSong = local
  let localChart: ChordProRecord = {
    id: 'chart-1',
    content: CHART,
    contentHash: hashText(CHART),
    ...chart,
  }
  let score: ScoreRecord | undefined
  const library: {
    song: SpaceSong | null
    bundle: Record<string, unknown> | null
    /** Whether the list has an ETag, and is a 304 where it has not changed */
    tagged: boolean
    creators: Response | { songUuid: string; at: string; by: string | null }[]
  } = { song: null, bundle: null, tagged: false, creators: [] }
  const asked: string[] = []
  const puts: { song: Record<string, unknown>; bundle: Record<string, unknown> }[] = []
  const db = {
    async getAllSongs() {
      return localSong ? [{ ...localSong }] : []
    },
    async getSong(id: string) {
      return localSong?.uuid === id ? { ...localSong } : undefined
    },
    async getChordPro() {
      return { ...localChart }
    },
    async getScore() {
      return score
    },
    async updateSong(id: string, change: (s: SongRecord) => unknown) {
      if (!localSong || localSong.uuid !== id) return undefined
      const draft = { ...localSong }
      if (change(draft) === noChange) return undefined
      localSong = draft
      return draft
    },
    async saveLibraryBundle(s: SongRecord, c: ChordProRecord, sc: ScoreRecord | null) {
      localSong = { ...s }
      localChart = { ...c }
      score = sc ?? undefined
    },
  } as unknown as ChordlessDB
  const connection: WorkerConnection = {
    origin: 'https://example.test',
    async fetch(input, init) {
      const path = new URL(String(input)).pathname
      if (init?.method === 'GET') asked.push(path)
      if (path.endsWith('/library/songs') && init?.method === 'GET') {
        const etag = `"${library.song?.version}"`
        const headers: HeadersInit = library.tagged ? { ETag: etag } : {}
        return new Headers(init.headers).get('If-None-Match') === etag
          ? new Response(null, { status: 304, headers })
          : Response.json({ songs: library.song ? [library.song] : [] }, { headers })
      }
      if (path.endsWith('/library/song-creators'))
        return library.creators instanceof Response
          ? library.creators.clone()
          : Response.json({ creators: library.creators })
      if (path.endsWith('/song-1/bundle'))
        return Response.json({ song: library.song, bundle: library.bundle })
      assert.equal(init?.method, 'PUT')
      const request = JSON.parse(String(init.body)) as {
        baseVersion: number | null
        song: Record<string, unknown>
        bundle: Record<string, unknown>
      }
      puts.push({ song: request.song, bundle: request.bundle })
      if ((library.song?.version ?? null) !== request.baseVersion)
        return Response.json({ error: 'conflict' }, { status: 409 })
      // (as the Worker does: what the sender's app is too old to know is put back, and the sender is told the hash of what it sent)
      const known = dataVersionOf(new Headers(init.headers))
      const bundle = library.bundle
        ? putBack('song', library.bundle, request.bundle, known)
        : request.bundle
      const sentHash = await sha256Hex(JSON.stringify(request.bundle))
      const sent = request.song as Record<string, never>
      const next = {
        ...library.song,
        songUuid: 'song-1',
        songId: sent.songId,
        title: sent.title,
        ccli: sent.ccli,
        key: sent.key,
        licence: sent.licence,
        isDefault: sent.isDefault,
        variantOf: sent.variantOf,
        variantLabel: sent.variantLabel,
        // The Worker keeps omitted fields and clears fields sent as null.
        importSource:
          sent.importSource === undefined
            ? (library.song?.importSource ?? null)
            : sent.importSource,
        generator:
          sent.generator === undefined ? (library.song?.generator ?? null) : sent.generator,
        detection:
          sent.detection === undefined ? (library.song?.detection ?? null) : sent.detection,
        form: sent.form === undefined ? (library.song?.form ?? null) : sent.form,
        contentHash: await sha256Hex(JSON.stringify(bundle)),
        version: (library.song?.version ?? 0) + 1,
        modifiedAt: new Date().toISOString(),
      } as SpaceSong
      // (the same as it has: nothing is written)
      const same = (each: SpaceSong | null) =>
        JSON.stringify({ ...each, version: 0, modifiedAt: '' })
      if (same(next) !== same(library.song)) Object.assign(library, { song: next, bundle })
      return Response.json({ song: { ...library.song, contentHash: sentHash } })
    },
  }
  return { db, connection, library, puts, asked, local: () => localSong, chart: () => localChart }
}
