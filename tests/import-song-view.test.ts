import { expect, fixture, html } from '@open-wc/testing'
import { setRouter } from '../src/js/app/navigation.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, setSpaceReadOnly } from '../src/js/spaces/space.ts'
import '../src/js/views/import-song-view.ts'
import type { ImportSongView } from '../src/js/views/import-song-view.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('the import song view', () => {
  let before: string | null
  let spaceId: string
  let view: ImportSongView

  beforeEach(async () => {
    setRouter({ navigate: async () => true } as never)
    before = getDefaultSpaceId()
    const space = await createSpace(`Import ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
  })

  afterEach(async () => {
    view?.remove()
    setRouter(null as never)
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  async function show(route?: ImportSongView['route']) {
    view = document.createElement('import-song-view')
    view.route = route
    document.body.append(view)
    await view.updateComplete
  }

  it('offers the import form', async () => {
    await show()
    expect(view.querySelector('import-queue')).to.not.equal(null)
  })

  it('asks for the lead sheet of the song it is opened for', async () => {
    await show({ name: 'import-song', songUuid: 'song-1' })
    expect(view.querySelector('import-queue')).to.equal(null)
    expect(view.querySelector('add-lead-sheet')?.songUuid).to.equal('song-1')
  })

  it('still offers the form when the space is view-only', async () => {
    await setSpaceReadOnly(spaceId, true)
    await show()
    expect(view.querySelector('import-queue')).to.not.equal(null)
  })

  it('shows the steps of the waiting song its address names', async () => {
    const route = { name: 'import-song', importId: '01ONE' }
    const view = await fixture(html`<import-song-view .route=${route}></import-song-view>`)
    expect(view.querySelector('import-queue')).to.equal(null)
    expect(view.querySelector('import-steps')?.getAttribute('import-id')).to.equal('01ONE')
  })

  it('asks whether the songs that were saved are to go in a setlist', async () => {
    const songs = [{ uuid: 'song-1', key: 'D' }]
    await show({ name: 'import-song', spaceId: 's1', songs })
    expect(view.querySelector('import-queue')).to.equal(null)
    const asked = view.querySelector('saved-songs')
    expect(asked?.spaceId).to.equal('s1')
    expect(asked?.saved).to.deep.equal(songs)
  })
})
