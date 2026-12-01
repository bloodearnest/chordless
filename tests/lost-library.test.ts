/**
 * A Personal space whose library is another account's (lost-library.ts): what is the Worker's refusal, asking once, and
 * starting the space again (removing what it holds here, and forgetting where its sync stood).
 */
import { expect } from '@open-wc/testing'
import { LostLibraryChoiceEvent } from '../src/components/lost-library-dialog.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { forgetLost, handleLostLibrary, isLibraryLost } from '../src/js/lost-library.ts'
import { askLostLibrary, lostLibraryDeps } from '../src/js/lost-library-ui.ts'
import { createSpace, deleteSpace, getSpaceById, updateSpace } from '../src/js/space.ts'
import { SpaceDataStore } from '../src/js/space-data-store.ts'
import { TeamError } from '../src/js/worker-call.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { deleteDatabase, wait } from './test-helpers.ts'

const { describe, it, beforeEach } = window

describe('a Personal space whose library is another account’s', () => {
  beforeEach(() => forgetLost())

  it('is the Worker saying there is no such library, and nothing else', () => {
    expect(isLibraryLost(new TeamError('No such library', 404))).to.equal(true)
    expect(isLibraryLost(new TeamError('No such team', 404))).to.equal(false)
    expect(isLibraryLost(new TeamError('No such library', 500))).to.equal(false)
    expect(isLibraryLost(new Error('No such library'))).to.equal(false)
  })

  const space = (id = 's') => ({ id, name: 'Personal', createdDate: 'x', modifiedDate: 'x' })

  it('asks once, and starts the space again when told to', async () => {
    const asks: string[] = []
    const started: string[] = []
    const deps = {
      ask: async () => {
        asks.push('asked')
        return 'empty' as const
      },
      startEmpty: async (given: { id: string }) => void started.push(given.id),
    }
    expect(await handleLostLibrary(space(), deps)).to.equal(true)
    expect(started).to.deep.equal(['s'])
    // (the space is not the one it was: but a second sync of the same page load is not asked again)
    expect(await handleLostLibrary(space(), deps)).to.equal(false)
    expect(asks).to.have.length(1)
  })

  it('leaves the space as it is when told not now, and does not ask again this time', async () => {
    let asks = 0
    const started: string[] = []
    const deps = {
      ask: async () => {
        asks++
        return 'later' as const
      },
      startEmpty: async (given: { id: string }) => void started.push(given.id),
    }
    expect(await handleLostLibrary(space(), deps)).to.equal(false)
    expect(await handleLostLibrary(space(), deps)).to.equal(false)
    expect(asks).to.equal(1)
    expect(started).to.deep.equal([])
  })

  it('asks in a dialogue with two ways, and Esc is not now', async () => {
    const dialog = async () => {
      const shown = document.querySelector('lost-library-dialog')
      if (!shown) throw new Error('no dialog')
      await shown.updateComplete
      return shown
    }
    for (const [id, choice] of [
      ['lost-library-empty', 'empty'],
      ['lost-library-later', 'later'],
    ] as const) {
      const answer = askLostLibrary({ name: 'Personal' })
      const root = (await dialog()).shadowRoot as ShadowRoot
      expect(root.textContent).to.contain('Personal')
      ;(root.querySelector(`#${id}`) as HTMLButtonElement).click()
      expect(await answer).to.equal(choice)
      expect(document.querySelector('lost-library-dialog')).to.equal(null)
    }
    const escaped = askLostLibrary({ name: 'Personal' })
    ;(await dialog()).shadowRoot?.querySelector('app-modal')?.close()
    expect(await escaped).to.equal('later')
    expect(document.querySelector('lost-library-dialog')).to.equal(null)
  })

  it('says its choice once: closing it after a button says nothing more', async () => {
    const dialog = document.createElement('lost-library-dialog')
    const choices: string[] = []
    dialog.addEventListener(LostLibraryChoiceEvent.type, event =>
      choices.push((event as LostLibraryChoiceEvent).choice)
    )
    document.body.append(dialog)
    await dialog.updateComplete
    const root = dialog.shadowRoot as ShadowRoot
    ;(root.querySelector('#lost-library-empty') as HTMLButtonElement).click()
    root.querySelector('app-modal')?.close()
    expect(choices).to.deep.equal(['empty'])
    dialog.remove()
  })

  it('starts again: what the space held is removed, what its sync knew is forgotten, and it is not on the server', async () => {
    const made = await createSpace(`Lost ${crypto.randomUUID().slice(0, 8)}`)
    try {
      await updateSpace(made.id, {
        server: { libraryId: 'someone-elses', movedAt: '2026-11-25T10:00:00.000Z' },
        rootRef: 'old-folder',
      })
      const db = new ChordlessDB(made.id)
      await db.init()
      await addSong({ db }, { uuid: 'u1', title: 'One', content: '{title: One}\n[G]x' })
      await db.saveSetlist(makeSetlist({ id: 'set-1' }))
      const tx = (db.db as IDBDatabase).transaction(['space_data'], 'readwrite')
      tx.objectStore('space_data').put({ id: 'state', enabled: true, etag: 'old', complete: true })
      await new Promise(resolve => {
        tx.oncomplete = resolve
      })
      db.db?.close()

      await lostLibraryDeps.startEmpty((await getSpaceById(made.id)) as never)

      const after = new ChordlessDB(made.id)
      await after.init()
      expect(await after.getAllSongs()).to.deep.equal([])
      expect(await after.getAllSetlists()).to.deep.equal([])
      const state = await new SpaceDataStore(after).state()
      expect(state.etag).to.equal(null)
      expect(state.enabled).to.equal(false)
      after.db?.close()
      const space = await getSpaceById(made.id)
      expect(space?.server).to.equal(undefined)
      expect(space?.rootRef ?? null).to.equal(null)
    } finally {
      await deleteSpace(made.id)
      await deleteDatabase(made.id)
      await wait(0)
    }
  })
})
