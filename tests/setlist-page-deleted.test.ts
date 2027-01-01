/** A song of a setlist that was deleted from the library: what the setlist says of it, and playing what the library has in its place */
import { expect, fixture, html } from '@open-wc/testing'
import type { DeletedSongNote } from '../src/components/deleted-song-note.ts'
import type { SongVersionDialog } from '../src/components/song-version-dialog.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { makeDefault } from '../src/js/library/song-versions.ts'
import { must } from './must.ts'
import { chartOf, useSetlistPage } from './setlist-page-harness.ts'
import { shownToast, waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('a setlist with a song that was deleted', () => {
  const rig = useSetlistPage()
  const note = (index = 0) => rig.$<DeletedSongNote>(`#song-${index} deleted-song-note`)
  const button = () => note()?.shadowRoot?.querySelector<HTMLButtonElement>('.use')
  const said = () => must(note()?.shadowRoot?.textContent).replace(/\s+/g, ' ')

  /** The first song with another version, which is the default, and itself deleted; it is as it was after the test */
  async function replaced(run: (now: string, was: string) => Promise<void>) {
    const { uuid } = must(rig.songs[0])
    const song = must(await rig.db.getSong(uuid))
    const { uuid: now } = await createSong(
      chartOf(song.title, 'A'),
      { forceNew: true, variantLabel: 'Leadsheet', ccliNumber: song.ccliNumber, title: song.title },
      rig.db
    )
    await rig.db.updateSong(now, each => {
      each.id = song.id
    })
    await makeDefault(rig.db, now)
    await rig.db.setSongDeleted(uuid, true)
    try {
      await run(now, uuid)
    } finally {
      await rig.db.deleteSong(now)
      await rig.db.saveSong(song)
    }
  }

  it('says so, and plays what the library has instead, with an undo', async () => {
    await replaced(async (now, was) => {
      const setlist = await rig.open(2, {}, { songIndex: 0 })
      const playing = async () => must(must(await rig.db.getSetlist(setlist.id)).songs[0]).songUuid
      await waitUntil(() => button(), 'It offers nothing')
      expect(said()).to.contain('This version was deleted from the library.')
      expect(must(button()).textContent).to.contain('Play “Leadsheet” instead, still in G')
      expect(note(1)).to.equal(null)
      const keyOf = async () => must(must(await rig.db.getSetlist(setlist.id)).songs[0]).key

      must(button()).click()
      await waitUntil(async () => (await playing()) === now, 'It was not changed')
      await waitUntil(() => !note(), 'It says still that it was deleted')
      // (the new one is in A: the setlist goes on in the key it had)
      expect(await keyOf()).to.equal('G')
      expect(rig.page.songs[0]?.currentKey).to.equal('G')
      await waitUntil(() => shownToast())
      expect(must(shownToast()).message).to.not.contain('(Deleted)')
      must(must(shownToast()).action).run()
      await waitUntil(() => button(), 'It was not undone')
      expect(await playing()).to.equal(was)
    })
  })

  it('has a way to choose, where the library has several', async () => {
    await replaced(async (now, was) => {
      const song = must(await rig.db.getSong(now))
      const { uuid: other } = await createSong(
        chartOf(song.title, 'E'),
        { forceNew: true, variantLabel: 'Arr. T', title: song.title },
        rig.db
      )
      await rig.db.updateSong(other, each => {
        each.id = song.id
        each.isDefault = false
      })
      try {
        const setlist = await rig.open(2, {}, { songIndex: 0 })
        const choose = () => note()?.shadowRoot?.querySelector<HTMLButtonElement>('.choose')
        await waitUntil(() => choose(), 'There is nothing to choose')
        must(choose()).click()
        const dialog = must(rig.$<SongVersionDialog>('#song-version-dialog'))
        const pick = () =>
          dialog.shadowRoot?.querySelector<HTMLButtonElement>(`[data-uuid="${other}"]`)
        await waitUntil(() => pick(), 'It does not list them')
        expect(dialog.shadowRoot?.querySelector(`[data-uuid="${was}"]`)).to.equal(null)
        must(pick()).click()
        const entry = async () => must(must(await rig.db.getSetlist(setlist.id)).songs[0])
        await waitUntil(async () => (await entry()).songUuid === other, 'It was not changed')
        expect((await entry()).key).to.equal('G')
      } finally {
        await rig.db.deleteSong(other)
      }
    })
  })

  it('offers it to nobody who may not change the song', async () => {
    await replaced(async (now, was) => {
      const setlist = await rig.open(2, {}, { songIndex: 0, readOnly: true })
      await waitUntil(() => note()?._with, 'It was not looked for')
      await note()?.updateComplete
      expect(Boolean(button())).to.equal(false)
      await rig.page.versions.replaceDeleted(0, now)
      expect(must(must(await rig.db.getSetlist(setlist.id)).songs[0]).songUuid).to.equal(was)
    })
  })

  it('says when it could not be changed, with a way to try again', async () => {
    await replaced(async now => {
      await rig.open(2, {}, { songIndex: 0 })
      const { getSong } = rig.db
      const proto = Object.getPrototypeOf(rig.db)
      proto.getSong = async () => {
        throw new Error('disk full')
      }
      try {
        await rig.page.versions.replaceDeleted(0, now)
      } finally {
        proto.getSong = getSong
      }
      await waitUntil(() => shownToast())
      expect(must(shownToast()).message).to.contain("Couldn't change the version")
      must(must(shownToast()).action).run()
      await waitUntil(() => rig.page.songs[0]?._setlistEntry.songUuid === now)
      // (what is not there cannot be played)
      await rig.page.versions.replaceDeleted(0, 'gone')
      expect(rig.page.songs[0]?._setlistEntry.songUuid).to.equal(now)
    })
  })

  it('only says so where the library has nothing in its place', async () => {
    const { uuid } = must(rig.songs[0])
    await rig.db.setSongDeleted(uuid, true)
    try {
      await rig.open(2, {}, { songIndex: 0 })
      await waitUntil(() => note()?.shadowRoot?.textContent?.trim())
      await note()?._look()
      await note()?.updateComplete
      expect(said()).to.contain(
        'This song was deleted from the library. This setlist still has it.'
      )
      expect(Boolean(button())).to.equal(false)
    } finally {
      await rig.db.setSongDeleted(uuid, false)
    }
  })

  it('offers what is in place of the song it is over now, and not of the one before', async () => {
    const element = document.createElement('deleted-song-note')
    const answers: (() => void)[] = []
    const songs = ['first', 'second'].map(id => ({ id, ccliNumber: null, title: id }))
    element.db = {
      getSongVersions: (id: string) =>
        new Promise(resolve =>
          answers.push(() =>
            resolve([
              { uuid: `new-${id}`, id, isDefault: true, variantLabel: id, importSource: '' },
            ])
          )
        ),
      getChordPro: async () => undefined,
    } as never
    for (const song of songs) {
      element.song = must(song)
      await fixture(html`<div>${element}</div>`)
      await element.updateComplete
    }
    const [first, second] = answers.splice(0)
    /** Answer one of them, and all that is asked after it */
    const answer = async (one: (() => void) | undefined) => {
      must(one)()
      for (let quiet = 0; quiet < 3; quiet++) {
        await new Promise(resolve => setTimeout(resolve, 20))
        if (answers.length) quiet = 0
        for (const next of answers.splice(0)) next()
      }
    }
    // (the second is found first, and then the first, which is not over it any more)
    await answer(second)
    expect(element._with?.name).to.equal('“second”')
    await answer(first)
    expect(element._with?.name).to.equal('“second”')
  })

  it('is nothing with no song, and leaves out a key that is not known', async () => {
    const empty = await fixture<DeletedSongNote>(html`<deleted-song-note></deleted-song-note>`)
    expect(empty.shadowRoot?.querySelector('div')).to.equal(null)
    empty.song = { id: 'x', ccliNumber: null, title: 'X' }
    empty.editable = true
    empty._with = { song: { uuid: 'y', key: null } as never, name: 'the default', hasOthers: false }
    await empty.updateComplete
    empty._with = { song: { uuid: 'y', key: null } as never, name: 'the default', hasOthers: false }
    await empty.updateComplete
    expect(empty.shadowRoot?.querySelector('.use')?.textContent?.trim()).to.equal(
      'Play the default instead'
    )
  })
})
