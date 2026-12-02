import { expect } from '@open-wc/testing'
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

  async function show() {
    view = document.createElement('import-song-view')
    document.body.append(view)
    await view.updateComplete
  }

  it('offers the import form', async () => {
    await show()
    expect(view.querySelector('song-import')).to.not.equal(null)
  })

  it('still offers the form when the space is view-only', async () => {
    await setSpaceReadOnly(spaceId, true)
    await show()
    expect(view.querySelector('song-import')).to.not.equal(null)
  })
})
