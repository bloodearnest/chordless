import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, NO_CHANGE } from '../src/js/db.ts'
import {
  LibrarySongSyncConflict,
  metadata,
  songsChangedHere,
  syncLibrarySongs,
  syncPersonalLibrarySongs,
  syncSongsThen,
} from '../src/js/sync/library-song-sync.ts'
import type { SpaceSong } from '../src/js/sync/space-data-types.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { hashText } from '../src/js/utils/hash.ts'

const chart = (body: string) => `{title: Song}\n${body}`
const makeSong = (content: string): SongRecord => ({
  uuid: 'song-1',
  id: 'title-song',
  versionOf: null,
  isDefault: true,
  versionLabel: '',
  chordproFileId: 'chart-1',
  ccliNumber: null,
  title: 'Song',
  titleNormalized: 'song',
  author: null,
  copyright: null,
  key: 'G',
  originalKey: 'G',
  tempo: null,
  originalTempo: null,
  time: null,
  importDate: '2026-11-23T00:00:00.000Z',
  importUser: null,
  importSource: 'test',
  sourceUrl: null,
  modifiedDate: '2026-11-23T00:00:00.000Z',
  contentHash: hashText(content),
})

test('library song sync reconciles offline charts, metadata and conflicts without losing local work', async () => {
  let localSong: SongRecord | undefined = makeSong(chart('Original'))
  let localChart: { id: string; content: string; contentHash: string } | null = {
    id: 'chart-1',
    content: chart('Original'),
    contentHash: hashText(chart('Original')),
  }
  let localScore: ScoreRecord | undefined = {
    uuid: 'song-1',
    xml: '<score-partwise/>',
    key: 'G',
    createdDate: '2026-11-23T00:00:00.000Z',
    modifiedDate: '2026-11-23T00:00:00.000Z',
    contentHash: hashText('<score-partwise/>'),
  }
  const chartNow = () => localChart as { id: string; content: string; contentHash: string } | null
  const songNow = () => localSong as SongRecord | undefined
  const scoreNow = () => localScore as ScoreRecord | undefined
  const central: {
    song: SpaceSong | null
    bundle: { format: 1; chordpro: string; musicxml: string | null } | null
  } = { song: null, bundle: null }
  let denyWrites = false
  let conflictOnWrite = false
  let failWrites = false
  let insertDuringList = false
  let invalidIndex = false
  let invalidBundle = false
  let disappearOnRead = false
  let restoreDuringDelete = false
  let changedBeforeCommit = false
  let beforeSongWrite: ((song: SongRecord) => void) | undefined
  /** How many times the song was written: a song the sync finds as it is must not be */
  let songWrites = 0
  /** The list the sync reads is from before the song was given its version: the database has it now */
  let staleList = false
  const db = {
    async getAllSongs() {
      if (insertDuringList) {
        insertDuringList = false
        localSong = makeSong(chart('Raced local record'))
        localChart = {
          id: 'chart-1',
          content: chart('Raced local record'),
          contentHash: hashText(chart('Raced local record')),
        }
        return []
      }
      if (staleList && localSong) return [{ ...localSong, version: null }]
      return localSong ? [{ ...localSong }] : []
    },
    async getSong(id: string) {
      if (disappearOnRead) {
        disappearOnRead = false
        return undefined
      }
      return localSong?.uuid === id ? { ...localSong } : undefined
    },
    async getChordPro() {
      return localChart ? { ...localChart } : undefined
    },
    async getScore() {
      return localScore
    },
    async updateSong(id: string, change: (song: SongRecord) => unknown) {
      if (!localSong || localSong.uuid !== id) return undefined
      beforeSongWrite?.(localSong)
      beforeSongWrite = undefined
      const draft = { ...localSong }
      if (change(draft) === NO_CHANGE) return undefined
      songWrites++
      localSong = draft
      return draft
    },
    async saveLibraryBundle(
      song: SongRecord,
      savedChart: NonNullable<typeof localChart>,
      savedScore: ScoreRecord | null
    ) {
      if (changedBeforeCommit) return false
      localSong = { ...song }
      localChart = { ...savedChart }
      localScore = savedScore ?? undefined
    },
  } as unknown as ChordlessDB

  const connection: WorkerConnection = {
    origin: 'https://example.test',
    async fetch(input, init) {
      const path = new URL(String(input)).pathname
      if (path.endsWith('/library/songs') && init?.method === 'GET') {
        if (invalidIndex) return Response.json({ songs: null })
        return Response.json({ songs: central.song ? [central.song] : [] })
      }
      if (path.endsWith('/song-1/bundle')) {
        if (invalidBundle)
          return Response.json({
            song: central.song,
            bundle: { format: 2, chordpro: 'x', musicxml: null },
          })
        return central.song && central.bundle
          ? Response.json({ song: central.song, bundle: central.bundle })
          : Response.json({ error: 'missing' }, { status: 404 })
      }
      if (init?.method === 'PATCH') {
        if (denyWrites) return Response.json({ error: 'reader' }, { status: 403 })
        if (failWrites) return Response.json({ error: 'failed' }, { status: 500 })
        const { deleted, baseVersion } = JSON.parse(String(init.body)) as {
          deleted: boolean
          baseVersion: number
        }
        assert.equal(baseVersion, central.song?.version)
        assert.ok(central.song)
        central.song = {
          ...central.song,
          deletedAt: deleted ? '2026-11-23T00:00:00.000Z' : null,
          version: baseVersion + 1,
        }
        if (restoreDuringDelete && localSong)
          localSong = { ...localSong, deletedAt: null, deletionChange: 'newer' }
        return Response.json({ song: central.song })
      }
      assert.equal(init?.method, 'PUT')
      if (denyWrites) return Response.json({ error: 'reader' }, { status: 403 })
      if (conflictOnWrite) return Response.json({ error: 'conflict' }, { status: 409 })
      if (failWrites) return Response.json({ error: 'failed' }, { status: 500 })
      const request = JSON.parse(String(init.body)) as {
        baseVersion: number | null
        deleted?: boolean
        song: Omit<SpaceSong, 'songUuid' | 'version' | 'modifiedAt' | 'contentHash' | 'fileRef'>
        bundle: NonNullable<typeof central.bundle>
      }
      if ((central.song?.version ?? null) !== request.baseVersion)
        return Response.json({ error: 'conflict' }, { status: 409 })
      central.bundle = request.bundle
      central.song = {
        ...request.song,
        ...(request.deleted ? { deletedAt: '2026-11-23T00:00:00.000Z' } : {}),
        songUuid: 'song-1',
        version: (central.song?.version ?? 0) + 1,
        modifiedAt: new Date().toISOString(),
        contentHash: await sha256Hex(JSON.stringify(central.bundle)),
      }
      return Response.json({ song: central.song })
    },
  }

  const seen: string[] = []
  await syncLibrarySongs('team-1', db, connection, { onAccount: id => seen.push(id) })
  assert.deepEqual(seen, [''])
  assert.equal(central.song?.version, 1)
  assert.equal(localSong?.version, 1)
  assert.equal(localSong?.libraryHash, central.song?.contentHash)
  assert.equal(central.bundle?.musicxml, '<score-partwise/>')
  assert.ok(central.song)
  const initialCentralSong = central.song
  const initialBundle = central.bundle
  central.bundle = { format: 1, chordpro: chart('Concurrent remote change'), musicxml: null }
  central.song = {
    ...central.song,
    version: 2,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
  }
  disappearOnRead = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)
  assert.equal(
    localChart?.content,
    chart('Original'),
    'a concurrent local deletion is not recreated'
  )
  changedBeforeCommit = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)
  assert.equal(
    localChart?.content,
    chart('Original'),
    'the transaction can refuse a stale download'
  )
  changedBeforeCommit = false
  central.song = initialCentralSong
  central.bundle = initialBundle
  invalidIndex = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /invalid song index/)
  invalidIndex = false

  const writesBefore = songWrites
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(central.song?.version, 1, 'an unchanged bundle and metadata are a no-op')
  assert.equal(
    songWrites,
    writesBefore,
    'a song that already has the library version is not written again'
  )
  staleList = true
  await syncLibrarySongs('team-1', db, connection)
  staleList = false
  assert.equal(songWrites, writesBefore, 'nor when only the copy the sync read was out of date')
  assert.ok(localSong)
  localSong = { ...localSong, key: 'A', modifiedDate: new Date().toISOString() }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(central.song?.key, 'A', 'local metadata changes upload')
  assert.equal(central.song?.version, 2)

  assert.ok(central.song)
  central.song = { ...central.song, key: 'B', version: 3 }
  beforeSongWrite = song => {
    song.key = 'F'
  }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)
  assert.equal(songNow()?.key, 'F', 'a metadata pull leaves a later edit on the device')
  assert.equal(songNow()?.version, 2, 'a rejected pull keeps its previous sync version')
  localSong = { ...(localSong as SongRecord), key: 'A' }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(localSong?.key, 'B', 'remote metadata changes apply')

  localChart = null
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(chartNow()?.content, chart('Original'), 'a missing local chart is downloaded')

  assert.ok(central.song)
  central.bundle = {
    format: 1,
    chordpro: '{title: Song}\n{key: D}\nChanged remotely',
    musicxml: '<score-partwise><part/></score-partwise>',
  }
  central.song = {
    ...central.song,
    key: null,
    version: 4,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
  }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(chartNow()?.content, '{title: Song}\n{key: D}\nChanged remotely')
  assert.equal(localSong?.key, 'D', 'a missing central key falls back to the chart key')
  assert.equal(localScore?.xml, '<score-partwise><part/></score-partwise>')
  assert.equal(localSong?.version, 4)

  assert.ok(localSong)
  assert.ok(central.song)
  localSong = { ...localSong, key: 'C', modifiedDate: new Date().toISOString() }
  central.bundle = { format: 1, chordpro: chart('Changed remotely again'), musicxml: null }
  central.song = {
    ...central.song,
    version: 5,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
  }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(
    localSong.key,
    'C',
    'an unrelated local metadata edit survives a remote chart change'
  )
  assert.equal(chartNow()?.content, chart('Changed remotely again'))
  assert.equal(scoreNow(), undefined, 'remote bundle removal deletes the local MusicXML')
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(central.song?.key, 'C', 'the retained metadata edit syncs on the next pass')
  assert.equal(central.song?.version, 6)

  const chartToEdit = chartNow()
  assert.ok(chartToEdit)
  localChart = {
    ...chartToEdit,
    content: chart('Changed here'),
    contentHash: hashText(chart('Changed here')),
  }
  assert.ok(localSong)
  assert.ok(central.song)
  localSong = { ...localSong, modifiedDate: new Date().toISOString() }
  central.bundle = { format: 1, chordpro: chart('Changed elsewhere'), musicxml: null }
  central.song = {
    ...central.song,
    version: 7,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
  }
  await assert.rejects(
    syncLibrarySongs('team-1', db, connection),
    (error: unknown) =>
      error instanceof LibrarySongSyncConflict &&
      error.songs.length === 1 &&
      error.songs[0].endsWith(': chart edited on both') &&
      error.message.includes(error.songs[0]),
    'a conflict says which song, and why'
  )
  assert.equal(chartNow()?.content, chart('Changed here'))

  assert.ok(localSong)
  assert.ok(central.song)
  localChart = {
    id: 'chart-1',
    content: chart('Changed remotely again'),
    contentHash: hashText(chart('Changed remotely again')),
  }
  const priorMetadataHash = localSong.libraryMetadataHash
  localSong = { ...localSong, key: 'D', modifiedDate: new Date().toISOString() }
  central.song = { ...central.song, key: 'E' }
  central.bundle = {
    format: 1,
    chordpro: chart('Changed elsewhere'),
    musicxml: null,
  }
  central.song = {
    ...central.song,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
    version: 8,
  }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)

  assert.ok(localSong)
  localSong = {
    ...localSong,
    libraryHash: central.song.contentHash,
    libraryMetadataHash: undefined,
  }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)

  assert.ok(localSong)
  assert.ok(central.song)
  const centralBundle = central.bundle
  assert.ok(centralBundle)
  localChart = {
    id: 'chart-1',
    content: centralBundle.chordpro,
    contentHash: hashText(centralBundle.chordpro),
  }
  localSong = {
    ...localSong,
    key: 'F',
    libraryHash: central.song.contentHash,
    libraryMetadataHash: priorMetadataHash,
  }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)

  assert.ok(localSong)
  assert.ok(central.song)
  localSong = {
    ...localSong,
    key: 'C',
    libraryHash: central.song.contentHash,
    libraryMetadataHash: priorMetadataHash,
  }
  localChart = {
    id: 'chart-1',
    content: chart('Metadata merge chart edit'),
    contentHash: hashText(chart('Metadata merge chart edit')),
  }
  central.song = { ...central.song, key: 'G' }
  beforeSongWrite = song => {
    song.title = 'My new title'
  }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)
  assert.equal(
    songNow()?.title,
    'My new title',
    'a chart upload leaves a later local title edit in place'
  )
  assert.deepEqual(central.bundle, centralBundle, 'the conflicted chart is not uploaded')
  localSong = { ...(localSong as SongRecord), title: 'Song' }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(localSong?.key, 'G', 'remote metadata applies alongside a local chart edit')

  assert.ok(localSong)
  assert.ok(central.song)
  localSong = { ...localSong, key: 'A' }
  localChart = {
    id: 'chart-1',
    content: chart('Second local chart edit'),
    contentHash: hashText(chart('Second local chart edit')),
  }
  central.song = { ...central.song, key: 'B' }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)

  insertDuringList = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)

  localSong = undefined
  localChart = null
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(
    chartNow()?.content,
    chart('Metadata merge chart edit'),
    'a song missing on this device is downloaded'
  )

  assert.ok(central.song)
  const validRemoteHash = central.song.contentHash
  central.song = { ...central.song, contentHash: 'not-the-bundle-hash' }
  localSong = undefined
  localChart = null
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /integrity check/)
  central.song = { ...central.song, contentHash: validRemoteHash }
  invalidBundle = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /invalid song bundle/)
  invalidBundle = false

  assert.ok(central.song)
  central.bundle = {
    format: 1,
    chordpro: chart('No key in chart'),
    musicxml: '<score-partwise/>',
  }
  central.song = {
    ...central.song,
    key: null,
    contentHash: await sha256Hex(JSON.stringify(central.bundle)),
    version: central.song.version + 1,
  }
  localSong = undefined
  localChart = null
  localScore = undefined
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(songNow()?.key, null, 'a song without a central or chart key remains unset')
  assert.equal(
    scoreNow()?.createdDate,
    central.song.modifiedAt,
    'new MusicXML gets a creation date'
  )

  central.song = null
  central.bundle = null
  localSong = {
    ...makeSong(chart('Reader local')),
    uuid: 'reader-song',
    chordproFileId: 'reader-chart',
  }
  localChart = {
    id: 'reader-chart',
    content: chart('Reader local'),
    contentHash: hashText(chart('Reader local')),
  }
  denyWrites = true
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(
    localSong.version,
    undefined,
    'a reader keeps a local-only song without writing it back'
  )
  denyWrites = false
  conflictOnWrite = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), LibrarySongSyncConflict)
  conflictOnWrite = false
  failWrites = true
  assert.ok(localSong)
  localSong = { ...localSong, key: 'Z', modifiedDate: new Date().toISOString() }
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /failed/)
  failWrites = false
  central.song = null
  central.bundle = null
  localSong = makeSong(chart('No chart'))
  localChart = null
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(central.song, null, 'a local record without a chart is not uploaded')

  localSong = makeSong(chart('Preserved lyrics'))
  localChart = { id: 'chart-1', content: chart('Preserved lyrics'), contentHash: 'local' }
  await syncLibrarySongs('team-1', db, connection)
  assert.ok(localSong && central.song)
  const archivedAt = '2026-11-23T00:00:00.000Z'
  localSong = { ...localSong, deletedAt: archivedAt, deletionChange: 'archive' }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal((central.song as SpaceSong).deletedAt, archivedAt)
  assert.equal(localSong.deletionChange, undefined)
  assert.equal(chartNow()?.content, chart('Preserved lyrics'))

  localSong = { ...localSong, deletedAt: null, deletionChange: 'restore' }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal((central.song as SpaceSong).deletedAt, null)
  assert.equal(localSong.deletionChange, undefined)

  central.song = { ...(central.song as unknown as SpaceSong), deletedAt: archivedAt }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(songNow()?.deletedAt, archivedAt)
  assert.equal(chartNow()?.content, chart('Preserved lyrics'))

  localSong = undefined
  localChart = null
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(songNow()?.deletedAt, archivedAt, 'a fresh device takes the archived chart')

  central.song = null
  central.bundle = null
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(
    (central.song as unknown as SpaceSong).deletedAt,
    archivedAt,
    'first sync can upload an archived chart'
  )

  localSong = {
    ...makeSong(chart('Preserved lyrics')),
    deletedAt: null,
    deletionChange: 'blocked-restore',
  }
  denyWrites = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /reader/)
  assert.equal(songNow()?.deletedAt, archivedAt)
  assert.equal(songNow()?.deletionChange, undefined)
  denyWrites = false

  localSong = { ...localSong, deletedAt: null, deletionChange: 'failed-restore' }
  failWrites = true
  await assert.rejects(syncLibrarySongs('team-1', db, connection), /failed/)
  assert.equal(songNow()?.deletionChange, 'failed-restore')
  failWrites = false
  await syncLibrarySongs('team-1', db, connection)

  localSong = { ...localSong, deletedAt: archivedAt, deletionChange: 'racing-delete' }
  restoreDuringDelete = true
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(songNow()?.deletionChange, 'newer', 'the reply must leave a newer restore queued')

  // A song the device last agreed on before the details said where a chart came from, not touched since: its hash now
  // differs from the one remembered, which is not an edit. The library has since changed only where it came from.
  const bundle = { format: 1 as const, chordpro: chart('Agreed long ago'), musicxml: null }
  const agreed = await sha256Hex(JSON.stringify(bundle))
  const beforeOrigin = await sha256Hex(
    JSON.stringify({
      songId: 'title-song',
      title: 'Song',
      ccli: null,
      key: 'G',
      licence: null,
      isDefault: true,
      // (as it was hashed then, and is still: song-fields.ts, `hashedText`)
      variantOf: null,
      variantLabel: '',
    })
  )
  localScore = undefined
  localChart = {
    id: 'chart-1',
    content: bundle.chordpro,
    contentHash: hashText(bundle.chordpro),
  }
  localSong = {
    ...makeSong(bundle.chordpro),
    importSource: 'songselect',
    version: 1,
    libraryHash: agreed,
    libraryMetadataHash: beforeOrigin,
  }
  central.bundle = bundle
  central.song = {
    ...(central.song as unknown as SpaceSong),
    deletedAt: null,
    contentHash: agreed,
    version: 2,
    importSource: 'manual',
  }
  await syncLibrarySongs('team-1', db, connection)
  assert.equal(songNow()?.importSource, 'manual', 'the library changed it, and this device had not')
  assert.equal(songNow()?.version, 2)
})

test("a Personal space reads its songs from the person's own library", async () => {
  const paths: string[] = []
  const db = { getAllSongs: async () => [] } as unknown as ChordlessDB
  await syncPersonalLibrarySongs('library 1', db, {
    origin: 'https://example.test',
    async fetch(input) {
      paths.push(new URL(String(input)).pathname)
      return Response.json({ songs: [] })
    },
  })
  assert.deepEqual(paths, ['/api/v2/libraries/library%201/songs'])
})

/** A library with nothing to compare, that answers with an ETag; and what the sync asked of it and of the database */
function quietLibrary() {
  const asked: (string | null)[] = []
  let read = 0
  let onRead = () => {}
  const db = {
    async getAllSongs() {
      read++
      onRead()
      return []
    },
  } as unknown as ChordlessDB
  const connection: WorkerConnection = {
    origin: 'https://example.test',
    async fetch(_input, init) {
      const tag = new Headers(init?.headers).get('If-None-Match')
      asked.push(tag)
      // (as the Worker answers, its ETag made weak by Cloudflare's compression)
      if (tag === 'W/"v1"') return new Response(null, { status: 304, headers: { ETag: 'W/"v1"' } })
      return Response.json({ songs: [] }, { headers: { ETag: 'W/"v1"' } })
    },
  }
  return {
    db,
    connection,
    asked,
    reads: () => read,
    whileReading: (run: () => void) => {
      onRead = run
    },
  }
}

test('a library that has not changed, with no song changed here, is a 304 and its songs are not read', async () => {
  songsChangedHere()
  const library = quietLibrary()
  await syncLibrarySongs('quiet-team', library.db, library.connection)
  await syncLibrarySongs('quiet-team', library.db, library.connection)
  await syncLibrarySongs('quiet-team', library.db, library.connection)
  assert.deepEqual(library.asked, [null, 'W/"v1"', 'W/"v1"'])
  assert.equal(library.reads(), 1, 'the songs are compared once, at the first sync')

  // A song, chart or lead sheet written here: the next sync compares them all
  songsChangedHere()
  await syncLibrarySongs('quiet-team', library.db, library.connection)
  assert.equal(library.asked.at(-1), null)
  assert.equal(library.reads(), 2)
  await syncLibrarySongs('quiet-team', library.db, library.connection)
  assert.equal(library.reads(), 2)
})

test('a song changed here while a sync compares them is compared again at the next', async () => {
  songsChangedHere()
  const library = quietLibrary()
  // (written after the pass read the songs: it may not have seen it)
  library.whileReading(() => songsChangedHere())
  await syncLibrarySongs('raced-team', library.db, library.connection)
  library.whileReading(() => {})
  await syncLibrarySongs('raced-team', library.db, library.connection)
  assert.deepEqual(library.asked, [null, null])
  assert.equal(library.reads(), 2)
  await syncLibrarySongs('raced-team', library.db, library.connection)
  assert.equal(library.reads(), 2)
})

test('a song changed in two places does not hold up what is synced with the songs, and is told after', async () => {
  const done: string[] = []
  const clash = new LibrarySongSyncConflict(['song: chart edited on both'])
  await assert.rejects(
    syncSongsThen(
      async () => {
        done.push('songs')
        throw clash
      },
      async () => {
        done.push('setlists')
      }
    ),
    error => error === clash
  )
  assert.deepEqual(done, ['songs', 'setlists'], 'the setlists are synced')

  // Any other failure of the songs is as it was: the rest is not run
  const rest: string[] = []
  await assert.rejects(
    syncSongsThen(
      async () => {
        throw new Error('offline')
      },
      async () => {
        rest.push('setlists')
      }
    ),
    /offline/
  )
  assert.deepEqual(rest, [])

  // And the songs that sync are followed by the rest, with nothing thrown
  const ok: string[] = []
  await syncSongsThen(
    async () => void ok.push('songs'),
    async () => void ok.push('setlists')
  )
  assert.deepEqual(ok, ['songs', 'setlists'])
})

test('a changed index only reads affected bundles, including every owner of a shared chart', async () => {
  songsChangedHere()
  const content = chart('Original')
  const hash = await sha256Hex(JSON.stringify({ format: 1, chordpro: content, musicxml: null }))
  const songs = Array.from({ length: 500 }, (_, n) => ({
    ...makeSong(content),
    uuid: String(n),
    chordproFileId: n < 2 ? 'shared' : `chart-${n}`,
  }))
  const remote = songs.map(s => ({
    ...metadata(s),
    songUuid: s.uuid,
    version: 1,
    contentHash: hash,
  }))
  const replacement = { format: 1, chordpro: chart('New chart'), musicxml: null }
  let sharedChart = content
  const charts: string[] = []
  const scores: string[] = []
  let changedScore = false
  const db = {
    async getAllSongs() {
      return structuredClone(songs)
    },
    async getSong(id: string) {
      return { ...songs[Number(id)] }
    },
    async getChordPro(id: string) {
      charts.push(id)
      return { id, content: id === 'shared' ? sharedChart : content }
    },
    async saveLibraryBundle(row: SongRecord, saved: { content: string }) {
      songs[Number(row.uuid)] = row
      sharedChart = saved.content
    },
    async getScore(id: string) {
      scores.push(id)
      if (changedScore && id === '3') return { xml: '<score-partwise/>' }
    },
    async updateSong(id: string, change: (s: SongRecord) => unknown) {
      const row = songs[Number(id)]
      change(row)
      return row
    },
  } as unknown as ChordlessDB
  const uploads: string[] = []
  const connection: WorkerConnection = {
    origin: 'https://example.test',
    async fetch(input, init) {
      const path = new URL(String(input)).pathname
      if (path.endsWith('/song-creators')) return Response.json({ creators: [] })
      if (path.endsWith('/0/bundle')) return Response.json({ song: remote[0], bundle: replacement })
      if (init?.method === 'PUT') {
        const id = path.split('/').at(-1) as string
        uploads.push(id)
        const row = remote[Number(id)]
        row.contentHash = await sha256Hex(JSON.stringify(JSON.parse(String(init.body)).bundle))
        row.version++
        return Response.json({ song: row })
      }
      const etag = `"${await sha256Hex(JSON.stringify(remote))}"`
      if (new Headers(init?.headers).get('If-None-Match') === etag)
        return new Response(null, { status: 304 })
      return Response.json({ songs: remote }, { headers: { ETag: etag } })
    },
  }
  const counts: [number, number][] = []
  const sync = async () => {
    charts.length = scores.length = counts.length = 0
    await syncLibrarySongs('large', db, connection, {
      report: (done, total) => counts.push([done, total]),
    })
  }
  await sync()
  assert.equal(charts.length, 500)
  await sync()
  assert.equal(charts.length, 0)
  assert.deepEqual(counts, [])
  remote[2].version++
  remote[2].title = 'Changed elsewhere'
  await sync()
  assert.deepEqual(counts, [
    [0, 1],
    [1, 1],
  ])
  assert.deepEqual(charts, ['chart-2'])
  assert.deepEqual(scores, ['2'])
  assert.equal(songs[2].title, 'Changed elsewhere')

  // Metadata can change even if the version didn't advance.
  remote[5].title = 'Corrected'
  await sync()
  assert.deepEqual(scores, ['5'])
  assert.equal(songs[5].title, 'Corrected')

  songsChangedHere({ kind: 'chart', ids: ['shared'] })
  await sync()
  assert.deepEqual(scores.sort(), ['0', '1'])
  changedScore = true
  songsChangedHere({ kind: 'score', ids: ['3'] })
  await sync()
  assert.deepEqual(charts, ['chart-3'])
  assert.deepEqual(uploads, ['3'])
  await sync()
  assert.deepEqual(scores, ['3'], 'confirm the version after the upload')

  songsChangedHere({ kind: 'song', ids: ['4'] })
  await sync()
  assert.deepEqual(scores, ['4'])
  // One download overwrites a chart already checked for another owner during this pass.
  remote[0].version++
  remote[0].contentHash = await sha256Hex(JSON.stringify(replacement))
  await sync()
  assert.equal(sharedChart, replacement.chordpro)
  await sync()
  assert.deepEqual(scores.sort(), ['0', '1'])
  assert.deepEqual(uploads, ['3', '1'])

  songsChangedHere({ kind: 'chart', ids: null })
  await sync()
  assert.equal(charts.length, 500, 'unknown writes require a complete comparison')
})
