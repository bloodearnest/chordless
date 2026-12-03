/**
 * How a space is shown to people (docs/SPACES.md, "Naming"): the UI says Personal and Team, never
 * "space". The name is the title, and what kind it is goes beside it as a label.
 */

import type { Space } from './data-types.ts'
import { roleLabel } from './team-spaces.ts'
import { t } from './text.ts'

/**
 * What a space is called wherever a name is wanted (a chip, a tag, a heading, a choice of where to
 * put a song): a Team by its name, the Personal space always "Personal". Its stored name is not
 * shown: a Personal space made before that was named after the person, and it is not one of theirs
 * to tell apart from another.
 */
export function spaceTitle(space: Pick<Space, 'name' | 'team'>): string {
  return space.team ? space.name : t('space-kind-personal')
}

/**
 * The label for what kind of space it is: "Team", or "Personal" for a space of one's own. A personal
 * space needs no label, as its title says it.
 */
export function spaceKind(space: Pick<Space, 'team'>): string | null {
  return space.team ? t('space-kind-team') : null
}

/**
 * What the person is in a Team, or that a space is view-only; null for a space of their own. In
 * sentence case, to sit beside the other label (Team, Personal): "Worship leader".
 */
export function spaceRole(space: Pick<Space, 'team' | 'readOnly'>): string | null {
  if (space.team) return sentenceCase(roleLabel(space.team.role))
  return space.readOnly ? t('space-role-view-only') : null
}

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
