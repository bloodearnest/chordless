import { expect, fixture, html } from '@open-wc/testing'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, setSpaceReadOnly } from '../src/js/spaces/space.ts'
import type { ImportSetlistView } from '../src/js/views/import-setlist-view.ts'
import { suppressConsoleLogs } from './test-helpers.ts'
import '../src/js/views/import-setlist-view.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('import-setlist-view', () => {
  let before: string | null
  let spaceId: string

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`Import ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
  })

  afterEach(async () => {
    await setSpaceReadOnly(spaceId, false)
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  it('offers the email import', async () => {
    const view = await fixture<ImportSetlistView>(html`<import-setlist-view></import-setlist-view>`)
    expect(view.querySelector('setlist-email-import')).to.not.equal(null)
  })

  it('still imports into a view-only space: the setlist stays on this device', async () => {
    await setSpaceReadOnly(spaceId, true)
    const view = await fixture<ImportSetlistView>(html`<import-setlist-view></import-setlist-view>`)
    expect(view.querySelector('setlist-email-import')).to.not.equal(null)
  })
})
