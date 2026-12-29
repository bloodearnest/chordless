import type { SongDisplay } from '../../components/song-display.ts'

/**
 * Scroll a song to one of its sections (tapped in <structure-viewer>), an index into its chart's: to the top of what is seen of it,
 * under the header where that is over the page (a phone, where the scroller has a padding for it)
 */
export function goToSection(scroller: HTMLElement, sectionIndex: number): void {
  const section = scroller.querySelector<SongDisplay>('song-display')?.sectionAt(sectionIndex)
  if (!section) return
  const room = Number.parseFloat(getComputedStyle(scroller).paddingTop)
  const from = scroller.getBoundingClientRect().top + room
  scroller.scrollBy({ top: section.getBoundingClientRect().top - from, behavior: 'smooth' })
}
