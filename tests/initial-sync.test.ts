import { expect } from '@open-wc/testing'
import { type InitialSyncDeps, initialSyncIfNewDevice } from '../src/js/sync/initial-sync.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it } = window

suppressConsoleLogs()

describe('the first sync on a new device', () => {
  const make = (over: Partial<InitialSyncDeps> = {}) => {
    const synced: string[] = []
    const deps: InitialSyncDeps = {
      online: () => true,
      space: async () => ({ id: 's1', empty: true }),
      sync: async id => {
        synced.push(id)
      },
      ...over,
    }
    return { deps, synced }
  }

  it('syncs an empty device before it returns', async () => {
    const { deps, synced } = make()
    await initialSyncIfNewDevice(deps)
    expect(synced).to.deep.equal(['s1'])
  })

  it('leaves a device that has songs or setlists to the background sync', async () => {
    const { deps, synced } = make({ space: async () => ({ id: 's1', empty: false }) })
    await initialSyncIfNewDevice(deps)
    expect(synced).to.deep.equal([])
  })

  it('does nothing offline', async () => {
    const { deps, synced } = make({ online: () => false })
    await initialSyncIfNewDevice(deps)
    expect(synced).to.deep.equal([])
  })

  it('does not stop the sign-in when the sync fails', async () => {
    const { deps, synced } = make({
      sync: async id => {
        synced.push(id)
        throw new Error('worker down')
      },
    })
    await initialSyncIfNewDevice(deps)
    expect(synced).to.deep.equal(['s1'])
  })
})
