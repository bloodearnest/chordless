/**
 * Starting on libraries (library-start.ts): the move, then the first check of each library against the server, with a
 * blocking screen that can be skipped; and the screen itself (library-screen.ts).
 */
import { expect } from '@open-wc/testing'
import type { Space } from '../src/js/data-types.ts'
import { LibraryRegistry } from '../src/js/libraries-db.ts'
import { libraryScreen } from '../src/js/library-screen.ts'
import { type StartDeps, startLibraries } from '../src/js/library-start.ts'
import { deleteDatabase, wait } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

const space = (id: string, extra: Partial<Space> = {}): Space => ({
  id,
  name: id,
  createdDate: 'x',
  modifiedDate: 'x',
  ...extra,
})

describe('starting on libraries', () => {
  let name: string
  let registry: LibraryRegistry
  let log: string[]
  let skip: () => void
  let say: string[]

  beforeEach(async () => {
    name = `registry-${crypto.randomUUID().slice(0, 8)}`
    registry = new LibraryRegistry(name)
    await registry.init()
    log = []
    say = []
  })
  afterEach(async () => {
    registry.db?.close()
    await deleteDatabase(name)
  })

  async function library(
    id: string,
    movedFrom: string[],
    syncAfter: 'pending' | 'done' = 'pending'
  ) {
    await registry.putLibrary({
      id,
      kind: id === 'personal' ? 'personal' : 'church',
      name: id,
      movedFrom,
      movedAt: 'NOW',
      syncAfter,
    })
  }

  function deps(spaces: Space[], extra: Partial<StartDeps> = {}): StartDeps {
    const skipped = new Promise<void>(resolve => {
      skip = resolve
    })
    return {
      spaces: async () => spaces,
      registry,
      move: async () => ({
        moved: [],
        already: [],
        skipped: [],
        droppedEdits: 0,
        duplicateSongs: 0,
      }),
      forget: () => void log.push('forget'),
      canSync: async () => true,
      syncSpace: async id => void log.push(`sync ${id}`),
      screen: {
        show: () => void log.push('show'),
        progress: (done, total) => void log.push(`progress ${done}/${total}`),
        hide: () => void log.push('hide'),
        skipped,
      },
      say: message => void say.push(message),
      lock: work => work(),
      ...extra,
    }
  }

  const waitingOn = async () =>
    (await registry.listLibraries()).filter(l => l.syncAfter === 'pending').map(l => l.id)

  it('checks each waiting library against the server behind the screen, and notes it done', async () => {
    await library('church-1', ['t1', 't2'])
    const spaces = [
      space('t1', { team: { id: 'a', role: 'writer', churchId: '1' } }),
      space('t2', { team: { id: 'b', role: 'writer', churchId: '1' } }),
    ]

    const still = await startLibraries(deps(spaces))

    expect(log).to.deep.equal([
      'forget',
      'show',
      'progress 0/2',
      'sync t1',
      'progress 1/2',
      'sync t2',
      'hide',
    ])
    expect(still).to.deep.equal([])
    expect(await waitingOn()).to.deep.equal([])
    expect(say).to.deep.equal([])
  })

  it('does not ask a Personal space that was never signed in: there is nothing on the server', async () => {
    await library('personal', ['p'])

    const still = await startLibraries(deps([space('p')]))

    expect(still).to.deep.equal([])
    expect(log).to.deep.equal(['forget'])
    expect(await waitingOn()).to.deep.equal([])
  })

  it('opens at once with a note, and keeps the library waiting, when it cannot ask', async () => {
    await library('personal', ['p'])

    const still = await startLibraries(
      deps([space('p', { server: { libraryId: 'l', movedAt: 'x' } })], {
        canSync: async () => false,
      })
    )

    expect(still).to.deep.equal(['personal'])
    expect(say).to.deep.equal(['later'])
    expect(log).to.deep.equal(['forget'])
    expect(await waitingOn()).to.deep.equal(['personal'])
  })

  it('says so, and keeps the library waiting, when the check fails', async () => {
    await library('personal', ['p'])

    const still = await startLibraries(
      deps([space('p', { server: { libraryId: 'l', movedAt: 'x' } })], {
        syncSpace: async () => {
          throw new Error('offline')
        },
      })
    )

    expect(still).to.deep.equal(['personal'])
    expect(say).to.deep.equal(['failed'])
    expect(log).to.include('hide')
    expect(await waitingOn()).to.deep.equal(['personal'])
  })

  it('goes on when the person skips, leaving what was not checked waiting', async () => {
    await library('church-1', ['t1', 't2'])
    const spaces = [
      space('t1', { team: { id: 'a', role: 'writer', churchId: '1' } }),
      space('t2', { team: { id: 'b', role: 'writer', churchId: '1' } }),
    ]

    const still = await startLibraries(
      deps(spaces, {
        syncSpace: async () => {
          skip()
          await wait(50)
        },
      })
    )

    expect(still).to.deep.equal(['church-1'])
    expect(log).to.not.include('sync t2')
    expect(log.at(-1)).to.equal('hide')
  })

  it('does not ask for a space of a library that is no longer on the device', async () => {
    await library('church-1', ['t1', 'gone'])

    await startLibraries(deps([space('t1', { team: { id: 'a', role: 'writer', churchId: '1' } })]))

    expect(log.filter(line => line.startsWith('sync'))).to.deep.equal(['sync t1'])
    expect(await waitingOn()).to.deep.equal([])
  })

  it('is done by one window at a time: the second finds the first’s work done, and asks nothing again', async () => {
    await library('church-1', ['t1'])
    const spaces = [space('t1', { team: { id: 'a', role: 'writer', churchId: '1' } })]
    // (a lock of the page's own: windows take turns)
    let tail: Promise<unknown> = Promise.resolve()
    const lock = <T>(work: () => Promise<T>): Promise<T> => {
      const run = tail.then(work, work)
      tail = run.catch(() => {})
      return run
    }
    const moves: string[] = []
    const asked: string[] = []
    const both = () =>
      deps(spaces, {
        lock,
        move: async () => {
          moves.push('move')
          await wait(20)
          return { moved: [], already: [], skipped: [], droppedEdits: 0, duplicateSongs: 0 }
        },
        syncSpace: async id => void asked.push(id),
      })

    const [first, second] = await Promise.all([startLibraries(both()), startLibraries(both())])

    expect(first).to.deep.equal([])
    expect(second).to.deep.equal([])
    // (each window made its move, one after the other; the library was checked against the server once)
    expect(moves).to.have.length(2)
    expect(asked).to.deep.equal(['t1'])
    expect(await waitingOn()).to.deep.equal([])
  })

  it('leaves a library alone that is not waiting', async () => {
    await library('personal', ['p'], 'done')

    const still = await startLibraries(
      deps([space('p', { server: { libraryId: 'l', movedAt: 'x' } })])
    )

    expect(still).to.deep.equal([])
    expect(log).to.deep.equal(['forget'])
  })
})

describe('the screen of the first check', () => {
  it('shows what it is for and how far it has got, and Skip goes on', async () => {
    const screen = libraryScreen()
    screen.show()
    screen.progress(0, 2)
    const modal = document.querySelector('app-modal') as HTMLElement
    expect(modal.textContent).to.contain('Checking 1 of 2')
    expect(modal.querySelector('progress-bar')).to.not.equal(null)
    let skipped = false
    void screen.skipped.then(() => {
      skipped = true
    })
    ;(modal.querySelector('#library-sync-skip') as HTMLButtonElement).click()
    await wait(0)
    expect(skipped).to.equal(true)
    screen.hide()
    expect(document.querySelector('app-modal')).to.equal(null)
  })

  it('can be hidden before it is shown, or told nothing', () => {
    const screen = libraryScreen()
    screen.progress(0, 1)
    screen.hide()
  })
})
