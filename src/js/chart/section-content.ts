/**
 * What is in a section of a chart, chords, words or both, and so how it is best shown. Pure: asked of the chart, by the pages (to know how
 * a section starts), by paper and by the section itself (docs/PERSONAL_LAYER.md).
 */
import type { ChartLine, ChartSection, HideMode } from '../data-types.ts'
import { segmentHasVisibleLyrics } from '../utils/lyrics-normalizer.ts'

/** Whether some lines have any chords, and any words */
export function chordsAndWords(lines: ChartLine[]): { chords: boolean; words: boolean } {
  let chords = false
  let words = false
  for (const { segments } of lines)
    for (const segment of segments ?? []) {
      chords ||= Boolean(segment.chord?.trim())
      words ||= segmentHasVisibleLyrics(segment)
      if (chords && words) return { chords, words }
    }
  return { chords, words }
}

/**
 * The mode that suits what is in a section: 'lyrics' (which hides them) for one with only chords, or whose words are not the song's
 * (`ChartSection.chordsOnly`); 'chords' for one with only words; 'none' for one with both, or neither
 */
export function suits({
  lines,
  chordsOnly,
}: Pick<ChartSection, 'lines' | 'chordsOnly'>): 'lyrics' | 'chords' | 'none' {
  const { chords, words } = chordsAndWords(lines)
  if (chords && (!words || chordsOnly)) return 'lyrics'
  return words && !chords ? 'chords' : 'none'
}

/** What a section is shown as when it is opened, if it was never shown in another way: all of it, or its chords where its words are not the song's */
export const openModeOf = (section: ChartSection): HideMode =>
  section.chordsOnly ? suits(section) : 'none'
