import type { Space } from './data-types.ts'
import { mayChangeSong } from './team-roles.ts'
import { t } from './text.ts'

/** The church whose library this person changes when they change a song's details in the space; '' where it is only their own, or they may not */
export const churchChanged = (space: Pick<Space, 'name' | 'team'> | null | undefined): string =>
  space?.team && mayChangeSong(space.team.role) ? (space.team.churchName ?? space.name) : ''

/** Said where a song's details are changed: it is the church's song. '' where nobody else has it (`churchChanged`) */
export const churchChangeWords = (church: string): string =>
  church ? t('library-change-church', { church }) : ''
