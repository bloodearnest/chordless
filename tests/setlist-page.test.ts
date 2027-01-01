/**
 * The setlist page's own logic: reordering, adding and removing songs, re-rendering after an
 * edit, a song's media preferences and the capo preference. (The views leaving nothing behind is
 * view-teardown.test.ts; what a user does across the whole app is in the Playwright tests.)
 *
 * The page is started on the elements the setlist view gives it, against a setlist saved in the
 * space's database under a name of its own.
 */

import { expect } from '@open-wc/testing'
import { render } from 'lit'
import type { MusicalMetadataDisplay } from '../src/components/musical-metadata-display.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import '../src/components/song-display.ts'
import '../src/components/song-section.ts'
import { EditModeToggleEvent } from '../src/components/app-header.ts'
import { CapoChangeEvent } from '../src/components/capo-selector.ts'
import { PitchChangeEvent, type PitchSelector } from '../src/components/pitch-selector.ts'
import {
  type SetlistBar,
  SetlistBarPitchEvent,
  SetlistBarTuningEvent,
} from '../src/components/setlist-bar.ts'
import { SongChangeEvent } from '../src/js/app/app-events.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import type { Setlist, SongWithContent } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { getSongUserPrefs } from '../src/js/library/song-user-prefs.ts'
import { loadSetlistLocalState, saveSetlistLocalState } from '../src/js/setlist/local-state.ts'
import { SetlistPage } from '../src/js/setlist/setlist-page.ts'
import {
  CapoPreferenceEvent,
  PitchControlsEvent,
  PitchPreferenceEvent,
  setCapoPreference,
  setPitchControlsPreference,
  setPitchPreference,
  setTuningPreference,
  TuningPreferenceEvent,
} from '../src/js/settings/preferences.ts'
import { setlistTemplate } from '../src/js/views/setlist-view.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { must } from './must.ts'
import { clearToasts, settle, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, before, beforeEach, afterEach } = window

suppressConsoleLogs()

const chart = (title: string, key: string) =>
  `{title: ${title}}\n{key: ${key}}\n{tempo: 90}\n\n{comment: Verse 1}\n[${key}]Amazing [C]grace`

describe('the setlist page', () => {
  let db: ChordlessDB
  let run: string
  let songs: { uuid: string; id: string; title: string }[]
  let root: HTMLElement
  let page: SetlistPage
  let realError: typeof console.error
  let errors: unknown[][]

  /** Save a song (and its chart) to the library */
  async function saveSong(title: string, key = 'G') {
    const id = crypto.randomUUID()
    const song = { uuid: `song-${id}`, id: `title-${run}-${title}`, title }
    await db.saveChordPro({
      id: `chordpro-${id}`,
      content: chart(title, key),
      contentHash: id,
      lastModified: Date.now(),
    })
    await db.saveSong(
      makeSong({
        uuid: song.uuid,
        id: song.id,
        title,
        titleNormalized: title.toLowerCase(),
        chordproFileId: `chordpro-${id}`,
        key,
        originalKey: key,
        tempo: 90,
        originalTempo: 90,
      })
    )
    return song
  }

  /** Save a setlist of the first `count` songs, and start the page on it */
  async function open(count = 3, overrides: Partial<Setlist> = {}) {
    const setlist = makeSetlist({
      id: `setlist-${crypto.randomUUID()}`,
      songs: songs
        .slice(0, count)
        .map((song, order) =>
          makeEntry({ order, songId: song.id, songUuid: song.uuid, key: 'G', tempo: 90 })
        ),
      ...overrides,
    })
    await db.saveSetlist(setlist)
    page = new SetlistPage({ root, setlistId: setlist.id, db })
    await page.start()
    // The page finishes setting up (selectors, the observer of the song in view) in the next frame
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    // The page draws only the songs near the one in view (docs/LAZY_SONGS.md). These tests are about
    // what reaches every song, so every one is drawn
    for (let index = 0; index < page.songs.length; index++) await page._drawSong(index)
    return setlist
  }

  /** Wait for something to come true (the page saves in the background) */
  async function until(check: () => Promise<boolean>) {
    await waitUntil(async () => await check(), undefined, { timeout: 2000 })
  }

  const asLibrarySong = (song: { uuid: string; id: string; title: string }, key = 'G') =>
    ({
      uuid: song.uuid,
      id: song.id,
      title: song.title,
      metadata: { key, tempo: 90 },
    }) as unknown as SongWithContent

  const titles = (list: { title: string }[]) => list.map(song => song.title)
  const savedTitles = async (id: string) => {
    const saved = must(await db.getSetlist(id))
    return saved.songs.map(entry => must(songs.find(song => song.uuid === entry.songUuid)).title)
  }
  /** The ids of the song sections, in the page's order */
  const titleIn = (selector: string) =>
    must(root.querySelector<SongDisplay>(`${selector} song-display`)).parsed?.metadata.title
  const sectionIds = () =>
    Array.from(root.querySelectorAll('.section[id^="song-"]'), section => section.id)

  before(async () => {
    db = await openDefaultSpace()
    run = crypto.randomUUID()
    songs = [
      await saveSong('Alpha'),
      await saveSong('Bravo'),
      await saveSong('Charlie'),
      await saveSong('Delta', 'D'),
    ]
  })

  beforeEach(() => {
    // Without a router, goTo() would load a page: and so end the test run
    setRouter({ navigate: async () => true })
    localStorage.removeItem('enabled_capo')
    setCapoPreference(false)
    root = document.createElement('div')
    document.body.append(root)
    render(setlistTemplate({ editable: true }), root)
    errors = []
    realError = console.error
    console.error = (...args: unknown[]) => {
      errors.push(args)
    }
  })

  afterEach(() => {
    page?.dispose()
    setRouter(null)
    root.remove()
    clearToasts()
    console.error = realError
    setCapoPreference(false)
    document.body.classList.remove('edit-mode')
  })

  describe('reordering songs', () => {
    it('moves a song down: in the page, in the DOM, and in the saved setlist', async () => {
      const setlist = await open()

      await page.moveSong(0, 2)

      expect(titles(page.songs)).to.deep.equal(['Bravo', 'Charlie', 'Alpha'])
      expect(await savedTitles(setlist.id)).to.deep.equal(['Bravo', 'Charlie', 'Alpha'])
      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.songs.map(entry => entry.order)).to.deep.equal([0, 1, 2])
      expect(sectionIds()).to.deep.equal(['song-0', 'song-1', 'song-2'])
      // The first section now holds the song that was moved up into it
      expect(titleIn('#song-0')).to.equal('Bravo')
      expect(titleIn('#song-2')).to.equal('Alpha')
    })

    it('moves a song up to the front', async () => {
      const setlist = await open()

      await page.moveSong(2, 0)

      expect(titles(page.songs)).to.deep.equal(['Charlie', 'Alpha', 'Bravo'])
      expect(await savedTitles(setlist.id)).to.deep.equal(['Charlie', 'Alpha', 'Bravo'])
      expect(titleIn('#song-0')).to.equal('Charlie')
    })

    it('moves a song one place', async () => {
      const setlist = await open()

      await page.moveSong(1, 2)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Charlie', 'Bravo'])
      expect(titleIn('#song-1')).to.equal('Charlie')
    })

    it('numbers the data-song-index of everything in a moved section to its new place', async () => {
      await open()

      await page.moveSong(0, 2)

      for (const [index, section] of root.querySelectorAll('.section[id^="song-"]').entries()) {
        for (const el of section.querySelectorAll<HTMLElement>('[data-song-index]')) {
          expect(el.dataset.songIndex, section.id).to.equal(String(index))
        }
      }
    })

    it('keeps each song display knowing its place, which the capo preference goes by', async () => {
      await open()

      await page.moveSong(0, 2)

      const places = Array.from(
        root.querySelectorAll<SongDisplay>('song-display'),
        d => d.songIndex
      )
      expect(places).to.deep.equal([0, 1, 2])
      expect(page.songs.map(song => song.songIndex)).to.deep.equal([0, 1, 2])
    })

    it('renumbers the sections inside the song displays, which section states are found by', async () => {
      await open()

      await page.moveSong(0, 2)

      for (const [index, display] of root.querySelectorAll('song-display').entries()) {
        const numbers = Array.from(
          display.shadowRoot?.querySelectorAll('song-section') ?? [],
          section => section.getAttribute('song-index')
        )
        expect(numbers.length).to.be.greaterThan(0)
        expect(new Set(numbers), `song ${index}`).to.deep.equal(new Set([String(index)]))
      }
    })

    it('moves the sections shown and hidden with the song, and keeps them', async () => {
      const setlist = await open()
      const hidden = { hideMode: 'none' as const, isCollapsed: true, isHidden: true }
      page.sections.states = { 0: { 0: hidden } }

      await page.moveSong(0, 2)

      expect(page.sections.states).to.deep.equal({ 2: { 0: hidden } })
      expect(
        loadSetlistLocalState(setlist.id, page.currentSetlist?.songs ?? []).sectionState
      ).to.deep.equal({ 2: { 0: hidden } })
    })

    it('shifts the states of the songs it passes over by one place', async () => {
      await open()
      const hidden = { hideMode: 'none' as const, isCollapsed: true, isHidden: true }
      page.sections.states = { 1: { 0: hidden } }

      await page.moveSong(2, 0)

      expect(page.sections.states).to.deep.equal({ 2: { 0: hidden } })
    })

    it('changes the setlist modified date', async () => {
      const setlist = await open(3, { modifiedDate: '2020-01-01T00:00:00.000Z' })

      await page.moveSong(0, 1)

      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.modifiedDate > '2020-01-01T00:00:00.000Z').to.equal(true)
    })

    it('does nothing before a setlist is shown', async () => {
      const unstarted = new SetlistPage({ root, setlistId: 'nope', db })
      await unstarted.moveSong(0, 1)
      expect(unstarted.songs).to.deep.equal([])
    })
  })

  describe('a song that is chosen to be added, and is there already', () => {
    const dialog = () => must(root.querySelector('song-twice-dialog'))
    const isAsked = () => Boolean(dialog().shadowRoot?.querySelector('app-modal')?.open)
    const press = (id: string) =>
      must(dialog().shadowRoot?.querySelector<HTMLButtonElement>(`#${id}`)).click()
    /** The songs the page was moved to */
    let went: number[]
    /** Choose the second song of three, and wait for the question */
    const choose = async () => {
      const setlist = await open(3)
      // (the page is not laid out as it is in a browser tab: what it says is in view is not so)
      page.sectionObserver?.disconnect()
      went = []
      page.navigateTo = async index => {
        went.push(index)
      }
      void page.addSong()
      // (its list is there before the window is, and before its songs are)
      await waitUntil(() => root.querySelector('app-modal#add-song-modal')?.hasAttribute('open'))
      const picked = page.addPicked(asLibrarySong(songs[1]))
      await waitUntil(isAsked)
      return { setlist, picked }
    }
    const count = async (id: string) => must(await db.getSetlist(id)).songs.length

    it('can be gone to, and is not added', async () => {
      const { setlist, picked } = await choose()
      expect(dialog().shadowRoot?.textContent).to.contain('song 2')
      press('go')
      await picked
      expect(await count(setlist.id)).to.equal(3)
      expect(
        must(root.querySelector<HTMLElementTagNameMap['app-modal']>('#add-song-modal')).open
      ).to.equal(false)
      expect(went).to.deep.equal([1])
    })

    it('can be added again, and the question closed with nothing done', async () => {
      const { setlist, picked } = await choose()
      must(dialog().shadowRoot?.querySelector('app-modal')).close()
      await picked
      expect(await count(setlist.id)).to.equal(3)
      expect(
        must(root.querySelector<HTMLElementTagNameMap['app-modal']>('#add-song-modal')).open
      ).to.equal(true)

      const again = page.addPicked(asLibrarySong(songs[1]))
      await waitUntil(isAsked)
      press('again')
      await again
      expect(await count(setlist.id)).to.equal(4)
    })

    it('is gone to where it is by then, and nowhere if it was taken out while this was asked', async () => {
      const { picked } = await choose()
      page.songs = []
      press('go')
      await picked
      expect(went).to.deep.equal([])
    })

    it('is not asked about where it is not there', async () => {
      const setlist = await open(3)
      await page.addPicked(asLibrarySong(songs[3]))
      expect(await count(setlist.id)).to.equal(4)
      expect(isAsked()).to.equal(false)
    })
  })

  describe('someone who does not control the setlist', () => {
    const saved = async (id: string) => must(await db.getSetlist(id)).songs

    it('adds a song for themselves alone, marked local, and may then change and remove it', async () => {
      const setlist = await open(2)
      page.access.isFor = 'me'
      // (and still, once the setlist is drawn again with the song)
      page.access.settle = async () => {}

      await page.addSongToSetlist(asLibrarySong(songs[3], 'D'))

      expect((await saved(setlist.id)).map(entry => Boolean(entry.local))).to.deep.equal([
        false,
        false,
        true,
      ])
      expect(page.access.mayChangeSong(page.songs[2])).to.equal(true)
      expect(page.access.mayChangeSong(page.songs[0])).to.equal(false)
      await page.deleteSongFromSetlist(2)
      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Bravo'])
    })

    it('cannot reorder, remove, re-key or write a cue for everyone on the songs everyone has', async () => {
      const setlist = await open(3)
      page.access.isFor = 'me'
      const before = await saved(setlist.id)

      await page.moveSong(0, 2)
      await page.deleteSongFromSetlist(1)
      await page.changeSongKeyInSetlist(0, 'F')
      await page.setCues(0, [
        { id: 'a', anchor: { kind: 'song' }, body: { kind: 'text', text: 'Slowly' } } as never,
      ])

      expect(await saved(setlist.id)).to.deep.equal(before)
    })

    it('is a controller again when the page says so', async () => {
      const setlist = await open(2)
      page.access.isFor = 'everyone'
      await page.moveSong(0, 1)
      expect(await savedTitles(setlist.id)).to.deep.equal(['Bravo', 'Alpha'])
    })
  })

  describe('adding a song', () => {
    it('keeps a church song local until it has reached the shared library', async () => {
      const setlist = await open(2)
      const previous = page._space
      page._space = async () => ({
        id: db.spaceId,
        name: 'Church',
        createdDate: '',
        modifiedDate: '',
        team: { id: 'team', churchId: 'church', role: 'writer' },
      })
      try {
        await page.addSongToSetlist(asLibrarySong(songs[3], 'D'))
        expect(must(await db.getSetlist(setlist.id)).songs.at(-1)?.local).to.equal(true)
      } finally {
        page._space = previous
      }
    })
    it('adds it at the end with the key and tempo it has now, and shows it', async () => {
      const setlist = await open(2)

      await page.addSongToSetlist(asLibrarySong(songs[3], 'D'))

      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.songs).to.have.length(3)
      expect(saved.songs[2]).to.include({
        order: 2,
        songId: songs[3].id,
        songUuid: songs[3].uuid,
        key: 'D',
        tempo: 90,
        notes: '',
      })
      expect(titles(page.songs)).to.deep.equal(['Alpha', 'Bravo', 'Delta'])
      expect(sectionIds()).to.deep.equal(['song-0', 'song-1', 'song-2'])
    })

    it('says so and keeps what was saved when the save fails', async () => {
      const setlist = await open(2)
      const realSave = db.updateSetlist
      db.updateSetlist = async () => {
        throw new Error('disk full')
      }
      try {
        await page.addSongToSetlist(asLibrarySong(songs[3]))
      } finally {
        db.updateSetlist = realSave
      }

      expect(shownToast()).to.include({
        message: "Couldn't add the song to the setlist.",
        kind: 'error',
        details: 'disk full',
      })
      expect(shownToast()?.action?.label).to.equal('Try again')
      expect(errors.some(args => String(args[0]).includes('Error adding song'))).to.equal(true)
      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Bravo'])
    })

    it('adds the song once, not twice, when Try again is pressed after a failed save', async () => {
      const setlist = await open(2)
      const realSave = db.updateSetlist
      db.updateSetlist = async () => {
        throw new Error('disk full')
      }
      try {
        await page.addSongToSetlist(asLibrarySong(songs[3]))
      } finally {
        db.updateSetlist = realSave
      }
      expect(page.currentSetlist?.songs).to.have.length(2)

      must(shownToast()?.action).run()
      await until(async () => (await savedTitles(setlist.id)).length === 3)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Bravo', 'Delta'])
    })

    it('does nothing, and says so in the log, before a setlist is shown', async () => {
      const unstarted = new SetlistPage({ root, setlistId: 'nope', db })

      await unstarted.addSongToSetlist(asLibrarySong(songs[3]))

      expect(shownToast()).to.equal(null)
      expect(errors.map(args => args[0])).to.deep.equal(['No current setlist'])
    })
  })

  describe('removing a song', () => {
    it('removes it and numbers the rest again', async () => {
      const setlist = await open()

      await page.deleteSongFromSetlist(1)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Charlie'])
      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.songs.map(entry => entry.order)).to.deep.equal([0, 1])
      expect(titles(page.songs)).to.deep.equal(['Alpha', 'Charlie'])
    })

    it('keeps the sections shown and the capos of the songs after it, which move up', async () => {
      const setlist = await open()
      const hidden = { hideMode: 'none' as const, isCollapsed: true, isHidden: true }
      saveSetlistLocalState(
        setlist.id,
        {
          sectionState: { 0: { 0: hidden }, 1: { 0: hidden }, 2: { 1: hidden } },
          capoValues: { 1: 2, 2: 3 },
        },
        setlist.songs
      )

      await page.deleteSongFromSetlist(1)

      expect(
        loadSetlistLocalState(setlist.id, must(await db.getSetlist(setlist.id)).songs)
      ).to.deep.equal({
        sectionState: { 0: { 0: hidden }, 1: { 1: hidden } },
        capoValues: { 1: 3 },
      })
    })

    it('says so when the save fails', async () => {
      await open()
      const realSave = db.updateSetlist
      db.updateSetlist = async () => {
        throw new Error('disk full')
      }
      try {
        await page.deleteSongFromSetlist(0)
      } finally {
        db.updateSetlist = realSave
      }
      expect(shownToast()).to.include({
        message: "Couldn't remove the song from the setlist.",
        kind: 'error',
        details: 'disk full',
      })
    })
  })

  describe('a change that cannot be saved', () => {
    /** The setlist cannot be written while `work` runs, as where the disk is full */
    async function unwritable(work: () => Promise<unknown>) {
      const realSave = db.updateSetlist
      db.updateSetlist = async () => {
        throw new Error('disk full')
      }
      try {
        await work()
      } finally {
        db.updateSetlist = realSave
      }
    }
    const said = (message: string) =>
      expect(shownToast()).to.include({ message, kind: 'error', details: 'disk full' })
    const again = async () => {
      const { action } = must(shownToast())
      clearToasts()
      await must(action).run()
    }

    it('is told of when a song is moved, which stays where it was, and can be tried again', async () => {
      const setlist = await open(3)
      await unwritable(() => page.moveSong(0, 2))
      said("Couldn't move the song.")
      expect(titles(page.songs)).to.deep.equal(['Alpha', 'Bravo', 'Charlie'])

      await again()
      await waitUntil(async () => (await savedTitles(setlist.id))[2] === 'Alpha', 'the move')
      expect(titles(page.songs)).to.deep.equal(['Bravo', 'Charlie', 'Alpha'])
      expect(shownToast()).to.equal(null)
    })

    it('moves nothing else when it is tried again after another song has taken its place', async () => {
      const setlist = await open(3)
      await unwritable(() => page.moveSong(0, 2))
      const { action } = must(shownToast())
      await page.moveSong(2, 0)
      await must(action).run()
      await settle()
      expect(await savedTitles(setlist.id)).to.deep.equal(['Charlie', 'Alpha', 'Bravo'])
    })

    it('is told of when a key is changed in the overview, and can be tried again', async () => {
      const setlist = await open(3)
      await unwritable(() => page.changeSongKeyInSetlist(1, 'D'))
      said("Couldn't change the key of the song.")

      await again()
      const key = async () => must(await db.getSetlist(setlist.id)).songs[1].key
      await waitUntil(async () => (await key()) === 'D', 'the key')
    })

    it('is told of when the key is changed on the song, which is shown in it all the same', async () => {
      const setlist = await open(3)
      page.showSong(0, true)
      page.currentSongIndex = 0
      const drawn = () => must(root.querySelector<SongDisplay>('#song-0 song-display'))
      await unwritable(() => page.handleKeyChange('A'))
      said("Couldn't save the change to Alpha.")
      // (written in G, with a C: which is a D in the key of A)
      const chords = () => JSON.stringify(drawn().parsed?.sections)
      await waitUntil(() => chords().includes('"D"'), 'the chart in the new key')
      expect(must(await db.getSetlist(setlist.id)).songs[0].key).to.equal('G')

      await again()
      const key = async () => must(await db.getSetlist(setlist.id)).songs[0].key
      await waitUntil(async () => (await key()) === 'A', 'the key')
    })
  })

  describe('a song that fails before anything is changed', () => {
    it('is said so, with nothing to put back, when it cannot be added', async () => {
      const setlist = await open(2)
      const broken = {
        get metadata(): never {
          throw new Error('unreadable chart')
        },
      }

      await page.addSongToSetlist(broken as never)

      expect(shownToast()?.details).to.equal('unreadable chart')
      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Bravo'])
    })
  })

  describe('a setlist that changed behind the page', () => {
    /** The stored setlist, in the other order (a sync saved it) */
    async function reversedBehindThePage(id: string) {
      await db.updateSetlist(id, setlist => {
        setlist.songs.reverse()
        setlist.songs.forEach((entry, order) => {
          entry.order = order
        })
      })
    }

    it('does not remove the song now at that place, and shows the setlist as stored', async () => {
      const setlist = await open(3)
      await reversedBehindThePage(setlist.id)

      await page.deleteSongFromSetlist(0)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Charlie', 'Bravo', 'Alpha'])
      expect(titles(page.songs)).to.deep.equal(['Charlie', 'Bravo', 'Alpha'])
    })

    it('does not change the key of the song now at that place', async () => {
      const setlist = await open(3)
      await reversedBehindThePage(setlist.id)

      await page.changeSongKeyInSetlist(0, 'D')

      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.songs.map(entry => entry.key)).to.deep.equal(['G', 'G', 'G'])
      expect(titles(page.songs)).to.deep.equal(['Charlie', 'Bravo', 'Alpha'])
    })

    it('does not move the song now at that place, and shows the setlist as stored', async () => {
      const setlist = await open(3)
      await reversedBehindThePage(setlist.id)

      await page.moveSong(0, 2)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Charlie', 'Bravo', 'Alpha'])
      expect(titles(page.songs)).to.deep.equal(['Charlie', 'Bravo', 'Alpha'])
    })

    it('does nothing for a setlist that has gone', async () => {
      const setlist = await open(2)
      await db.deleteSetlist(setlist.id)

      await page.addSongToSetlist(asLibrarySong(songs[3]))
      expect(shownToast()).to.equal(null)
      expect(await page.editSetlist(() => undefined)).to.equal(undefined)
    })

    it('says so in the log, and removes nothing, when no setlist is shown', async () => {
      const unstarted = new SetlistPage({ root, setlistId: 'nope', db })
      await unstarted.deleteSongFromSetlist(0)
      expect(errors.map(args => args[0])).to.deep.equal(['No current setlist'])
      expect(await unstarted.editSetlist(() => undefined)).to.equal(undefined)
    })
  })

  describe('removing a song that cannot be saved', () => {
    it('keeps it in place, and Try again removes that song and not the next', async () => {
      const setlist = await open()
      const realSave = db.updateSetlist
      db.updateSetlist = async () => {
        throw new Error('disk full')
      }
      try {
        await page.deleteSongFromSetlist(0)
      } finally {
        db.updateSetlist = realSave
      }
      expect(page.currentSetlist?.songs.map(entry => entry.order)).to.deep.equal([0, 1, 2])
      expect(await savedTitles(setlist.id)).to.deep.equal(['Alpha', 'Bravo', 'Charlie'])

      must(shownToast()?.action).run()
      await until(async () => (await savedTitles(setlist.id)).length === 2)

      expect(await savedTitles(setlist.id)).to.deep.equal(['Bravo', 'Charlie'])
    })
  })

  describe("changing a song's key in the setlist", () => {
    it('saves the key and shows the song in it', async () => {
      const setlist = await open()

      await page.changeSongKeyInSetlist(1, 'A')

      const saved = must(await db.getSetlist(setlist.id))
      expect(saved.songs.map(entry => entry.key)).to.deep.equal(['G', 'A', 'G'])
      expect(page.songs[1].currentKey).to.equal('A')
    })

    it('ignores a song that is not there', async () => {
      const setlist = await open()
      const before = must(await db.getSetlist(setlist.id)).modifiedDate

      await page.changeSongKeyInSetlist(7, 'A')

      expect(must(await db.getSetlist(setlist.id)).modifiedDate).to.equal(before)
    })
  })

  describe('re-rendering a song', () => {
    it('shows the setlist key after the entry changes', async () => {
      const setlist = await open()
      must(page.currentSetlist).songs[0].key = 'A'

      await page.reRenderSong(0)

      expect(page.songs[0].currentKey).to.equal('A')
      expect(page.songs[0].parsed.metadata.key).to.equal('A')
      const display = must(
        root.querySelector<HTMLElement & { parsed: (typeof page.songs)[0]['parsed'] }>(
          '#song-0 song-display'
        )
      )
      expect(display.parsed.metadata.key).to.equal('A')
      expect(setlist.id).to.equal(must(page.currentSetlistId))
    })

    it('shows the tempo the entry overrides', async () => {
      await open()
      must(page.currentSetlist).songs[0].tempo = 120

      await page.reRenderSong(0)

      expect(page.songs[0].currentBPM).to.equal(120)
      expect(page.songs[0].metadata.tempo).to.equal(120)
    })

    it('takes the tempo note from the time signature', async () => {
      await open()
      const canonical = must(page.songs[0]._canonicalSong)
      page.songs[0]._canonicalSong = {
        ...canonical,
        chordpro: canonical.chordpro.replace('{tempo: 90}', '{tempo: 90}\n{time: 6/8}'),
        metadata: { ...canonical.metadata, timeSignature: '6/8' },
      }

      await page.reRenderSong(0)

      expect(page.songs[0].metadata.timeSignature).to.equal('6/8')
      expect(page.songs[0].metadata.tempoNote).to.equal('1/8')
    })

    it('replaces the song display, once', async () => {
      await open()

      await page.reRenderSong(1)

      expect(root.querySelectorAll('#song-1 song-display')).to.have.length(1)
    })

    it('ignores an index outside the setlist', async () => {
      await open()
      const before = root.innerHTML

      await page.reRenderSong(-1)
      await page.reRenderSong(3)

      expect(root.innerHTML).to.equal(before)
    })
  })

  describe("a song's media preferences", () => {
    const prefsOf = (index: number) =>
      getSongUserPrefs(page.songs[index].songId, must(page.db).spaceId)

    /** The song-change events sent while `act` runs */
    async function eventsDuring(act: () => void) {
      const events: SongChangeEvent[] = []
      const listen = (event: Event) => events.push(event as SongChangeEvent)
      document.addEventListener(SongChangeEvent.type, listen)
      try {
        act()
      } finally {
        document.removeEventListener(SongChangeEvent.type, listen)
      }
      return events
    }

    afterEach(() => {
      localStorage.removeItem(`song-prefs-${db.spaceId}`)
    })

    it('remembers the double click for the song being shown, and tells the media player', async () => {
      await open()
      page.currentSongIndex = 1

      const events = await eventsDuring(() => page.saveSongMediaPref('doubleClick', true))

      expect(prefsOf(1)?.doubleClick).to.equal(true)
      expect(prefsOf(0)).to.equal(null)
      expect(events).to.have.length(1)
      expect(events[0].song?.title).to.equal('Bravo')
      expect(events[0].mediaPrefs.doubleClick).to.equal(true)
    })

    it('remembers the pad set, and that there is none again', async () => {
      await open()
      page.currentSongIndex = 0

      page.saveSongMediaPref('padSetId', 'pads-1')
      expect(prefsOf(0)?.padSetId).to.equal('pads-1')

      const events = await eventsDuring(() => page.saveSongMediaPref('padSetId', undefined))
      expect(prefsOf(0)?.padSetId).to.equal(undefined)
      expect(events[0].mediaPrefs.padSetId).to.equal(undefined)
    })

    it('does nothing on the overview, where no song is being shown', async () => {
      await open()
      page.currentSongIndex = -1

      const events = await eventsDuring(() => page.saveSongMediaPref('doubleClick', true))

      expect(events).to.deep.equal([])
      expect(prefsOf(0)).to.equal(null)
    })
  })

  describe('the capo preference', () => {
    const capoOf = (index: number) =>
      must(root.querySelector<HTMLElement & { capo: number }>(`#song-${index} song-display`)).capo

    it('shows no capo while the preference is off', async () => {
      await open()
      page.songs[0].currentCapo = 2

      page.refreshSongs()
      await settle()

      expect(capoOf(0)).to.equal(0)
    })

    it("shows each song's capo when the preference is turned on, and hides it again when it is turned off", async () => {
      await open()
      await page.header.show(page.songs[0], true)
      page.songs[0].currentCapo = 2
      page.songs[1].currentCapo = 4
      setCapoPreference(true)
      window.dispatchEvent(new CapoPreferenceEvent(true))
      await settle()

      expect([capoOf(0), capoOf(1), capoOf(2)]).to.deep.equal([2, 4, 0])
      // (the header offers it)
      expect(
        must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata')).changeable
      ).to.include('capo')

      setCapoPreference(false)
      window.dispatchEvent(new CapoPreferenceEvent(false))
      await settle()

      expect([capoOf(0), capoOf(1)]).to.deep.equal([0, 0])
      expect(
        must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata')).changeable
      ).not.to.include('capo')
    })

    describe('with the preference on when the setlist is opened', () => {
      beforeEach(() => setCapoPreference(true))

      /** Be on a song, as if scrolled to it: without the observer of what is in view putting it back */
      const showSong = (index: number) => {
        page.sectionObserver?.disconnect()
        page.currentSongIndex = index
      }

      it('shows the capo selector, on the first song’s capo', async () => {
        await open()
        await page.header.show(page.songs[0], true)
        const selector = must(root.querySelector<HTMLElement & { value: number }>('#capo-selector'))
        expect(
          must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata')).changeable
        ).to.include('capo')
        expect(selector.value).to.equal(0)
      })

      it('shows a capo chosen in the selector on the song, and not on the others', async () => {
        await open()
        showSong(0)
        const selector = must(root.querySelector<HTMLElement>('#capo-selector'))

        selector.dispatchEvent(new CapoChangeEvent(3))
        await waitUntil(() => capoOf(0) === 3, undefined, { timeout: 2000 })

        expect(page.songs[0].currentCapo).to.equal(3)
        expect(capoOf(0)).to.equal(3)
        expect(capoOf(1)).to.equal(0)
      })

      it('keeps a capo to the whole numbers there are', async () => {
        await open()
        showSong(0)
        await page.handleCapoChange(40)
        expect(page.songs[0].currentCapo).to.equal(11)
        // The same again changes nothing
        await page.handleCapoChange(11)
        expect(page.songs[0].currentCapo).to.equal(11)
      })

      it('does nothing on the overview, where no song is being shown', async () => {
        await open()
        page.currentSongIndex = -1
        await page.handleCapoChange(4)
        expect(page.songs.every(song => !song.currentCapo)).to.equal(true)
      })
    })

    it('does nothing when an event brings no change', async () => {
      await open()
      page.songs[0].currentCapo = 2

      window.dispatchEvent(new CapoPreferenceEvent(false))
      await settle()

      expect(capoOf(0)).to.equal(0)
    })
  })

  describe('the guitar tuning', () => {
    const tuningOf = (index: number) =>
      must(
        root.querySelector<HTMLElement & { tuning: number | null }>(`#song-${index} song-display`)
      ).tuning
    const bar = () => must(root.querySelector<SetlistBar>('#setlist-bar'))
    const stored = () => JSON.parse(localStorage.getItem(`state-${page.currentSetlistId}`) ?? '{}')

    afterEach(() => {
      setTuningPreference(0)
      localStorage.removeItem('tuning')
    })

    it('offers none on the overview, and has no tuning on the songs while the capo and tuning controls are off', async () => {
      setTuningPreference(1)
      await open()
      expect(bar().showTuning).to.equal(false)
      expect(page.instrument.tuning()).to.equal(0)
      expect([tuningOf(0), tuningOf(1)]).to.deep.equal([0, 0])
    })

    describe('with the controls on when the setlist is opened', () => {
      beforeEach(() => setCapoPreference(true))

      it('gives the overview’s bar the device’s tuning, and gives the songs none of their own', async () => {
        setTuningPreference(1)
        await open()
        expect(bar().tuning).to.equal(null)
        expect(bar().deviceTuning).to.equal(1)
        expect(page.instrument.tuning()).to.equal(1)
        expect([tuningOf(0), tuningOf(1)]).to.deep.equal([null, null])
      })

      it('keeps a tuning chosen for the setlist, on the device, and gives it to every song and the header', async () => {
        setTuningPreference(1)
        await open()
        const metadata = must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata'))
        page.instrument.changeTuning(2)
        await settle()
        expect(stored().tuning).to.equal(2)
        expect(page.instrument.tuning()).to.equal(2)
        expect(bar().tuning).to.equal(2)
        expect([tuningOf(0), tuningOf(1)]).to.deep.equal([2, 2])
        expect(metadata.tuning).to.equal(2)

        // (and the device's again, when asked for)
        page.instrument.changeTuning(null)
        await settle()
        expect('tuning' in stored()).to.equal(false)
        expect(page.instrument.tuning()).to.equal(1)
        expect(bar().tuning).to.equal(null)
        expect([tuningOf(0), tuningOf(1)]).to.deep.equal([null, null])
        expect(metadata.tuning).to.equal(1)
      })

      it('takes a tuning chosen in the overview’s bar, which is there in edit mode', async () => {
        await open()
        expect(bar().editMode).to.equal(false)
        page.overview.setEditMode(true)
        expect(bar().editMode).to.equal(true)
        bar().dispatchEvent(new SetlistBarTuningEvent(1))
        await settle()
        expect(page.instrument.tuning()).to.equal(1)
        page.overview.setEditMode(false)
      })

      it('carries on when there is no overview to show it in', async () => {
        await open()
        root.querySelector('setlist-overview')?.remove()
        expect(() => page.instrument.changeTuning(1)).to.not.throw()
        expect(page.instrument.tuning()).to.equal(1)
      })

      it('follows the device’s tuning when it is changed, unless the setlist has its own', async () => {
        await open()
        setTuningPreference(2)
        await settle()
        expect(page.instrument.tuning()).to.equal(2)
        page.instrument.changeTuning(0)
        setTuningPreference(1)
        window.dispatchEvent(new TuningPreferenceEvent(1))
        page.overview.setEditMode(true)
        await settle()
        expect(page.instrument.tuning()).to.equal(0)
        expect(bar().deviceTuning).to.equal(1)
        page.overview.setEditMode(false)
      })

      it('starts the capo picker’s keys from the tuning, as the shapes are played in it', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 0
        await page.header.show(must(page.songs[0]), true)
        const selector = must(
          root.querySelector<HTMLElement & { referenceKey: string }>('#capo-selector')
        )
        const untuned = selector.referenceKey
        expect(untuned).to.not.equal('')
        page.instrument.changeTuning(2)
        expect(selector.referenceKey).to.not.equal(untuned)
      })
    })
  })

  describe('the instrument pitch', () => {
    const pitchOfDisplay = (index: number) =>
      must(
        root.querySelector<HTMLElement & { pitch: string | null }>(`#song-${index} song-display`)
      ).pitch
    const bar = () => must(root.querySelector<SetlistBar>('#setlist-bar'))
    const stored = () => JSON.parse(localStorage.getItem(`state-${page.currentSetlistId}`) ?? '{}')

    afterEach(() => {
      setPitchControlsPreference(false)
      setPitchPreference('concert')
      localStorage.removeItem('enable_pitch')
      localStorage.removeItem('pitch')
    })

    it('offers none on the overview, and has concert pitch on the songs while the pitch controls are off', async () => {
      setPitchPreference('eb')
      await open()
      page.overview.setEditMode(true)
      await settle()
      expect(bar().showPitch).to.equal(false)
      expect([pitchOfDisplay(0), pitchOfDisplay(1)]).to.deep.equal(['concert', 'concert'])
      page.overview.setEditMode(false)
    })

    describe('with the controls on when the setlist is opened', () => {
      beforeEach(() => setPitchControlsPreference(true))

      it('gives the songs none of their own while neither the setlist nor they have one', async () => {
        setPitchPreference('eb')
        await open()
        expect([pitchOfDisplay(0), pitchOfDisplay(1)]).to.deep.equal([null, null])
        expect(page.instrument.pitchOf(page.songs[0])).to.deep.equal({
          own: null,
          followed: 'eb',
          shown: 'eb',
        })
      })

      it('keeps a pitch chosen for the setlist, on the device, and gives it to every song, then the device’s again', async () => {
        setPitchPreference('eb')
        await open()
        page.overview.setEditMode(true)
        page.instrument.changePitch('bb')
        await settle()
        expect(stored().pitch).to.equal('bb')
        expect(bar().pitch).to.equal('bb')
        expect([pitchOfDisplay(0), pitchOfDisplay(1)]).to.deep.equal(['bb', 'bb'])
        page.instrument.changePitch(null)
        await settle()
        expect('pitch' in stored()).to.equal(false)
        expect(bar().pitch).to.equal(null)
        expect(bar().devicePitch).to.equal('eb')
        expect([pitchOfDisplay(0), pitchOfDisplay(1)]).to.deep.equal([null, null])
        page.overview.setEditMode(false)
      })

      it('keeps a pitch chosen for a song, which is that song’s alone and wins over the setlist’s', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 1
        page.instrument.changePitch('bb')
        page.instrument.changeSongPitch('f')
        await settle()
        expect(page.songs[1].currentPitch).to.equal('f')
        expect(pitchOfDisplay(1)).to.equal('f')
        expect(pitchOfDisplay(0)).to.equal('bb')
        expect(Object.values(stored().pitches)).to.deep.equal(['f'])
        expect(page.instrument.pitchOf(page.songs[1])).to.deep.equal({
          own: 'f',
          followed: 'bb',
          shown: 'f',
        })
        // (the same again changes nothing; none follows the setlist's again)
        page.instrument.changeSongPitch('f')
        page.instrument.changeSongPitch(null)
        await settle()
        expect(pitchOfDisplay(1)).to.equal('bb')
        expect('pitches' in stored()).to.equal(false)
      })

      it('goes back to the setlist’s when the song is reset', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 1
        page.instrument.changeSongPitch('f')
        expect(page.songs[1].currentPitch).to.equal('f')
        await page.resetCurrentSong()
        expect(page.songs[1].currentPitch).to.equal(null)
      })

      it('does nothing for a song on the overview, where none is shown', async () => {
        await open()
        page.currentSongIndex = -1
        page.instrument.changeSongPitch('bb')
        expect(page.songs.every(song => song.currentPitch === null)).to.equal(true)
      })

      it('says the instrument in the song’s header, and follows the device’s pitch when it is changed', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 0
        const metadata = must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata'))
        await page.header.show(must(page.songs[0]), true)
        expect(metadata.instrument).to.equal('')
        setPitchPreference('eb')
        window.dispatchEvent(new PitchPreferenceEvent('eb'))
        await settle()
        expect(metadata.instrument).to.equal('E♭')
        const selector = must(
          root.querySelector<HTMLElement & { value: string; followed: string }>('#pitch-selector')
        )
        expect(selector.value).to.equal('')
        expect(selector.followed).to.equal('eb')
        page.instrument.changeSongPitch('concert')
        expect(metadata.instrument).to.equal('')
        expect(selector.value).to.equal('concert')
      })

      it('shows the song’s picker only while the controls are on', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 0
        const said = must(root.querySelector<MusicalMetadataDisplay>('#musical-metadata'))
        await page.header.show(page.songs[0], true)
        expect(said.changeable).to.include('pitch')
        setPitchControlsPreference(false)
        window.dispatchEvent(new PitchControlsEvent(false))
        await settle()
        expect(said.changeable).not.to.include('pitch')
        expect([pitchOfDisplay(0), pitchOfDisplay(1)]).to.deep.equal(['concert', 'concert'])
      })

      it('takes a pitch chosen in the overview’s bar', async () => {
        await open()
        bar().dispatchEvent(new SetlistBarPitchEvent('f'))
        expect(page.instrument.pitchOf(page.songs[0]).shown).to.equal('f')
        expect(stored().pitch).to.equal('f')
      })

      it('takes a pitch chosen in the song’s picker, and lets it be chosen in edit mode', async () => {
        await open()
        page.sectionObserver?.disconnect()
        page.currentSongIndex = 0
        const selector = must(root.querySelector<PitchSelector>('#pitch-selector'))
        selector.dispatchEvent(new PitchChangeEvent('eb'))
        expect(page.songs[0].currentPitch).to.equal('eb')
        // (edit mode on a song makes the picker a button; leaving it makes it text again)
        must(root.querySelector<HTMLElement>('#app-header')).dispatchEvent(
          new EditModeToggleEvent()
        )
        await settle()
        expect(selector.editMode).to.equal(true)
        must(root.querySelector<HTMLElement>('#app-header')).dispatchEvent(
          new EditModeToggleEvent()
        )
        await settle()
        expect(selector.editMode).to.equal(false)
      })

      it('carries on when there is no overview to show it in', async () => {
        await open()
        root.querySelector('setlist-overview')?.remove()
        expect(() => page.instrument.changePitch('bb')).to.not.throw()
        expect(page.instrument.pitchOf(page.songs[0]).shown).to.equal('bb')
      })
    })
  })

  describe('watching which song is in view', () => {
    it('starts again, with the old observer let go, when it is set up a second time', async () => {
      await open()
      const first = must(page.sectionObserver)
      let disconnected = 0
      const realDisconnect = first.disconnect.bind(first)
      first.disconnect = () => {
        disconnected++
        realDisconnect()
      }

      page.setupSectionObserver()

      expect(disconnected).to.equal(1)
      expect(page.sectionObserver).to.not.equal(first)
    })
  })
})
