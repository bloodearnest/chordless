import { expect } from '@open-wc/testing'
import '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import { ChordProParser } from '../src/js/parser.ts'
import { renderSongView } from '../src/js/song-view-manager.ts'
import { must } from './must.ts'

const { describe, it, afterEach } = window

const chart = '{title: A}\n{key: G}\n\n{comment: Verse}\n[G]One\n\n{comment: Chorus}\n[C]Two'

describe('the song view', () => {
  let container: HTMLElement

  afterEach(() => container?.remove())

  async function show() {
    container = document.createElement('div')
    document.body.append(container)
    const display = await renderSongView(new ChordProParser().parse(chart), container, {
      songIndex: 0,
      capo: 0,
    })
    await display.updateComplete
    return display
  }

  const sectionsOf = (display: HTMLElement) =>
    Array.from(must(display.shadowRoot).querySelectorAll<SongSection>('song-section'))

  it('draws the chart, its sections as they start', async () => {
    const display = await show()
    for (const { hideMode, isCollapsed, isHidden, editMode } of sectionsOf(display))
      expect([hideMode, isCollapsed, isHidden, editMode]).to.deep.equal([
        'none',
        false,
        false,
        false,
      ])
    expect(sectionsOf(display)).to.have.length(2)
  })
})
