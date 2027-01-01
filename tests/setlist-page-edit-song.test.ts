/** Changing a song of a setlist itself, in the library (setlist-page.ts, `editSong`): what is asked is in song-editor.test.ts */
import { expect } from '@open-wc/testing'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongEditor } from '../src/components/song-editor.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { ChordSession } from '../src/js/library/chord-session.ts'
import { setSpaceReadOnly } from '../src/js/spaces/space.ts'
import { makeEntry } from './builders.ts'
import { addRedSky } from './red-sky.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { settle, waitUntil } from './test-helpers.ts'

const { describe, it, before, after, afterEach } = window

describe('the setlist page: changing a song itself', () => {
  const rig = useSetlistPage()
  const { $ } = rig
  let song: SongRecord

  before(async () => {
    song = await addRedSky(rig.db)
  })
  after(() => rig.db.deleteSong(song.uuid))
  afterEach(async () => {
    sessionStorage.clear()
    await setSpaceReadOnly(rig.db.spaceId, false)
  })

  const editor = () => must($<SongEditor>('song-editor'))
  const bar = () => must($<SongBar>('#song-bar'))
  const words = () =>
    [...($('#song-0 song-display')?.shadowRoot?.querySelectorAll('song-section') ?? [])]
      .map(section => section.shadowRoot?.querySelector('.section-content')?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, '')

  /** A setlist that has it in A, with it in view in edit mode */
  async function open() {
    const setlist = await rig.open(1, {
      songs: [makeEntry({ order: 0, songId: song.id, songUuid: song.uuid, key: 'A' })],
    })
    await rig.page.showSong(0, true)
    rig.page.currentSongIndex = 0
    must(
      $('#app-header')?.shadowRoot?.querySelector<HTMLElement>('[aria-label="Toggle edit mode"]')
    ).click()
    await settle()
    return setlist
  }

  it('is offered with the song’s variants, and opens in the key it has there', async () => {
    await open()
    await waitUntil(() => bar().editsInVersions, 'the button is there')
    await bar().updateComplete
    const asked: unknown[] = []
    editor().edit = async ({ uuid }, _db, from) => void asked.push([uuid, from])
    must(bar().shadowRoot?.querySelector<HTMLElement>('[data-menu="version"]')).click()
    const edit = () =>
      $('#song-version-dialog')?.shadowRoot?.querySelector<HTMLElement>('button.edit')
    await waitUntil(edit, 'it is offered under the variants')
    must(edit()).click()
    await waitUntil(() => asked.length, 'the editor is asked for')
    expect(asked).to.deep.equal([[song.uuid, { key: 'A', inSetlist: true, order: null }]])
    rig.page.currentSongIndex = -1
    await rig.page.editSong()
    expect(asked).to.have.length(1)
  })

  it('is not for someone who may not change the library’s songs', async () => {
    await setSpaceReadOnly(rig.db.spaceId, true)
    await open()
    expect(bar().editsInVersions).to.equal(false)
  })

  it('has the setlist play the variant that was made', async () => {
    const setlist = await open()
    const session = must(await ChordSession.open(rig.db, song.uuid))
    session.set({ bar: 1, index: 0 }, 'Bm')
    const saved = await session.save({ label: 'Evening', byDefault: false })
    const { tellEdited } = await import('../src/js/library/chart-edited.ts')
    tellEdited(editor(), saved, { from: song.uuid, label: 'Evening', defaultIn: null })
    await waitUntil(() => words().includes('C#mnight'), 'the setlist plays it')
    expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.songUuid).to.equal(saved.song.uuid)
    await saved.undo()
  })
})
