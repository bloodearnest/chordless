/** What this device keeps, for the About page (device-data.ts, device-data.ts's component): the storage figures and each library's contents */
import { expect, waitUntil } from '@open-wc/testing'
import type { DeviceData } from '../src/components/device-data.ts'
import '../src/components/device-data.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { deviceStorage, libraryContents } from '../src/js/device-data.ts'
import { LibraryRegistry } from '../src/js/libraries-db.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

const PAD_CACHE = 'padsets-cache-v1'
const APP_CACHE = 'device-data-test-app'

describe('what the browser keeps', () => {
  afterEach(async () => {
    await caches.delete(APP_CACHE)
    const pads = await caches.open(PAD_CACHE)
    await pads.delete('/device-data-test/pad')
    await pads.delete('/device-data-test/pad-with-length')
  })

  it('counts the pads apart from the app’s files, by each response’s length where it says and by reading it where not', async () => {
    const before = await deviceStorage()
    const pads = await caches.open(PAD_CACHE)
    await pads.put(
      '/device-data-test/pad-with-length',
      new Response('x', { headers: { 'content-length': '5000' } })
    )
    await pads.put('/device-data-test/pad', new Response('x'.repeat(300)))
    const app = await caches.open(APP_CACHE)
    await app.put('/device-data-test/file', new Response('y'.repeat(70)))
    const after = await deviceStorage()
    expect(after.pads - before.pads).to.equal(5300)
    expect(after.appFiles - before.appFiles).to.equal(70)
  })

  it('says what the browser reports for the site, and for the databases where it does', async () => {
    const storage = navigator.storage
    const original = storage.estimate.bind(storage)
    storage.estimate = async () =>
      ({ usage: 123456, quota: 1e9, usageDetails: { indexedDB: 4321 } }) as StorageEstimate
    try {
      const reported = await deviceStorage()
      expect(reported.usage).to.equal(123456)
      expect(reported.databases).to.equal(4321)
      // (a browser that says only the total, or nothing, leaves the rest unknown)
      storage.estimate = async () => ({ usage: 99 }) as StorageEstimate
      expect(await deviceStorage()).to.include({ usage: 99, databases: null })
      storage.estimate = async () => {
        throw new Error('no')
      }
      expect(await deviceStorage()).to.include({ usage: null, databases: null })
    } finally {
      storage.estimate = original
    }
  })
})

describe('what each library holds', () => {
  const names: string[] = []
  const registries: string[] = []
  afterEach(async () => {
    for (const name of [...names.splice(0), ...registries.splice(0)]) await deleteDatabase(name)
  })

  async function registry() {
    const name = `registry-${crypto.randomUUID().slice(0, 8)}`
    registries.push(name)
    const made = new LibraryRegistry(name)
    await made.init()
    return made
  }
  async function library(
    registered: LibraryRegistry,
    id: string,
    kind: 'personal' | 'church',
    name: string
  ) {
    names.push(id)
    await registered.putLibrary({
      id,
      kind,
      name,
      movedFrom: [`old-${id}`],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
  }
  async function open(id: string, teamId?: string) {
    const db = new ChordlessDB(`old-${id}`, 'local', { library: id, ...(teamId ? { teamId } : {}) })
    await db.init()
    return db
  }

  it('counts a church’s songs once and the setlists of all its teams, Personal first, the churches by name', async () => {
    const registered = await registry()
    await library(registered, 'church-b', 'church', 'Beta Church')
    await library(registered, 'personal', 'personal', 'Personal')
    await library(registered, 'church-a', 'church', 'Alpha Church')

    const alpha = await open('church-a', 'team-1')
    await addSong({ db: alpha }, { uuid: 'u1', title: 'One', content: '{title: One}\n[G]one' })
    await addSong({ db: alpha }, { uuid: 'u2', title: 'Two', content: '{title: Two}\n[G]two' })
    await alpha.saveSetlist(makeSetlist({ id: 's1' }))
    const second = await open('church-a', 'team-2')
    await second.saveSetlist(makeSetlist({ id: 's2' }))
    alpha.db?.close()
    second.db?.close()
    const personal = await open('personal')
    await addSong({ db: personal }, { uuid: 'u3', title: 'Three', content: '{title: Three}\n[G]3' })
    personal.db?.close()
    await (await open('church-b')).db?.close()

    const found = await libraryContents(registered)
    expect(found.map(each => each.id)).to.deep.equal(['personal', 'church-a', 'church-b'])
    const [mine, theirs, empty] = found
    expect([mine.songs, mine.setlists]).to.deep.equal([1, 0])
    // (both teams' setlists, and the songs the church holds, once)
    expect([theirs.songs, theirs.setlists, theirs.name]).to.deep.equal([2, 2, 'Alpha Church'])
    expect([empty.songs, empty.setlists, empty.bytes]).to.deep.equal([0, 0, 0])
    expect(theirs.bytes).to.be.greaterThan(0)
  })

  it('counts a library that was not made from any old database', async () => {
    const registered = await registry()
    names.push('church-new')
    await registered.putLibrary({
      id: 'church-new',
      kind: 'church',
      name: 'New Church',
      movedFrom: [],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    const db = new ChordlessDB('church-new', 'local', { library: 'church-new' })
    await db.init()
    await addSong({ db }, { uuid: 'n1', title: 'New', content: '{title: New}\n[G]new' })
    db.db?.close()
    const [found] = await libraryContents(registered)
    expect([found.id, found.songs]).to.deep.equal(['church-new', 1])
  })

  it('is none when the device has no libraries yet', async () => {
    expect(await libraryContents(await registry())).to.deep.equal([])
  })
})

describe('the data section of the About page', () => {
  const made: DeviceData[] = []
  afterEach(() => {
    for (const each of made.splice(0)) each.remove()
  })

  async function open(
    storage: DeviceData['storage'],
    libraries: DeviceData['libraries']
  ): Promise<DeviceData> {
    const element = document.createElement('device-data')
    element.storage = storage
    element.libraries = libraries
    made.push(element)
    document.body.append(element)
    await waitUntil(() => element._storage !== null && element._libraries !== null, 'the figures')
    await element.updateComplete
    return element
  }
  const text = (element: DeviceData, selector: string) =>
    must(element.shadowRoot?.querySelector(selector)).textContent?.replace(/\s+/g, ' ').trim()
  /** The cells of a row, said one after another (the page lays them out side by side) */
  const row = (element: DeviceData, selector: string) =>
    [...must(element.shadowRoot?.querySelector(selector)).querySelectorAll('span')]
      .map(cell => cell.textContent?.trim())
      .join(' ')
  const rows = (element: DeviceData, selector: string) =>
    [...(element.shadowRoot?.querySelectorAll(`${selector} li`) ?? [])].map(item =>
      [...item.querySelectorAll('span')].map(cell => cell.textContent?.trim()).join(' ')
    )

  it('shows the total, the app’s files, the pads and media, and each library', async () => {
    const element = await open(
      async () => ({
        usage: 12_582_912,
        appFiles: 4_194_304,
        pads: 2_097_152,
        databases: 1_048_576,
      }),
      async () => [
        { id: 'personal', kind: 'personal', name: 'Personal', songs: 1, setlists: 0, bytes: 2048 },
        {
          id: 'church-a',
          kind: 'church',
          name: 'Alpha Church',
          songs: 155,
          setlists: 108,
          bytes: 3_145_728,
        },
      ]
    )
    expect(text(element, '#data-total')).to.equal(
      'This device is using 12.0 MB for Chordless in all.'
    )
    expect(rows(element, '#data-storage')).to.deep.equal([
      "The app's own files 4.0 MB",
      'Pads and media kept for offline use 2.0 MB',
      'Songs, setlists and people, as the browser counts them 1.0 MB',
    ])
    expect(row(element, '[data-library="personal"]')).to.equal(
      'Personal 1 song · 0 setlists · about 2 KB'
    )
    expect(row(element, '[data-library="church-a"]')).to.equal(
      'Alpha Church 155 songs · 108 setlists · about 3.0 MB'
    )
  })

  it('says so when the browser does not say, and leaves out what it does not know', async () => {
    const element = await open(
      async () => ({ usage: null, appFiles: 0, pads: 0, databases: null }),
      async () => []
    )
    expect(text(element, '#data-total')).to.equal('This browser does not say how much it is using.')
    expect(text(element, '#data-storage')).to.not.contain('as the browser counts them')
    expect(element.shadowRoot?.querySelector('#data-none')).to.exist
  })

  it('shows the libraries when the storage could not be read, and the storage when the libraries could not', async () => {
    const libraries = [
      {
        id: 'personal',
        kind: 'personal' as const,
        name: 'Personal',
        songs: 2,
        setlists: 1,
        bytes: 10,
      },
    ]
    const noStorage = document.createElement('device-data')
    noStorage.storage = async () => {
      throw new Error('no')
    }
    noStorage.libraries = async () => libraries
    made.push(noStorage)
    document.body.append(noStorage)
    await waitUntil(() => noStorage._libraries !== null, 'the libraries')
    await noStorage.updateComplete
    expect(noStorage.shadowRoot?.querySelector('[data-library="personal"]')).to.exist
    expect(noStorage.shadowRoot?.querySelector('#data-total')).to.equal(null)

    const noLibraries = await open(
      async () => ({ usage: 1024, appFiles: 0, pads: 0, databases: null }),
      async () => {
        throw new Error('no')
      }
    )
    expect(noLibraries.shadowRoot?.querySelector('#data-total')).to.exist
    expect(noLibraries.shadowRoot?.querySelector('#data-none')).to.exist
  })
})
