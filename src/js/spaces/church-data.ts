/**
 * A church as the server has it, for an export of its library (library-export.ts): its details, its teams with their colours and
 * who is on each, and its people with their roles and addresses. Only an admin of the church is told the people and who is on a
 * team, so only an admin gets this, and it needs the network: it is the server's, not the device's.
 */

import { t } from '../text.ts'
import { UserError } from '../utils/errors.ts'
import { churchClient } from './church-client.ts'
import type { ExportChurch } from './space-export.ts'

export type ChurchSource = Pick<typeof churchClient, 'list' | 'teams' | 'members'>

/**
 * Read the church from the server.
 * @throws a `UserError` that says it needs the network if it cannot be reached, or that the person is not an admin of the church
 */
export async function readChurchForExport(
  churchId: string,
  api: ChurchSource = churchClient
): Promise<ExportChurch> {
  try {
    const church = (await api.list()).find(each => each.id === churchId)
    if (church?.role !== 'admin') throw new UserError(t('about-data-export-church-admin'))
    const [teams, members] = await Promise.all([api.teams(churchId), api.members(churchId)])
    return {
      name: church.name,
      country: church.country,
      city: church.city,
      postcode: church.postcode,
      ccliLicence: church.ccliLicence,
      teams: teams.map(team => ({
        id: team.id,
        name: team.name,
        colour: team.colour ?? null,
        archived: Boolean(team.archivedAt),
        people: team.people ?? [],
      })),
      members: members.map(member => ({
        id: member.id,
        name: member.name,
        email: member.email ?? null,
        role: member.role,
      })),
    }
  } catch (error) {
    if (error instanceof UserError) throw error
    throw new UserError(t('about-data-export-church-offline'))
  }
}
