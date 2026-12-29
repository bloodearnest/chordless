import { expect } from '@open-wc/testing'
import { LitElement } from 'lit'
import { announceDataChange, type DataChange } from '../src/js/data-changes.ts'
import { watchData } from '../src/js/data-watcher.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { nothingFor, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

class WatchingElement extends LitElement {
  heard: DataChange[][] = []
  constructor() {
    super()
    watchData(this, ['song', 'chart'], changes => this.heard.push(changes), 20)
  }
}
customElements.define('watching-element', WatchingElement)

describe('DataWatcher', () => {
  let before: string | null
  let spaceId: string
  let element: WatchingElement

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`Watch ${crypto.randomUUID().slice(0, 8)}`)
    spaceId = space.id
    setDefaultSpaceId(space.id)
    element = document.createElement('watching-element') as WatchingElement
    document.body.append(element)
  })

  afterEach(async () => {
    element.remove()
    await deleteSpace(spaceId)
    setDefaultSpaceId(before)
  })

  const announce = (kind: 'song' | 'chart' | 'setlist', fields: Partial<DataChange> = {}) =>
    announceDataChange({ spaceId, kind, ids: ['a'], origin: 'sync', ...fields })

  it('is told once, with the changes, when writes of the kinds it shows stop for a moment', async () => {
    announce('song')
    announce('chart', { ids: ['c'] })
    await waitUntil(() => element.heard.length === 1)
    // (and no more after it)
    await nothingFor()
    expect(element.heard).to.have.length(1)
    expect(element.heard[0].map(change => change.kind)).to.deep.equal(['song', 'chart'])
  })

  it('is not told of other kinds', async () => {
    announce('setlist')
    await nothingFor()
    expect(element.heard).to.have.length(0)
  })

  it('is told of a space that is not the default, as the pages show all of them', async () => {
    announce('song', { spaceId: 'another-space' })
    await waitUntil(() => element.heard.length === 1)
  })

  it('is told of the page’s own writes, and of another tab’s, as of any other', async () => {
    announce('song', { origin: 'local' })
    await waitUntil(() => element.heard.length === 1)
    expect(element.heard).to.have.length(1)
  })

  it('stops when the page is left, even for a change heard just before', async () => {
    announce('song')
    element.remove()
    await nothingFor()
    announce('song')
    await nothingFor()
    expect(element.heard).to.have.length(0)
  })
})
