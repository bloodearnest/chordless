/**
 * Starting a church's team afresh on this device (space-reset.ts): the server is asked first, then the team is taken off and
 * set up again, and the one in use stays the one in use.
 */
import { expect } from '@open-wc/testing'
import type { Space } from '../src/js/data-types.ts'
import { resetChurchTeam } from '../src/js/space-reset.ts'
import { declinedTeams, declineTeam } from '../src/js/team-memberships.ts'

const { describe, it, beforeEach } = window

const church = (id: string): Space =>
  ({
    id: `space-${id}`,
    name: `Team ${id}`,
    team: { id, role: 'writer', churchId: 'church' },
  }) as unknown as Space

describe('resetting a church’s team on this device', () => {
  beforeEach(() => localStorage.removeItem('declined-team-spaces'))

  it('asks the server first, takes the team off, and sets it up again', async () => {
    const calls: string[] = []
    const old = church('team-r1')
    const fresh = church('team-r1')
    const result = await resetChurchTeam(old, {
      reachable: async id => void calls.push(`ask ${id}`),
      remove: async space => {
        calls.push(`remove ${space.id}`)
        // (taking it off declines it, as it does)
        declineTeam('team-r1')
      },
      setUp: async () => {
        calls.push(`set up (declined: ${declinedTeams().join(',') || 'none'})`)
        return { added: [church('team-other'), fresh] }
      },
    })
    expect(calls).to.deep.equal(['ask church', `remove ${old.id}`, 'set up (declined: none)'])
    expect(result).to.deep.equal({ space: fresh })
  })

  it('does not touch the team when the server cannot be reached, and says so', async () => {
    let removed = false
    let failure: unknown
    try {
      await resetChurchTeam(church('team-r2'), {
        reachable: async () => {
          throw new Error('offline')
        },
        remove: async () => {
          removed = true
        },
      })
    } catch (error) {
      failure = error
    }
    expect(String(failure)).to.contain('offline')
    expect(removed).to.equal(false)
  })

  it('says so when the team is not set up again', async () => {
    let failure: unknown
    try {
      await resetChurchTeam(church('team-r3'), {
        reachable: async () => {},
        remove: async () => {},
        setUp: async () => ({ added: [] }),
      })
    } catch (error) {
      failure = error
    }
    expect(String(failure)).to.contain('not set up again')
    await resetChurchTeam(church('team-r4'), {
      reachable: async () => {},
      remove: async () => {},
      setUp: async () => ({ added: [church('team-r4')] }),
    })
  })

  it('is only for a church’s team', async () => {
    let failure: unknown
    try {
      await resetChurchTeam({ id: 'space-x', name: 'X' } as unknown as Space, {})
    } catch (error) {
      failure = error
    }
    expect(String(failure)).to.contain('church')
  })
})
