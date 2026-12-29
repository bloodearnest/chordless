import { expect, fixture, html } from '@open-wc/testing'
import type { BarGrid } from '../src/components/bar-grid.ts'
import '../src/components/song-display.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import {
  AnnotationRequestEvent,
  SectionActionEvent,
  type SongSection,
} from '../src/components/song-section.ts'
import { barAnchor, lineAnchor, sectionAnchor } from '../src/js/annotations/anchor.ts'
import { annotationsBySection } from '../src/js/annotations/shown.ts'
import { noSources, putAnnotation } from '../src/js/annotations/store.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { ChartAnnotation, HideMode } from '../src/js/data-types.ts'
import { makeAnnotation } from './builders.ts'

const { describe, it } = window

const parsed = new ChordProParser().parse(
  '{title: A}\n{key: G}\n\n{comment: Verse}\n[G]Amazing [C]grace how sweet\n\n{comment: Chorus}\n[D]Oh how free'
)

async function show(annotations: ReturnType<typeof annotationsBySection>, hideMode?: string) {
  const display = await fixture<SongDisplay>(html`<song-display></song-display>`)
  display.parsed = parsed
  display.annotations = annotations
  await display.updateComplete
  const sections = Array.from(
    display.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []
  )
  for (const section of sections) {
    if (hideMode) section.hideMode = hideMode as never
    await section.updateComplete
  }
  return { display, sections }
}

const text = (el: Element | null | undefined) => el?.textContent?.trim()

describe('annotations on a chart', () => {
  it('sit right of a section’s title, in the title row', async () => {
    const sources = putAnnotation(
      noSources(),
      makeAnnotation('softly', sectionAnchor(parsed.sections, 1)),
      'shared'
    )
    const { sections } = await show(annotationsBySection(parsed.sections, sources))
    const title = sections[1].shadowRoot?.querySelector('.section-title')
    const shown = sections[1].shadowRoot?.querySelector('.section-title-wrapper .annotation')
    expect(text(shown)).to.equal('softly')
    expect(shown?.classList.contains('shared')).to.equal(true)
    expect(shown?.getBoundingClientRect().left).to.be.greaterThan(
      title?.getBoundingClientRect().right ?? 0
    )
    expect(sections[0].shadowRoot?.querySelector('.annotation')).to.equal(null)
  })

  it('on a section with no name are above its lines', async () => {
    const plain = new ChordProParser().parse('{title: A}\n{key: G}\n\n[G]Amazing grace')
    const sources = putAnnotation(
      noSources(),
      makeAnnotation('intro', sectionAnchor(plain.sections, 0)),
      'private'
    )
    const display = await fixture<SongDisplay>(html`<song-display></song-display>`)
    display.parsed = plain
    display.annotations = annotationsBySection(plain.sections, sources)
    await display.updateComplete
    const section = display.shadowRoot?.querySelector('song-section') as SongSection
    await section.updateComplete
    expect(text(section.shadowRoot?.querySelector('.plain-annotations .annotation'))).to.equal(
      'intro'
    )
  })

  it('for the whole song, or whose place is gone, show above the sections, the latter marked', async () => {
    let sources = putAnnotation(noSources(), makeAnnotation('slowly', { kind: 'song' }), 'private')
    sources = putAnnotation(
      sources,
      makeAnnotation('lost', { kind: 'section', label: 'Bridge', nth: 0 }),
      'private'
    )
    const { display } = await show(annotationsBySection(parsed.sections, sources))
    const strip = Array.from(
      display.shadowRoot?.querySelectorAll('.song-annotations .annotation') ?? []
    )
    expect(strip.map(each => [text(each), each.classList.contains('orphan')])).to.deep.equal([
      ['slowly', false],
      ['lost', true],
    ])
  })

  describe('on a line', () => {
    const frames = async (n = 5) => {
      for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(resolve))
    }
    const verse = (line: string) =>
      new ChordProParser().parse(`{title: A}\n{key: G}\n\n{comment: Verse}\n${line}`)
    const wide = verse('[G]Amazing [C]grace how sweet the sound')

    /** The chart laid out at `width` with its text sizes (the test page has no stylesheet), with these annotations on its line */
    async function laidOut(
      chart: typeof wide,
      notes: string[],
      { width = 600, hide = 'none' as HideMode } = {}
    ) {
      let sources = noSources()
      for (const words of notes) {
        const made = {
          ...makeAnnotation(words, lineAnchor(chart.sections, 0, 0)),
          body: { kind: 'text', text: words },
        } as ChartAnnotation
        sources = putAnnotation(sources, made, 'private')
      }
      const wrapper = await fixture<HTMLElement>(
        html`<div style="width: ${width}px; --font-lyrics: 21px; --font-chords: 19px; --font-annotation: 18px"></div>`
      )
      const display = document.createElement('song-display') as SongDisplay
      wrapper.append(display)
      display.parsed = chart
      display.annotations = annotationsBySection(chart.sections, sources)
      await display.updateComplete
      const section = display.shadowRoot?.querySelector('song-section') as SongSection
      section.hideMode = hide
      await section.updateComplete
      await frames()
      const root = section.shadowRoot as ShadowRoot
      const rects = (selector: string) =>
        [...root.querySelectorAll(selector)].map(each => each.getBoundingClientRect())
      const now = () => ({
        line: rects('.chord-line')[0] as DOMRect,
        note: rects('.line-annotations')[0] as DOMRect,
        chords: rects('.chord:not(.chord-empty) chord-display'),
        lyrics: rects('.lyrics'),
      })
      return { ...now(), now, wrapper, root }
    }
    const right = (rects: DOMRect[]) => Math.max(...rects.map(each => each.right))
    const first = (rects: DOMRect[]) => rects[0] as DOMRect

    it('are past the end of its words, level with the chords, and make it no taller', async () => {
      const plain = await laidOut(wide, [])
      const { line, note, chords, lyrics, root } = await laidOut(wide, ['softly', 'then build'])
      expect(note.left).to.be.within(right(lyrics) + 7, right(lyrics) + 10)
      expect(
        Math.abs(note.top + note.height / 2 - (first(chords).top + first(chords).height / 2))
      ).to.be.below(5)
      expect(line.height).to.equal(plain.line.height)
      expect([...root.querySelectorAll('.annotation')].map(text)).to.deep.equal([
        'softly',
        'then build',
      ])
    })

    it('are over its words, past the last chord, where there is no room past them', async () => {
      const { line, note, chords, lyrics } = await laidOut(wide, ['softly now'], { width: 390 })
      expect(note.left).to.be.within(right(chords) + 7, right(chords) + 10)
      expect(note.right).to.be.at.most(line.right)
      expect(note.left).to.be.below(right(lyrics))
    })

    it('are at the end of the first row of a line that wraps, before it is sung', async () => {
      const long = verse('[G]Amazing [C]grace how sweet the sound that saved a wretch like [D]me')
      const { note, lyrics, chords } = await laidOut(long, ['softly'], { width: 390 })
      expect(first(lyrics.slice(-1)).top).to.be.above(first(lyrics).bottom - 1)
      expect(note.bottom).to.be.at.most(first(lyrics).top + 4)
      expect(note.left).to.be.above((chords[1] as DOMRect).right)
    })

    it('have a row above it where they are too long, over as many lines as they need', async () => {
      const plain = await laidOut(wide, [], { width: 390 })
      const words =
        'much too long to fit on the chord row of a narrow phone, and then some more again'
      const { line, note, chords } = await laidOut(wide, [words], { width: 390 })
      expect(note.height).to.be.above(30)
      expect(note.width).to.be.at.most(line.width)
      expect(note.top).to.be.at.least(line.top - 1)
      expect(note.bottom).to.be.at.most(first(chords).top + 2)
      expect(line.height).to.be.closeTo(plain.line.height + note.height, 1)
    })

    it('are placed again when the line gets another width', async () => {
      const { now, wrapper, line } = await laidOut(
        wide,
        ['softly, with only the pad and the piano'],
        { width: 800 }
      )
      wrapper.style.width = '330px'
      await frames()
      expect(now().note.bottom).to.be.at.most(first(now().chords).top + 2)
      expect(now().line.height).to.be.above(line.height)
      wrapper.style.width = '800px'
      await frames()
      expect(now().note.left).to.be.above(right(now().lyrics))
      expect(now().line.height).to.equal(line.height)
    })

    it('are after the words, or above them, where no chords are shown', async () => {
      for (const hide of ['chords', 'none'] as HideMode[]) {
        const chart = hide === 'none' ? verse('Amazing grace how sweet') : wide
        const { note, lyrics } = await laidOut(chart, ['softly'], { hide })
        expect(note.left).to.be.above(right(lyrics))
        expect(note.top).to.be.below(first(lyrics).bottom)
        const narrow = await laidOut(chart, ['softly, with only the pad and the piano'], {
          hide,
          width: 390,
        })
        expect(narrow.note.bottom).to.be.at.most(first(narrow.lyrics).top + 2)
      }
    })

    it('are there where only its chords are shown, and where there are only chords and they are hidden', async () => {
      const chords = await laidOut(wide, ['softly'], { hide: 'lyrics' })
      expect(chords.note.left).to.be.above(right(chords.chords))
      const none = await laidOut(verse('[G] [C] [D]'), ['softly'], { hide: 'chords' })
      expect(none.note.height).to.be.above(0)
      expect(none.line.height).to.be.at.least(none.note.height)
    })

    it('are above a line of bars', async () => {
      const typed = verse('[|] [G] [|] [C] [|]')
      for (const hide of ['none', 'chords'] as HideMode[]) {
        const { root } = await laidOut(typed, ['softly'], { hide })
        expect(text(root.querySelector('.plain-annotations .annotation'))).to.equal('softly')
        expect(root.querySelectorAll('bar-group')).to.have.length(hide === 'none' ? 1 : 0)
      }
    })
  })

  it('on a bar of a section that shows none are on its title', async () => {
    const sources = putAnnotation(
      noSources(),
      makeAnnotation('hit', barAnchor(parsed.sections, 0, 1)),
      'private'
    )
    const { sections } = await show(annotationsBySection(parsed.sections, sources))
    expect(
      text(sections[0].shadowRoot?.querySelector('.section-title-wrapper .annotation'))
    ).to.equal('hit')
  })

  describe('in edit mode', () => {
    const labelled = new ChordProParser().parse(
      '{title: A}\n{key: G}\n\n{comment: Verse}\n[G]Amazing [C]grace how sweet'
    )
    async function editing(withAnnotations = noSources()) {
      const display = await fixture<SongDisplay>(html`<song-display></song-display>`)
      display.parsed = labelled
      display.songIndex = 3
      display.annotations = annotationsBySection(labelled.sections, withAnnotations)
      display.editMode = true
      await display.updateComplete
      const section = display.shadowRoot?.querySelector('song-section') as SongSection
      const requests: AnnotationRequestEvent[] = []
      display.addEventListener(AnnotationRequestEvent.type, event =>
        requests.push(event as AnnotationRequestEvent)
      )
      return { display, section, root: section.shadowRoot as ShadowRoot, requests }
    }

    const click = (root: ShadowRoot, selector: string) =>
      (root.querySelector(selector) as HTMLElement).click()
    const said = (requests: AnnotationRequestEvent[]) =>
      requests.map(({ spot, annotationId }) => [spot, annotationId])
    const key = (target: Element | null, name: string, shiftKey = false) =>
      target?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: name,
          shiftKey,
          bubbles: true,
          composed: true,
          cancelable: true,
        })
      )
    const line = { place: 'line', line: 0 }
    const title = { place: 'title' }

    it('asks for one on a line whose words are tapped, and on the title, which does not fold', async () => {
      const { root, section, requests } = await editing()
      let folded = 0
      section.addEventListener(SectionActionEvent.type, () => folded++)
      click(root, '.lyrics')
      click(root, '.section-title')
      expect(said(requests)).to.deep.equal([
        [line, undefined],
        [title, undefined],
      ])
      expect(requests[0]).to.include({ songIndex: 3, sectionIndex: 0 })
      expect(requests[0].element.classList.contains('chord-line')).to.equal(true)
      expect(folded).to.equal(0)
      click(root, '.section-collapse-toggle')
      expect(folded).to.equal(1)
      expect(requests).to.have.length(2)
    })

    it('asks for nothing on a tap, which folds a title as it does out of edit mode', async () => {
      const sources = putAnnotation(
        noSources(),
        makeAnnotation('whole', { kind: 'song' }),
        'private'
      )
      const { display, root, section, requests } = await editing(sources)
      let folded = 0
      section.addEventListener(SectionActionEvent.type, () => folded++)
      const strip = display.shadowRoot?.querySelector('.song-annotations .annotation')
      for (const on of [root.querySelector('.lyrics'), root.querySelector('.section-title'), strip])
        on?.dispatchEvent(
          new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true })
        )
      expect(requests).to.deep.equal([])
      expect(folded).to.equal(1)
    })

    it('asks on a right click, of a line or an annotation of the song, but not of one that takes none', async () => {
      const sources = putAnnotation(
        noSources(),
        makeAnnotation('whole', { kind: 'song' }),
        'private'
      )
      const { display, root, section, requests } = await editing(sources)
      const strip = display.shadowRoot?.querySelector('.song-annotations .annotation')
      const rightClick = (on: Element | null | undefined) =>
        on?.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true })
        )
      rightClick(root.querySelector('.lyrics'))
      rightClick(strip)
      expect(said(requests)).to.deep.equal([
        [line, undefined],
        [{ place: 'song' }, 'whole'],
      ])
      section.annotatable = false
      rightClick(root.querySelector('.lyrics'))
      section.editMode = false
      rightClick(root.querySelector('.lyrics'))
      expect(requests).to.have.length(2)
    })

    it('asks for one on a bar that is tapped, counted from the first of its section', async () => {
      const { root, section, requests } = await editing()
      section.firstBar = 7
      section.hideMode = 'lyrics'
      section.placement = {
        bars: [8, 9].map(measure => ({
          measure,
          chords: [{ beat: 0, text: 'G', how: 'exact', sheet: 'G' }],
          beats: 4,
          beatType: 4,
          barline: 'single',
          repeatStart: false,
          ending: null,
          section: null,
        })),
        matched: 2,
        total: 2,
      }
      await section.updateComplete
      const grid = root.querySelector('bar-grid') as BarGrid
      await grid.updateComplete
      const bar = grid.shadowRoot?.querySelectorAll<HTMLElement>('.bar')[1]
      bar?.click()
      key(bar ?? null, 'Enter')
      const spot = { place: 'bar', bar: 2 }
      expect(said(requests)).to.deep.equal([
        [spot, undefined],
        [spot, undefined],
      ])
    })

    it('asks for one on lines of bars that the chart types, as one place', async () => {
      const { display, requests } = await editing()
      display.parsed = new ChordProParser().parse(
        '{title: A}\n{key: G}\n\n{comment: Intro}\n[|] [G] [|] [C] [|]\n[|] [D] [|] [G] [|]'
      )
      await display.updateComplete
      const typed = display.shadowRoot?.querySelector('song-section') as SongSection
      await typed.updateComplete
      const lines = typed.shadowRoot?.querySelector<HTMLElement>('.bar-lines')
      expect(lines?.getAttribute('tabindex')).to.equal('0')
      lines?.click()
      expect(said(requests)).to.deep.equal([[line, undefined]])
    })

    it('can be asked with the keyboard', async () => {
      const { root, requests } = await editing()
      const on = root.querySelector('.chord-line')
      expect(on?.getAttribute('tabindex')).to.equal('0')
      key(on, 'Enter')
      key(on, 'F10', true)
      key(root.querySelector('summary'), 'ContextMenu')
      expect(said(requests)).to.deep.equal([
        [line, undefined],
        [line, undefined],
        [title, undefined],
      ])
      // (the heading folds with Enter, and other keys and places are not for this)
      key(root.querySelector('summary'), 'Enter')
      key(on, 'a')
      key(root.querySelector('.section-content'), 'ContextMenu')
      expect(requests).to.have.length(3)
    })

    it('asks to change one that is tapped, and not for another on its line', async () => {
      let sources = putAnnotation(
        noSources(),
        makeAnnotation('spot', lineAnchor(labelled.sections, 0, 0)),
        'private'
      )
      sources = putAnnotation(
        sources,
        makeAnnotation('head', sectionAnchor(labelled.sections, 0)),
        'private'
      )
      const { root, requests } = await editing(sources)
      click(root, '.line-annotations .annotation')
      click(root, '.section-title-wrapper .annotation')
      expect(said(requests)).to.deep.equal([
        [line, 'spot'],
        [title, 'head'],
      ])
    })

    it('asks nothing when not editing, or where the song takes none', async () => {
      const { section, root, requests } = await editing()
      section.editMode = false
      await section.updateComplete
      click(root, '.lyrics')
      key(root.querySelector('.chord-line'), 'Enter')
      section.editMode = true
      section.annotatable = false
      await section.updateComplete
      click(root, '.lyrics')
      expect(requests).to.deep.equal([])
      expect(root.querySelector('.chord-line')?.hasAttribute('tabindex')).to.equal(false)
    })

    it('has a place in the song’s strip for an annotation on the whole song, which opens it (a new one starts from the bar)', async () => {
      const sources = putAnnotation(
        noSources(),
        makeAnnotation('whole', { kind: 'song' }),
        'private'
      )
      const { display, requests } = await editing(sources)
      await display.updateComplete
      const strip = display.shadowRoot as ShadowRoot
      ;(strip.querySelector('.song-annotations .annotation') as HTMLElement).click()
      // (what is in the strip but is not an annotation does nothing, and nothing in it starts a new one)
      ;(strip.querySelector('.song-annotations') as HTMLElement).click()
      expect(strip.querySelector('.add-song-annotation')).to.equal(null)
      expect(
        requests.map(each => [each.spot.place, each.annotationId, each.songIndex])
      ).to.deep.equal([['song', 'whole', 3]])
    })

    it('leaves a song’s strip alone when not editing: taps do nothing, and with no annotations there is none', async () => {
      const sources = putAnnotation(
        noSources(),
        makeAnnotation('whole', { kind: 'song' }),
        'private'
      )
      const { display, requests } = await editing(sources)
      display.editMode = false
      await display.updateComplete
      ;(
        (display.shadowRoot as ShadowRoot).querySelector(
          '.song-annotations .annotation'
        ) as HTMLElement
      ).click()
      expect(requests).to.deep.equal([])
      expect(display.shadowRoot?.querySelector('.add-song-annotation')).to.equal(null)
      display.annotations = annotationsBySection(labelled.sections, noSources())
      await display.updateComplete
      expect(display.shadowRoot?.querySelector('.song-annotations')).to.equal(null)
    })
  })
})
