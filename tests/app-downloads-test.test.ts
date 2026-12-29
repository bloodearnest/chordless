/** The Downloads test page (src/components/app-downloads-test.ts), with the browser's own private folder in place of Downloads */
import { expect } from '@open-wc/testing'
import '../src/components/app-downloads-test.ts'
import type { AppDownloadsTest } from '../src/components/app-downloads-test.ts'
import {
  canPickFolder,
  clearReport,
  type Folder,
  forget,
  getKept,
  keep,
  lookFor,
  pickDownloads,
} from '../src/js/app/downloads-test.ts'
import { must } from './must.ts'
import { nothingFor, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('the Downloads test', () => {
  let page: AppDownloadsTest
  let folder: FileSystemDirectoryHandle
  let restore: (() => void)[]

  const put = async (name: string, text: string) => {
    const writing = await (await folder.getFileHandle(name, { create: true })).createWritable()
    await writing.write(text)
    await writing.close()
  }
  const open = async () => {
    page = document.createElement('app-downloads-test')
    page.pick = async () => folder as unknown as Folder
    document.body.append(page)
    await page.updateComplete
  }
  const $ = <T extends HTMLElement>(id: string) =>
    must(must(page.shadowRoot).querySelector<T>(`#downloads-test-${id}`))
  const report = () => page._report
  const says = (text: string) => waitUntil(() => report().includes(text), `it says "${text}"`)
  /** In place of one of an object's own for the test */
  const replace = (object: object, name: string, value: unknown) => {
    const had = Object.getOwnPropertyDescriptor(object, name)
    Object.defineProperty(object, name, { configurable: true, value })
    restore.push(() =>
      had
        ? Object.defineProperty(object, name, had)
        : void delete (object as Record<string, unknown>)[name]
    )
  }

  beforeEach(async () => {
    restore = []
    clearReport()
    await forget()
    const root = await navigator.storage.getDirectory()
    folder = await root.getDirectoryHandle(`downloads-${crypto.randomUUID()}`, { create: true })
    await put('bank statement.pdf', '%PDF-1.4')
  })

  afterEach(async () => {
    page?.remove()
    for (const undo of restore) undo()
    await forget()
    clearReport()
    await (await navigator.storage.getDirectory()).removeEntry(folder.name, { recursive: true })
  })

  it('finds what came while the person was on SongSelect, and names no file that is not a song’s', async () => {
    await open()
    expect(report()).to.contain('opened in a browser tab')
    $('choose').click()
    await says('1 files, listed')
    await page.updateComplete
    expect($('folder').textContent).to.contain(folder.name)

    const link = $<HTMLAnchorElement>('open')
    link.addEventListener('click', event => event.preventDefault())
    link.click()
    await waitUntil(async () => (await getKept())?.since, 'the time is kept')
    await folder.getDirectoryHandle('a folder', { create: true })
    await put('Living Hope.cho', '{title: Living Hope}')
    await put('Living Hope.pdf', '%PDF-1.7')
    await put('notes.txt', 'buy milk')
    await put('holiday.jpg', 'x')
    await put('mystery', 'x')

    document.dispatchEvent(new Event('visibilitychange'))
    await says('on coming back: permission granted')
    // (the statement too, by its time alone: it was put there a moment before)
    await says('6 new')
    expect(report()).to.match(/bank statement\.pdf: .* new by name: no, by time: yes/)
    expect(report()).to.match(
      /Living Hope\.cho: 20 bytes, [\d:]+, a song, new by name: yes, by time: yes/
    )
    expect(report()).to.match(/Living Hope\.pdf: .* a PDF/)
    expect(report()).to.match(/notes\.txt: .* text, not a song/)
    expect(report()).to.contain('another file (.jpg)')
    expect(report()).to.contain('another file (no ending)')
    expect(report()).not.to.contain('holiday')

    // (and the next time, those are what was there before)
    link.click()
    await waitUntil(async () => (await getKept())?.names.length === 6, 'they are kept')
  })

  it('knows a file by its time where its name was there before', async () => {
    // (a picture that was there is not looked at, whatever its time)
    await put('cat.jpg', 'x')
    const kept = { names: ['bank statement.pdf', 'cat.jpg'], since: null }
    const downloads = folder as unknown as Folder
    expect((await lookFor(downloads, kept)).fresh).to.deep.equal([])
    const { fresh } = await lookFor(downloads, { ...kept, since: Date.now() - 60_000 })
    expect(fresh).to.have.length(1)
    expect(fresh[0]).to.include({ name: 'bank statement.pdf', byName: false, byTime: true })
  })

  it('keeps the folder and the report for when it is opened again, until it is started again', async () => {
    await open()
    $('choose').click()
    await says('given')
    page.remove()
    await open()
    await says('on opening: permission granted')
    expect(report().match(/--- opened/g)).to.have.length(2)

    $('clear').click()
    await waitUntil(() => report() === '', 'it is empty')
    expect(await getKept()).to.equal(undefined)
  })

  it('is empty when it is started again in the middle of a look, whatever that finds', async () => {
    await keep({ folder: folder as unknown as Folder, names: [], seen: [], since: null })
    let found = (_: string) => {}
    let asked = false
    replace(FileSystemHandle.prototype, 'queryPermission', () => {
      asked = true
      return new Promise<string>(resolve => {
        found = resolve
      })
    })
    await open()
    await waitUntil(() => asked, 'the look to have begun')
    $('clear').click()
    await nothingFor()
    found('granted')
    await waitUntil(() => report() === '', 'it is empty')
    await nothingFor()
    expect(report()).to.equal('')
    expect(await getKept()).to.equal(undefined)
  })

  it('asks for the permission again only when pressed', async () => {
    await keep({ folder: folder as unknown as Folder, names: [], seen: [], since: null })
    let asked = 0
    replace(FileSystemHandle.prototype, 'queryPermission', async () => 'prompt')
    replace(FileSystemHandle.prototype, 'requestPermission', async () => {
      asked++
      return 'granted'
    })
    await open()
    await says('on opening: permission prompt')
    expect(asked).to.equal(0)
    $('look').click()
    await says('asked again: permission granted')
    await says('1 new')
    expect(asked).to.equal(1)
  })

  it('says what failed', async () => {
    await open()
    page.pick = async () => {
      throw new DOMException('Not that folder', 'AbortError')
    }
    $('choose').click()
    await says('choosing the folder: FAILED, AbortError: Not that folder')
    page.pick = () => Promise.reject('no reason')
    $('choose').click()
    await says('FAILED, no reason')

    await keep({ folder: folder as unknown as Folder, names: [], seen: [], since: null })
    replace(FileSystemHandle.prototype, 'queryPermission', async () => {
      throw new Error('gone')
    })
    $('look').click()
    await says('pressed Look now: FAILED, Error: gone')
  })

  it('says how it is opened, and looks once where coming back is said twice', async () => {
    replace(window, 'matchMedia', () => ({ matches: true }))
    replace(window, 'showDirectoryPicker', undefined)
    await keep({ folder: folder as unknown as Folder, names: [], seen: [], since: null })
    await open()
    expect(report()).to.contain('opened in the installed app, folder picker: no')
    await says('1 new')
    await Promise.all([page.look('first'), page.look('second')])
    expect(report()).to.contain('first: permission')
    expect(report()).not.to.contain('second')
  })

  it('opens SongSelect with no folder given, or with one that cannot be read back', async () => {
    await open()
    const link = $<HTMLAnchorElement>('open')
    link.addEventListener('click', event => event.preventDefault())
    link.click()
    await says('opened SongSelect')
    expect(await getKept()).to.equal(undefined)
    replace(indexedDB, 'open', () => {
      throw new Error('no storage')
    })
    link.click()
    await says('noting the time: FAILED, Error: no storage')
  })

  it('copies the report, or says why not', async () => {
    let copied = ''
    let refuse = true
    replace(navigator, 'clipboard', {
      writeText: async (text: string) => {
        if (refuse) throw new Error('not allowed')
        copied = text
      },
    })
    await open()
    $('copy').click()
    await says('copying: FAILED, Error: not allowed')
    refuse = false
    $('copy').click()
    await waitUntil(() => page._copied, 'it is copied')
    expect(copied).to.contain('--- opened')
  })

  it('asks the browser for the Downloads folder, where it has a picker', async () => {
    let asked: unknown
    replace(window, 'showDirectoryPicker', async (options: unknown) => {
      asked = options
      return folder
    })
    expect(canPickFolder()).to.equal(true)
    expect((await pickDownloads()).name).to.equal(folder.name)
    expect(asked).to.include({ startIn: 'downloads', mode: 'read' })

    replace(window, 'showDirectoryPicker', undefined)
    expect(canPickFolder()).to.equal(false)
    const refused = await pickDownloads().catch((error: Error) => error.message)
    expect(refused).to.equal('This browser has no folder picker')
  })
})
