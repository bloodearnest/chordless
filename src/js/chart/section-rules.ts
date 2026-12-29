/**
 * What a section's controls do to how it is shown, the same wherever a song is looked at: a setlist, where what comes of it is kept,
 * and the library, where it is only tried (docs/PERSONAL_LAYER.md). Pure: the page has the section's state, and shows and keeps the next.
 */
import type { HideMode, SectionState } from '../data-types.ts'

/** What each Show option leaves hidden */
const SHOWS: Record<string, HideMode> = {
  'show-all': 'none',
  'show-lyrics': 'chords',
  'show-chords': 'lyrics',
  'show-melody': 'melody',
}

/** How a section is shown that nobody has said anything of */
export const SHOWN: SectionState = Object.freeze({
  hideMode: 'none',
  isCollapsed: false,
  isHidden: false,
})

/** What the rules need to know of a section, besides its state */
export interface SectionFacts {
  /**
   * What it is shown as when it is opened and was never shown in another way: all of it, but for one whose words are not the
   * song's (`ChartSection.chordsOnly`)
   */
  openMode: HideMode
  /** The leader's structure leaves it out, so it is hidden until the person shows it (docs/RECONCILE.md, "Drawn as the leader has it") */
  notSung?: boolean
}

/** How a whole song is shown: with its chords hidden, its lyrics hidden, or neither */
export type SongShown = 'lyrics' | 'chords' | 'both'

const SONG_SHOWS: Record<SongShown, HideMode> = { lyrics: 'chords', chords: 'lyrics', both: 'none' }

/**
 * Whether a section is folded away: by a person, which leaves its mode as it was, to be opened to; or by itself (a preference, or
 * an instrumental in a song shown as its lyrics), whose mode is 'collapse'. (Builds before 2026-12-27 kept a person's as 'collapse' too.)
 */
export const isFolded = ({
  hideMode,
  isCollapsed,
}: Pick<SectionState, 'hideMode' | 'isCollapsed'>): boolean =>
  isCollapsed || hideMode === 'collapse'

/** A section's state after one of its controls was used (`SectionActionEvent`); the same state for an action that is not one */
export function afterAction(
  state: SectionState,
  action: string,
  { openMode, notSung = false }: SectionFacts
): SectionState {
  if (action === 'collapse')
    return isFolded(state)
      ? {
          ...state,
          isCollapsed: false,
          hideMode: state.hideMode === 'collapse' ? openMode : state.hideMode,
        }
      : { ...state, isCollapsed: true }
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

/**
 * A section's state after the whole song was shown one way. What is folded stays folded, and opens to what was chosen; what is
 * hidden stays as it is, and so does one with only words. One with only chords (an instrumental) has nothing to show as lyrics,
 * so it folds itself for those, and opens again for the others, unless it was the person who folded it.
 *
 * @param has - What is in it, as the mode that suits it (`suits`): 'lyrics' for only chords, 'chords' for only words
 */
export function asSongShown(
  state: SectionState,
  shown: SongShown,
  has: 'lyrics' | 'chords' | 'none'
): SectionState {
  if (state.isHidden || has === 'chords') return state
  if (has === 'none') return { ...state, isCollapsed: isFolded(state), hideMode: SONG_SHOWS[shown] }
  if (state.isCollapsed && state.hideMode !== 'collapse') return state
  return shown === 'lyrics'
    ? { ...state, isCollapsed: true, hideMode: 'collapse' }
    : { ...state, isCollapsed: false, hideMode: 'lyrics' }
}
