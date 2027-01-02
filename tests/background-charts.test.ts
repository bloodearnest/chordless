import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import { ChordlessDB } from '../src/js/db.ts'
import { refreshUpcoming } from '../src/js/sync/background-refresh.ts'
import { trackDownloads } from '../src/js/sync/chart-progress.ts'
import { DATA_VERSION, DATA_VERSION_HEADER } from '../src/js/sync/data-version.ts'
import { type BundleResponse, bundleHash, bundleOf } from '../src/js/sync/library-bundle.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import { requestResult } from '../src/js/utils/idb.ts'
import { makeSong } from './builders.ts'
import { modelParams } from './model-params.ts'
import { must } from './must.ts'
import { initialSetlist } from './space-server-fake.ts'
import { deleteDatabase, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window
const today = '2026-12-25'
const job = {
  teamId: null,
  libraryId: 'lib',
  spaceId: 'own',
  account: 'owner',
  authUpdatedAt: 'current',
}
const headers = { 'X-Chordless-Account': 'owner' }
const json = (value: unknown) => Response.json(value, { headers })
const same = () => new Response(null, { status: 304, headers })
const root = '/api/v2/libraries/lib/songs'
const set = (date: string, ids: string[]) => ({
  ...initialSetlist(date),
  date,
  songs: ids.map(songUuid => ({ ...initialSetlist('s').songs[0], songUuid })),
})
async function entry(id: string, version = 1): Promise<BundleResponse> {
  const bundle = {
    format: 1 as const,
    chordpro: `{title: ${id}}\n{tempo: 85}\n${version}`,
    musicxml: '<score-partwise/>',
  }
  return {
    song: {
      songUuid: id,
      songId: id,
      title: id,
      ccli: null,
      key: null,
      licence: null,
      isDefault: true,
      variantLabel: '',
      variantOf: null,
      version,
      modifiedAt: today,
      contentHash: await bundleHash(bundle),
    },
    bundle,
  }
}

describe('resuming background chart downloads', () => {
  const handles: ChordlessDB[] = []
  afterEach(async () => {
    for (const db of handles.splice(0)) {
      db.db?.close()
      await deleteDatabase(db.dbName)
    }
  })
  async function library(teamId?: string) {
    const db = new ChordlessDB('own', 'local', { library: crypto.randomUUID(), teamId })
    handles.push(db)
    await db.init()
    const store = new SpaceDataStore(db, { readKinds: ['setlist'], writeKinds: ['setlist'] })
    const refresh = (send: typeof fetch) =>
      refreshUpcoming(must(db.db), { ...job, teamId: teamId ?? null }, send, today)
    return { db, store, refresh }
  }
  it('sends the data version on every read and preserves newer fields for the next foreground sync', async () => {
    const { db, refresh } = await library()
    const original = await entry('edited')
    const bundle = { ...original.bundle, baseMusicxml: '<original/>', future: { nested: [1, 2] } }
    const song = { ...original.song, contentHash: await bundleHash(bundle) }
    const versions: (string | null)[] = []
    await refresh(async (path, init) => {
      versions.push(new Headers(init?.headers).get(DATA_VERSION_HEADER))
      if (path === '/api/v2/account/setlists') return same()
      if (path === root) return json({ songs: [song] })
      return json({ song, bundle })
    })
    expect(versions).to.deep.equal(Array(3).fill(String(DATA_VERSION)))
    const saved = must(await db.getSong('edited'))
    const score = must(await db.getScore('edited'))
    expect(score.base).to.equal(bundle.baseMusicxml)
    const restored = must(bundleOf(await db.getChordPro(saved.chordproFileId), score))
    expect(restored).to.deep.equal(bundle)
    expect(await bundleHash(restored)).to.equal(saved.libraryHash)
  })
  it('uses upcoming services before library order even before initial setlist sync completes', async () => {
    const { db, store, refresh } = await library()
    const rows = await Promise.all(Array.from({ length: 20 }, (_, i) => entry(String(i))))
    const sets = [
      set('2026-12-27', ['17']),
      set('2026-12-26', ['18']),
      set(today, ['19', '19', 'gone']),
      set('2026-12-24', ['16']),
    ]
    const calls: string[] = []
    const read: typeof fetch = async path => {
      if (path === '/api/v2/account/setlists') return json({ setlists: sets })
      if (path === root) return json({ songs: rows.map(row => row.song) })
      const id = String(path).split('/').at(-2) as string
      calls.push(id)
      return json(rows[Number(id)])
    }
    await refresh(read)
    expect(calls.slice(0, 4).sort()).to.deep.equal(['0', '17', '18', '19'])
    expect(calls.length).to.equal(16)
    expect((await store.state()).chartProgress).to.deep.equal({
      done: 16,
      total: 20,
      authUpdatedAt: 'current',
      runId: null,
    })
    expect((await store.state()).complete).to.equal(false)
    expect(await db.getAllSetlists()).to.deep.equal([])
    expect((await db.getScore('19'))?.xml).to.equal('<score-partwise/>')
    expect((await db.getSong('19'))?.tempo).to.equal(85)
    await store.apply({ from: null, setlists: [], people: [], songs: [], padSets: [] }, 'tag')
    await refresh(read)
    expect(calls.length).to.equal(20)
    expect((await store.state()).chartProgress).to.be.undefined
    expect(new Set(calls).size).to.equal(20)
    expect((await db.getSetlist('2026-12-26'))?.songs[0].songUuid).to.equal('18')
    expect(await store.pending()).to.deep.equal([])
  })
  it('publishes playable edits before the index and newly playable sets before a slow sibling finishes', async () => {
    const { db, store, refresh } = await library()
    const ready = set(today, ['a', 'b'])
    const later = set('2026-12-26', ['c', 'd'])
    const local = set('2026-12-27', ['c'])
    const rows = await Promise.all(['a', 'b', 'c', 'd', 'slow'].map(id => entry(id)))
    const snapshot = {
      from: null,
      setlists: [ready, { ...later, songs: [] }, { ...local, songs: [] }],
      people: [],
      songs: [],
      padSets: [],
    }
    await store.apply(snapshot, 'tag')
    await refresh(async path => {
      if (path === '/api/v2/account/setlists') return same()
      if (path === root) return json({ songs: rows.slice(0, 2).map(row => row.song) })
      return json(rows.find(row => String(path).endsWith(`/${row.song.songUuid}/bundle`)))
    })
    const songs = [...ready.songs]
      .reverse()
      .map(song => ({ ...song, key: 'G', annotations: [{ text: 'repeat' }] }))
    let release!: () => void
    const slow = new Promise<void>(resolve => {
      release = resolve
    })
    let atIndex: Awaited<ReturnType<typeof db.getSetlist>>
    let held = false
    const run = refresh(async path => {
      if (path === '/api/v2/account/setlists')
        return json({
          setlists: [
            { ...ready, songs, version: 2 },
            { ...later, version: 2 },
            { ...local, version: 2 },
          ],
        })
      if (path === root) {
        atIndex = await db.getSetlist(today)
        await db.updateSetlist(local.setlistId, row => {
          row.name = 'Mine'
        })
        return json({ songs: rows.map(row => row.song) })
      }
      if (String(path).endsWith('/slow/bundle')) {
        held = true
        await slow
      }
      return json(rows.find(row => String(path).endsWith(`/${row.song.songUuid}/bundle`)))
    })
    try {
      await waitUntil(async () => held && (await db.getSetlist(later.setlistId))?.version === 2)
      expect(atIndex?.songs.map(song => song.songUuid)).to.deep.equal(['b', 'a'])
      expect(atIndex?.songs[0])
        .to.include({ key: 'G' })
        .and.have.deep.property('cues', [{ text: 'repeat' }])
      expect((await db.getSetlist(local.setlistId))?.name).to.equal('Mine')
      expect((await store.pending()).length).to.equal(1)
      expect((await store.state()).etag).to.equal(null)
    } finally {
      release()
      await run
    }
  })
  it('reserves places for today and uses only the spare ones if downloads fail', async () => {
    const { db, store, refresh } = await library()
    await store.apply({ from: null, setlists: [], people: [], songs: [], padSets: [] }, 'tag')
    const chart = await entry('a')
    const later = Array.from({ length: 50 }, (_, i) => ({
      ...set('2026-12-26', []),
      setlistId: String(i),
    }))
    const sets = [...later, set(today, ['a']), { ...set(today, ['b']), setlistId: 'missing' }]
    let before = 0
    await refresh(async path => {
      if (path === '/api/v2/account/setlists') return json({ setlists: sets })
      if (path === root) {
        before = (await db.getAllSetlists()).length
        return json({ songs: [chart.song] })
      }
      return json(chart)
    })
    expect(before).to.equal(48)
    expect(await db.getSetlist(today)).to.exist
    expect(await db.getSetlist('missing')).to.be.undefined
    expect(await db.getSetlist('48')).to.exist
    expect(await db.getSetlist('49')).to.be.undefined
    expect(await db.getAllSetlists()).to.have.length(50)
  })
  it('models interruption, manifest changes and exactly which bundles need another request', async function () {
    // (twenty libraries made and filled in turn: under 2 s alone, and over it on a busy machine)
    this.timeout(30000)
    const rows = await Promise.all(['a', 'b', 'c', 'd', 'e'].map(id => entry(id)))
    const newer = await Promise.all(rows.map(row => entry(row.song.songUuid, 2)))
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ lost: fc.boolean(), changed: fc.boolean() }), {
          minLength: 5,
          maxLength: 5,
        }),
        async cases => {
          const { db, store, refresh } = await library('team')
          await store.apply({ from: null, setlists: [], people: [], songs: [], padSets: [] }, 'tag')
          const sets = rows.map((row, i) => ({
            ...set(today, [row.song.songUuid, rows[(i + 1) % rows.length].song.songUuid]),
            setlistId: String(i),
          }))
          const requests: string[] = []
          const run = (resume: boolean) =>
            refresh(async path => {
              if (path === '/api/v2/teams/team/data') return json({ from: null, setlists: sets })
              const current = rows.map((row, i) => (resume && cases[i].changed ? newer[i] : row))
              if (path === '/api/v2/teams/team/library/songs')
                return json({ songs: current.map(row => row.song) })
              const i = current.findIndex(row =>
                String(path).endsWith(`/${row.song.songUuid}/bundle`)
              )
              if (!resume && cases[i].lost) throw Error('interrupted')
              if (resume) requests.push(current[i].song.songUuid)
              return json(current[i])
            })
          const checkpoint = async () =>
            (
              await requestResult(
                must(db.db).transaction('space_data').objectStore('space_data').get('state')
              )
            )?.chartProgress
          await run(false)
          for (const [i, item] of cases.entries()) {
            const playable = !item.lost && !cases[(i + 1) % cases.length].lost
            expect(Boolean(await db.getSetlist(String(i)))).to.equal(playable)
          }
          const saved = await checkpoint()
          const done = cases.filter(item => !item.lost).length
          if (done === rows.length) expect(saved).to.be.undefined
          else {
            expect(saved).to.include({ done, total: rows.length, authUpdatedAt: 'current' })
            expect(saved.runId).to.be.a('string')
          }
          await run(true)
          expect(await db.getAllSetlists()).to.have.length(sets.length)
          expect(await checkpoint()).to.be.undefined
          expect(requests.sort()).to.deep.equal(
            rows.filter((_, i) => cases[i].lost || cases[i].changed).map(row => row.song.songUuid)
          )
          for (const [i, row] of rows.entries())
            expect((await db.getSong(row.song.songUuid))?.libraryHash).to.equal(
              (cases[i].changed ? newer[i] : row).song.contentHash
            )
        }
      ),
      modelParams(20261226, 20)
    )
  })
  it('clears stale counts on reconciliation, including a removed chart or a local upload', async () => {
    const { db, store } = await library()
    const { song } = await entry('a')
    const run = (work: () => Promise<boolean>) =>
      trackDownloads(must(db.db), 'current', [song], new Map(), work)
    await run(async () => false)
    expect((await store.state()).chartProgress).to.include({ done: 0, total: 1 })
    await trackDownloads(
      must(db.db),
      'current',
      [{ ...song, deletedAt: today }],
      new Map(),
      async () => true
    )
    expect((await store.state()).chartProgress).to.be.undefined
    await run(async () => true)
    expect((await store.state()).chartProgress).to.be.undefined
    await run(async () => {
      await db.clearAll()
      return true
    })
    expect((await store.state()).chartProgress).to.be.undefined
  })
  it('does not revive a discarded count when a bundle was already in flight', async () => {
    const { db, store, refresh } = await library()
    const rows = await Promise.all([entry('a'), entry('b')])
    await refresh(async path => {
      if (path === '/api/v2/account/setlists') return same()
      if (path === root) return json({ songs: rows.map(row => row.song) })
      if (String(path).endsWith('/b/bundle')) throw Error('offline')
      await db.clearAll()
      return json(rows[0])
    })
    expect((await store.state()).chartProgress).to.be.undefined
  })
  it('rejects stale, corrupt and cross-account bundles, leaving other work playable', async () => {
    const { db, store, refresh } = await library()
    const rows = await Promise.all(
      ['bad', 'stale', 'other', 'ok', 'missing', 'deleted'].map(id => entry(id))
    )
    const songs = rows.map(row => row.song)
    await store.apply(
      { from: null, setlists: [set(today, ['ok'])], people: [], songs: [], padSets: [] },
      'tag'
    )
    for (const reply of [
      json({ songs: [{}] }),
      json({ songs: [songs[0], songs[0]] }),
      Response.json({ songs }),
      new Response(null, { status: 403 }),
    ]) {
      await refresh(async path => (path === root ? reply : same()))
    }
    const calls: string[] = []
    const read: typeof fetch = async path => {
      if (path === '/api/v2/account/setlists') return same()
      if (path === root) return json({ songs })
      calls.push(String(path))
      const i = rows.findIndex(row => String(path).endsWith(`/${row.song.songUuid}/bundle`))
      if (i === 0) return json({ ...rows[i], bundle: rows[1].bundle })
      if (i === 1) return json(await entry('stale', 2))
      if (i === 2) return Response.json(rows[i], { headers: { 'X-Chordless-Account': 'other' } })
      if (i === 4) return new Response(null, { status: 404 })
      if (i === 5) return json({ ...rows[i], song: { ...songs[i], deletedAt: today } })
      return json(rows[i])
    }
    await navigator.locks.request(`chordless-library-songs-${root}:personal`, () => refresh(read))
    expect(calls).to.deep.equal([])
    await refresh(read)
    expect(calls[0]).to.equal(`${root}/ok/bundle`)
    expect((await db.getAllSongs()).map(song => song.uuid)).to.deep.equal(['ok'])
  })
  it('ignores failed setlist requests and applies playable sets if the song index is offline', async () => {
    const { db, store, refresh } = await library()
    await store.apply({ from: null, setlists: [], people: [], songs: [], padSets: [] }, 'tag')
    await refresh(async () => new Response(null, { status: 503, headers }))
    expect((await store.state()).etag).to.equal('tag')
    await refresh(async path => {
      if (path === root) throw Error('offline')
      return json({ setlists: [set(today, [])] })
    })
    expect(await db.getSetlist(today)).to.exist
  })
  it('protects imports, unsent changes and an edit racing a download', async () => {
    const { db, refresh } = await library()
    const ids = ['import', 'edit', 'race', 'details', 'shared', 'clean']
    await db.saveSong(makeSong({ uuid: 'import' }))
    const requested: string[] = []
    async function run(version: number) {
      const rows = await Promise.all(ids.map(id => entry(id, version)))
      await refresh(async path => {
        if (path === '/api/v2/account/setlists') return same()
        if (path === root) return json({ songs: rows.map(row => row.song) })
        const id = String(path).split('/').at(-2) as string
        requested.push(id)
        if (version === 2 && id === 'race')
          await db.updateSong(id, row => {
            row.title = 'Mine'
          })
        return json(rows[ids.indexOf(id)])
      })
    }
    await run(1)
    const chart = must(await db.getChordPro(must(await db.getSong('edit')).chordproFileId))
    await db.saveChordPro({ ...chart, content: 'Mine' })
    await db.updateSong('details', row => {
      row.title = 'Mine'
    })
    await db.saveSong(
      makeSong({ uuid: 'alias', chordproFileId: must(await db.getSong('shared')).chordproFileId })
    )
    requested.length = 0
    await run(2)
    expect(requested.sort()).to.deep.equal(['clean', 'race'])
    expect((await db.getSong('race'))?.title).to.equal('Mine')
    expect((await db.getSong('clean'))?.version).to.equal(2)
    expect((await db.getChordPro(chart.id))?.content).to.equal('Mine')
  })
})
