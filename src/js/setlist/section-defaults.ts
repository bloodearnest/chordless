/**
 * What a part of a song (a verse, the chorus) shows when the user hasn't chosen otherwise: from
 * the defaults in their preferences (see getSectionDefaults), which are for every part ('all')
 * or for a part by its name, and from what the part has in it.
 */

import { suits } from '../chart/section-content.ts'
import { SHOWN } from '../chart/section-rules.ts'
import type { ChartSection, HideMode, SectionState } from '../data-types.ts'
import { getSectionDefaults, type SectionDefaults } from '../settings/preferences.ts'

/** The hide mode a choice in the preferences stands for ('lyrics' hides the chords, and so on) */
export function hideModeForChoice(choice: unknown): HideMode {
  switch (String(choice || '').toLowerCase()) {
    case 'lyrics':
      return 'chords'
    case 'chords':
      return 'lyrics'
    case 'collapse':
      return 'collapse'
    case 'hide':
    case 'hidden':
      return 'hide'
    default:
      // 'all', 'show-all', 'default', 'none', and anything that isn't a choice
      return 'none'
  }
}

/**
 * The hide mode for a part named `label`, which has `recommended` as its own (the one that
 * suits what is in it). A choice that would leave nothing to show collapses the part instead.
 */
export function defaultHideMode(
  label: string,
  recommended: 'lyrics' | 'chords' | 'none',
  defaults: SectionDefaults
): HideMode {
  const name = label.trim().toLowerCase()
  const choice = name && Object.hasOwn(defaults, name) ? defaults[name] : defaults.all
  const wanted = hideModeForChoice(choice)
  if (wanted === 'none') return recommended
  // Chords only, for a part with only words (or the other way round)
  if (wanted === 'chords' && recommended === 'lyrics') return 'collapse'
  if (wanted === 'lyrics' && recommended === 'chords') return 'collapse'
  return wanted
}

/** How a section is shown to begin with, in a setlist and in the library: as the person has it for every song */
export const startsAs = (section: ChartSection): SectionState => ({
  ...SHOWN,
  hideMode: defaultHideMode(section.label ?? '', suits(section), getSectionDefaults()),
})
