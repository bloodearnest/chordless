import { expect } from '@open-wc/testing'
import { setRouter } from '../src/js/app/navigation.ts'
import { findSetlistSpace, openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import '../src/js/views/setlist-view.ts'
import type { SetlistView } from '../src/js/views/setlist-view.ts'
import { makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { settle, waitUntil } from './test-helpers.ts'

const { it, describe, beforeEach, afterEach } = window
const guest = '#sh_aaaaaaaaaaaaaaaaaaaaaa'

describe('opening a setlist link', () => {
  let view: SetlistView
  let visits: string[]
  const address = location.href

  beforeEach(() => {
    visits = []
    setRouter({
      navigate: async url => {
        visits.push(url)
        return true
      },
    })
    view = document.createElement('setlist-view')
    view.route = { name: 'setlist', setlistId: 'linked-set', songIndex: -1 }
    view.linkAccess = {
      find: async () => undefined,
      sync: async () => 'denied',
      separateBrowser: () => false,
      copy: async () => {},
    }
  })

  afterEach(() => {
    view.remove()
    setRouter(null)
    history.replaceState(null, '', address)
  })

  const state = (expected: SetlistView['_state']) => waitUntil(() => view._state === expected)

  it('copies the whole link, then lets the person choose to open the guest view here', async () => {
    history.replaceState(null, '', address + guest)
    view.linkAccess.separateBrowser = () => true
    const copied: string[] = []
    view.linkAccess.copy = async text => {
      copied.push(text)
    }
    document.body.append(view)
    await state('choice')
    const button = (label: string) =>
      must(
        [...view.querySelectorAll('button')].find(button => button.textContent?.trim() === label)
      )
    button('Copy link for the installed app').click()
    await waitUntil(() => view._copied)
    expect(copied).to.deep.equal([address + guest])
    view.linkAccess.copy = async () => {
      throw new Error('Clipboard blocked')
    }
    button('Copied').click()
    await waitUntil(() => view.querySelector('input')?.selectionEnd === copied[0].length)
    button('Open here').click()
    await waitUntil(() => visits.length > 0)
    expect(visits).to.deep.equal(['/s/sh_aaaaaaaaaaaaaaaaaaaaaa'])
  })

  it('offers sign-in for a member link and retries using the resulting session', async () => {
    view.linkAccess.sync = async () => 'sign-in'
    document.body.append(view)
    await state('sign-in')
    view.linkAccess.sync = async () => 'denied'
    must(view.querySelector('sign-in-form')).dispatchEvent(new Event('email-code:signed-in'))
    await state('denied')
  })

  it('keeps an authorised member in the normal view after retrying a sync', async () => {
    const db = await openDefaultSpace()
    await db.saveSetlist(makeSetlist({ id: 'linked-set' }))
    try {
      history.replaceState(null, '', address + guest)
      view.linkAccess.sync = async () => 'sync-failed'
      document.body.append(view)
      await state('unavailable')
      view.linkAccess.sync = async () => 'ready'
      must(view.querySelector<HTMLButtonElement>('main button')).click()
      await state('ready')
      await waitUntil(() => view.querySelector('setlist-overview'))
      view.route = { name: 'setlist', setlistId: 'linked-set', songIndex: 0 }
      await view.updateComplete
      view.captureViewState()
      expect(visits.some(url => url.startsWith('/s/'))).to.equal(false)
    } finally {
      view.remove()
      db.db?.close()
    }
  })

  it('signals initial content only after the local overview is on the page', async () => {
    const db = await openDefaultSpace()
    const id = crypto.randomUUID()
    try {
      await db.saveSetlist(makeSetlist({ id }))
      view.route = { name: 'setlist', setlistId: id, songIndex: -1 }
      view.linkAccess.find = findSetlistSpace
      document.body.append(view)
      await view.initialContent()
      expect(view.querySelector('setlist-overview')).not.to.equal(null)
    } finally {
      view.remove()
      await db.deleteSetlist(id)
      db.db?.close()
    }
  })

  it('opens a setlist already on this device without contacting the Worker', async () => {
    const space = await createSpace('Local team')
    try {
      view.linkAccess.find = async () => space
      view.linkAccess.sync = async () => {
        throw new Error('Expected to open offline')
      }
      document.body.append(view)
      await state('ready')
      await settle()
    } finally {
      view.remove()
      await deleteSpace(space.id)
    }
  })

  it('uses the local setlist if it arrives before the person chooses Open here', async () => {
    const space = await createSpace('Synced team')
    try {
      view.linkAccess.separateBrowser = () => true
      document.body.append(view)
      await state('choice')
      view.linkAccess.find = async () => space
      must(view.querySelector<HTMLButtonElement>('button.primary')).click()
      await state('ready')
      await settle()
      expect(visits).to.deep.equal([])
    } finally {
      view.remove()
      await deleteSpace(space.id)
    }
  })

  it('abandons a lookup or sync when the view has been closed', async () => {
    const route = view.route
    for (const stage of ['initial lookup', 'second lookup', 'sync']) {
      view.remove()
      view = document.createElement('setlist-view')
      view.route = route
      let lookups = 0
      let finished = false
      view.linkAccess = {
        separateBrowser: () => false,
        copy: async () => {},
        find: async () => {
          lookups++
          if (lookups === (stage === 'initial lookup' ? 1 : stage === 'second lookup' ? 2 : 0)) {
            view.remove()
            finished = true
          }
          return undefined
        },
        sync: async () => {
          view.remove()
          finished = true
          return 'denied'
        },
      }
      document.body.append(view)
      await waitUntil(() => finished)
      expect(view._state).to.equal('loading')
    }
  })
})
