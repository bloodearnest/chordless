import type { SongDisplay } from '../components/song-display.ts'
import type { ParsedChart, SectionState } from './data-types.ts'
import { keepSheet } from './score-shown.ts'

/**
 * Render a song view into a container: the library's (the setlist page draws its own, until both are one component: TODO, "ui")
 *
 * @param parsedSong - Parsed ChordPro song data
 * @param container - Container to render into
 * @param options - `states` is how each section is shown, `editMode` whether their controls are, and `sheet` is the song's lead sheet when it is shown as one, which
 *   is put back in place of the lyrics at once (and made again for the new key by its own element), so that
 *   drawing the song again does not show its lyrics for a moment
 * @returns The song-display element
 */
export async function renderSongView(
  parsedSong: ParsedChart,
  container: HTMLElement,
  options: { states?: SectionState[]; editMode?: boolean; sheet?: HTMLElement | null } = {}
): Promise<SongDisplay> {
  const { states = [], editMode = false, sheet = null } = options

  // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
  container.innerHTML = ''

  // biome-ignore lint/plugin: built by hand, not yet a Lit component (TODO, "ui")
  const songContent = document.createElement('div')
  songContent.className = 'song-content'

  // Create song-display component
  const songDisplay = document.createElement('song-display')
  songDisplay.parsed = parsedSong
  songDisplay.sectionStates = states
  songDisplay.editMode = editMode
  songDisplay.annotatable = false

  songContent.appendChild(songDisplay)
  if (sheet) keepSheet(songContent, songDisplay, sheet)
  container.appendChild(songContent)

  // Wait for song-display to render
  await customElements.whenDefined('song-display')
  await songDisplay.updateComplete

  return songDisplay
}
