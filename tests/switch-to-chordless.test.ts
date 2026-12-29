import { expect } from '@open-wc/testing'
import {
  CHECK_EVERY_MS,
  forgetAsked,
  type SwitchDeps,
  switchIfAccountMoved,
} from '../src/js/sync/switch-to-chordless.ts'

const { describe, it, beforeEach } = window

describe('a device follows an account that moved to Chordless', () => {
  let log: string[]
  let clock: number
  let failMove: boolean

  const deps = (): SwitchDeps => ({
    now: () => clock,
    move: async id => {
      log.push(`move ${id}`)
      if (failMove) throw new Error('offline')
    },
  })
  const personal = { id: 'p', team: undefined, server: undefined }

  beforeEach(() => {
    forgetAsked()
    log = []
    clock = 1_000_000
    failMove = false
  })

  it('moves a Personal space still on Drive when the account holds songs or setlists', async () => {
    expect(await switchIfAccountMoved(personal, deps())).to.equal(true)
    expect(log).to.deep.equal(['move p'])
  })

  it('moves for setlists alone, or songs alone, and for an account that holds nothing', async () => {
    expect(await switchIfAccountMoved(personal, deps())).to.equal(true)
    forgetAsked()
    expect(await switchIfAccountMoved(personal, deps())).to.equal(true)
    forgetAsked()
    log = []
    // (a new Personal space, never on Drive, for an account with nothing yet: it is made the account's, quietly)
    expect(await switchIfAccountMoved(personal, deps())).to.equal(true)
    expect(log).to.deep.equal(['move p'])
  })

  it('leaves a Team’s space, and a space that has moved, alone, and does not ask', async () => {
    expect(
      await switchIfAccountMoved(
        { id: 't', team: { id: 'x', role: 'writer' }, server: undefined },
        deps()
      )
    ).to.equal(false)
    expect(
      await switchIfAccountMoved(
        {
          id: 'm',
          team: undefined,
          server: { libraryId: 'l', movedAt: '2026-11-27T00:00:00.000Z' },
        },
        deps()
      )
    ).to.equal(false)
    expect(log).to.deep.equal([])
  })

  it('asks the Worker at most once in ten minutes about a space, however often it syncs', async () => {
    await switchIfAccountMoved(personal, deps())
    clock += CHECK_EVERY_MS - 1
    expect(await switchIfAccountMoved(personal, deps())).to.equal(false)
    expect(log).to.deep.equal(['move p'])
    clock += 2
    await switchIfAccountMoved(personal, deps())
    expect(log).to.deep.equal(['move p', 'move p'])
  })

  it('asks again at the next sync when the move failed, and is not run twice at once', async () => {
    failMove = true
    let error: unknown
    try {
      await switchIfAccountMoved(personal, deps())
    } catch (caught) {
      error = caught
    }
    expect(String(error)).to.contain('offline')
    failMove = false
    log = []
    expect(await switchIfAccountMoved(personal, deps())).to.equal(true)
    expect(log).to.deep.equal(['move p'])
    // (two syncs at once make one move)
    forgetAsked()
    log = []
    const [one, two] = await Promise.all([
      switchIfAccountMoved(personal, deps()),
      switchIfAccountMoved(personal, deps()),
    ])
    expect([one, two]).to.deep.equal([true, true])
    expect(log.filter(line => line.startsWith('move'))).to.have.length(1)
  })
})
