/** A church as the server has it, for an export (church-data.ts) */
import { expect } from '@open-wc/testing'
import type { ChurchInfo, ChurchMember, ChurchTeam } from '../src/js/spaces/church-client.ts'
import { type ChurchSource, readChurchForExport } from '../src/js/spaces/church-data.ts'

const { describe, it } = window

const info = (role: ChurchInfo['role']): ChurchInfo => ({
  id: 'c',
  name: 'St Mary',
  country: 'GB',
  city: 'York',
  postcode: 'YO1 1AA',
  ccliLicence: '123',
  licences: {},
  role,
})
const teams: ChurchTeam[] = [
  {
    id: 't1',
    name: 'Sunday',
    colour: '#d0661f',
    archivedAt: null,
    followed: 1,
    people: ['a', 'b'],
  },
  { id: 't2', name: 'Old', archivedAt: '2026-01-01', followed: 1 },
]
const members: ChurchMember[] = [
  { id: 'a', name: 'Pat', email: 'pat@example.com', role: 'admin', joinedAt: '2026-01-01' },
  { id: 'b', name: null, role: 'reader', joinedAt: '2026-01-01' },
]

const source = (role: ChurchInfo['role']): ChurchSource => ({
  list: async () => [info(role)],
  teams: async () => teams,
  members: async () => members,
})

describe('reading a church to export it', () => {
  it('takes its details, its teams with their colours and who is on each, and its people with their roles and addresses', async () => {
    expect(await readChurchForExport('c', source('admin'))).to.deep.equal({
      name: 'St Mary',
      country: 'GB',
      city: 'York',
      postcode: 'YO1 1AA',
      ccliLicence: '123',
      teams: [
        { id: 't1', name: 'Sunday', colour: '#d0661f', archived: false, people: ['a', 'b'] },
        { id: 't2', name: 'Old', colour: null, archived: true, people: [] },
      ],
      members: [
        { id: 'a', name: 'Pat', email: 'pat@example.com', role: 'admin' },
        { id: 'b', name: null, email: null, role: 'reader' },
      ],
    })
  })

  it('is for an admin of the church, whom alone the server tells who its people are', async () => {
    for (const role of ['writer', 'reader'] as const) {
      let said = ''
      try {
        await readChurchForExport('c', source(role))
      } catch (error) {
        said = (error as Error).message
      }
      expect(said, role).to.contain('Only an admin')
    }
    let missing = ''
    try {
      await readChurchForExport('gone', source('admin'))
    } catch (error) {
      missing = (error as Error).message
    }
    expect(missing).to.contain('Only an admin')
  })

  it('says it needs the network when the server cannot be reached', async () => {
    let said = ''
    try {
      await readChurchForExport('c', {
        ...source('admin'),
        list: async () => {
          throw new Error('Failed to fetch')
        },
      })
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('online')
  })
})
