/** What this device keeps, for the This device page (device-data.ts, device-data.ts's component): the storage figures and each library's contents */
import { expect } from '@open-wc/testing'
import type { DeviceData } from '../src/components/device-data.ts'
import '../src/components/device-data.ts'
import { deviceStorage, libraryContents } from '../src/js/app/device-data.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { churchClient } from '../src/js/spaces/church-client.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { downloadLibraryExport } from '../src/js/spaces/library-export.ts'
import type { ImportInvite } from '../src/js/spaces/library-import.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { type ExportChurch, readExport, type SpaceExport } from '../src/js/spaces/space-export.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { must } from './must.ts'
import {
  clearToasts,
  deleteDatabase,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'

const { describe, it, afterEach, beforeEach } = window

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

describe('the data section of the This device page', () => {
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
    [...must(element.shadowRoot?.querySelector(selector)).querySelectorAll('.name, .figure')]
      .map(cell => cell.textContent?.trim())
      .join(' ')
  const rows = (element: DeviceData, selector: string) =>
    [...(element.shadowRoot?.querySelectorAll(`${selector} li`) ?? [])].map(item =>
      [...item.children].map(cell => cell.textContent?.trim()).join(' ')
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
        {
          id: 'personal',
          kind: 'personal',
          name: 'Personal',
          canTransfer: true,
          songs: 1,
          setlists: 0,
          bytes: 2048,
        },
        {
          id: 'church-a',
          kind: 'church',
          name: 'Alpha Church',
          canTransfer: false,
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
        canTransfer: true,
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

describe('who may export a library, and what it is called', () => {
  const names: string[] = []
  const spaces: string[] = []
  afterEach(async () => {
    for (const id of spaces.splice(0)) await deleteSpace(id).catch(() => {})
    for (const name of names.splice(0)) await deleteDatabase(name)
  })

  async function registered(churches: [string, string][]) {
    const name = `registry-${crypto.randomUUID().slice(0, 8)}`
    names.push(name)
    const registry = new LibraryRegistry(name)
    await registry.init()
    await registry.putLibrary({
      id: 'personal',
      kind: 'personal',
      name: 'Personal',
      movedFrom: ['p'],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    for (const [churchId] of churches) {
      names.push(`church-${churchId}`)
      await registry.putLibrary({
        id: `church-${churchId}`,
        kind: 'church',
        churchId,
        name: `Church ${churchId}`,
        movedFrom: [],
        movedAt: 'NOW',
        syncAfter: 'done',
      })
    }
    return registry
  }
  async function teamOf(churchId: string, role: 'admin' | 'writer', churchName?: string) {
    const space = await createSpace(`Team ${crypto.randomUUID().slice(0, 6)}`)
    spaces.push(space.id)
    await updateSpace(space.id, { team: { id: `t-${space.id}`, role, churchId, churchName } })
  }

  it('is their own Personal library, and a church’s only if they are an admin of it', async () => {
    await teamOf('mine', 'admin')
    await teamOf('theirs', 'writer')
    const registry = await registered([
      ['mine', 'admin'],
      ['theirs', 'writer'],
      ['absent', 'admin'],
    ])
    const found = Object.fromEntries(
      (await libraryContents(registry)).map(each => [each.id, each.canTransfer])
    )
    expect(found).to.deep.equal({
      personal: true,
      'church-mine': true,
      'church-theirs': false,
      'church-absent': false,
    })
  })

  it('calls a church’s library by the church’s name as it is now, not the one it was recorded with', async () => {
    // (`named` was recorded under a team's name; `unnamed` has a team that does not say its church's name)
    await teamOf('named', 'admin', 'Gateway Church')
    await teamOf('named', 'admin', 'Gateway Church')
    await teamOf('unnamed', 'admin')
    // (a space of the person's own is no church's)
    spaces.push((await createSpace(`Own ${crypto.randomUUID().slice(0, 6)}`)).id)
    const found = await libraryContents(
      await registered([
        ['named', 'admin'],
        ['unnamed', 'admin'],
      ])
    )
    expect(found.map(each => [each.id, each.name])).to.deep.equal([
      ['personal', 'Personal'],
      ['church-unnamed', 'Church unnamed'],
      ['church-named', 'Gateway Church'],
    ])
  })
})

describe('exporting a library', () => {
  const names: string[] = []
  const files: { name: string; blob: Blob }[] = []
  let click: typeof HTMLAnchorElement.prototype.click
  let create: typeof URL.createObjectURL
  let revoke: typeof URL.revokeObjectURL
  beforeEach(() => {
    click = HTMLAnchorElement.prototype.click
    create = URL.createObjectURL
    revoke = URL.revokeObjectURL
    // (the download is caught: nothing is saved, and the page is not left)
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      files.push({ name: '', blob: blob as Blob })
      return 'blob:test'
    }
    URL.revokeObjectURL = () => {}
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      files[files.length - 1].name = this.download
    }
  })
  afterEach(async () => {
    HTMLAnchorElement.prototype.click = click
    URL.createObjectURL = create
    URL.revokeObjectURL = revoke
    files.splice(0)
    for (const name of names.splice(0)) await deleteDatabase(name)
  })

  async function churchLibrary() {
    const name = `registry-${crypto.randomUUID().slice(0, 8)}`
    names.push(name, 'church-x')
    const registry = new LibraryRegistry(name)
    await registry.init()
    await registry.putLibrary({
      id: 'church-x',
      kind: 'church',
      churchId: 'x',
      name: 'Church X',
      movedFrom: ['old-x'],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    const first = new ChordlessDB('old-x', 'local', { library: 'church-x', teamId: 'team-1' })
    await first.init()
    await addSong({ db: first }, { uuid: 'u1', title: 'One', content: '{title: One}\n[G]one' })
    await first.saveSetlist(makeSetlist({ id: 's1' }))
    const second = new ChordlessDB('old-x', 'local', { library: 'church-x', teamId: 'team-2' })
    await second.init()
    await second.saveSetlist(makeSetlist({ id: 's2' }))
    first.db?.close()
    second.db?.close()
    return registry
  }

  const aChurch: ExportChurch = {
    name: 'Church X',
    country: 'GB',
    city: 'York',
    postcode: null,
    ccliLicence: '123',
    teams: [
      { id: 'team-1', name: 'Sunday', colour: '#d0661f', archived: false, people: ['m1'] },
      { id: 'team-2', name: 'Youth', colour: null, archived: false, people: [] },
    ],
    members: [{ id: 'm1', name: 'Pat', email: 'pat@example.com', role: 'admin' }],
  }

  it('hands the browser one zip with the songs and the setlists of all the teams, named for the library', async () => {
    const registry = await churchLibrary()
    const made = await downloadLibraryExport('church-x', 'Church X', registry, async () => aChurch)
    expect(made.fileName).to.match(/^chordless-export-Church-X-\d{4}-\d\d-\d\d\.zip$/)
    expect(files).to.have.length(1)
    expect(files[0].name).to.equal(made.fileName)
    expect(made.bytes).to.equal(files[0].blob.size)
    const exported = await readExport(files[0].blob)
    expect(exported.songs.map(song => song.uuid)).to.deep.equal(['u1'])
    expect(exported.setlists.map(setlist => setlist.id).sort()).to.deep.equal(['s1', 's2'])
  })

  it('holds the church too: its details, teams and people, and the team each setlist is of', async () => {
    const registry = await churchLibrary()
    await downloadLibraryExport('church-x', 'Church X', registry, async () => aChurch)
    const exported = await readExport(files[0].blob)
    expect(exported.manifest.church).to.equal(true)
    expect(exported.church).to.deep.equal(aChurch)
    const teams = Object.fromEntries(exported.setlists.map(setlist => [setlist.id, setlist.teamId]))
    expect(teams).to.deep.equal({ s1: 'team-1', s2: 'team-2' })
  })

  it('is not made when the church cannot be read, and holds no church for a Personal library', async () => {
    const registry = await churchLibrary()
    let said = ''
    try {
      await downloadLibraryExport('church-x', 'Church X', registry, async () => {
        throw new Error('You need to be online to export a church')
      })
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('online')
    expect(files).to.have.length(0)

    await registry.putLibrary({
      id: 'personal-y',
      kind: 'personal',
      name: 'Personal',
      movedFrom: ['old-py'],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    names.push('personal-y')
    await downloadLibraryExport('personal-y', 'Personal', registry, async () => {
      throw new Error('a Personal library has no church to read')
    })
    const exported = await readExport(files[0].blob)
    expect(exported.church).to.equal(null)
    expect(exported.manifest.church).to.equal(undefined)
  })

  it('uses the device’s own registry when it is not given one', async () => {
    let said = ''
    try {
      await downloadLibraryExport('church-none-here', 'None')
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('church-none-here')
    expect(await libraryContents()).to.be.an('array')
  })

  it('says so when there is no such library on the device', async () => {
    const registry = await churchLibrary()
    let said = ''
    try {
      await downloadLibraryExport('church-gone', 'Gone', registry)
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('church-gone')
    expect(files).to.have.length(0)
  })
})

describe('the export button of the This device page', () => {
  const made: DeviceData[] = []
  afterEach(() => {
    for (const each of made.splice(0)) each.remove()
    clearToasts()
  })
  const libraries = async () => [
    {
      id: 'personal',
      kind: 'personal' as const,
      name: 'Personal',
      canTransfer: true,
      songs: 1,
      setlists: 0,
      bytes: 1,
    },
    {
      id: 'church-a',
      kind: 'church' as const,
      name: 'Alpha Church',
      canTransfer: false,
      songs: 2,
      setlists: 3,
      bytes: 1,
    },
    {
      id: 'church-b',
      kind: 'church' as const,
      name: 'Beta Church',
      canTransfer: true,
      songs: 4,
      setlists: 5,
      bytes: 1,
    },
  ]
  async function open(exportLibrary: DeviceData['exportLibrary']) {
    const element = document.createElement('device-data')
    element.storage = async () => ({ usage: 1, appFiles: 0, pads: 0, databases: null })
    element.libraries = libraries
    element.exportLibrary = exportLibrary
    made.push(element)
    document.body.append(element)
    await waitUntil(() => element._libraries !== null && element._storage !== null, 'the figures')
    await element.updateComplete
    return element
  }
  const button = (element: DeviceData, id: string) =>
    element.shadowRoot?.querySelector<HTMLButtonElement>(`[data-library="${id}"] .export`) ?? null

  it('is there for a library the person may export, and says only an admin may for the others', async () => {
    const element = await open(async () => ({ fileName: 'x.zip', bytes: 1 }))
    expect(button(element, 'personal')?.getAttribute('aria-label')).to.equal('Export Personal')
    expect(button(element, 'church-b')?.getAttribute('aria-label')).to.equal('Export Beta Church')
    expect(button(element, 'church-a')).to.equal(null)
    expect(
      element.shadowRoot?.querySelector('[data-library="church-a"] .hint')?.textContent
    ).to.contain('admin')
  })

  it('exports the library, by name, and says what the browser was given', async () => {
    const asked: string[] = []
    const element = await open(async (id, name) => {
      asked.push(`${id} ${name}`)
      return { fileName: 'chordless-export-beta-church-2026-12-03.zip', bytes: 2048 }
    })
    must(button(element, 'church-b')).click()
    await waitUntil(() => element._said['church-b'], 'the export')
    await element.updateComplete
    expect(asked).to.deep.equal(['church-b Beta Church'])
    expect(
      element.shadowRoot?.querySelector('[data-library="church-b"] [role="status"]')?.textContent
    ).to.equal('Exported to chordless-export-beta-church-2026-12-03.zip (2 KB).')
    // (the Personal library is named in the person's words, not by the library's own name)
    must(button(element, 'personal')).click()
    await waitUntil(() => asked.length === 2, 'the second export')
    expect(asked[1]).to.equal('personal Personal')
  })

  it('says when it could not be made, and is free to be tried again', async () => {
    const element = await open(async () => {
      throw new Error('disk full')
    })
    must(button(element, 'personal')).click()
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    expect(shownToast()?.message).to.contain('could not be made')
    await element.updateComplete
    expect(element._working).to.equal(null)
    expect(button(element, 'personal')?.disabled).to.equal(false)
  })

  it('does not start a second export while one is being made', async () => {
    let release: (() => void) | undefined
    let started = 0
    const element = await open(
      () =>
        new Promise(resolve => {
          started++
          release = () => resolve({ fileName: 'x.zip', bytes: 1 })
        })
    )
    must(button(element, 'personal')).click()
    await waitUntil(() => started === 1, 'the first export')
    await element.updateComplete
    expect(button(element, 'church-b')?.disabled).to.equal(true)
    await element._export((await libraries())[0])
    expect(started).to.equal(1)
    release?.()
    await waitUntil(() => element._working === null, 'the export to finish')
  })
})

describe('the import of the This device page', () => {
  const made: DeviceData[] = []
  afterEach(() => {
    for (const each of made.splice(0)) each.remove()
    clearToasts()
  })
  const exported = {
    manifest: {
      space: 'Source',
      created: '2026-12-01T10:00:00.000Z',
      counts: { songs: 2, setlists: 1 },
    },
  } as unknown as SpaceExport
  const report = {
    songsAdded: 2,
    songsSkipped: 1,
    setlistsAdded: 1,
    setlistsSkipped: 0,
    entriesWithoutSong: 0,
    scoresAdded: 0,
    teamsAdded: [] as string[],
    toInvite: [] as ImportInvite[],
    peopleChecked: true,
  }
  let songs = 1

  async function open(
    over: Partial<Pick<DeviceData, 'readFile' | 'importPlan' | 'importLibrary'>> = {}
  ) {
    const element = document.createElement('device-data')
    element.storage = async () => ({ usage: 1, appFiles: 0, pads: 0, databases: null })
    element.libraries = async () => [
      {
        id: 'personal',
        kind: 'personal',
        name: 'Personal',
        canTransfer: true,
        songs,
        setlists: 0,
        bytes: 1,
      },
      {
        id: 'church-a',
        kind: 'church',
        name: 'Alpha Church',
        canTransfer: false,
        songs: 2,
        setlists: 3,
        bytes: 1,
      },
      {
        id: 'church-b',
        kind: 'church',
        churchId: 'b',
        name: 'Beta Church',
        canTransfer: true,
        songs: 4,
        setlists: 5,
        bytes: 1,
      },
    ]
    element.readFile = async () => exported
    element.importPlan = async id => ({
      team: id === 'church-b' ? { id: 'team-1', name: 'Sunday Worship' } : null,
      teamsToAdd: [],
    })
    element.importLibrary = async () => report
    Object.assign(element, over)
    made.push(element)
    document.body.append(element)
    await waitUntil(() => element._libraries !== null && element._storage !== null, 'the figures')
    await element.updateComplete
    return element
  }
  const row = (element: DeviceData, id: string) =>
    must(element.shadowRoot?.querySelector(`[data-library="${id}"]`))
  async function choose(element: DeviceData, id: string) {
    const input = must(row(element, id).querySelector<HTMLInputElement>('input[type="file"]'))
    const files = new DataTransfer()
    files.items.add(new File(['zip'], 'export.zip'))
    input.files = files.files
    input.dispatchEvent(new Event('change'))
  }
  const press = (element: DeviceData, id: string, selector: string) =>
    must(row(element, id).querySelector<HTMLButtonElement>(selector)).click()

  it('is offered where export is, and the button opens the file chooser beside it', async () => {
    const element = await open()
    expect(row(element, 'personal').querySelector('.import')?.getAttribute('aria-label')).to.equal(
      'Import into Personal'
    )
    expect(row(element, 'church-b').querySelector('.import')).to.exist
    expect(row(element, 'church-a').querySelector('.import')).to.equal(null)
    expect(row(element, 'church-a').querySelector('input[type="file"]')).to.equal(null)
    const input = must(
      row(element, 'personal').querySelector<HTMLInputElement>('input[type="file"]')
    )
    let opened = 0
    input.click = () => {
      opened++
    }
    press(element, 'personal', '.import')
    expect(opened).to.equal(1)
  })

  it('says what the file holds and where the setlists would go, adds nothing yet, and adds it when told to', async () => {
    const asked: string[] = []
    const element = await open({
      importLibrary: async (id, file) => {
        asked.push(`${id} ${(file as unknown as typeof exported).manifest.space}`)
        songs = 3
        return report
      },
    })
    await choose(element, 'church-b')
    await waitUntil(() => element._pending !== null, 'the file to be read')
    await element.updateComplete
    const pending = must(row(element, 'church-b').querySelector('.pending'))
    expect(pending.textContent).to.contain('Exported from Source')
    expect(pending.textContent).to.contain('2 charts, 1 setlists')
    expect(pending.textContent).to.contain('Add what is missing to Beta Church')
    expect(pending.textContent).to.contain("Sunday Worship, the church's default team")
    expect(asked).to.deep.equal([])

    press(element, 'church-b', '.import-go')
    await waitUntil(() => element._pending === null && element._said['church-b'], 'the import')
    await element.updateComplete
    expect(asked).to.deep.equal(['church-b Source'])
    expect(row(element, 'church-b').querySelector('[role="status"]')?.textContent).to.equal(
      'Imported into Beta Church: 2 charts and 1 setlists added, 1 charts and 0 setlists were already there.'
    )
    expect(element._working).to.equal(null)
    songs = 1
  })

  it('says what a church’s file holds, the teams it would add, and what it added', async () => {
    const church = {
      ...exported,
      church: { teams: [{ id: 'a' }, { id: 'b' }] },
    } as unknown as SpaceExport
    const element = await open({
      readFile: async () => church,
      importPlan: async () => ({
        team: { id: 'team-1', name: 'Sunday Worship' },
        teamsToAdd: ['Youth', 'Kids'],
      }),
      importLibrary: async () => ({ ...report, teamsAdded: ['Youth', 'Kids'] }),
    })
    await choose(element, 'church-b')
    await waitUntil(() => element._pending !== null, 'the file to be read')
    await element.updateComplete
    const pending = must(row(element, 'church-b').querySelector('.pending')).textContent
    expect(pending).to.contain("The file holds the church's 2 teams")
    expect(pending).to.contain('The church does not have Youth and Kids, so they will be added')
    expect(pending).to.contain("goes to Sunday Worship, the church's default team")
    press(element, 'church-b', '.import-go')
    await waitUntil(() => element._said['church-b'], 'the import')
    await element.updateComplete
    expect(row(element, 'church-b').querySelector('[role="status"]')?.textContent).to.contain(
      'Teams added: Youth and Kids.'
    )
  })

  it('says what a church’s export holds, for whoever may make one, and nothing of it for Personal', async () => {
    const element = await open()
    expect(row(element, 'church-b').querySelector('.note')?.textContent).to.contain(
      'email addresses'
    )
    expect(row(element, 'personal').querySelector('.note')).to.equal(null)
  })

  it('says nothing of a team for a Personal library, and forgets the file when told to', async () => {
    const element = await open()
    await choose(element, 'personal')
    await waitUntil(() => element._pending !== null, 'the file to be read')
    await element.updateComplete
    expect(must(row(element, 'personal').querySelector('.pending')).textContent).to.not.contain(
      'default team'
    )
    press(element, 'personal', '.import-cancel')
    await element.updateComplete
    expect(element._pending).to.equal(null)
    expect(row(element, 'personal').querySelector('.pending')).to.equal(null)
  })

  it('does nothing when no file is chosen', async () => {
    const element = await open()
    const input = must(
      row(element, 'personal').querySelector<HTMLInputElement>('input[type="file"]')
    )
    input.dispatchEvent(new Event('change'))
    await element.updateComplete
    expect(element._pending).to.equal(null)
  })

  it('says when the file could not be read, and when the person may not import there', async () => {
    const unreadable = await open({
      readFile: async () => {
        throw new Error('not a zip')
      },
    })
    await choose(unreadable, 'personal')
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    expect(shownToast()?.message).to.contain('read that file')
    expect(unreadable._pending).to.equal(null)
    clearToasts()

    const refused = await open({
      importPlan: async () => {
        throw new Error('Only an admin of the church imports into its library.')
      },
    })
    await choose(refused, 'church-b')
    await waitUntil(() => shownToast()?.kind === 'error', 'the refusal')
    expect(refused._pending).to.equal(null)
  })

  it('says when the import could not be made, and keeps the file to try again', async () => {
    const element = await open({
      importLibrary: async () => {
        throw new Error('disk full')
      },
    })
    await choose(element, 'personal')
    await waitUntil(() => element._pending !== null, 'the file to be read')
    await element.updateComplete
    press(element, 'personal', '.import-go')
    await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    expect(shownToast()?.message).to.contain('could not be made')
    expect(element._pending).to.not.equal(null)
    expect(element._working).to.equal(null)
  })

  it('does not start a second import while one is being made', async () => {
    let release: (() => void) | undefined
    let started = 0
    const element = await open({
      importLibrary: () =>
        new Promise(resolve => {
          started++
          release = () => resolve(report)
        }),
    })
    await choose(element, 'personal')
    await waitUntil(() => element._pending !== null, 'the file to be read')
    await element.updateComplete
    press(element, 'personal', '.import-go')
    await waitUntil(() => started === 1, 'the import')
    await element._import()
    expect(started).to.equal(1)
    release?.()
    await waitUntil(() => element._working === null, 'the import to finish')
  })

  describe('and the people of a church’s file', () => {
    const people: ImportInvite[] = [
      {
        email: 'pat@example.com',
        name: 'Pat',
        role: 'admin',
        teamIds: ['t1', 't2'],
        teamNames: ['Sunday', 'Youth'],
      },
      {
        email: 'lee@example.com',
        name: null,
        role: 'reader',
        teamIds: ['t1'],
        teamNames: ['Sunday'],
      },
    ]
    async function imported(
      over: Partial<Pick<DeviceData, 'inviteMember' | 'copyText'>> = {},
      result = { toInvite: people, peopleChecked: true }
    ) {
      const element = await open({ importLibrary: async () => ({ ...report, ...result }) })
      Object.assign(element, over)
      await choose(element, 'church-b')
      await waitUntil(() => element._pending !== null, 'the file to be read')
      await element.updateComplete
      press(element, 'church-b', '.import-go')
      await waitUntil(() => element._people['church-b'], 'the import')
      await element.updateComplete
      return element
    }
    const invite = (element: DeviceData, email: string) =>
      row(element, 'church-b').querySelector<HTMLElement>(`[data-invite-email="${email}"]`)

    it('are listed with their role and teams, and nothing is sent until Invite is pressed', async () => {
      const sent: string[] = []
      const element = await imported({
        inviteMember: async (churchId, person) => {
          sent.push(`${churchId} ${person.email}`)
          return { code: 'KXR7M2QD', expiresAt: 'x', emailed: true }
        },
      })
      expect(sent).to.deep.equal([])
      const pat = must(invite(element, 'pat@example.com'))
      expect(pat.textContent).to.contain('Pat')
      expect(pat.textContent).to.contain('Admin · Sunday and Youth')
      // (a person with no name is shown by address)
      expect(
        must(invite(element, 'lee@example.com')).querySelector('.name')?.textContent?.trim()
      ).to.equal('lee@example.com')
      expect(row(element, 'church-b').textContent).to.contain(
        'Nothing is sent until you press Invite'
      )
      expect(pat.querySelector('.invite')?.getAttribute('aria-label')).to.equal(
        'Invite pat@example.com'
      )

      must(pat.querySelector<HTMLButtonElement>('.invite')).click()
      await waitUntil(() => element._people['church-b'].done['pat@example.com'], 'the invitation')
      await element.updateComplete
      expect(sent).to.deep.equal(['b pat@example.com'])
      expect(pat.querySelector('[role="status"]')?.textContent).to.contain(
        'We have emailed the invite to pat@example.com'
      )
      expect(pat.querySelector('.invite')).to.equal(null)
      // (the other has not been invited)
      expect(invite(element, 'lee@example.com')?.querySelector('.invite')).to.exist
    })

    it('hands the link over when the invitation could not be emailed, to copy', async () => {
      const copied: string[] = []
      const element = await imported({
        inviteMember: async () => ({ code: 'KXR7M2QD', expiresAt: 'x', emailed: false }),
        copyText: async text => void copied.push(text),
      })
      must(invite(element, 'lee@example.com')?.querySelector<HTMLButtonElement>('.invite')).click()
      await waitUntil(() => element._people['church-b'].done['lee@example.com'], 'the invitation')
      await element.updateComplete
      const lee = must(invite(element, 'lee@example.com'))
      expect(lee.querySelector('[role="status"]')?.textContent).to.contain('could not be emailed')
      const link = must(lee.querySelector<HTMLInputElement>('input.link')).value
      expect(link).to.contain('/join/')
      must(lee.querySelector<HTMLButtonElement>('.copy')).click()
      await waitUntil(() => copied.length === 1, 'the link to be copied')
      expect(copied[0]).to.equal(link)
      expect(shownToast()?.message).to.contain('copied')
      clearToasts()
      element.copyText = async () => {
        throw new Error('clipboard unavailable')
      }
      must(lee.querySelector<HTMLButtonElement>('.copy')).click()
      await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
    })

    it('makes the invitation as the church’s page does, and copies to the clipboard, when no others are given', async () => {
      const element = await imported()
      const original = churchClient.invite
      const asked: unknown[][] = []
      churchClient.invite = (async (...args: unknown[]) => {
        asked.push(args)
        return { code: 'KXR7M2QD', expiresAt: 'x', emailed: true }
      }) as typeof churchClient.invite
      const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
      const written: string[] = []
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text: string) => void written.push(text) },
      })
      try {
        await element.inviteMember('b', people[0])
        await element.copyText('a link')
      } finally {
        churchClient.invite = original
        if (previous) Object.defineProperty(navigator, 'clipboard', previous)
        else Reflect.deleteProperty(navigator, 'clipboard')
      }
      expect(asked).to.deep.equal([['b', ['t1', 't2'], 'pat@example.com', 'admin']])
      expect(written).to.deep.equal(['a link'])
    })

    it('says when an invitation could not be made, and leaves its button', async () => {
      const element = await imported({
        inviteMember: async () => {
          throw new Error('too many invitations')
        },
      })
      must(invite(element, 'pat@example.com')?.querySelector<HTMLButtonElement>('.invite')).click()
      await waitUntil(() => shownToast()?.kind === 'error', 'the failure')
      expect(shownToast()?.message).to.contain('could not be made')
      await element.updateComplete
      expect(element._inviting).to.equal(null)
      expect(
        invite(element, 'pat@example.com')?.querySelector<HTMLButtonElement>('.invite')?.disabled
      ).to.equal(false)
    })

    it('has one invitation made at a time, and none for a library that is not a church’s', async () => {
      let release: (() => void) | undefined
      let started = 0
      const element = await imported({
        inviteMember: () =>
          new Promise(resolve => {
            started++
            release = () => resolve({ code: 'KXR7M2QD', expiresAt: 'x', emailed: true })
          }),
      })
      must(invite(element, 'pat@example.com')?.querySelector<HTMLButtonElement>('.invite')).click()
      await waitUntil(() => started === 1, 'the first invitation')
      await element.updateComplete
      expect(
        invite(element, 'lee@example.com')?.querySelector<HTMLButtonElement>('.invite')?.disabled
      ).to.equal(true)
      await element._invite((await element.libraries())[2], people[1])
      expect(started).to.equal(1)
      release?.()
      await waitUntil(() => element._inviting === null, 'the invitation to finish')
      // (a library with no church, or no people listed for it, has nothing to invite to)
      await element._invite((await element.libraries())[0], people[0])
      expect(started).to.equal(1)
    })

    it('are not listed when there are none to invite, and the page says so when the church’s own could not be checked', async () => {
      const none = await imported({}, { toInvite: [], peopleChecked: true })
      expect(row(none, 'church-b').querySelector('.people')).to.equal(null)
      expect(row(none, 'church-b').querySelector('.people-unchecked')).to.equal(null)
      const unchecked = await imported({}, { toInvite: [], peopleChecked: false })
      expect(row(unchecked, 'church-b').querySelector('.people-unchecked')?.textContent).to.contain(
        'could not be checked'
      )
    })
  })
})
