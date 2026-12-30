/** The songs waiting to be imported, and the ways to add to them (src/components/import-queue.ts), with a stand-in for the Worker's calls */
import { expect, fixture, html } from '@open-wc/testing'
import type { ChartMatch } from '../src/components/chart-match.ts'
import type { ImportQueue } from '../src/components/import-queue.ts'
import '../src/components/import-queue.ts'
import { TeamError } from '../src/js/account/worker-call.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { openSpace } from '../src/js/db.ts'
import { parseChartText } from '../src/js/import/email-setlist.ts'
import { offerIncoming } from '../src/js/import/incoming-songs.ts'
import { previewImport } from '../src/js/import/preview-import.ts'
import { nothingAsked, saveWaiting } from '../src/js/import/save-waiting.ts'
import type { SongFileToAdd, WaitingImport } from '../src/js/import/song-imports.ts'
import { NoStagingError } from '../src/js/import/stage-pdf.ts'
import { WaitingImportsEvent } from '../src/js/import/waiting-imports.ts'
import type { WaitingSong } from '../src/js/import/waiting-song.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { UserError } from '../src/js/utils/errors.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { waiting } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const song = (id: string, over: Partial<WaitingSong> = {}): WaitingSong => ({
  id,
  version: 1,
  createdAt: '',
  expiresAt: '',
  title: `Song ${id}`,
  ccli: '7115744',
  songSelect: true,
  pickedKey: null,
  lacks: [],
  chart: { key: 'G', name: null },
  sheet: { key: 'G', name: null },
  ...over,
})

/** The Worker's calls, over a list in memory: a file goes to the song it names, or is a new one's */
function fakeApi(songs: WaitingSong[] = []) {
  const api = {
    songs,
    added: [] as SongFileToAdd[],
    removed: [] as string[],
    failing: null as Error | null,
    async list() {
      if (api.failing) throw api.failing
      return [...api.songs]
    },
    async get(): Promise<never> {
      throw new Error('No song is opened in these tests')
    },
    async add(file: SongFileToAdd) {
      if (api.failing) throw api.failing
      api.added.push(file)
      const before = api.songs.find(({ id }) => id === file.into)
      const taken = {
        ...(before ?? song(`new-${api.added.length}`, { chart: null, sheet: null })),
        version: (before?.version ?? 0) + 1,
        [file.part]: { key: 'G', name: file.name ?? null },
      }
      api.songs = before
        ? api.songs.map(each => (each === before ? taken : each))
        : [taken, ...api.songs]
      return taken
    },
    async markOwn(id: string) {
      if (api.failing) throw api.failing
      const own = { ...must(api.songs.find(each => each.id === id)), songSelect: false }
      own.version++
      api.songs = api.songs.map(each => (each.id === id ? own : each))
      return own
    },
    async remove(id: string) {
      if (api.failing) throw api.failing
      api.removed.push(id)
      api.songs = api.songs.filter(each => each.id !== id)
    },
  }
  return api
}

async function queue(songs: WaitingSong[] = [], signedIn = true) {
  const api = fakeApi(songs)
  const element = document.createElement('import-queue') as ImportQueue
  element.api = api
  element.signedIn = async () => signedIn
  await fixture(html`<div>${element}</div>`)
  await waitUntil(() => element._songs || !element._signedIn, 'The list was not read')
  await element.updateComplete
  const root = must(element.shadowRoot)
  return {
    element,
    api,
    all: (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)],
    $: (selector: string) => must(root.querySelector<HTMLElement>(selector)),
    text: async () => {
      await element.updateComplete
      return must(root.textContent).replace(/\s+/g, ' ')
    },
    /** Choose files with a file input, as a person does */
    choose: (input: HTMLElement, files: File[]) => {
      const data = new DataTransfer()
      for (const file of files) data.items.add(file)
      ;(input as HTMLInputElement).files = data.files
      input.dispatchEvent(new Event('change'))
    },
    idle: () => waitUntil(() => !element._adding, 'It is still adding'),
  }
}

const cho = (name: string, text = '[G]Hello') => new File([text], name)
const pdf = (name: string) => new File(['%PDF-'], name, { type: 'application/pdf' })

describe('import-queue', () => {
  let visited: string[]

  beforeEach(() => {
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    } as never)
  })

  afterEach(async () => {
    setRouter(null as never)
    await clearToasts()
  })

  it('lists those that need something apart from those that are ready, and says what each needs', async () => {
    const { all, text } = await queue([
      song('1', { sheet: null }),
      song('2', { chart: null, title: 'Way Maker' }),
      song('3', { sheet: { key: 'A', name: null } }),
      song('4'),
      song('5', { songSelect: false, sheet: null, chart: { key: null, name: null } }),
    ])
    expect(all('.needing li').map(li => li.dataset.id)).to.deep.equal(['1', '2', '3'])
    expect(all('.ready li').map(li => li.dataset.id)).to.deep.equal(['4', '5'])
    const said = await text()
    expect(said).to.contain('Need something first (3)')
    expect(said).to.contain('Ready to import (2)')
    expect(said).to.contain('Needs its lead sheet')
    expect(said).to.contain('Needs its ChordPro')
    expect(said).to.contain('The ChordPro is in G and the lead sheet in A.')
    expect(must(all('[data-id="4"] .quiet')[0]).textContent).to.equal(
      'ChordPro in G · Lead sheet in G'
    )
    expect(must(all('[data-id="5"] .quiet')[0]).textContent).to.equal('ChordPro')
    // (what it needs is got from its page on SongSelect)
    expect(all('.needing a').map(a => a.getAttribute('href'))[1]).to.equal(
      'https://songselect.ccli.com/songs/7115744'
    )
    expect(all('.ready .add')).to.have.length(0)
    // (why both are needed is said of those that lack one)
    expect(all('li:has(why-both)').map(li => li.dataset.id)).to.deep.equal(['1', '2'])
  })

  it('with none waiting, shows the ways to add songs', async () => {
    const { $, all, text } = await queue()
    expect(await text()).to.contain('Add songs')
    expect($('.other .files input')).to.not.equal(null)
    expect($('.from-songselect open-songselect').shadowRoot?.querySelector('a')?.href).to.equal(
      'https://songselect.ccli.com/'
    )
    expect(all('.more')).to.have.length(0)
  })

  it('adds a file to the song that needs it', async () => {
    const { $, api, choose, idle, all } = await queue([
      song('1', { sheet: null }),
      song('2', { chart: null, songSelect: false }),
    ])
    expect($('[data-id="1"] input').getAttribute('accept')).to.contain('.pdf')
    expect($('[data-id="1"] input').getAttribute('aria-label')).to.equal('Add lead sheet: Song 1')
    // (a ChordPro has no type of its own, so nothing is ruled out; and one of nobody's is not on SongSelect)
    expect($('[data-id="2"] input').hasAttribute('accept')).to.equal(false)
    expect(all('[data-id="2"] a')).to.have.length(0)
    choose($('[data-id="1"] input'), [pdf('sheet.pdf')])
    await idle()
    expect(must(api.added[0])).to.include({ part: 'sheet', into: '1', name: 'sheet.pdf' })
    expect(all('.ready li').map(li => li.dataset.id)).to.deep.equal(['1'])
    choose($('[data-id="2"] input'), [])
    expect(api.added).to.have.length(1)
  })

  it('sends the charts before the lead sheets, and says what is not a song', async () => {
    const { $, api, choose, idle, text, element } = await queue()
    choose($('.other .files input'), [
      pdf('b.pdf'),
      cho('b.cho'),
      new File(['x'], 'photo.png', { type: 'image/png' }),
      cho('a.cho'),
      new File(['{}'], 'manifest.json'),
    ])
    await element.updateComplete
    expect(await text()).to.contain('Reading file 1 of 3')
    await idle()
    expect(api.added.map(({ part }) => part)).to.deep.equal(['chart', 'chart', 'sheet'])
    const said = await text()
    expect(said).to.contain('photo.png: This is not a ChordPro chart or a PDF.')
    expect(said).to.contain('manifest.json: This is not a ChordPro chart or a PDF.')
    expect(said).to.contain('Need something first')

    // (only files that are no songs: nothing is sent, and it does not go on saying that it is)
    choose($('.other .files input'), [new File(['x'], 'other.png', { type: 'image/png' })])
    expect(element._adding).to.equal(null)
    expect(await text()).to.not.contain('photo.png')
  })

  it('says why a file was not taken, in the Worker’s words or its own, and goes on with the rest', async () => {
    const { api, element, text, idle } = await queue()
    api.failing = new UserError('That PDF has no lead sheet in it that can be read')
    await element.addFiles([pdf('chords.pdf')])
    api.failing = null
    await element.load()
    expect(await text()).to.contain('chords.pdf: That PDF has no lead sheet in it that can be read')
    const unreadable = cho('gone.cho')
    unreadable.text = async () => {
      throw new Error('NotReadableError')
    }
    await element.addFiles([unreadable, cho('fine.cho')])
    await idle()
    expect(await text()).to.contain('gone.cho: It could not be sent to Chordless. Try again.')
    expect(api.added.map(({ name }) => name)).to.deep.equal(['fine.cho'])
  })

  it('asks first whether they are from SongSelect, whose songs need both files, and says why', async () => {
    const { $, all, api, choose, idle } = await queue()
    const [songSelect, other] = all('.way') as [HTMLDetailsElement, HTMLDetailsElement]
    expect([songSelect.open, other.open]).to.deep.equal([false, false])
    must(songSelect.querySelector('summary')).click()
    expect(Boolean(songSelect.querySelector('why-both'))).to.equal(true)
    expect(Boolean(other.querySelector('why-both'))).to.equal(false)
    must(other.querySelector('summary')).click()
    await waitUntil(() => !songSelect.open, 'Both are open')
    // (it is said to be SongSelect's though nothing in the file does. Of any other the Worker goes by the file)
    choose($('.from-songselect .files input'), [cho('theirs.cho')])
    await idle()
    choose($('.other .files input'), [cho('ours.cho')])
    await idle()
    expect(api.added.map(({ name, songSelect }) => [name, songSelect])).to.deep.equal([
      ['theirs.cho', {}],
      ['ours.cho', undefined],
    ])
  })

  it('adds pasted text, and nothing for none', async () => {
    const { $, api, idle } = await queue()
    const area = $('#paste') as HTMLTextAreaElement
    area.value = '  '
    $('.paste').click()
    area.value = '{title: Mine}\n[G]Hello'
    $('.paste').click()
    await idle()
    expect(api.added).to.have.length(1)
    expect(must(api.added[0])).to.include({ part: 'chart', content: '{title: Mine}\n[G]Hello' })
    expect(area.value).to.equal('')
  })

  it('takes a song from the bookmarklet, its lead sheet into the same song', async () => {
    const { api, element, idle, text } = await queue()
    const fromSongSelect = (data: unknown, origin = 'https://songselect.ccli.com') =>
      window.dispatchEvent(new MessageEvent('message', { origin, data }))
    const leadSheet = new ArrayBuffer(8)
    const metadata = { title: 'Holy', ccliNumber: '7115744', pickedKey: 'A' }
    const data = { chordproText: '[G]Holy', metadata, leadSheet }
    fromSongSelect({ type: 'CHORDLESS_IMPORT', data }, 'https://elsewhere.example')
    expect(element._adding).to.equal(null)
    fromSongSelect({ type: 'CHORDLESS_IMPORT', data })
    await idle()
    const songSelect = { title: 'Holy', ccli: '7115744', pickedKey: 'A' }
    expect(api.added).to.deep.equal([
      { part: 'chart', content: '[G]Holy', songSelect },
      { part: 'sheet', content: leadSheet, into: 'new-1', songSelect },
    ])

    // One SongSelect has only the lyrics of is made into a chart, and one with nothing is refused by the Worker
    const lyrics = [{ partLabel: 'Verse 1', lyrics: 'Words here' }]
    const songDetails = { title: 'Only words', ccliSongNumber: '9', lyrics }
    fromSongSelect({ type: 'CHORDLESS_IMPORT', data: { songDetails } })
    await idle()
    expect(must(api.added[2]).content).to.contain('Words here')
    fromSongSelect({ type: 'CHORDLESS_IMPORT', data: {} })
    await idle()
    expect(must(api.added[3]).content).to.equal('')

    fromSongSelect({ type: 'CHORDLESS_IMPORT_FAILED', data: { message: 'no' } })
    expect(await text()).to.contain('The song from SongSelect: Import from SongSelect failed.')
    fromSongSelect({ type: 'SOMETHING_ELSE' })
    fromSongSelect(undefined)
  })

  it('goes straight to the steps of a song from the bookmarklet, unless there is something to see here first', async () => {
    const { element, api, all, text } = await queue()
    const metadata = { title: 'Holy', ccliNumber: '7115744', pickedKey: 'A' }
    const whole = { chordproText: '[G]Holy', metadata, leadSheet: new ArrayBuffer(8) }
    expect(all('.way')).to.have.length(2)
    const sending = element.addFromSongSelect(whole)
    await element.updateComplete
    expect(all('.way'), 'it asks how to add one').to.have.length(0)
    await sending
    expect(visited).to.deep.equal(['/import-song/new-1'])
    // (it is there to come back to)
    expect(await text()).to.contain('Ready to import (1)')

    // One with no lead sheet, one from an old bookmark, one that was not taken, and one the person did not wait for
    await element.addFromSongSelect({ chordproText: '[G]x', metadata })
    await element.addFromSongSelect({ ...whole, metadata: { title: 'Old' } })
    api.failing = new UserError('no')
    await element.addFromSongSelect(whole)
    api.failing = null
    const left = element.addFromSongSelect(whole)
    element.remove()
    await left
    expect(visited).to.have.length(1)
  })

  it('says when a bookmark is an old one, and keeps what a newer one found SongSelect does not have', async () => {
    const { element, api, text } = await queue()
    await element.addFromSongSelect({ chordproText: '[G]x', metadata: { title: 'Old' } })
    expect(await text()).to.contain('Your SongSelect bookmark is an old one')
    const metadata = { title: 'New', pickedKey: null, lacks: ['sheet' as const] }
    await element.addFromSongSelect({ chordproText: '[G]x', metadata })
    expect(await text()).to.not.contain('Your SongSelect bookmark is an old one')
    expect(must(api.added[1]).songSelect?.lacks).to.deep.equal(['sheet'])
  })

  it('looks in the library for the song of a PDF that is a chart and no lead sheet', async () => {
    const { element, api, $, all, text } = await queue([song('1', { sheet: null })])
    api.failing = new TeamError('That PDF has no lead sheet in it that can be read', 422)
    element.stage = async (_space, _pdf, name) => ({
      stageId: 's',
      score: null,
      chart: parseChartText('Nobody Has This One\nKey - D', name),
    })
    await element.addFiles([pdf('Nobody Has This One-chords-D.pdf')])
    await element.updateComplete
    const match = $('chart-match') as ChartMatch
    await match.updateComplete
    expect(must(match.shadowRoot).textContent).to.contain(
      'Not in your library: Nobody Has This One'
    )
    expect(await text()).to.not.contain('Not added')
    // One that was to be a song's lead sheet is refused, with why; and so is one that cannot be read
    await element.addFiles([pdf('chords.pdf')], { into: '1' })
    expect(await text()).to.contain('chords.pdf: That PDF has no lead sheet in it that can be read')
    // (a library that is on this device alone has no one to read it: it goes by its file's name)
    element.stage = async () => {
      throw new NoStagingError()
    }
    await element.addFiles([pdf('By Its Name-chords-D.pdf')])
    await element.updateComplete
    const [, byName] = all('chart-match') as ChartMatch[]
    expect(must(byName).chart?.song.title).to.equal('By Its Name')
    element.stage = async () => {
      throw new Error('down')
    }
    await element.addFiles([pdf('other.pdf')])
    expect(await text()).to.contain('other.pdf: That PDF has no lead sheet')
    expect(all('chart-match')).to.have.length(2)
  })

  it('tells the bookmarklet’s page that it is ready, if there is one still', async () => {
    const told: unknown[] = []
    const opener = (postMessage: (...args: unknown[]) => void) =>
      Object.defineProperty(window, 'opener', { configurable: true, value: { postMessage } })
    try {
      opener((...args) => told.push(args))
      await queue()
      expect(told).to.deep.equal([[{ type: 'CHORDLESS_READY' }, 'https://songselect.ccli.com']])
      opener(() => {
        throw new DOMException('gone')
      })
      const { element } = await queue()
      expect(element._songs).to.deep.equal([])
    } finally {
      Object.defineProperty(window, 'opener', { configurable: true, value: null })
    }
  })

  it('takes a song that comes before the list is known, and has what waited before it too', async () => {
    const { api, element, text } = await queue([song('1')])
    element._songs = null
    const { add } = api
    let send: (() => void) | undefined
    api.add = async file => {
      await new Promise<void>(resolve => {
        send = resolve
      })
      return add(file)
    }
    const adding = element.addText('[G]New', 'New')
    await waitUntil(() => element._adding)
    await element.load()
    expect(element._songs, 'the list waits for the file').to.equal(null)
    expect(await text()).to.contain('Reading the song…')
    await waitUntil(() => send)
    must(send)()
    await adding
    expect(must(element._songs as WaitingSong[] | null).map(({ id }) => id)).to.deep.equal([
      'new-1',
      '1',
    ])
  })

  it('takes what is shared to the app or opened with it', async () => {
    const { api, idle } = await queue()
    offerIncoming({ files: [cho('shared.cho')], text: '' })
    await waitUntil(() => api.added.length === 1)
    offerIncoming({ files: [], text: '[G]Shared words' })
    await waitUntil(() => api.added.length === 2)
    await idle()
    expect(must(api.added[1]).name).to.equal('Shared text')
  })

  it('removes a song when it is told twice, and keeps it if that was a mistake', async () => {
    const { $, api, all, element } = await queue([song('1'), song('2')])
    $('[data-id="1"] .remove').click()
    await element.updateComplete
    $('[data-id="1"] .keep').click()
    await element.updateComplete
    expect(api.removed).to.deep.equal([])
    $('[data-id="1"] .remove').click()
    await element.updateComplete
    $('[data-id="1"] .remove-now').click()
    await waitUntil(() => element._songs?.length === 1)
    await element.updateComplete
    expect(api.removed).to.deep.equal(['1'])
    expect(all('li').map(li => li.dataset.id)).to.deep.equal(['2'])
  })

  it('does not bring back a song removed while the list was being read', async () => {
    const { $, api, element } = await queue([song('1'), song('2')])
    const { list } = api
    let answer: (() => void) | undefined
    api.list = async () => {
      const old = await list()
      await new Promise<void>(resolve => {
        answer = resolve
      })
      return old
    }
    const reading = element.load()
    await waitUntil(() => answer)
    $('[data-id="1"] .remove').click()
    await element.updateComplete
    $('[data-id="1"] .remove-now').click()
    await waitUntil(() => element._songs?.length === 1)
    api.list = list
    must(answer)()
    await reading
    await waitUntil(() => element._songs)
    expect(element._songs?.map(({ id }) => id)).to.deep.equal(['2'])
  })

  it('says when a song could not be removed, with a way to try again', async () => {
    const { $, api, element } = await queue([song('1')])
    api.failing = new Error('down')
    $('[data-id="1"] .remove').click()
    await element.updateComplete
    $('[data-id="1"] .remove-now').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.contain("Couldn't remove Song 1")
    expect(element._songs).to.have.length(1)
    api.failing = null
    must(must(shownToast()).action).run()
    await waitUntil(() => element._songs?.length === 0)
  })

  it('takes a song for an arrangement of one’s own when it is told so, which then needs no lead sheet', async () => {
    const { $, api, all, element } = await queue([
      song('1', { sheet: null }),
      song('2', { chart: null }),
    ])
    expect(all('.own'), 'only where a lead sheet is what it lacks').to.have.length(1)
    api.failing = new Error('down')
    $('.own').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.equal("Couldn't change Song 1.")
    api.failing = null
    must(must(shownToast()).action).run()
    await waitUntil(() => element._songs?.find(({ id }) => id === '1')?.songSelect === false)
    await element.updateComplete
    expect(all('.ready li').map(li => li.dataset.id)).to.deep.equal(['1'])
  })

  it('says when the list could not be read, and reads it when asked again', async () => {
    const { api, element, $, text } = await queue()
    api.failing = new UserError('Importing is not available')
    element._songs = null
    await element.load()
    expect(await text()).to.contain('Try again')
    expect($('status-message').getAttribute('message')).to.contain('Importing is not available')
    api.failing = null
    api.songs = [song('1')]
    $('status-message button').click()
    await waitUntil(() => element._songs?.length === 1)
    expect(element._failed).to.equal('')
  })

  it('says how many setlists from email wait, beside the way to them', async () => {
    const { text, $ } = await queue()
    expect($('.email a').getAttribute('href')).to.equal('/import-setlist')
    expect(await text()).to.contain('Forward')
    window.dispatchEvent(new WaitingImportsEvent([{ id: 'one' } as never, { id: 'two' } as never]))
    expect($('.email')).to.not.equal(null)
    expect(await text()).to.contain('2 waiting to be made')
  })

  it('keeps what is shared to the app for when the person has signed in', async () => {
    const { api } = await queue([], false)
    offerIncoming({ files: [cho('early.cho')], text: '' })
    await waitUntil(async () => true)
    expect(api.added).to.have.length(0)
    const signedIn = await queue()
    await waitUntil(() => signedIn.api.added.length === 1)
    expect(must(signedIn.api.added[0]).name).to.equal('early.cho')
  })

  it('asks a person who is not signed in to sign in', async () => {
    const { text, $ } = await queue([], false)
    expect(await text()).to.contain('Sign in to import songs.')
    expect($('a').getAttribute('href')).to.equal('/account')
  })

  it('is not for use offline, and reads the list again online and when the person comes back to it', async () => {
    const { api, element, all, text } = await queue()
    const online = (is: boolean) =>
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => is })
    try {
      online(false)
      window.dispatchEvent(new Event('offline'))
      expect(await text()).to.contain("You're offline.")
      api.songs = [song('1')]
      await element.load()
      expect(element._songs).to.have.length(0)
      online(true)
      window.dispatchEvent(new Event('online'))
      await waitUntil(() => element._songs?.length === 1)
    } finally {
      delete (navigator as { onLine?: unknown }).onLine
    }
    api.songs = [song('2'), song('1')]
    document.dispatchEvent(new Event('visibilitychange'))
    await waitUntil(() => element._songs?.length === 2)
    await element.updateComplete
    expect(all('li')).to.have.length(2)
  })

  it('does not put an older answer over a newer one', async () => {
    const { api, element } = await queue([song('1', { version: 5, title: 'Newest' })])
    api.add = async () => song('1', { version: 4, title: 'Older' })
    let shown = ''
    api.list = async () => {
      shown = must(element._songs?.[0]).title
      return []
    }
    await element.addText('[G]x', 'x')
    expect(shown).to.equal('Newest')
  })

  it('has nothing to ask for of SongSelect’s chord sheet PDF when the library has the song with its lead sheet', async () => {
    const before = getDefaultSpaceId()
    const space = await createSpace(`Queue ${crypto.randomUUID().slice(0, 8)}`)
    setDefaultSpaceId(space.id)
    try {
      const db = await openSpace(space.id)
      const read = await previewImport(waiting('Holy') as WaitingImport & { chordpro: string }, db)
      await saveWaiting(db, read, nothingAsked(read), undefined)
      const chart = { key: 'C', name: 'Holy.pdf' }
      const { element, all, text } = await queue([
        song('have', { title: 'Holy', ccli: null, songSelect: true, chart, sheet: null }),
        song('lack', { title: 'Other', ccli: null, songSelect: true, chart, sheet: null }),
      ])
      await waitUntil(() => element._have.size, 'It was not looked for')
      expect(await text()).to.contain('You already have this song')
      expect(all('.needing li').map(li => li.dataset.id)).to.deep.equal(['lack'])
      expect(all('.ready li').map(li => li.dataset.id)).to.deep.equal(['have'])
    } finally {
      await deleteSpace(space.id)
      setDefaultSpaceId(before)
    }
  })
})
