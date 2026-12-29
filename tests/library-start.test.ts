/**
 * Starting on libraries (library-start.ts): the move, then the first check of each library against the server, with a
 * blocking screen that can be skipped; and the screen itself (library-screen.ts).
 */
import { expect } from '@open-wc/testing'
import type { Space } from '../src/js/data-types.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { libraryScreen } from '../src/js/spaces/library-screen.ts'
import {
  type StartDeps,
  type StartSummary,
  startLibraries,
} from '../src/js/spaces/library-start.ts'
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
  let reports: StartSummary[]

  beforeEach(async () => {
    name = `registry-${crypto.randomUUID().slice(0, 8)}`
    registry = new LibraryRegistry(name)
    await registry.init()
    log = []
    say = []
    reports = []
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
      report: summary => void reports.push(summary),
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

  describe('what is reported of how it went (counts and an outcome, never what a library holds)', () => {
    const team = (id: string) =>
      space(id, { team: { id: `t-${id}`, role: 'writer', churchId: '1' } })
    const moves =
      (moved: string[], already: string[] = [], skipped = 0) =>
      async () => ({
        moved,
        already,
        skipped: Array.from({ length: skipped }, () => ({ space: 'x', why: 'y' })),
        droppedEdits: 2,
        duplicateSongs: 3,
      })

    it('says nothing waited, and what was made', async () => {
      await startLibraries(deps([space('p')], { move: moves(['personal'], ['church-1'], 1) }))
      expect(reports).to.have.length(1)
      expect(reports[0]).to.deep.include({
        outcome: 'nothing',
        moved: 1,
        already: 1,
        left: 1,
        droppedEdits: 2,
        duplicateSongs: 3,
        waiting: 0,
        checked: 0,
        failed: 0,
      })
      expect(reports[0].ms).to.be.a('number')
    })

    it('says a library was checked', async () => {
      await library('church-1', ['t1'])
      await startLibraries(deps([team('t1')]))
      expect(reports[0]).to.deep.include({ outcome: 'checked', waiting: 1, checked: 1, failed: 0 })
    })

    it('says it could not ask the server', async () => {
      await library('church-1', ['t1'])
      await startLibraries(deps([team('t1')], { canSync: async () => false }))
      expect(reports[0]).to.deep.include({ outcome: 'later', waiting: 1, checked: 0 })
    })

    it('says a check failed', async () => {
      await library('church-1', ['t1'])
      await startLibraries(
        deps([team('t1')], {
          syncSpace: async () => {
            throw new Error('offline')
          },
        })
      )
      expect(reports[0]).to.deep.include({ outcome: 'failed', waiting: 1, checked: 0, failed: 1 })
    })

    it('says the person went on', async () => {
      await library('church-1', ['t1', 't2'])
      await startLibraries(
        deps([team('t1'), team('t2')], {
          syncSpace: async () => {
            skip()
            await wait(50)
          },
        })
      )
      expect(reports[0].outcome).to.equal('skipped')
    })

    it('holds nothing but numbers and an outcome', async () => {
      await library('church-1', ['t1'])
      await startLibraries(deps([team('t1')]))
      for (const [key, value] of Object.entries(reports[0]))
        expect(['number', 'string'], key).to.include(typeof value)
      expect(Object.keys(reports[0]).sort()).to.deep.equal([
        'already',
        'checked',
        'droppedEdits',
        'duplicateSongs',
        'failed',
        'left',
        'moved',
        'ms',
        'outcome',
        'waiting',
      ])
    })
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
    const shown = document.querySelector('library-sync-screen')
    if (!shown) throw new Error('no screen')
    await shown.updateComplete
    const root = shown.shadowRoot as ShadowRoot
    expect(root.textContent).to.contain('Checking 1 of 2')
    const bar = root.querySelector('progress-bar')
    expect(bar?.current).to.equal(0)
    expect(bar?.total).to.equal(2)
    let skipped = false
    void screen.skipped.then(() => {
      skipped = true
    })
    ;(root.querySelector('#library-sync-skip') as HTMLButtonElement).click()
    await wait(0)
    expect(skipped).to.equal(true)
    screen.hide()
    expect(document.querySelector('library-sync-screen')).to.equal(null)
  })

  it('skips the sync when the modal closes', async () => {
    const screen = libraryScreen()
    screen.show()
    const shown = document.querySelector('library-sync-screen')
    await shown?.updateComplete
    shown?.shadowRoot?.querySelector('app-modal')?.close()
    await screen.skipped
    screen.hide()
  })

  it('can be hidden before it is shown, or told nothing', () => {
    const screen = libraryScreen()
    screen.progress(0, 1)
    screen.hide()
  })
})
