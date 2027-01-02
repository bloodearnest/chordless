import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import type { Space } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { refreshUpcoming } from '../src/js/sync/background-refresh.ts'
import {
  deliveryFor,
  libraryName,
  readDelivery,
  requestDelivery,
  requestRefresh,
} from '../src/js/sync/background-setlists.ts'
import { deliverSetlists, sendBackgroundBatch } from '../src/js/sync/background-upload.ts'
import {
  personalDataTransport,
  SpaceDataSync,
  spaceDataTransport,
} from '../src/js/sync/space-data.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import { BackgroundStats } from '../src/js/telemetry/background.ts'
import { requestResult, transactionDone } from '../src/js/utils/idb.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { modelParams } from './model-params.ts'
import { must } from './must.ts'
import { FakeServer, initialSetlist } from './space-server-fake.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, afterEach } = window
const space: Space = {
  id: 'own',
  name: 'Private name',
  createdDate: '',
  modifiedDate: '',
  server: { libraryId: 'lib', movedAt: '' },
}
const team = { id: 'blue', churchId: 'church', role: 'writer' as const, followed: true }
const personal = must(deliveryFor(space, 'account', 'current'))
const church = must(deliveryFor({ ...space, team }, 'account', 'current'))
const data = { songs: [], setlists: [initialSetlist('L1')], padSets: [], people: [], from: null }

describe('background setlist delivery', () => {
  const names = new Set<string>()
  const handles: ChordlessDB[] = []
  afterEach(async () => {
    for (const db of handles.splice(0)) db.db?.close()
    for (const name of names) await deleteDatabase(name)
    names.clear()
  })
  async function library(name: string = crypto.randomUUID(), teamId?: string) {
    names.add(name)
    const db = new ChordlessDB('own', 'local', { library: name, teamId })
    handles.push(db)
    await db.init()
    return {
      db,
      store: new SpaceDataStore(db, { readKinds: ['setlist'], writeKinds: ['setlist'] }),
    }
  }
  const today = '2026-12-25'
  const past = '2026-12-24'
  const future = '2026-12-26'
  const list = (id: string, date = today) => ({ ...initialSetlist(id), date, songs: [] })
  const snapshot = (body: unknown, account = 'account') =>
    Response.json(body, { headers: { 'X-Chordless-Account': account } })

  it('registers once per sign-in where allowed, including readers, without granting uploads', async () => {
    const reader = { ...space, readOnly: true, team: { ...team, role: 'reader' as const } }
    expect(deliveryFor(reader, 'account', 'current', 'refresh')).to.deep.equal(church)
    const tags = new Set(['unrelated'])
    let registrations = 0
    const registration = async () => ({
      periodicSync: {
        getTags: async () => [...tags],
        register: async (tag: string) => {
          registrations++
          tags.add(tag)
        },
        unregister: async (tag: string) => tags.delete(tag),
      },
    })
    const granted = async () => 'granted'
    await requestRefresh(church, async () => undefined, granted)
    await requestRefresh(church, registration, async () => 'denied')
    await requestRefresh(church, registration, async () => {
      throw Error('unsupported')
    })
    expect(registrations).to.equal(0)
    await requestRefresh({ ...church, authUpdatedAt: 'old' }, registration, granted)
    await requestRefresh(church, registration, granted)
    await requestRefresh(church, registration, granted)
    expect(registrations).to.equal(2)
    expect([...tags].map(readDelivery)).to.deep.equal([undefined, church])
  })

  it('preserves upcoming sets on partial, stale, wrong-account or invalid responses', async () => {
    const { db, store } = await library(undefined, 'blue')
    const handle = must(db.db)
    await store.probe()
    let calls = 0
    await refreshUpcoming(
      handle,
      church,
      async () => {
        calls++
        return snapshot({})
      },
      today
    )
    expect(calls).to.equal(0)
    const row = list('keep')
    await store.apply({ ...data, setlists: [row] }, 'tag')
    for (const response of [
      new Response(null, { status: 304 }),
      snapshot({ from: null, setlists: [] }, 'other'),
      snapshot({ setlists: [] }),
      snapshot({ from: today, setlists: [] }),
      snapshot({ from: null }),
      snapshot({ from: null, setlists: [{}] }),
      snapshot({ from: null, setlists: [row, row] }),
      snapshot({ from: null, setlists: [row] }),
    ])
      await refreshUpcoming(
        handle,
        church,
        async (path, init) => {
          if (String(path).endsWith('/songs')) return snapshot({ songs: [] })
          expect(path).to.equal('/api/v2/teams/blue/data')
          expect(new Headers(init?.headers).get('If-None-Match')).to.equal('tag')
          return response
        },
        today
      )
    await refreshUpcoming(
      handle,
      church,
      async () => {
        await store.apply({ ...data, setlists: [row] }, 'new')
        return snapshot({ from: null, setlists: [] })
      },
      today
    )
    expect((await store.state()).etag).to.equal('new')
    expect(await db.getSetlist('keep')).to.exist
  })

  it('keeps playable copies until every referenced chart exists and preserves local songs', async () => {
    const { db, store } = await library()
    const handle = must(db.db)
    const row = list('live')
    await store.apply({ ...data, setlists: [row] }, 'tag')
    const tx = handle.transaction('setlists', 'readwrite')
    tx.objectStore('setlists').put({
      ...makeSetlist({
        id: 'live',
        date: today,
        songs: [makeEntry({ local: true, songId: 'private' })],
      }),
      version: 1,
    })
    await transactionDone(tx)
    const songs = initialSetlist('live')
      .songs.reverse()
      .map(song => ({ ...song, key: 'G', annotations: [{ text: 'repeat' }] }))
    const read = async () =>
      snapshot({
        setlists: [
          { ...row, songs, version: 2 },
          { ...list('other'), songs },
        ],
      })
    for (const id of ['b', 'a']) {
      await db.saveSong(makeSong({ uuid: `uuid-${id}`, id, chordproFileId: id, version: 1 }))
      await refreshUpcoming(handle, personal, read, today)
      expect((await db.getSetlist('live'))?.version).to.equal(1)
      await db.saveChordPro({ id, content: 'chart', contentHash: 'hash', lastModified: 1 })
    }
    await refreshUpcoming(handle, personal, read, today)
    const saved = must(await db.getSetlist('live'))
    expect(saved.songs.filter(song => !song.local).map(song => song.songId)).to.deep.equal([
      'b',
      'a',
    ])
    expect(saved.songs.some(song => song.local && song.songId === 'private')).to.equal(true)
    expect(saved.songs.find(song => song.songId === 'a'))
      .to.include({ key: 'G' })
      .and.have.deep.property('cues', [{ text: 'repeat' }])
    expect((await store.state()).etag).to.equal(null)
  })

  it('limits writes to the nearest 50 and leaves neighbouring teams and local imports alone', async () => {
    const { db, store } = await library(undefined, 'blue')
    const handle = must(db.db)
    await store.apply({ ...data, setlists: [list('move', future)] }, 'tag')
    const tx = handle.transaction('setlists', 'readwrite')
    tx.objectStore('setlists').put({
      ...makeSetlist({ id: 'red', date: today }),
      teamId: 'red',
      version: 1,
    })
    tx.objectStore('setlists').put({ ...makeSetlist({ id: 'local', date: today }), teamId: 'blue' })
    await transactionDone(tx)
    const rows = [
      ...Array.from({ length: 50 }, (_, i) => list(String(i), future)),
      list('red'),
      list('local'),
      { ...list('move'), version: 2 },
    ]
    const read = async () => snapshot({ from: null, setlists: rows })
    await refreshUpcoming(handle, church, read, today)
    expect((await db.getSetlist('move'))?.date).to.equal(today)
    expect(await db.getSetlist('49')).to.equal(undefined)
    expect((await db.getSetlist('local'))?.version).to.not.be.ok
    expect(
      (await db.getAllSetlists({ acrossLibrary: true })).find(row => row.id === 'red')?.teamId
    ).to.equal('red')
    await refreshUpcoming(handle, church, read, today)
    expect((await db.getSetlist('49'))?.teamId).to.equal('blue')
  })

  it('models moves, deletions and edits committed during the download', async function () {
    // (a database for each of its many runs)
    this.timeout(30000)
    const dates = fc.constantFrom(past, today, future)
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ before: dates, after: fc.option(dates), edited: fc.boolean() }), {
          minLength: 1,
          maxLength: 8,
        }),
        async cases => {
          const { db, store } = await library()
          const before = cases.map(({ before }, i) => list(String(i), before))
          await store.apply({ ...data, setlists: before }, 'tag')
          await refreshUpcoming(
            must(db.db),
            personal,
            async path => {
              if (String(path).endsWith('/songs')) return snapshot({ songs: [] })
              for (const [i, item] of cases.entries())
                if (item.edited)
                  await db.updateSetlist(String(i), row => {
                    row.name = 'mine'
                  })
              return snapshot({
                setlists: cases.flatMap(({ after }, i) =>
                  after ? [{ ...list(String(i), after), name: 'remote', version: 2 }] : []
                ),
              })
            },
            today
          )
          for (const [i, item] of cases.entries()) {
            const saved = await db.getSetlist(String(i))
            const touched = item.before >= today || (item.after !== null && item.after >= today)
            if (item.edited) expect(saved?.name).to.equal('mine')
            else if (!touched) expect(saved?.version).to.equal(1)
            else if (!item.after) expect(saved).to.equal(undefined)
            else expect(saved).to.include({ name: 'remote', date: item.after, version: 2 })
          }
          expect((await store.pending()).length).to.equal(cases.filter(item => item.edited).length)
        }
      ),
      modelParams(20261225)
    )
  })
  it('requires a confirmed writable space, keeps content out of tags and tolerates disabled registration', async () => {
    for (const disabled of [
      { ...space, readOnly: true },
      { ...space, server: undefined },
      { ...space, team: { ...team, role: 'reader' as const } },
      { ...space, team: { ...team, followed: false } },
      { ...space, team: { ...team, churchId: undefined } },
    ])
      expect(deliveryFor(disabled, 'account', 'current')).to.equal(undefined)
    expect(deliveryFor(space, '', 'current')).to.equal(undefined)
    expect(deliveryFor(space, 'account', '')).to.equal(undefined)
    expect(libraryName(church)).to.equal('church-church')
    expect(libraryName(personal)).to.equal('personal')
    for (const job of [personal, church]) {
      let tag = ''
      await requestDelivery(job, async () => ({
        sync: {
          register: async (value: string) => {
            tag = value
          },
        },
      }))
      expect(tag).not.to.contain(space.name)
      expect(readDelivery(tag)).to.deep.equal(job)
      expect(readDelivery(tag.slice(0, -1))).to.equal(undefined)
      expect(readDelivery(tag.replace('account', ''))).to.equal(undefined)
    }
    expect(readDelivery('another-worker')).to.equal(undefined)
    await requestDelivery(personal, async () => undefined)
    await requestDelivery(personal, async () => ({}))
    await requestDelivery(personal, async () => ({
      sync: {
        register: async () => {
          throw Error('disabled')
        },
      },
    }))
  })

  it('observes the snapshot account even on 304 and forgets it for an older Worker', async () => {
    const accounts: string[] = []
    const remember = (id: string) => accounts.push(id)
    const connection = {
      origin: 'https://example.test',
      fetch: async () =>
        new Response(null, {
          status: 304,
          headers: accounts.length % 2 ? {} : { 'X-Chordless-Account': 'account' },
        }),
    }
    for (const transport of [
      spaceDataTransport('blue', connection, remember),
      personalDataTransport(
        connection,
        { names: async () => new Map(), idFor: async () => '' },
        remember
      ),
    ]) {
      for (let i = 0; i < 2; i++) await transport.read({ all: false, etag: 'tag' })
    }
    expect(accounts).to.deep.equal(['account', '', 'account', ''])
  })

  it('rechecks local sign-in, space, library and pending changes on each wake-up without creating erased data', async () => {
    const prefix = crypto.randomUUID()
    const open = (name: string) => indexedDB.open(prefix + name)
    async function put(name: string, store: string, key: string, value: unknown) {
      names.add(prefix + name)
      const request = open(name)
      request.onupgradeneeded = () => request.result.createObjectStore(store)
      const handle = await requestResult(request)
      const tx = handle.transaction(store, 'readwrite')
      tx.objectStore(store).put(value, key)
      await transactionDone(tx)
      handle.close()
    }
    let calls = 0
    const wake = () =>
      deliverSetlists(
        personal,
        async (path, init) => {
          calls++
          expect(path).to.equal('/api/v2/account/setlists/background-batch')
          expect(new Headers(init?.headers).get('X-Chordless-Account')).to.equal('account')
          return Response.json({ results: [{ status: 'ok', version: 2 }] })
        },
        open
      )
    await wake()
    await put('auth', 'auth-blob', 'current', { updated_at: 'other' })
    await wake()
    await put('auth', 'auth-blob', 'current', { updated_at: 'current' })
    await wake()
    await put('spaces', 'spaces', 'own', { ...space, team })
    await wake()
    await put('spaces', 'spaces', 'own', { ...space, server: { libraryId: 'other' } })
    await wake()
    await put('spaces', 'spaces', 'own', space)
    await wake()
    expect((await indexedDB.databases()).some(item => item.name === `${prefix}personal`)).to.equal(
      false
    )
    // A library saved by another version must be left untouched.
    await put('personal', 'old', 'sentinel', 1)
    await wake()
    const old = await requestResult(open('personal'))
    expect(old.version).to.equal(1)
    expect(old.objectStoreNames.contains('old')).to.equal(true)
    old.close()
    await deleteDatabase(`${prefix}personal`)
    const { db, store } = await library(`${prefix}personal`)
    await wake()
    await store.apply(data, 'tag')
    await deliverSetlists(
      personal,
      async path => {
        if (String(path).endsWith('/songs')) return snapshot({ songs: [] })
        expect(path).to.equal('/api/v2/account/setlists')
        return snapshot({ setlists: [list('new', '2999-01-01')] })
      },
      open,
      'refresh'
    )
    expect(await db.getSetlist('new')).to.exist
    await db.updateSetlist('L1', row => {
      row.name = 'edit'
    })
    await navigator.locks.request('chordless-session', wake)
    expect(calls).to.equal(0)
    await Promise.all([wake(), wake()])
    expect(calls).to.equal(1)
    expect(await store.pending()).to.deep.equal([])
    expect((await db.getSetlist('L1'))?.version).to.equal(2)
  })
  it('sends only the selected team, deferring unsynced songs and preserving leader names', async () => {
    const { db, store } = await library(crypto.randomUUID(), 'blue')
    const red = await library(db.dbName, 'red')
    await store.apply(data, 'tag')
    await red.store.apply({ ...data, setlists: [] }, 'tag')
    await red.db.saveSetlist(makeSetlist({ id: 'red' }))
    await db.saveSetlist(makeSetlist({ id: 'unknown', songs: [makeEntry()] }))
    await db.saveSetlist(makeSetlist({ id: 'leader', leaderId: 'unknown', leaderName: 'Sam' }))
    const people = must(db.db).transaction('people', 'readwrite')
    people.objectStore('people').put({ id: 'eligible', name: 'Known', leaderEligible: true })
    await transactionDone(people)
    await db.saveSetlist(makeSetlist({ id: 'known', leaderId: 'eligible' }))
    await db.deleteSetlist('L1')
    await sendBackgroundBatch(must(db.db), church, async (path, init) => {
      expect(path).to.equal('/api/v2/teams/blue/background-batch')
      const { ops } = JSON.parse(String(init?.body))
      expect(ops.map(op => op.id)).to.deep.equal(['leader', 'known', 'L1'])
      expect(ops[0].record.leaderName).to.equal('Sam')
      expect(ops[1].record.leaderId).to.equal('eligible')
      return Response.json({
        results: [
          { status: 'ok', version: 1 },
          { status: 'ok', version: 1 },
          { status: 'missing' },
        ],
      })
    })
    expect((await red.store.pending()).length).to.equal(1)
    expect((await store.pending()).map(item => item.change.id)).to.deep.equal(['unknown'])
    await db.saveSong(makeSong({ version: 1 }))
    await sendBackgroundBatch(must(db.db), church, async () =>
      Response.json({ results: [{ status: 'ok', version: 1 }] })
    )
    expect(await store.pending()).to.deep.equal([])
  })
  it('sends the name of a Personal leader and keeps the local person ID', async () => {
    const { db, store } = await library()
    await store.apply(data, 'tag')
    const people = must(db.db).transaction('people', 'readwrite')
    people.objectStore('people').put({ id: 'local', name: 'Sam' })
    await transactionDone(people)
    await db.updateSetlist('L1', row => {
      row.leaderId = 'local'
    })
    await sendBackgroundBatch(must(db.db), personal, async (_, init) => {
      const { record } = JSON.parse(String(init?.body)).ops[0]
      expect(record.leaderId).to.equal(null)
      expect(record.leaderName).to.equal('Sam')
      return Response.json({ results: [{ status: 'ok', version: 2 }] })
    })
    expect((await db.getSetlist('L1'))?.leaderId).to.equal('local')
    expect(await store.pending()).to.deep.equal([])
  })

  it('leaves changes for foreground recovery after refusal, conflict or a bad response', async () => {
    const { db, store } = await library()
    await store.apply(data, 'tag')
    await db.updateSetlist('L1', row => {
      row.name = 'new'
    })
    await db.saveSetlist(makeSetlist({ id: 'personal', leaderId: 'absent' }))
    for (const status of [401, 403, 412, 408, 429, 503, 200]) {
      const wake = sendBackgroundBatch(must(db.db), personal, async () =>
        Response.json({ results: [{ status: 'ok' }] }, { status })
      )
      const failed = await wake.then(
        () => false,
        () => true
      )
      expect(failed).to.equal([408, 429, 503, 200].includes(status))
    }
    const stats = new BackgroundStats()
    await sendBackgroundBatch(
      must(db.db),
      personal,
      async () =>
        Response.json({
          results: [
            { status: 'conflict', current: initialSetlist('L1') },
            { status: 'forbidden', error: 'read only' },
          ],
        }),
      stats
    )
    expect(stats).to.include({ sent: 2, conflicts: 1, refused: 1, accepted: 0, status: 200 })
    expect(stats.outcome()).to.equal('partial')
    expect((await store.pending())[0].refusal).to.equal(undefined)
  })

  it('keeps a later key edit through a background upload, even after a lost reply', async function () {
    this.timeout(30000)
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('A', 'C', 'D'),
        fc.constantFrom('B', 'G', 'F'),
        fc.boolean(),
        async (first, latest, lost) => {
          const { db, store } = await library()
          const server = new FakeServer()
          server.setlists.set('L1', initialSetlist('L1'))
          await store.apply(data, 'tag')
          const key = (value: string) =>
            db.updateSetlist('L1', row => {
              row.songs[0].key = value
            })
          await key(first)
          const stats = new BackgroundStats()
          const result = sendBackgroundBatch(
            must(db.db),
            personal,
            async (_, init) => {
              const results = server.write(JSON.parse(String(init?.body)).ops)
              await key(latest)
              if (lost) throw Error('lost')
              return Response.json({ results })
            },
            stats
          )
          expect(
            await result.then(
              () => false,
              () => true
            )
          ).to.equal(lost)
          expect(stats).to.include({ sent: 1, accepted: lost ? 0 : 1, status: lost ? 0 : 200 })
          expect(server.setlists.get('L1')?.songs[0].key).to.equal(first)
          expect((await db.getSetlist('L1'))?.songs[0].key).to.equal(latest)
          expect((await store.pending()).length).to.equal(1)
          const foreground = new SpaceDataSync({
            store,
            online: () => true,
            lock: work => work(),
            transport: {
              read: async options => server.read(options),
              write: async ops => server.write(ops),
            },
          })
          await foreground.sync()
          expect(await store.pending()).to.deep.equal([])
          expect(server.setlists.get('L1')?.songs[0].key).to.equal(latest)
          expect(server.setlists.get('L1')?.version).to.equal(3)
          expect((await db.getSetlist('L1'))?.songs[0].key).to.equal(latest)
        }
      ),
      modelParams(20261225)
    )
  })
})
