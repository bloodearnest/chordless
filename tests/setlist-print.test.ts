import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/setlist-print.ts'
import type { PrintSong, SetlistPrint } from '../src/components/setlist-print.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import { AnnotationRequestEvent, type SongSection } from '../src/components/song-section.ts'
import { sectionAnchor } from '../src/js/annotations/anchor.ts'
import { annotationsBySection } from '../src/js/annotations/shown.ts'
import { noSources, putAnnotation } from '../src/js/annotations/store.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { PrintContent } from '../src/js/setlist/print-plan.ts'
import { makeAnnotation } from './builders.ts'

const { describe, it, afterEach } = window

const CHART =
  '{title: One}\n{key: G}\n\n{comment: Verse}\n[G]Amazing [C]grace\n\n{comment: Chorus}\n[D]Sing it'

function song(index: number, set: Partial<PrintSong> = {}): PrintSong {
  return {
    songIndex: index,
    title: `Song ${index + 1}`,
    author: 'A. Writer',
    meta: 'Key - G | Tempo - 72',
    parsed: new ChordProParser().parse(CHART),
    capo: 0,
    tuning: null,
    pitch: null,
    annotations: null,
    cues: null,
    content: 'both' as PrintContent,
    sheet: null,
    notice: ['CCLI Song # 1', 'CCLI License # 2'],
    ...set,
  }
}

describe('setlist-print', () => {
  async function show(set: Partial<SetlistPrint>) {
    const paper = await fixture<SetlistPrint>(html`<setlist-print></setlist-print>`)
    Object.assign(paper, set)
    await paper.ready()
    return paper
  }
  const sections = (paper: SetlistPrint, index: number) =>
    Array.from(
      paper.renderRoot
        .querySelectorAll<SongDisplay>('song-display')
        [index].shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []
    )

  it('is not shown on the screen, only on paper', async () => {
    const paper = await show({ songs: [song(0)] })
    expect(getComputedStyle(paper).display).to.equal('none')
  })

  describe('the grids of bars', () => {
    const BARS =
      '{title: One}\n{key: G}\n\n{comment: Instrumental}\n[|] [C] [Em7] [A7] [|] [D] [|] [G] [|] [C] [|]'
    const bar = (measure: number, chords: [number, string][]) => ({
      measure,
      chords: chords.map(([beat, text]) => ({ beat, text, how: 'exact' as const })),
      beats: 4,
      beatType: 4,
      meter: '4/4',
      barline: 'single' as const,
      repeatStart: false,
      ending: null,
      section: null,
    })
    const withBars = (): PrintSong =>
      song(0, {
        parsed: new ChordProParser().parse(BARS),
        cues: {
          melody: { title: null, notice: [], measures: [] },
          key: 'G',
          measures: [],
          placements: [
            {
              bars: [
                bar(0, [
                  [0, 'C'],
                  [2, 'Em7'],
                  [3, 'A7'],
                ]),
                bar(1, [[0, 'D']]),
                bar(2, [[0, 'G']]),
                bar(3, [[0, 'C']]),
              ],
              matched: 4,
              total: 4,
            },
          ],
        },
      })
    const gridsOf = (paper: SetlistPrint) => {
      const found: HTMLElement[] = []
      const walk = (root: ParentNode) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.localName === 'bar-grid') found.push(el as HTMLElement)
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(paper.renderRoot)
      return found
    }

    it('are measured at the width it prints at, which it is never on a screen to give them, and it is not on the screen after', async () => {
      const paper = await show({ songs: [withBars()] })
      const grids = gridsOf(paper) as (HTMLElement & { cell: number; group: string })[]
      expect(grids).to.have.length(1)
      expect(grids[0].group).to.equal('paper')
      // (they chose their layout: not the cell of 0 a grid has until it is measured)
      expect(grids[0].cell).to.be.greaterThan(0)
      expect(paper.measuring).to.equal(false)
      expect(paper.hasAttribute('measuring')).to.equal(false)
      expect(getComputedStyle(paper).display).to.equal('none')
    })

    it('are measured at the width of a column of a page when it is in two, and of a turned page when it is landscape', async () => {
      const cells = async (set: Partial<SetlistPrint>) => {
        const paper = await show({ songs: [withBars()], ...set })
        return (gridsOf(paper)[0] as HTMLElement & { cell: number; columns: number }).cell
      }
      const wide = await cells({ columns: 1 })
      const column = await cells({ columns: 2 })
      const turned = await cells({ landscape: true, columns: 2 })
      expect(column).to.be.lessThanOrEqual(wide)
      expect(turned).to.be.greaterThan(0)
    })
  })

  it('starts each song in a section of its own, with its title, writers, key and notice', async () => {
    const paper = await show({ songs: [song(0), song(1)], setlistName: 'Sunday' })
    const pages = paper.renderRoot.querySelectorAll('section.song')
    expect(pages).to.have.length(2)
    expect(pages[1].querySelector('h1')?.textContent).to.equal('Song 2')
    expect(pages[0].querySelector('.author')?.textContent).to.equal('A. Writer')
    expect(pages[0].querySelector('.meta')?.textContent).to.equal('Key - G | Tempo - 72')
    expect(pages[0].querySelector('.notice')?.textContent).to.contain('CCLI License # 2')
    expect(pages[1].querySelector('.where')?.textContent).to.equal('Song 2 of 2')
    expect(pages[1].querySelector('.setlist')?.textContent).to.equal('Sunday')
    // (at the top of the page, in the header the table repeats on every page, and not in the notice)
    expect(pages[1].querySelector('thead .where')).to.not.equal(null)
    expect(pages[1].querySelector('.notice')?.textContent).to.not.contain('Song 2 of 2')
  })

  it('leaves out the writers and key when it has none', async () => {
    const paper = await show({ songs: [song(0, { author: '', meta: '' })] })
    expect(paper.renderRoot.querySelector('.author')).to.equal(null)
    expect(paper.renderRoot.querySelector('.meta')).to.equal(null)
  })

  it('everything: shows every part, however the song is set on the screen', async () => {
    const paper = await show({
      mode: 'everything',
      songs: [song(0)],
      // (what the screen has is not asked for)
      resolve: () => ({ hideMode: 'hide', isCollapsed: true, isHidden: true }),
    })
    expect(sections(paper, 0).map(section => section.isHidden)).to.deep.equal([false, false])
    expect(sections(paper, 0).map(section => section.hideMode)).to.deep.equal(['none', 'none'])
    expect(sections(paper, 0).every(section => !section.editMode)).to.equal(true)
  })

  describe('the sections a leader’s structure does not sing', () => {
    const order = { sung: [1], notSung: [0] }
    const heading = (paper: SetlistPrint) =>
      paper.renderRoot.querySelector('song-display')?.shadowRoot?.querySelector('h2')
    const printed = (paper: SetlistPrint) =>
      sections(paper, 0)
        .filter(section => !section.isHidden)
        .map(section => section.label)

    it('come after the others, under a heading that says so, in italics and lighter', async () => {
      const paper = await show({ songs: [song(0, { order })] })
      expect(printed(paper)).to.deep.equal(['Chorus', 'Verse'])
      expect(heading(paper)?.textContent).to.equal('Not sung')
      expect(heading(paper)?.previousElementSibling).to.equal(sections(paper, 0)[0])
      expect(sections(paper, 0).map(each => each.classList.contains('not-sung'))).to.deep.equal([
        false,
        true,
      ])
      expect(sections(paper, 0).map(each => getComputedStyle(each).fontStyle)).to.deep.equal([
        'normal',
        'italic',
      ])
    })

    it('are left out, and the heading with them, where that is chosen', async () => {
      const paper = await show({ songs: [song(0, { order, notSung: false })] })
      expect(printed(paper)).to.deep.equal(['Chorus'])
      expect(heading(paper)).to.equal(null)
    })

    it('as shown now: without one the person hid, and always with one they have shown', async () => {
      const state = { hideMode: 'none' as const, isCollapsed: false, isHidden: false }
      const hidden = await show({
        mode: 'as-set',
        songs: [song(0, { order })],
        resolve: (_, index) => ({ ...state, isHidden: index === 0 }),
      })
      expect(printed(hidden)).to.deep.equal(['Chorus'])
      expect(heading(hidden)).to.equal(null)
      const kept = await show({
        mode: 'as-set',
        songs: [song(0, { order, notSung: false })],
        resolve: (_, index) => (index === 0 ? { ...state, showsNotSung: true } : state),
      })
      expect(printed(kept)).to.deep.equal(['Chorus', 'Verse'])
      expect(heading(kept)?.textContent).to.equal('Not sung')
    })

    it('are drawn the same from the states the Worker is sent, which are in the chart’s order', async () => {
      const first = await show({ songs: [song(0, { order, notSung: false })] })
      const states = first.collectStates()[0]
      expect(states.map(state => state.isHidden)).to.deep.equal([true, false])
      const again = await show({ songs: [song(0, { order, notSung: false, states })] })
      expect(printed(again)).to.deep.equal(['Chorus'])
      expect(heading(again)).to.equal(null)
    })
  })

  it('everything: prints each song as lyrics only, or chords only, as chosen', async () => {
    const paper = await show({
      mode: 'everything',
      songs: [song(0, { content: 'lyrics' }), song(1, { content: 'chords' })],
    })
    expect(sections(paper, 0).map(section => section.hideMode)).to.deep.equal(['chords', 'chords'])
    expect(sections(paper, 1).map(section => section.hideMode)).to.deep.equal(['lyrics', 'lyrics'])
  })

  it('as set: each part is as the screen has it, a hidden part too', async () => {
    const asked: [number, number][] = []
    const paper = await show({
      mode: 'as-set',
      songs: [song(3, { content: 'sheet' })],
      resolve: (songIndex, sectionIndex) => {
        asked.push([songIndex, sectionIndex])
        return sectionIndex === 0
          ? { hideMode: 'lyrics', isCollapsed: false, isHidden: false }
          : { hideMode: 'hide', isCollapsed: false, isHidden: true }
      },
    })
    expect(asked).to.deep.equal([
      [3, 0],
      [3, 1],
    ])
    expect(sections(paper, 0).map(section => section.hideMode)).to.deep.equal(['lyrics', 'hide'])
    expect(sections(paper, 0).map(section => section.isHidden)).to.deep.equal([false, true])
  })

  it('has nothing to wait for with no songs', async () => {
    const paper = await show({ songs: [] })
    expect(paper.renderRoot.querySelectorAll('section.song')).to.have.length(0)
  })

  it('draws the states a song comes with, not asking the screen, and says the states it drew', async () => {
    let asked = 0
    const states = [
      { hideMode: 'lyrics' as const, isCollapsed: false, isHidden: false },
      { hideMode: 'hide' as const, isCollapsed: false, isHidden: true },
    ]
    const paper = await show({
      mode: 'as-set',
      songs: [song(0, { states }), song(1)],
      resolve: () => {
        asked++
        return { hideMode: 'none', isCollapsed: false, isHidden: false }
      },
    })
    expect(sections(paper, 0).map(section => section.hideMode)).to.deep.equal(['lyrics', 'hide'])
    // (the other song has none, so the screen is asked, for its two parts)
    expect(asked).to.equal(2)
    expect(paper.collectStates()).to.deep.equal({
      0: states,
      1: [
        { hideMode: 'none', isCollapsed: false, isHidden: false },
        { hideMode: 'none', isCollapsed: false, isHidden: false },
      ],
    })
  })

  it('says no states for a song that is drawn as a lead sheet, which has no parts', async () => {
    const sheet = { melody: null, key: 'G', songKey: 'G' } as unknown as PrintSong['sheet']
    const paper = await show({ songs: [song(0, { sheet }), song(1)] })
    expect(Object.keys(paper.collectStates())).to.deep.equal(['1'])
  })

  it('says where a song is in the whole setlist when only some are printed', async () => {
    const paper = await show({
      songs: [song(2, { position: 3, of: 7 }), song(5, { position: 6, of: 7 })],
      setlistName: 'Sunday',
    })
    const where = [...paper.renderRoot.querySelectorAll('.where')].map(e => e.textContent)
    expect(where).to.deep.equal(['Song 3 of 7', 'Song 6 of 7'])
  })

  describe('the page layout', () => {
    it('is portrait in two columns until it is told otherwise, and says so as attributes (the stylesheet’s)', async () => {
      const paper = await show({ songs: [song(0)] })
      expect(paper.hasAttribute('landscape')).to.equal(false)
      expect(paper.getAttribute('columns')).to.equal('2')
    })

    it('says landscape, and one column, as attributes', async () => {
      const paper = await show({ songs: [song(0)], landscape: true, columns: 1 })
      expect(paper.hasAttribute('landscape')).to.equal(true)
      expect(paper.getAttribute('columns')).to.equal('1')
    })

    it('sets a chart in a block of its own, for its columns, below the title and above the notice', async () => {
      const paper = await show({ songs: [song(0)] })
      const chart = paper.renderRoot.querySelector('.chart')
      expect(chart?.querySelector('song-display')).to.not.equal(null)
      // (the title and the notice are the page's width, not in a column)
      expect(chart?.contains(paper.renderRoot.querySelector('h1'))).to.equal(false)
      expect(chart?.contains(paper.renderRoot.querySelector('.notice'))).to.equal(false)
    })

    it('does not set a lead sheet in columns: it is an engraved image', async () => {
      const sheet = { melody: null, key: 'G', songKey: 'G' } as unknown as PrintSong['sheet']
      const paper = await show({ songs: [song(0, { sheet })] })
      expect(paper.renderRoot.querySelector('.chart')).to.equal(null)
    })
  })

  describe('annotations', () => {
    const annotated = () => {
      const parsed = new ChordProParser().parse(CHART)
      const sources = putAnnotation(
        putAnnotation(
          noSources(),
          makeAnnotation('softly', sectionAnchor(parsed.sections, 0)),
          'shared'
        ),
        makeAnnotation('capo 2', { kind: 'song' }),
        'private'
      )
      return song(0, { parsed, annotations: annotationsBySection(parsed.sections, sources) })
    }
    const shown = (paper: SetlistPrint) => {
      const display = paper.renderRoot.querySelector<SongDisplay>('song-display')
      return {
        song: [
          ...(display?.shadowRoot?.querySelectorAll('.song-annotations .annotation') ?? []),
        ].map(each => each.textContent?.trim()),
        section: [
          ...(display?.shadowRoot
            ?.querySelector('song-section')
            ?.shadowRoot?.querySelectorAll('.section-title-wrapper .annotation') ?? []),
        ].map(each => each.textContent?.trim()),
      }
    }

    afterEach(() => document.body.classList.remove('edit-mode'))

    it('are printed with the chart: the one on the whole song, and the one on a part', async () => {
      const paper = await show({ songs: [annotated()] })
      expect(shown(paper)).to.deep.equal({ song: ['capo 2'], section: ['softly'] })
    })

    it('are printed in black and white too (that they are black is the print stylesheet’s: setlist-print.playwright)', async () => {
      const paper = await show({ songs: [annotated()], blackAndWhite: true })
      expect(shown(paper).song).to.deep.equal(['capo 2'])
    })

    it('print with no controls of edit mode, though it was on when the page was printed', async () => {
      document.body.classList.add('edit-mode')
      const paper = await show({ songs: [annotated()] })
      const display = paper.renderRoot.querySelector<SongDisplay>('song-display')
      expect(display?.shadowRoot?.querySelector('.add-song-annotation')).to.equal(null)
      expect(display?.shadowRoot?.querySelector('.song-annotations.editing')).to.equal(null)
      expect(display?.shadowRoot?.textContent).to.not.contain('Annotation on the whole song')
      for (const section of display?.shadowRoot?.querySelectorAll('song-section') ?? [])
        expect(section.hasAttribute('edit-mode')).to.equal(false)
      // (the annotations themselves are still there)
      expect(shown(paper).song).to.deep.equal(['capo 2'])
    })

    it('are tapped for nothing: the page of paper has no editor to open', async () => {
      document.body.classList.add('edit-mode')
      const paper = await show({ songs: [annotated()] })
      let asked = 0
      paper.addEventListener(AnnotationRequestEvent.type, () => asked++)
      paper.renderRoot
        .querySelector<SongDisplay>('song-display')
        ?.shadowRoot?.querySelector<HTMLElement>('.song-annotations .annotation')
        ?.click()
      expect(asked).to.equal(0)
    })
  })
})
