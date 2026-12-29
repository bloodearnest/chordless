import { expect } from '@open-wc/testing'
import type { Space } from '../src/js/data-types.ts'
import { syncLinkedSetlist } from '../src/js/setlist/setlist-access.ts'

const { describe, it } = window
const team = { spaceId: 'team-1', name: 'Music', churchId: 'church-1', role: 'reader' as const }
const dates = { createdDate: '2026-12-01', modifiedDate: '2026-12-01' }
const teamSpace: Space = {
  id: 'local-1',
  name: 'Music',
  ...dates,
  team: { id: team.spaceId, churchId: team.churchId, role: team.role },
}
const personal: Space = { id: 'personal', name: 'Personal', ...dates }

function connection(response: Response) {
  return () => ({
    origin: location.origin,
    fetch: async () => response,
  })
}

describe('syncing a setlist opened by link', () => {
  it('distinguishes a signed-out tab, a member without access, and a failed lookup', async () => {
    for (const [status, outcome] of [
      [401, 'sign-in'],
      [404, 'denied'],
      [503, 'unavailable'],
    ] as const) {
      expect(
        await syncLinkedSetlist('set', {
          connection: connection(new Response('Failed', { status })),
        })
      ).to.equal(outcome)
    }
    expect(await syncLinkedSetlist('set', { online: () => false })).to.equal('unavailable')
  })

  it('sets up the specific team and syncs a setlist missing from this device', async () => {
    const synced: string[] = []
    const outcome = await syncLinkedSetlist('set', {
      connection: connection(Response.json({ teamId: team.spaceId })),
      spaces: async () => [personal],
      churchTeams: async () => [team],
      withMembershipLock: work => work(),
      createTeam: async requested => {
        expect(requested).to.equal(team)
        return teamSpace
      },
      findSetlist: async (id, spaces) => {
        expect(id).to.equal('set')
        expect(spaces).to.deep.equal([teamSpace])
        return synced.length ? teamSpace : undefined
      },
      sync: async id => {
        synced.push(id)
      },
    })
    expect(synced).to.deep.equal([teamSpace.id])
    expect(outcome).to.equal('ready')
  })

  it('reuses a team already created before the membership lock was taken', async () => {
    let spaces: Space[] = [personal]
    expect(
      await syncLinkedSetlist('set', {
        connection: connection(Response.json({ teamId: team.spaceId })),
        spaces: async () => spaces,
        churchTeams: async () => [team],
        withMembershipLock: async work => {
          spaces = [teamSpace]
          return work()
        },
        findSetlist: async () => teamSpace,
      })
    ).to.equal('ready')
  })

  it('refreshes membership for an older copy of a team and reports a sync failure', async () => {
    let space: Space = { ...teamSpace, team: { id: team.spaceId, role: 'reader' } }
    expect(
      await syncLinkedSetlist('set', {
        connection: connection(Response.json({ teamId: team.spaceId })),
        spaces: async () => [space],
        refreshTeams: async () => {
          space = teamSpace
        },
        findSetlist: async () => undefined,
        sync: async () => {},
      })
    ).to.equal('sync-failed')
    expect(space).to.equal(teamSpace)
    expect(
      await syncLinkedSetlist('set', {
        connection: connection(Response.json({ teamId: team.spaceId })),
        spaces: async () => [],
        churchTeams: async () => [],
      })
    ).to.equal('sync-failed')
  })

  it('uses the personal space for the account’s setlist', async () => {
    const synced = new Set<string>()
    const stored = { ...personal, server: { libraryId: 'lib', movedAt: '' } }
    for (const spaces of [[stored], []]) {
      expect(
        await syncLinkedSetlist('set', {
          connection: connection(Response.json({ teamId: null })),
          spaces: async () => spaces,
          personalSpace: async () => stored,
          findSetlist: async () => (synced.has(stored.id) ? stored : undefined),
          sync: async id => {
            synced.add(id)
          },
        })
      ).to.equal('ready')
    }
    expect([...synced]).to.deep.equal([personal.id])

    expect(
      await syncLinkedSetlist('set', {
        connection: connection(Response.json({ teamId: team.spaceId })),
        spaces: async () => [teamSpace],
        findSetlist: async () => undefined,
        sync: async () => {
          throw new Error('Sync failed')
        },
      })
    ).to.equal('sync-failed')
  })
})
