import type { Space } from '../data-types.ts'
import { mayChangeSong } from '../spaces/team-roles.ts'
import { t } from '../text.ts'

/** The church whose library this person changes when they change a song's details in the space; '' where it is only their own, or they may not */
export const churchChanged = (space: Pick<Space, 'name' | 'team'> | null | undefined): string =>
  space?.team && mayChangeSong(space.team.role) ? (space.team.churchName ?? space.name) : ''

/** Said where a song's details are changed, when it is a church's song (`churchChanged`) */
export const churchChangeWords = (church: string): string => t('library-change-church', { church })
