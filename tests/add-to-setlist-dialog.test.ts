/**
 * "Add to setlist" on a song that is open in the library (src/components/add-to-setlist-dialog.ts, src/js/library/add-library-song.ts): which setlists
 * are offered, who it is for, and that the song goes in as it was tried. Over real spaces on this device.
 */
import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/add-to-setlist-dialog.ts'
import type { AddToSetlistDialog } from '../src/components/add-to-setlist-dialog.ts'
import type { AppModal } from '../src/components/app-modal.ts'
import type { EditScopeDialog } from '../src/components/edit-scope-dialog.ts'
import { type NewSetlistDialog, NewSetlistEvent } from '../src/components/new-setlist-dialog.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import type { SectionState, Setlist, TeamLink } from '../src/js/data-types.ts'
import { ChordlessDB, openSpace } from '../src/js/db.ts'
import type { TriedSong } from '../src/js/library/add-library-song.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { getSongWithContent } from '../src/js/library/song-read.ts'
import { loadSetlistLocalState } from '../src/js/setlist/local-state.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { forgetLibraries } from '../src/js/spaces/library-scope.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { setlistTitle } from '../src/js/utils/date-utils.ts'
import { requestResult } from '../src/js/utils/idb.ts'
import { must } from './must.ts'
import {
  clearToasts,
  deleteDatabase,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'
import { chartText } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const LYRICS: SectionState = { hideMode: 'chords', isCollapsed: false, isHidden: false }
const unique = () => crypto.randomUUID().slice(0, 8)

describe('adding a library song to a setlist', () => {
  let visited: string[]
  let registry: LibraryRegistry
  const registryName = `registry-${unique()}`
  const spaces: string[] = []

  beforeEach(async () => {
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    })
    registry = new LibraryRegistry(registryName)
    await registry.init()
    forgetLibraries(registry)
  })
  afterEach(async () => {
    setRouter(null)
    clearToasts()
    for (const id of spaces.splice(0)) {
      localStorage.removeItem(`chordless:me:${id}`)
      await deleteSpace(id).catch(() => {})
    }
    registry.db?.close()
    forgetLibraries(new LibraryRegistry(`unused-${unique()}`))
    await deleteDatabase(registryName)
  })

  /** A space, or a team of a church, with Ruth and Ann, who is using it */
  async function space(name: string, team?: Partial<TeamLink>) {
    const { id } = await createSpace(`${name} ${unique()}`)
    spaces.push(id)
    if (team)
      await updateSpace(id, {
        name,
        team: { id: `team-${id}`, churchId: 'c1', role: 'writer', followed: true, ...team },
      })
    localStorage.setItem(`chordless:me:${id}`, 'ann')
    return id
  }
  async function using<T>(id: string, use: (db: ChordlessDB) => T | Promise<T>): Promise<T> {
    const db = await openSpace(id)
    try {
      return await use(db)
    } finally {
      db.db?.close()
    }
  }
  /** The church's people, written as a sync writes them (nobody changes them on a device) */
  const people = (id: string) =>
    using(id, async db => {
      const store = must(db.db).transaction('people', 'readwrite').objectStore('people')
      for (const [person, name] of [['ruth', 'Ruth'], ['ann', 'Ann']]) // biome-ignore format: one line
        await requestResult(store.put({ id: person, name, emails: [], modifiedDate: '' }))
    })
  const setlistOn = (id: string, date: string, fields: Partial<Setlist> = {}) =>
    using(id, async db => {
      const setlist = createSetlist({ date, leaderId: 'ann', ...fields } as never)
      await db.addSetlist(setlist)
      return setlist.id
    })
  /** A song of the space's library, tried in A with its first section as its lyrics (`version`: as the church's library has it) */
  const tried = (id: string, set: Partial<TriedSong> = {}, version?: number): Promise<TriedSong> =>
    using(id, async db => {
      const { uuid } = await createSong(chartText('Tried'), { importSource: 'file' }, db)
      if (version)
        await db.updateSong(uuid, song => {
          song.version = version
        })
      const song = await getSongWithContent(uuid, db)
      return { song, spaceId: id, key: 'A', tempo: 72, sections: { 0: LYRICS }, ...set }
    })
  const songsOf = (id: string, setlist: string) =>
    using(id, async db => must(await db.getSetlist(setlist)).songs)
  const sectionsOf = async (id: string, setlist: string) =>
    loadSetlistLocalState(setlist, await songsOf(id, setlist)).sectionState

  async function open(song: TriedSong) {
    const dialog = await fixture<AddToSetlistDialog>(
      html`<add-to-setlist-dialog></add-to-setlist-dialog>`
    )
    await dialog.open(song)
    const root = must(dialog.shadowRoot)
    const $ = <T extends HTMLElement>(selector: string) => must(root.querySelector<T>(selector))
    const select = () => $<HTMLSelectElement>('select')
    return {
      dialog,
      $,
      isOpen: () => $<AppModal>('app-modal').open,
      text: () => must($('app-modal').textContent).replace(/\s+/g, ' '),
      select,
      choose: async (value: string) => {
        select().value = value
        select().dispatchEvent(new Event('change'))
        await dialog.updateComplete
      },
      /** The headings, and what is under each */
      offered: () =>
        [...select().children].map(each =>
          each instanceof HTMLOptGroupElement
            ? [each.label, ...[...each.children].map(({ textContent }) => textContent)]
            : each.textContent
        ),
      add: () => $('.add').click(),
      answer: async (id: 'scope-me' | 'scope-everyone' | null) => {
        const scope = $<EditScopeDialog>('edit-scope-dialog')
        await waitUntil(() => scope._modal.value?.open, 'the question')
        if (id) must(scope.shadowRoot?.querySelector<HTMLElement>(`#${id}`)).click()
        else scope._modal.value?.close()
      },
    }
  }
  const added = () => waitUntil(() => shownToast(), 'it to say so')

  it('puts it at the end of the next setlist to come, in its key, with its sections kept for the person', async () => {
    const id = await space('Mine')
    await setlistOn(id, '2020-01-05')
    const next = await setlistOn(id, '2099-01-04')
    await setlistOn(id, '2099-02-01')
    const song = await tried(id)
    const { select, text, add, isOpen } = await open(song)
    expect(select().value).to.equal(next)
    expect(text()).to.contain('Tried goes in at the end, in A.')
    expect(text()).to.contain('The sections you changed stay as you have them, just for you.')
    add()
    expect(isOpen()).to.equal(false)
    await added()
    const songs = await songsOf(id, next)
    expect(songs.map(({ songUuid, key, tempo, local }) => [songUuid, key, tempo, local])).to.deep.equal([[song.song.uuid, 'A', 72, undefined]]) // biome-ignore format: one line
    expect(await sectionsOf(id, next)).to.deep.equal({ 0: { 0: LYRICS } })
    // (the library is still there: the setlist is gone to only from the message)
    expect(visited).to.deep.equal([])
    expect(shownToast()?.message).to.equal(
      `Added to ${setlistTitle({ date: '2099-01-04' }, 'short')}`
    )
    shownToast()?.action?.run()
    expect(visited).to.deep.equal([`/setlist/${next}/song/0`])
  })

  it('lists those to come, the soonest first, then a new one, then the earlier ones, the latest first', async () => {
    const id = await space('Mine')
    for (const [date, name] of [['2099-02-01', 'C'], ['2020-01-05', 'A'], ['2099-01-04', 'B'], ['2020-02-02', 'Z']] as const) await setlistOn(id, date, { name }) // biome-ignore format: one line
    const { offered } = await open(await tried(id))
    const names = offered().map(each =>
      Array.isArray(each) ? [each[0], ...each.slice(1).map(title => title?.slice(-1))] : each
    )
    expect(names).to.deep.equal([['Coming up', 'B', 'C'], 'A new setlist', ['Earlier', 'Z', 'A']])
  })

  it('says of a setlist that has the song already, which can have it again, shown as it was there', async () => {
    const id = await space('Mine')
    const song = await tried(id, { sections: {} })
    const first = await setlistOn(id, '2099-01-04')
    const { add, text } = await open({ ...song, sections: { 1: LYRICS } })
    expect(text()).not.to.contain('Already')
    add()
    await added()
    clearToasts()

    const again = await open(song)
    expect(again.text()).to.contain('is in this setlist already: song 1, in ')
    expect(again.text()).not.to.contain('The sections you changed')
    again.add()
    await added()
    expect(await songsOf(id, first)).to.have.length(2)
    expect((await sectionsOf(id, first))[1]).to.deep.equal({ 1: LYRICS })
  })

  it('opens the setlist at the song that is there, where that is chosen', async () => {
    const id = await space('Mine')
    const setlist = await setlistOn(id, '2099-01-04')
    const song = await tried(id)
    ;(await open(song)).add()
    await added()
    const { $, isOpen } = await open(song)
    expect($('.add').textContent).to.equal('Add it again')
    $('.go').click()
    expect(isOpen()).to.equal(false)
    expect(visited.at(-1)).to.equal(`/setlist/${setlist}/song/0`)
    expect(await songsOf(id, setlist)).to.have.length(1)
  })

  it('shows its sections as they start, where the setlist had it once and the person has changed none', async () => {
    const id = await space('Mine')
    const setlist = await setlistOn(id, '2099-01-04')
    const song = await tried(id)
    const { add } = await open(song)
    add()
    await added()
    clearToasts()
    expect(await sectionsOf(id, setlist)).to.deep.equal({ 0: { 0: LYRICS } })
    await using(id, db =>
      db.updateSetlist(setlist, stored => {
        stored.songs = []
      })
    )
    const second = await open({ ...song, sections: {} })
    second.add()
    await added()
    expect(await sectionsOf(id, setlist)).to.deep.equal({})
  })

  it('goes in a new setlist, made for it, where there is none to come', async () => {
    const id = await space('Mine')
    const { select, $, add } = await open(await tried(id))
    expect(select().value).to.equal(`new:${id}`)
    add()
    const asked = $<NewSetlistDialog>('new-setlist-dialog')
    await waitUntil(() => asked.shadowRoot?.querySelector('setlist-details-form'), 'the form')
    expect(asked.allowOtherLeader).to.equal(true)
    const made = createSetlist({ date: '2099-03-01', name: 'New' } as never)
    asked.dispatchEvent(new NewSetlistEvent(made))
    await added()
    expect((await songsOf(id, made.id)).map(({ key }) => key)).to.deep.equal(['A'])
  })

  it('says when it could not be added, and tries again without making the new setlist twice', async () => {
    const id = await space('Mine')
    const { $, add } = await open(await tried(id))
    add()
    const asked = $<NewSetlistDialog>('new-setlist-dialog')
    await waitUntil(() => asked.shadowRoot?.querySelector('setlist-details-form'), 'the form')
    const made = createSetlist({ date: '2099-03-01' } as never)
    const { updateSetlist } = ChordlessDB.prototype
    ChordlessDB.prototype.updateSetlist = async () => undefined
    try {
      asked.dispatchEvent(new NewSetlistEvent(made))
      await added()
    } finally {
      ChordlessDB.prototype.updateSetlist = updateSetlist
    }
    const failed = must(shownToast())
    expect([failed.kind, failed.details]).to.deep.equal(['error', 'Setlist not found'])
    clearToasts()
    failed.action?.run()
    await added()
    expect(shownToast()?.kind).to.equal('info')
    expect(await songsOf(id, made.id)).to.have.length(1)
  })

  describe('in a church', () => {
    /** Two teams of a church that read its one library */
    async function church(team: Partial<TeamLink> = {}) {
      const sunday = await space('Sunday', team)
      const youth = await space('Youth', { role: 'reader', ...team })
      await registry.putLibrary({
        id: 'church-c1',
        kind: 'church',
        churchId: 'c1',
        name: 'Church',
        movedFrom: [sunday, youth],
        movedAt: 'NOW',
        syncAfter: 'done',
      })
      forgetLibraries(registry)
      await people(sunday)
      return { sunday, youth }
    }
    afterEach(() => deleteDatabase('church-c1'))

    it('offers the setlists of every team that shares its library, each with its team, and no other’s', async () => {
      const { sunday, youth } = await church()
      const other = await space('Mine')
      await setlistOn(other, '2099-01-01', { name: 'Not this' })
      const theirs = await setlistOn(youth, '2099-01-04', { name: 'Y' })
      await setlistOn(sunday, '2099-01-11', { name: 'S' })
      const { offered, choose, add } = await open(await tried(sunday, {}, 1))
      const [coming, made] = offered()
      expect((coming as string[]).slice(1).map(words => words.split(' - ')[1])).to.deep.equal(['Y · Youth', 'S · Sunday']) // biome-ignore format: one line
      // (one can be made where the person is a worship leader, and not where they are a team member)
      expect(made).to.equal('A new setlist · Sunday')
      expect(offered()).to.have.length(2)
      await choose(theirs)
      add()
      await added()
      // (they may not change Youth's: it is added for themselves)
      expect((await songsOf(youth, theirs)).map(({ local }) => local)).to.deep.equal([true])
      expect(shownToast()?.message).to.contain('just for you')
    })

    for (const [answer, local] of [['scope-me', true], ['scope-everyone', undefined]] as const) // biome-ignore format: one line
      it(`asks who it is for where another person leads, and goes by that: ${answer}`, async () => {
        const { sunday } = await church()
        const setlist = await setlistOn(sunday, '2099-01-04', { leaderId: 'ruth' })
        const dialog = await open(await tried(sunday, {}, 1))
        dialog.add()
        await dialog.answer(answer)
        await added()
        expect((await songsOf(sunday, setlist)).map(each => each.local)).to.deep.equal([local])
      })

    it('adds nothing where that question is closed', async () => {
      const { sunday } = await church()
      const setlist = await setlistOn(sunday, '2099-01-04', { leaderId: 'ruth' })
      const dialog = await open(await tried(sunday, {}, 1))
      dialog.add()
      await dialog.answer(null)
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(await songsOf(sunday, setlist)).to.deep.equal([])
      expect(shownToast()).to.equal(null)
    })

    it('makes a new setlist in the team chosen, which only its worship leaders lead', async () => {
      const { sunday, youth } = await church({ role: 'writer' })
      const { choose, add, $ } = await open(await tried(sunday, {}, 1))
      await choose(`new:${youth}`)
      add()
      const asked = $<NewSetlistDialog>('new-setlist-dialog')
      await waitUntil(() => asked.shadowRoot?.querySelector('setlist-details-form'), 'the form')
      expect(asked.allowOtherLeader).to.equal(false)
      const made = createSetlist({ date: '2099-03-01', leaderId: 'ann' } as never)
      asked.dispatchEvent(new NewSetlistEvent(made))
      await added()
      expect((await songsOf(youth, made.id)).map(({ local }) => local)).to.deep.equal([undefined])
    })

    it('keeps a song the church’s library has not got yet on this device', async () => {
      const { sunday } = await church()
      const setlist = await setlistOn(sunday, '2099-01-04')
      const { add } = await open(await tried(sunday))
      add()
      await added()
      expect((await songsOf(sunday, setlist)).map(({ local }) => local)).to.deep.equal([true])
    })

    it('says there is nowhere to add it, where there is no setlist and the person may make none', async () => {
      const { youth } = await church({ role: 'reader' })
      const { text, dialog } = await open(await tried(youth, {}, 1))
      expect(text()).to.contain('There are no setlists to add it to.')
      expect(dialog.shadowRoot?.querySelector('select') === null).to.equal(true)
    })

    it('offers an earlier setlist where there is none to come and none can be made', async () => {
      const { youth } = await church({ role: 'reader' })
      const past = await setlistOn(youth, '2020-01-05')
      const { select } = await open(await tried(youth, { key: null }, 1))
      expect(select().value).to.equal(past)
    })
  })
})
