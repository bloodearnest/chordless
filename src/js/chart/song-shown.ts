/** A whole song shown one way, as its lyrics, its chords or both: what that does to each of its sections (section-rules.ts). Pure. */
import type { ChartSection, SectionState } from '../data-types.ts'
import { suits } from './section-content.ts'
import { asSongShown, isFolded, type SongShown } from './section-rules.ts'

/** The states of a song's sections once the whole song is shown one way (the same state for a section it does nothing to) */
export const showSongAs = (
  sections: ChartSection[],
  states: SectionState[],
  shown: SongShown
): SectionState[] =>
  sections.map((section, index) =>
    asSongShown(states[index] as SectionState, shown, suits(section))
  )

/**
 * How a whole song is shown, if its sections agree: with the chords hidden (its lyrics), with the lyrics
 * hidden (its chords) or with both; '' when they differ. Sections that are hidden, folded or have only
 * chords or only words are not asked: they have no choice to make.
 */
export function songShownAs(sections: ChartSection[], states: SectionState[]): SongShown | '' {
  const modes = new Set(
    sections.flatMap((section, index) => {
      const state = states[index] as SectionState
      return suits(section) !== 'none' || state.isHidden || isFolded(state) ? [] : [state.hideMode]
    })
  )
  if (modes.size !== 1) return ''
  if (modes.has('chords')) return 'lyrics'
  if (modes.has('lyrics')) return 'chords'
  return modes.has('none') ? 'both' : ''
}
