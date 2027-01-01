/** The page the Worker draws a PDF from (print-page.ts): given the songs, it draws them and says when it has */

import { ContextEvent } from '@lit/context'
import { expect } from '@open-wc/testing'
import type { SetlistPrint } from '../src/components/setlist-print.ts'
import {
  currentDisplayPreferences,
  type DisplayPreferences,
  displayPreferencesContext,
} from '../src/js/chart/display-preferences.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import '../src/js/print-page.ts'
import type { SentPrintSong } from '../src/js/setlist/print-wire.ts'

const { describe, it, afterEach } = window

const song = (index: number): SentPrintSong => ({
  songIndex: index,
  title: `Song ${index + 1}`,
  author: 'A. Writer',
  meta: 'Key - G',
  parsed: new ChordProParser().parse('{title: One}\n\n{comment: Verse}\n[G]Amazing grace'),
  capo: 0,
  tuning: null,
  pitch: null,
  annotations: null,
  cues: null,
  content: 'both',
  sheet: null,
  notice: ['CCLI Song # 1'],
  states: [{ hideMode: 'none', isCollapsed: false, isHidden: false }],
})

describe('the print page', () => {
  afterEach(() => {
    for (const paper of document.querySelectorAll('setlist-print')) paper.remove()
  })

  it('draws what it is given, in black and white if asked, and is ready when it has', async () => {
    const before = currentDisplayPreferences()
    await window.renderPrint({
      mode: 'everything',
      blackAndWhite: true,
      landscape: false,
      columns: 1,
      setlistName: 'Sunday',
      display: { ...before, nashville: true },
      songs: [song(0), song(1)],
    })
    const paper = document.querySelector<SetlistPrint>('setlist-print')
    expect(paper?.hasAttribute('black-and-white')).to.equal(true)
    expect(paper?.renderRoot.querySelectorAll('section.song')).to.have.length(2)
    expect(paper?.renderRoot.querySelector('.where')?.textContent).to.equal('Song 1 of 2')
    expect(paper?.renderRoot.querySelector('.setlist')?.textContent).to.equal('Sunday')
    // (how the person has chords shown is theirs, not this page's: the charts are given it)
    let shown: DisplayPreferences | undefined
    document.body.dispatchEvent(
      new ContextEvent(displayPreferencesContext, document.body, value => {
        shown = value
      })
    )
    expect(shown?.nashville).to.equal(true)
    window.renderPrint({
      mode: 'everything',
      blackAndWhite: false,
      landscape: false,
      columns: 1,
      setlistName: '',
      display: before,
      songs: [song(0)],
    })
  })

  // (the names are those of the request, which a page from before an update sends too: never changed with the code's)
  it('draws the cues of a song, on the song, a title and a line', async () => {
    const cue = (text: string) => ({ id: text, text, shared: true })
    const written = {
      song: [cue('Capo off')],
      sections: [
        { title: [cue('Quietly')], lines: [{ line: 0, annotation: cue('Drums in') }], bars: [] },
      ],
    }
    await window.renderPrint({
      mode: 'everything',
      blackAndWhite: false,
      landscape: false,
      columns: 1,
      setlistName: '',
      display: currentDisplayPreferences(),
      songs: [{ ...song(0), annotations: written }],
    })
    const chart = document
      .querySelector('setlist-print')
      ?.renderRoot.querySelector('song-display')?.shadowRoot
    const section = chart?.querySelector('song-section')?.shadowRoot
    expect(chart?.querySelector('.song-cues .cue')?.textContent).to.equal('Capo off')
    expect(section?.querySelector('.line-cues .cue')?.textContent).to.equal('Drums in')
    expect(section?.textContent).to.contain('Quietly')
  })

  it('has the order a song is sung in under its title', async () => {
    await window.renderPrint({
      mode: 'everything',
      blackAndWhite: false,
      landscape: false,
      columns: 1,
      setlistName: '',
      display: currentDisplayPreferences(),
      songs: [{ ...song(0), structure: 'V1 C×2' }, song(1)],
    })
    const paper = document.querySelector<SetlistPrint>('setlist-print')
    const lines = [...(paper?.renderRoot.querySelectorAll('.structure') ?? [])]
    expect(lines.map(line => line.textContent)).to.deep.equal(['V1 C×2'])
  })

  it('draws again from the start when it is asked again', async () => {
    const request = {
      mode: 'everything' as const,
      blackAndWhite: false,
      landscape: false,
      columns: 1 as const,
      setlistName: 'S',
      display: currentDisplayPreferences(),
      songs: [song(0)],
    }
    await window.renderPrint(request)
    await window.renderPrint(request)
    expect(document.querySelectorAll('setlist-print')).to.have.length(1)
  })
})
