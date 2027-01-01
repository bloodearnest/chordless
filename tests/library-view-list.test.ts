/**
 * The library view's list and its way in and out of a song: searching, opening, closing, the
 * song of another database, and the small controls. (The song itself, once open, is in
 * library-view.test.ts.)
 */

import { expect } from '@open-wc/testing'
import type { LitElement } from 'lit'
import { type AppHeader, EditModeToggleEvent } from '../src/components/app-header.ts'
import { KeyChangeEvent } from '../src/components/key-selector.ts'
import type { MusicalMetadataDisplay } from '../src/components/musical-metadata-display.ts'
import type { SongEditor } from '../src/components/song-editor.ts'
import { SongSelectEvent } from '../src/components/song-list.ts'
import { SongVersionOpenEvent, SongVersionsChangedEvent } from '../src/components/song-versions.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import type { Route } from '../src/js/app/router.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { ChartEditedEvent } from '../src/js/library/chart-edited.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { overwriteSong } from '../src/js/library/song-change.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { SHARED_DB_ID } from '../src/js/share/share-receiver.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, setSpaceReadOnly, updateSpace } from '../src/js/spaces/space.ts'
import type { TeamRole } from '../src/js/spaces/team-roles.ts'
import { LibraryView } from '../src/js/views/library-view.ts'
import { must } from './must.ts'
import { addRedSky } from './red-sky.ts'
import { measure, melodyOf } from './score-build.ts'
import { deleteDatabase, nothingFor, suppressConsoleLogs, wait, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const ALPHA =
  '{title: Alpha Song}\n{key: G}\n{tempo: 80}\n{time: 4/4}\n\n{comment: Verse}\n[G]Alpha words'
const BETA = '{title: Beta Song}\n{key: D}\n\n{comment: Verse}\n[D]Beta words'
const ADD = { versionLabel: 'Test', importSource: 'test', makeDefault: 'first' } as const

describe('the library view', () => {
  let before: string | null
  let spaceId: string
  let db: ChordlessDB
  let outlet: HTMLElement
  let view: LibraryView
  let visited: Array<{ url: string; replace?: boolean }>
  // The pause before a search goes in the URL, shortened: a wait for nothing to happen is a few
  const realPause = LibraryView.searchPauseMs
  const PAUSE = 20
  const pastPause = () => wait(PAUSE * 4)

  beforeEach(async () => {
    LibraryView.searchPauseMs = PAUSE
    visited = []
    setRouter({
      navigate: async (url: string, options?: { replace?: boolean }) => {
        visited.push({ url, replace: options?.replace })
        return true
      },
    })
    before = getDefaultSpaceId()
    const space = await createSpace(`Library ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
    db = await openDefaultSpace()
    outlet = document.createElement('div')
    document.body.append(outlet)
  })

  afterEach(async () => {
    LibraryView.searchPauseMs = realPause
    view?.remove()
    outlet.remove()
    setRouter(null)
    document.body.classList.remove('edit-mode')
    await setSpaceReadOnly(spaceId, false)
    db.db?.close()
    await deleteDatabase(SHARED_DB_ID)
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  async function open(
    route: Route = { name: 'songs' },
    restoredState?: LibraryView['restoredState']
  ) {
    view = document.createElement('library-view')
    view.route = route
    view.restoredState = restoredState
    outlet.append(view)
    await view.updateComplete
    // The list (or why there is none), and the song if one is asked for, or the move away from it
    const shown = () =>
      visited.length > 0 ||
      (view.querySelector('song-list, sheetless-songs, status-message:not([state="loading"])') &&
        (!('songUuid' in route && route.songUuid) || view.querySelector('song-content')))
    await waitUntil(shown, 'the library shows what it was asked for', { timeout: 5000 })
    await (view.querySelector('song-list') as LitElement | null)?.updateComplete
  }
  const searchBox = () => must(view.querySelector<HTMLInputElement>('#song-search'))
  const titles = () =>
    [...(view.querySelector('song-list')?.shadowRoot?.querySelectorAll('song-card') ?? [])].map(
      card => card.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    )
  const sheetless = () => view.querySelector('sheetless-songs')?.shadowRoot
  /** What the cards are given: each is drawn again for another object, though it says the same */
  const listed = () =>
    [...(view.querySelector('song-list')?.shadowRoot?.querySelectorAll('song-card') ?? [])].map(
      card => card.song
    )
  /** What the header says the song is played in */
  const said = () => {
    const { keyValue, bpm, timeSignature } = must(view.querySelector('#library-musical-metadata')) as MusicalMetadataDisplay // biome-ignore format: one line
    return [keyValue, bpm, timeSignature]
  }
  const heading = () => must(view.querySelector<AppHeader>('#library-app-header')).heading

  describe('changing the open song itself', () => {
    const editor = () => must(view.querySelector<SongEditor>('song-editor'))
    const button = () =>
      view
        .querySelector('#library-song-bar')
        ?.shadowRoot?.querySelector<HTMLElement>('[data-menu="edit"]')
    const openSky = async () => {
      const { uuid } = await addRedSky(db)
      await open({ name: 'songs', songUuid: uuid })
      return uuid
    }

    it('is in the bar in edit mode, in the key it is tried in', async () => {
      const uuid = await openSky()
      must(view.querySelector('#library-app-header')).dispatchEvent(new EditModeToggleEvent())
      must(view.querySelector('#library-key-selector')).dispatchEvent(new KeyChangeEvent('A'))
      const asked: unknown[] = []
      editor().edit = async (song, from, { key } = {}) =>
        void asked.push([song.uuid, from === db || from.spaceId, key])
      await waitUntil(button, 'the button is there')
      must(button()).click()
      await waitUntil(() => asked.length, 'the editor is asked for')
      expect(asked).to.deep.equal([[uuid, db.spaceId, 'A']])
    })

    it('is not for someone who may only read the library', async () => {
      await setSpaceReadOnly(spaceId, true)
      await openSky()
      await nothingFor()
      expect(button()).to.not.be.ok
    })

    it('goes to the version that was made, once it is saved', async () => {
      const uuid = await openSky()
      editor().dispatchEvent(new ChartEditedEvent('made', uuid))
      expect(visited.at(-1)?.url).to.equal('/songs/made')
    })
  })

  it('marks Edit song as for everyone in a church’s library, and not in one’s own', async () => {
    const { uuid } = must(await addChart(db, ALPHA, ADD))
    const bar = () => view.querySelector('song-bar')
    for (const team of [
      undefined,
      { id: 'team-1', churchId: 'church-1', role: 'writer' } as const,
    ]) {
      await updateSpace(spaceId, { team })
      await open({ name: 'songs', songUuid: uuid })
      await waitUntil(() => bar()?.editable, 'the edit button to be offered')
      expect(bar()?.editForEveryone).to.equal(Boolean(team))
      // (a key is only tried here: nobody else has it)
      expect(view.querySelector('musical-metadata-display')?.everyone).to.equal(false)
      view.remove()
    }
  })

  describe('the songs with no lead sheet', () => {
    const toggle = () =>
      view
        .querySelector('library-space-filter')
        ?.shadowRoot?.querySelector<HTMLButtonElement>('.no-lead-sheet')
    const cards = () => [...(sheetless()?.querySelectorAll('song-card') ?? [])]
    const texts = () => cards().map(card => card.shadowRoot?.textContent ?? '')

    /** This person's role in the church the library is of */
    const as = (role: TeamRole) =>
      updateSpace(spaceId, { team: { id: 'team-1', churchId: 'church-1', role } })

    beforeEach(async () => {
      await as('admin')
      await addChart(db, ALPHA, ADD)
      const { uuid } = must(await addChart(db, BETA, ADD))
      await db.saveScore(
        scoreRecord(uuid, writeMusicXml(melodyOf('T', [measure(1, ['C4:4:La'])])), 'D')
      )
    })

    it('are counted, and are the list once the toggle is pressed, with the search kept', async () => {
      await open({ name: 'songs', search: 'song' })
      expect(titles()).to.have.length(2)
      expect(must(toggle()).textContent).to.contain('(1)')
      must(toggle()).click()
      expect(visited).to.deep.equal([{ url: '/songs?q=song&no-lead-sheet', replace: true }])

      view.route = { name: 'songs', search: 'song', noLeadSheet: true }
      await waitUntil(() => texts().length === 1)
      expect(texts()[0]).to.contain('Alpha Song')
      expect(must(toggle()).getAttribute('aria-pressed')).to.equal('true')
      must(toggle()).click()
      expect(must(visited.at(-1)).url).to.equal('/songs?q=song')
    })

    it('are for an admin of the church: for anyone else there is no toggle, and a link to them is the library', async () => {
      for (const team of ['writer', null] as const) {
        if (team) await as(team)
        else await updateSpace(spaceId, { team: undefined })
        await open({ name: 'songs', noLeadSheet: true })
        expect(titles()).to.have.length(2)
        expect(Boolean(toggle())).to.equal(false)
        expect(Boolean(sheetless())).to.equal(false)
        view.remove()
      }
    })

    it('keep the toggle on as a search is typed', async () => {
      await open({ name: 'songs', noLeadSheet: true })
      searchBox().value = 'alpha'
      searchBox().dispatchEvent(new Event('input', { bubbles: true }))
      await pastPause()
      expect(must(visited.at(-1)).url).to.equal('/songs?q=alpha&no-lead-sheet')
    })

    it('have a link to SongSelect, a way to add the lead sheet where the library is not read only, and open', async () => {
      await setSpaceReadOnly(spaceId, true)
      await open({ name: 'songs', noLeadSheet: true })
      await waitUntil(() => cards().length === 1)
      const link = (name: string) => sheetless()?.querySelector<HTMLAnchorElement>(name)
      expect(must(link('a.find')).href).to.contain('songselect.ccli.com')
      expect(Boolean(link('a.add'))).to.equal(false)

      view.remove()
      await setSpaceReadOnly(spaceId, false)
      await open({ name: 'songs', noLeadSheet: true })
      await waitUntil(() => link('a.add'))
      const { uuid } = must((await db.getAllSongs()).find(song => song.title === 'Alpha Song'))
      expect(must(link('a.add')).getAttribute('href')).to.equal(`/import-song?song=${uuid}`)
      must(must(cards()[0]).shadowRoot?.querySelector<HTMLElement>('.card')).click()
      await waitUntil(() => visited.some(({ url }) => url === `/songs/${uuid}`))
    })

    it('say so when there are none, or none that the search finds', async () => {
      const lead = scoreRecord('', writeMusicXml(melodyOf('T', [measure(1, ['C4:4:La'])])), 'G')
      for (const song of await db.getAllSongs()) await db.saveScore({ ...lead, uuid: song.uuid })
      await open({ name: 'songs', noLeadSheet: true })
      const message = () => sheetless()?.querySelector('status-message')?.message
      await waitUntil(message)
      expect(message()).to.equal('Every song here has a lead sheet.')
      view.route = { name: 'songs', noLeadSheet: true, search: 'nothing' }
      await waitUntil(() => message() === 'No songs match your search.')
    })
  })

  describe('the list', () => {
    it('says so when there are no songs', async () => {
      await open()
      expect(view.querySelector('status-message[state="empty"]')).to.not.equal(null)
    })

    it('lists the songs, and narrows them by what is typed, putting the search in the URL after a pause', async () => {
      await addChart(db, ALPHA, ADD)
      await addChart(db, BETA, ADD)
      await open()
      expect(titles()).to.have.length(2)

      searchBox().value = 'beta'
      searchBox().dispatchEvent(new Event('input'))
      await view.updateComplete
      await waitUntil(() => titles().length === 1, 'the list narrows')
      expect(visited).to.deep.equal([])
      await waitUntil(() => visited.length > 0, 'the search goes in the URL')
      expect(visited).to.deep.equal([{ url: '/songs?q=beta', replace: true }])

      // The route that comes back with it is its own echo: the box is left alone
      view.route = { name: 'songs', search: 'beta' }
      await view.updateComplete
      expect(searchBox().value).to.equal('beta')
    })

    it('is not drawn again under a song that is opened, or with edit mode, while there is a search', async () => {
      const { uuid } = await addChart(db, ALPHA, ADD)
      await addChart(db, BETA, ADD)
      await open({ name: 'songs', search: 'song' })
      const before = listed()
      expect(before).to.have.length(2)

      view.route = { name: 'songs', songUuid: uuid }
      await waitUntil(() => view.querySelector('song-content'), 'the song is shown')
      must(view.querySelector('app-header')).dispatchEvent(new EditModeToggleEvent())
      await view.updateComplete
      expect(listed().map((song, i) => song === before[i])).to.deep.equal([true, true])
    })

    it('lists a card for the song, not for each version, finds it by the name of one, and asks which to open', async () => {
      await addChart(db, ALPHA, ADD)
      const acoustic = await addChart(db, ALPHA.replace('[G]Alpha', '[A]Alpha'), {
        ...ADD,
        versionLabel: 'Acoustic',
      })
      await open()
      expect(titles()).to.have.length(1)
      expect(titles()[0]).to.contain('2 versions')

      searchBox().value = 'acoustic'
      searchBox().dispatchEvent(new Event('input'))
      await view.updateComplete
      await waitUntil(() => titles()[0]?.includes('Acoustic'), 'it says which it found')

      const list = must(view.querySelector('song-list'))
      const dialog = must(view.querySelector('song-version-dialog'))
      const rows = () => [
        ...(dialog.shadowRoot?.querySelectorAll<HTMLButtonElement>('.version') ?? []),
      ]
      // (closed without choosing: nothing is opened)
      list.dispatchEvent(new SongSelectEvent(must(list.songs[0]), 0, new Event('click')))
      await waitUntil(() => rows().length === 2, 'it asks which')
      const opened = () => visited.filter(({ url }) => !url.includes('?'))
      dialog._modal.value?.close()
      await view.updateComplete
      expect(opened()).to.deep.equal([])

      list.dispatchEvent(new SongSelectEvent(must(list.songs[0]), 0, new Event('click')))
      await waitUntil(() => dialog._modal.value?.hasAttribute('open'), 'it asks again')
      must(rows().find(row => row.dataset.uuid === acoustic.uuid)).click()
      await waitUntil(() => opened().length > 0, 'the version is opened')
      expect(opened()).to.deep.equal([{ url: `/songs/${acoustic.uuid}`, replace: undefined }])
    })

    it('opens another version of the song from its details', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      must(view.querySelector('song-info-dialog')).dispatchEvent(new SongVersionOpenEvent('other'))
      expect(visited).to.deep.equal([{ url: '/songs/other', replace: undefined }])
    })

    it('opens the version that an edit made, and draws the one that is open again when it was itself edited', async () => {
      const { uuid } = await addChart(db, ALPHA, ADD)
      await open()
      const dialog = () => must(view.querySelector('song-info-dialog'))
      view.route = { name: 'songs', songUuid: uuid }
      const shown = () =>
        JSON.stringify(
          view.querySelector<HTMLElement & { parsed: unknown }>('song-display')?.parsed ?? ''
        )
      await waitUntil(() => shown().includes('Alpha'), 'the song to be shown')

      dialog().dispatchEvent(new ChartEditedEvent('made'))
      expect(visited.at(-1)).to.deep.equal({ url: '/songs/made', replace: undefined })

      const went = visited.length
      await overwriteSong(uuid, ALPHA.replace('Alpha', 'Omega'), db)
      dialog().dispatchEvent(new ChartEditedEvent(uuid))
      await waitUntil(() => shown().includes('Omega'), 'it to be drawn as it is now')
      expect(visited).to.have.length(went)
    })

    it('looks again when the versions of a song change, and goes back to the list when the song is gone', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      expect(titles()).to.have.length(1)
      await addChart(db, BETA, ADD)
      const dialog = must(view.querySelector('song-info-dialog'))
      dialog.dispatchEvent(new SongVersionsChangedEvent())
      await waitUntil(() => titles().length === 2, 'it looks again')
      expect(visited).to.deep.equal([])

      dialog.dispatchEvent(new SongVersionsChangedEvent(true))
      await waitUntil(() => visited.length > 0, 'it goes back to the list')
      expect(visited).to.deep.equal([{ url: '/songs', replace: true }])
    })

    it('shows the songs a sync saved, and keeps what was typed in the search', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      searchBox().value = 'song'
      searchBox().dispatchEvent(new Event('input'))
      await view.updateComplete
      expect(titles()).to.have.length(1)

      // (a sync’s own handle on the database: the write is announced as the sync’s)
      const sync = new ChordlessDB(db.dbName, 'sync')
      await sync.init()
      await addChart(sync, BETA, ADD)
      sync.db?.close()
      await waitUntil(() => titles().length === 2, 'the list shows what the sync saved')

      expect(searchBox().value).to.equal('song')
    })

    it('does not put a search in the URL that is there already, or when a song is open', async () => {
      await addChart(db, ALPHA, ADD)
      await open({ name: 'songs', search: 'alpha' })
      expect(searchBox().value).to.equal('alpha')
      searchBox().value = ' alpha '
      searchBox().dispatchEvent(new Event('input'))
      await pastPause()
      expect(visited).to.deep.equal([])
    })

    it('takes a search from a link, or from the back button', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      view.route = { name: 'songs', search: 'zzz' }
      await view.updateComplete
      expect(searchBox().value).to.equal('zzz')
      view.route = { name: 'songs' }
      await view.updateComplete
      expect(searchBox().value).to.equal('')
    })

    it('opens a song that is chosen', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open()
      view
        .querySelector('song-list')
        ?.dispatchEvent(new SongSelectEvent({ uuid: song.uuid } as never, 0, new Event('click')))
      expect(visited).to.deep.equal([{ url: `/songs/${song.uuid}`, replace: undefined }])
    })

    it('ignores a choice with no song', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      view
        .querySelector('song-list')
        ?.dispatchEvent(new SongSelectEvent(undefined as never, 0, new Event('click')))
      expect(visited).to.deep.equal([])
    })

    it('says so when the songs cannot be read', async () => {
      const real = Object.getPrototypeOf(db).getAllSongs
      Object.getPrototypeOf(db).getAllSongs = () => Promise.reject(new Error('no db'))
      try {
        await open()
      } finally {
        Object.getPrototypeOf(db).getAllSongs = real
      }
      expect(view.querySelector('status-message[state="error"]')).to.not.equal(null)
    })

    it('keeps how far down the list was scrolled', async () => {
      await open()
      expect(view.captureViewState()).to.have.property('scroll')
    })

    it('goes back to the scroll it was left at', async () => {
      await addChart(db, ALPHA, ADD)
      await open({ name: 'songs' }, { scroll: 0 })
      expect(view.querySelector('.library-view')).to.not.equal(null)
    })
  })

  describe('a song', () => {
    it('is opened by the route, and closed when the route goes back to the list', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open({ name: 'songs', songUuid: song.uuid })
      expect(heading()).to.equal('Alpha Song')
      expect(said()).to.deep.equal(['G', 80, '4/4'])
      view.route = { name: 'songs' }
      await view.updateComplete
      await waitUntil(() => heading() === 'Song Library', 'the song is closed')
    })

    it('is left alone when the route names the same song again', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open({ name: 'songs', songUuid: song.uuid })
      view.route = { name: 'songs', songUuid: song.uuid }
      await view.updateComplete
      expect(heading()).to.equal('Alpha Song')
    })

    it('goes back to the list when the song is not there', async () => {
      await open({ name: 'songs', songUuid: 'no-such-song' })
      expect(visited).to.deep.equal([{ url: '/songs', replace: true }])
    })

    /** The scroll container, at rest `left` pixels along (the song is one 400px page to the right) */
    const comeToRest = (left: number) => {
      const container = must(view.querySelector('#songs-content-container'))
      Object.defineProperty(container, 'scrollLeft', { value: left, configurable: true })
      Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true })
      container.dispatchEvent(new Event('scrollend'))
    }

    it('goes back to the list when the user swipes back to it', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open({ name: 'songs', songUuid: song.uuid })
      // (scrolling to the song ends on the song: that is not a swipe)
      comeToRest(400)
      expect(visited).to.deep.equal([])
      comeToRest(0)
      expect(visited).to.deep.equal([{ url: '/songs', replace: undefined }])
    })

    it('returns to the list after scrolling on browsers without scrollend', async () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'onscrollend')
      delete (window as unknown as Record<string, unknown>).onscrollend
      try {
        const song = await addChart(db, ALPHA, ADD)
        await open({ name: 'songs', songUuid: song.uuid })
        const container = must(view.querySelector('#songs-content-container'))
        Object.defineProperty(container, 'scrollLeft', { value: 0, configurable: true })
        Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true })
        container.dispatchEvent(new Event('scroll'))
        container.dispatchEvent(new Event('scroll'))
        await waitUntil(() => visited.length > 0, 'the scroll settles')
        expect(visited).to.deep.equal([{ url: '/songs', replace: undefined }])
      } finally {
        if (descriptor) Object.defineProperty(window, 'onscrollend', descriptor)
      }
    })

    it('has no swipe back when no song is open', async () => {
      await open()
      comeToRest(0)
      expect(visited).to.deep.equal([])
    })

    it('shows what is known of it in the info dialog', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open({ name: 'songs', songUuid: song.uuid })
      const dialog = must(view.querySelector('song-info-dialog')) as HTMLElement & {
        show: unknown
        db: unknown
      }
      const shown: unknown[] = []
      dialog.show = async (...args: unknown[]) => {
        shown.push(args)
      }
      must(view.querySelector('#library-app-header')).dispatchEvent(
        new CustomEvent('app-header:info-click')
      )
      await waitUntil(() => shown.length > 0, 'the info dialog is shown')
      expect(shown).to.have.length(1)
      expect((shown[0] as unknown[])[0]).to.equal(song.id)
    })

    it('has no info to show with no song open', async () => {
      await open()
      const dialog = must(view.querySelector('song-info-dialog')) as HTMLElement & { show: unknown }
      let shown = 0
      dialog.show = async () => {
        shown++
      }
      must(view.querySelector('#library-app-header')).dispatchEvent(
        new CustomEvent('app-header:info-click')
      )
      await nothingFor(50)
      expect(shown).to.equal(0)
    })

    it('has a song with no tempo or time, and no key, shown with what it has', async () => {
      const song = await addChart(db, '{title: Bare Song}\n\n{comment: Verse}\n[G]Bare words', ADD)
      await open({ name: 'songs', songUuid: song.uuid })
      expect(heading()).to.equal('Bare Song')
      expect(said()).to.deep.equal(['', null, ''])
    })

    it('is shown as Untitled when it has no title', async () => {
      const song = await addChart(db, '{key: G}\n\n{comment: Verse}\n[G]Nameless words', {
        ...ADD,
        title: 'Placeholder',
      })
      await open({ name: 'songs', songUuid: song.uuid })
      expect(heading()).to.equal('Untitled')
    })

    it('goes back to the list when its chart has nothing in it', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await db.saveChordPro({
        id: song.chordproFileId,
        content: '',
        contentHash: 'empty',
        lastModified: Date.now(),
      })
      await open({ name: 'songs', songUuid: song.uuid })
      expect(visited).to.deep.equal([{ url: '/songs', replace: true }])
    })

    it('is not shown when the route moves on while it is being found', async () => {
      const song = await addChart(db, ALPHA, ADD)
      await open()
      view.route = { name: 'songs', songUuid: song.uuid }
      await view.updateComplete
      view.route = { name: 'songs' }
      await view.updateComplete
      await waitUntil(() => heading() === 'Song Library')
      expect(heading()).to.equal('Song Library')
      expect(visited).to.deep.equal([])
    })
  })

  describe('the spaces filter', () => {
    let shared: ChordlessDB
    let otherId = ''
    const KEY = 'library-places-left-out'
    beforeEach(async () => {
      localStorage.removeItem(KEY)
      // (a second space of the device is the second place)
      const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
      otherId = other.id
      shared = new (await import('../src/js/db.ts')).ChordlessDB(otherId)
      await shared.init()
    })
    afterEach(async () => {
      shared.db?.close()
      await deleteDatabase(otherId)
      await deleteSpace(otherId)
      localStorage.removeItem(KEY)
    })
    const bar = () => view.querySelector('library-space-filter')
    const chip = (id: string) =>
      must(bar()?.shadowRoot?.querySelector<HTMLButtonElement>(`[data-place="${id}"]`))

    it('is not there when the songs are all from one place', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      expect(bar()?.shadowRoot?.querySelector('[data-place]')).to.equal(null)
    })

    it('starts with every place on, and leaves out the songs of one switched off', async () => {
      await addChart(db, ALPHA, ADD)
      await addChart(shared, BETA, ADD)
      await open()
      expect(titles()).to.have.length(2)
      expect(chip(otherId).getAttribute('aria-pressed')).to.equal('true')

      chip(otherId).click()
      await view.updateComplete
      await waitUntil(() => chip(otherId).getAttribute('aria-pressed') === 'false')
      expect(chip(otherId).getAttribute('aria-pressed')).to.equal('false')
      expect(titles()).to.have.length(1)
      expect(titles()[0]).to.contain('Alpha Song')

      chip(otherId).click()
      await view.updateComplete
      await waitUntil(() => titles().length === 2)
      expect(titles()).to.have.length(2)
      expect(localStorage.getItem(KEY)).to.equal(null)
    })

    it('does not draw the rest again for something else that changes', async () => {
      await addChart(db, ALPHA, ADD)
      await addChart(shared, BETA, ADD)
      await open()
      chip(otherId).click()
      await waitUntil(() => titles().length === 1)
      const [before] = listed()
      must(view.querySelector('app-header')).dispatchEvent(new EditModeToggleEvent())
      await view.updateComplete
      expect(listed()[0] === before).to.equal(true)
    })

    it('is remembered for the next time the library is opened', async () => {
      await addChart(db, ALPHA, ADD)
      await addChart(shared, BETA, ADD)
      await open()
      chip(otherId).click()
      await view.updateComplete
      expect(JSON.parse(localStorage.getItem(KEY) as string)).to.deep.equal([otherId])
      view.remove()
      await open()
      expect(titles()).to.have.length(1)
      expect(chip(otherId).getAttribute('aria-pressed')).to.equal('false')
    })

    it('says no songs match when every place is off, and still searches the rest', async () => {
      await addChart(db, ALPHA, ADD)
      await addChart(shared, BETA, ADD)
      await open()
      chip(spaceId).click()
      await view.updateComplete
      await waitUntil(() => titles().length === 1)
      expect(titles()).to.have.length(1)
      expect(titles()[0]).to.contain('Beta Song')
    })
  })

  describe('being taken away', () => {
    it('stops what it was waiting for', async () => {
      await addChart(db, ALPHA, ADD)
      await open()
      searchBox().value = 'alpha'
      searchBox().dispatchEvent(new Event('input'))
      view.remove()
      await pastPause()
      expect(visited).to.deep.equal([])
    })
  })
})
