import { expect, fixture, html } from '@open-wc/testing'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import { createSpace, deleteSpace, setSpaceReadOnly } from '../src/js/space.ts'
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
    before = getDefaultSpaceId()
    const space = await createSpace(`Import ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
  })

  afterEach(async () => {
    view?.remove()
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
})
