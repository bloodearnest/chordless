/** Whether songs that were just imported are to go in a setlist (src/components/saved-songs.ts), over a real library on this device */
import { expect, fixture, html } from '@open-wc/testing'
import { KeyChangeEvent } from '../src/components/key-selector.ts'
import { type NewSetlistDialog, NewSetlistEvent } from '../src/components/new-setlist-dialog.ts'
import type { SavedSongsPage } from '../src/components/saved-songs.ts'
import '../src/components/saved-songs.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { addToSetlist } from '../src/js/import/save-waiting.ts'
import type { SavedSong } from '../src/js/import/saved-songs.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { chartText } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('saved-songs', () => {
  let spaceId: string
  let db: ChordlessDB
  let visited: [string, unknown][]

  beforeEach(async () => {
    spaceId = (await createSpace(`Saved ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
    visited = []
    setRouter({
      navigate: async (url: string, options: unknown) => {
        visited.push([url, options])
        return true
      },
    } as never)
  })

  afterEach(async () => {
    setRouter(null as never)
    await deleteSpace(spaceId)
    await clearToasts()
  })

  const song = async (title: string, chart = chartText(title)) =>
    createSong(chart, { importSource: 'file' }, db)

  const setlistOn = async (date: string, name = '') => {
    const setlist = createSetlist({ date, name } as never)
    await db.addSetlist(setlist)
    return setlist.id
  }

  const inSetlist = async (id: string) =>
    must(await db.getSetlist(id)).songs.map(({ songUuid, key, order }) => [songUuid, key, order])

  /** The question, once it is asked, with this many songs on the list still */
  async function ask(saved: SavedSong[], waiting: number | Error = 0) {
    const element = document.createElement('saved-songs') as SavedSongsPage
    element.api = {
      list: async () => {
        if (waiting instanceof Error) throw waiting
        return Array.from({ length: waiting }) as never
      },
    }
    element.spaceId = spaceId
    element.saved = saved
    await fixture(html`<div style="height: 600px; display: flex">${element}</div>`)
    await waitUntil(() => element._songs || visited.length, 'It was not asked')
    await element.updateComplete
    const root = must(element.shadowRoot)
    const $ = (selector: string) => must(root.querySelector<HTMLElement>(selector))
    return {
      element,
      $,
      all: (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)],
      text: () => must(root.textContent).replace(/\s+/g, ' '),
      choose: async (id: string) => {
        const select = $('.setlist') as HTMLSelectElement
        select.value = id
        select.dispatchEvent(new Event('change'))
        await element.updateComplete
      },
      /** Press a button, and wait until it goes somewhere */
      go: async (selector: string) => {
        $(selector).click()
        await waitUntil(() => visited.length, 'It went nowhere')
      },
    }
  }

  it('adds one song to the next setlist, in the key it came with', async () => {
    const [later, next, past] = [
      await setlistOn('2099-02-01', 'Later'),
      await setlistOn('2099-01-04'),
      await setlistOn('2020-01-05'),
    ]
    const { uuid } = await song('One')
    const { text, element, all, go } = await ask([{ uuid, key: 'D' }])
    expect(text()).to.contain('One is in your library.')
    expect(text()).to.contain('Do you want to add it to a setlist?')
    expect(all('input')).to.have.length(0)
    expect(element._setlistId).to.equal(next)
    await go('.add')
    // (Back is then the list of songs, and not this question again)
    expect(visited).to.deep.equal([[`/setlist/${next}`, { replace: true }]])
    expect(await inSetlist(next)).to.deep.equal([[uuid, 'D', 0]])
    expect([...(await inSetlist(later)), ...(await inSetlist(past))]).to.have.length(0)
  })

  it('adds those that are ticked, in order, each in its key', async () => {
    const id = await setlistOn('2099-01-04')
    const songs = [await song('A'), await song('B'), await song('C')]
    const { text, all, $, element, go } = await ask(songs.map(({ uuid }) => ({ uuid, key: null })))
    expect(text()).to.contain('3 songs are in your library.')
    expect(text()).to.contain('Do you want to add them to a setlist?')
    const ticks = all('input') as HTMLInputElement[]
    expect(ticks.map(({ checked }) => checked)).to.deep.equal([true, true, true])
    must(all('key-selector')[2]).dispatchEvent(new KeyChangeEvent('E'))
    for (const tick of ticks) tick.click()
    await element.updateComplete
    expect(($('.add') as HTMLButtonElement).disabled, 'there is none to add').to.equal(true)
    must(ticks[0]).click()
    must(ticks[2]).click()
    await element.updateComplete
    await go('.add')
    expect(await inSetlist(id)).to.deep.equal([
      [must(songs[0]).uuid, 'C', 0],
      [must(songs[2]).uuid, 'E', 1],
    ])
  })

  it('says which the setlist has already, and does not add them twice unless told to', async () => {
    const [full, empty] = [await setlistOn('2099-01-04'), await setlistOn('2099-01-11')]
    const [one, two] = [await song('Had'), await song('New')]
    await addToSetlist(db, full, [{ song: one, key: 'C' }])
    const saved = [one, two].map(({ uuid }) => ({ uuid, key: null }))
    const { text, all, choose, element, go } = await ask(saved)
    const ticked = () => (all('input') as HTMLInputElement[]).map(({ checked }) => checked)
    expect(text()).to.contain('Already in this setlist')
    expect(ticked()).to.deep.equal([false, true])
    await choose(empty)
    expect(text()).to.not.contain('Already in this setlist')
    expect(ticked()).to.deep.equal([true, true])
    await choose(full)
    must(all('input')[0]).click()
    await element.updateComplete
    await go('.add')
    expect(await inSetlist(full)).to.have.length(3)
  })

  it('makes a new setlist for them, which is what is offered where none is to come', async () => {
    await setlistOn('2020-01-05')
    const { uuid } = await song('Early')
    const { $, element } = await ask([{ uuid, key: null }])
    expect(element._setlistId).to.equal('new')
    $('.add').click()
    const dialog = $('new-setlist-dialog') as NewSetlistDialog
    await waitUntil(() => dialog._details, 'It did not ask')
    dialog.close()
    // (a church's team is led by its worship leaders, and not by a name in words)
    expect(dialog.allowOtherLeader).to.equal(true)
    element._space = { ...must(element._space), team: { id: 't', churchId: 'c' } as never }
    await element.updateComplete
    expect(dialog.allowOtherLeader).to.equal(false)
    const setlist = createSetlist({ date: '2027-01-03', name: 'Epiphany' } as never)
    dialog.dispatchEvent(new NewSetlistEvent(setlist))
    await waitUntil(() => visited.length)
    expect(must(visited[0])[0]).to.equal(`/setlist/${setlist.id}`)
    expect(must(await db.getSetlist(setlist.id)).name).to.equal('Epiphany')
    expect(await inSetlist(setlist.id)).to.deep.equal([[uuid, 'C', 0]])
  })

  it('goes back to the songs that wait still, or to what was imported', async () => {
    const saved = [await song('P'), await song('Q')].map(({ uuid }) => ({ uuid, key: null }))
    const one = saved.slice(0, 1)
    for (const [songs, waiting, to] of [
      [one, 2, '/import-song'],
      [one, 0, `/songs/${must(one[0]).uuid}`],
      [saved, 0, '/songs'],
      [saved, new Error('offline'), '/songs'],
    ] as const) {
      visited = []
      await (await ask([...songs], waiting)).go('.leave')
      expect(visited).to.deep.equal([[to, { replace: true }]])
    }
  })

  it('says when they could not be added, with a way to try again that adds them once', async () => {
    const id = await setlistOn('2099-01-04')
    const { uuid } = await song('Lost')
    const { $ } = await ask([{ uuid, key: null }])
    const proto = Object.getPrototypeOf(db)
    const { updateSetlist } = proto
    proto.updateSetlist = async () => {
      throw new Error('disk full')
    }
    try {
      $('.add').click()
      await waitUntil(() => shownToast())
    } finally {
      proto.updateSetlist = updateSetlist
    }
    expect(must(shownToast()).message).to.equal("Couldn't add to the setlist.")
    expect(visited).to.have.length(0)
    must(must(shownToast()).action).run()
    await waitUntil(() => visited.length)
    expect(await inSetlist(id)).to.have.length(1)
  })

  it('does not lose the songs of a setlist that has gone meanwhile', async () => {
    const id = await setlistOn('2099-01-04')
    const { uuid } = await song('Too late')
    const { $ } = await ask([{ uuid, key: null }])
    await db.deleteSetlist(id)
    $('.add').click()
    await waitUntil(() => shownToast())
    expect(visited).to.have.length(0)
  })

  it('has no key to pick for a song that names none', async () => {
    const id = await setlistOn('2099-01-04')
    const { uuid } = await song('Keyless', '{title: Keyless}\n\nOnly words\n')
    const { all, go } = await ask([{ uuid, key: null }])
    expect(all('key-selector')).to.have.length(0)
    await go('.add')
    expect(await inSetlist(id)).to.deep.equal([[uuid, null, 0]])
  })

  it('takes nobody away from another page they went to before it was read', async () => {
    const element = document.createElement('saved-songs') as SavedSongsPage
    element.spaceId = spaceId
    element.saved = [{ uuid: 'gone', key: null }]
    document.body.append(element)
    element.remove()
    // (long enough for the library to have been read)
    await db.getSong('gone')
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(visited).to.have.length(0)
  })

  it('goes to the songs waiting where what it asks about has gone', async () => {
    await ask([{ uuid: 'gone', key: null }])
    expect(visited).to.deep.equal([['/import-song', { replace: true }]])
    visited = []
    const { uuid } = await song('Here')
    const element = document.createElement('saved-songs') as SavedSongsPage
    element.spaceId = 'no-such-space'
    element.saved = [{ uuid, key: null }]
    await fixture(html`<div>${element}</div>`)
    await waitUntil(() => visited.length)
    expect(must(visited[0])[0]).to.equal('/import-song')
  })
})
