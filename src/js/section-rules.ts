/**
 * What a section's controls do to how it is shown, the same wherever a song is looked at: a setlist, where what comes of it is kept,
 * and the library, where it is only tried (docs/PERSONAL_LAYER.md). Pure: the page has the section's state, and shows and keeps the next.
 */
import type { HideMode, SectionState } from './data-types.ts'

/** What each Show option leaves hidden */
const SHOWS: Record<string, HideMode> = {
  'show-all': 'none',
  'show-lyrics': 'chords',
  'show-chords': 'lyrics',
  'show-melody': 'melody',
}

/** What the rules need to know of a section, besides its state */
export interface SectionFacts {
  /** What it is shown as when it is opened: all of it, but for one whose words are not the song's (`ChartSection.chordsOnly`) */
  openMode: HideMode
  /** The leader's structure leaves it out, so it is hidden until the person shows it (docs/RECONCILE.md, "Drawn as the leader has it") */
  notSung?: boolean
}

/** Whether a section is folded away: by a person, or by a default, which has only the mode to say it with */
export const isFolded = ({ hideMode, isCollapsed }: SectionState): boolean =>
  isCollapsed || hideMode === 'collapse'

/** A section's state after one of its controls was used (`SectionActionEvent`); the same state for an action that is not one */
export function afterAction(
  state: SectionState,
  action: string,
  { openMode, notSung = false }: SectionFacts
): SectionState {
  if (action === 'collapse')
    return isFolded(state)
      ? { ...state, isCollapsed: false, hideMode: openMode }
      : { ...state, isCollapsed: true, hideMode: 'collapse' }
  if (action === 'show-none') {
    if (!notSung) return { ...state, isHidden: true, isCollapsed: false, hideMode: 'hide' }
    // (one that is not sung is hidden again as that, and not by the person: it is there once the leader has it sung)
    const { showsNotSung: _shown, ...rest } = state
    return rest
  }
  const hideMode = SHOWS[action]
  if (!hideMode) return state
  const shown = { ...state, isHidden: false, isCollapsed: false, hideMode }
  return notSung ? { ...shown, showsNotSung: true } : shown
}
