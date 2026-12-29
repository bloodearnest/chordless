import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, NO_CHANGE } from '../src/js/db.ts'
import { syncLibrarySongs } from '../src/js/library-song-sync.ts'
import type { SpaceSong } from '../src/js/space-data-types.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { hashText } from '../src/js/utils/hash.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'

/** What a song says it came from, how it was made and what was found of it travels with it (docs/DERIVED_CHARTS.md) */

const CHART = '{title: Song}\n[G]Holy'
const DETECTION = { detector: 1, key: true, sections: [{ label: 'Verse', differences: 0 }] }

const song = (over: Partial<SongRecord> = {}): SongRecord => ({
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

/** A device with one song, and the library as the Worker keeps it: what the device sends, and what it takes in */
function harness(local: SongRecord | null, chart: Partial<ChordProRecord> = {}) {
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
      if (change(draft) === NO_CHANGE) return undefined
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
      library.bundle = request.bundle
      const sent = request.song as Record<string, never>
      library.song = {
        songUuid: 'song-1',
        songId: sent.songId,
        title: sent.title,
        ccli: sent.ccli,
        key: sent.key,
        licence: null,
        isDefault: true,
        variantOf: null,
        variantLabel: '',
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
        contentHash: await sha256Hex(JSON.stringify(request.bundle)),
        version: (library.song?.version ?? 0) + 1,
        modifiedAt: new Date().toISOString(),
      } as SpaceSong
      return Response.json({ song: library.song })
    },
  }
  return { db, connection, library, puts, asked, local: () => localSong, chart: () => localChart }
}

test('a song that says where it came from sends it, and what was found of it, and takes them in on another device', async () => {
  const one = harness(
    song({ generator: 2, detection: DETECTION, importSource: 'songselect-lead-sheet' })
  )
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.equal(one.puts.length, 1)
  assert.equal(one.puts[0]?.song.importSource, 'songselect-lead-sheet')
  assert.equal(one.puts[0]?.song.generator, 2)
  assert.deepEqual(one.puts[0]?.song.detection, DETECTION)
  // (the library has them, and the next sync finds nothing to send)
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.equal(one.puts.length, 1)

  // another device with no such song takes the song, and its origin, in
  const two = harness(null)
  two.library.song = one.library.song
  two.library.bundle = one.library.bundle
  await syncLibrarySongs('team-1', two.db, two.connection)
  assert.equal(two.local()?.importSource, 'songselect-lead-sheet')
  assert.equal(two.local()?.generator, 2)
  assert.deepEqual(two.local()?.detection, DETECTION)
})

const FORM = { v: 1, sections: [], flow: { steps: [], from: 'guess', confirmed: false } }

test('a song’s form is sent with its details, taken in on another device, and a cleared one is cleared there too', async () => {
  const one = harness(song({ form: FORM }))
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.deepEqual(one.puts[0]?.song.form, FORM)
  // (the library has it, and the next sync finds nothing to send)
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.equal(one.puts.length, 1)

  const two = harness(null)
  two.library.song = one.library.song
  two.library.bundle = one.library.bundle
  await syncLibrarySongs('team-1', two.db, two.connection)
  assert.deepEqual(two.local()?.form, FORM)

  // (worked out again on the first device: the new one goes, and comes to the second)
  const local = one.local()
  assert.ok(local)
  local.form = { ...FORM, flow: { ...FORM.flow, confirmed: true } }
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.deepEqual(one.library.song?.form, local.form)
  // (and the second device, which had the first form, takes the new one at its next sync)
  two.library.song = one.library.song
  two.library.bundle = one.library.bundle
  await syncLibrarySongs('team-1', two.db, two.connection)
  assert.deepEqual(two.local()?.form, local.form)
  // (the device's record after that sync is a new one)
  const after = one.local()
  assert.ok(after)
  after.form = null
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.equal(one.puts.at(-1)?.song.form, null)
  assert.equal(one.library.song?.form, null)
})

test('a device that knows no origin for a song does not send "central-library", and takes the library’s when it has one', async () => {
  const device = harness(song({ importSource: 'central-library' }))
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.puts[0]?.song.importSource, undefined)
  // (another device then records the origin in the library, and this one takes it in)
  assert.ok(device.library.song)
  device.library.song = { ...device.library.song, importSource: 'songselect', version: 2 }
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.local()?.importSource, 'songselect')
})

test('a song with none of them sends and receives the metadata it always did, so nothing is sent again for it', async () => {
  const device = harness(song({ importSource: 'central-library' }))
  await syncLibrarySongs('team-1', device.db, device.connection)
  const sent = device.puts[0]?.song
  assert.deepEqual(Object.keys(sent ?? {}).sort(), [
    'ccli',
    'isDefault',
    'key',
    'licence',
    'songId',
    'title',
    'variantLabel',
    'variantOf',
  ])
  assert.deepEqual(Object.keys(device.puts[0]?.bundle ?? {}).sort(), [
    'chordpro',
    'format',
    'musicxml',
  ])
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.puts.length, 1)
})

test('clearing generation and comparison metadata sends null and stays cleared on the next sync', async () => {
  const device = harness(song({ generator: 2, detection: DETECTION }))
  await syncLibrarySongs('team-1', device.db, device.connection)
  const local = device.local()
  assert.ok(local)
  local.generator = null
  local.detection = null

  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.puts[1]?.song.generator, null)
  assert.equal(device.puts[1]?.song.detection, null)
  assert.equal(device.library.song?.generator, null)
  assert.equal(device.library.song?.detection, null)
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.puts.length, 2)
})

test('an edited chart keeps the text before the edit, with its hash, in the bundle and on another device', async () => {
  const one = harness(song(), {
    content: '{title: Song}\n[A]Holy',
    contentHash: hashText('{title: Song}\n[A]Holy'),
    base: CHART,
    editedFrom: 'abc123',
  })
  await syncLibrarySongs('team-1', one.db, one.connection)
  assert.equal(one.puts[0]?.bundle.base, CHART)
  assert.equal(one.puts[0]?.bundle.editedFrom, 'abc123')
  const two = harness(null)
  two.library.song = one.library.song
  two.library.bundle = one.library.bundle
  await syncLibrarySongs('team-1', two.db, two.connection)
  assert.equal(two.chart().base, CHART)
  assert.equal(two.chart().editedFrom, 'abc123')
})

/** A song that a newer app put in the library, with an edited sheet and a field that this one does not know */
const NEWER = {
  format: 1,
  chordpro: '{title: Song}\n[A]Holy',
  musicxml: '<score-partwise>edited</score-partwise>',
  base: CHART,
  editedFrom: 'abc123',
  baseMusicxml: '<score-partwise/>',
  fork: { of: 'song-2', sheet: true },
}

test('the lead sheet before an edit, and what a newer app added, are kept: the song is not sent again for them', async () => {
  const one = harness(song())
  await syncLibrarySongs('team-1', one.db, one.connection)
  const device = harness(null)
  device.library.song = {
    ...(one.library.song as SpaceSong),
    contentHash: await sha256Hex(JSON.stringify(NEWER)),
  }
  device.library.bundle = NEWER
  for (const _ of [1, 2]) await syncLibrarySongs('team-1', device.db, device.connection)
  assert.deepEqual(device.chart().unknown, { fork: NEWER.fork })
  assert.equal((await device.db.getScore('song-1'))?.base, NEWER.baseMusicxml)
  assert.equal(device.puts.length, 0)

  // Changed here, it is sent with all of that, in the order it came in
  const chart = device.chart()
  chart.content = '{title: Song}\n[D]Holy'
  chart.contentHash = hashText(chart.content)
  ;(device.local() as SongRecord).modifiedDate = new Date().toISOString()
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.puts.length, 1)
  assert.equal(
    JSON.stringify(device.puts[0]?.bundle),
    JSON.stringify({ ...NEWER, chordpro: chart.content })
  )
})

test('a bundle with a base that is not text is refused', async () => {
  const device = harness(null)
  device.library.song = {
    songUuid: 'song-1',
    songId: 'ccli-1',
    title: 'Song',
    ccli: '1',
    key: 'G',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
    contentHash: await sha256Hex(
      JSON.stringify({ format: 1, chordpro: CHART, musicxml: null, base: 5 })
    ),
    version: 1,
    modifiedAt: '2026-12-01T00:00:00.000Z',
  }
  device.library.bundle = { format: 1, chordpro: CHART, musicxml: null, base: 5 }
  await assert.rejects(
    syncLibrarySongs('team-1', device.db, device.connection),
    /invalid song bundle/
  )
})

/** The library changes a song's chart, and says where it came from (nothing, unless told) */
async function libraryChangesChart(
  device: ReturnType<typeof harness>,
  importSource: string | null = null
) {
  assert.ok(device.library.song)
  const bundle = { format: 1, chordpro: '{title: Song}\n[A]Holy', musicxml: null }
  device.library.bundle = bundle
  device.library.song = {
    ...device.library.song,
    version: 2,
    importSource,
    contentHash: await sha256Hex(JSON.stringify(bundle)),
  }
}

test('a song that is made new on this device from a library that says no origin has none recorded, and one it had is kept', async () => {
  const fresh = harness(null)
  fresh.library.song = {
    songUuid: 'song-1',
    songId: 'ccli-1',
    title: 'Song',
    ccli: '1',
    key: 'G',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
    contentHash: await sha256Hex(JSON.stringify({ format: 1, chordpro: CHART, musicxml: null })),
    version: 1,
    modifiedAt: '2026-12-01T00:00:00.000Z',
  }
  fresh.library.bundle = { format: 1, chordpro: CHART, musicxml: null }
  await syncLibrarySongs('team-1', fresh.db, fresh.connection)
  assert.equal(fresh.local()?.importSource, 'central-library')

  const had = harness(song())
  await syncLibrarySongs('team-1', had.db, had.connection)
  await libraryChangesChart(had)
  await syncLibrarySongs('team-1', had.db, had.connection)
  assert.equal(had.chart().content, '{title: Song}\n[A]Holy')
  assert.equal(had.local()?.importSource, 'songselect')
})

for (const chartChanged of [false, true]) {
  test(`a library clear removes stale generation and comparison metadata when the chart ${chartChanged ? 'changes' : 'stays the same'}`, async () => {
    const device = harness(
      song({ importSource: 'central-library', generator: 2, detection: DETECTION })
    )
    await syncLibrarySongs('team-1', device.db, device.connection)
    if (chartChanged) await libraryChangesChart(device)
    assert.ok(device.library.song)
    device.library.song = { ...device.library.song, version: 2, generator: null, detection: null }

    await syncLibrarySongs('team-1', device.db, device.connection)
    assert.equal(device.local()?.generator, null)
    assert.equal(device.local()?.detection, null)
    assert.equal(device.local()?.importSource, 'central-library')
    assert.equal(device.chart().content, chartChanged ? '{title: Song}\n[A]Holy' : CHART)
    await syncLibrarySongs('team-1', device.db, device.connection)
    assert.equal(device.puts.length, 1)
  })
}

test('where this device changed the song’s details and the library changed its chart, the device’s origin is kept', async () => {
  const device = harness(song())
  await syncLibrarySongs('team-1', device.db, device.connection)
  // (a detail changed here since the last sync)
  const local = device.local()
  assert.ok(local)
  local.title = 'Song, renamed'
  await libraryChangesChart(device, 'songselect')
  await syncLibrarySongs('team-1', device.db, device.connection)
  assert.equal(device.local()?.importSource, 'songselect')
  assert.equal(device.local()?.title, 'Song, renamed')
})

const ADDED = { at: '2026-11-01T00:00:00.000Z', by: 'Ann' }

test('who added a song, and when, is kept for a song that is here and one that is not, and never sent', async () => {
  const one = harness(song())
  one.library.creators = [{ songUuid: 'song-1', ...ADDED }]
  await syncLibrarySongs('team-creators-1', one.db, one.connection)
  assert.deepEqual(one.local()?.created, ADDED)
  assert.equal(one.puts.length, 1)
  assert.equal('created' in (one.puts[0]?.song ?? {}), false)

  const two = harness(null)
  Object.assign(two.library, one.library)
  await syncLibrarySongs('team-creators-2', two.db, two.connection)
  assert.deepEqual(two.local()?.created, ADDED)
  assert.equal(two.puts.length, 0)
})

test('the songs are synced where who added them cannot be asked, and it is asked again, but not of a Worker that has no such route', async () => {
  const creatorsAsked = (asked: string[]) =>
    asked.filter(path => path.endsWith('/song-creators')).length
  for (const [status, again] of [
    [503, 1],
    [404, 0],
  ] as const) {
    const one = harness(song())
    const team = `team-creators-${status}`
    one.library.tagged = true
    one.library.creators = Response.json({ error: 'no' }, { status })
    await syncLibrarySongs(team, one.db, one.connection)
    assert.equal(one.puts.length, 1)
    // (its own change made the list new: asked once more, and then the list is as it was)
    await syncLibrarySongs(team, one.db, one.connection)
    const before = creatorsAsked(one.asked)
    one.library.creators = [{ songUuid: 'song-1', ...ADDED }]
    await syncLibrarySongs(team, one.db, one.connection)
    assert.equal(creatorsAsked(one.asked) - before, again)
    assert.deepEqual(one.local()?.created, again ? ADDED : undefined)
  }
})
