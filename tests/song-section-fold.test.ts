/**
 * A section opening and closing (src/components/song-section.ts): what holds it says whether it is folded, and it moves there when it was
 * pressed. The movement is the browser's, held still here so that each test can say when it ends.
 */
import { expect, fixture, html } from '@open-wc/testing'
import { SectionActionEvent, type SongSection } from '../src/components/song-section.ts'
import '../src/components/song-section.ts'
import { must } from './must.ts'
import { settle } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('a section that is folded and opened', () => {
  /** Each movement asked for: which way, whether it was stopped, and a way to end it */
  let slides: { from: string; to: string; stopped: boolean; end: () => void }[]
  const { animate } = Element.prototype

  beforeEach(() => {
    slides = []
    Element.prototype.animate = frames => {
      const [from, to] = (frames as Keyframe[]).map(frame => String(frame.gridTemplateRows))
      let end = () => {}
      let stop = (_: Error) => {}
      const finished = new Promise<void>((resolve, reject) => {
        end = resolve
        stop = reject
      })
      const slide = { from: from as string, to: to as string, stopped: false, end }
      slides.push(slide)
      const cancel = () => {
        slide.stopped = true
        stop(new DOMException('Stopped', 'AbortError'))
      }
      return { finished, cancel } as unknown as Animation
    }
  })
  afterEach(() => {
    Element.prototype.animate = animate
  })

  /** A section in something that folds it when it asks, as a page does */
  async function show(set: Partial<SongSection> = {}) {
    const section = await fixture<SongSection>(html`<song-section></song-section>`)
    Object.assign(section, { label: 'Verse', lines: [{ segments: [{ chord: 'G', lyrics: 'Words' }] }] }, set) // biome-ignore format: one line
    section.addEventListener(SectionActionEvent.type, event => {
      if ((event as SectionActionEvent).action === 'collapse')
        section.isCollapsed = !section.isCollapsed
    })
    await section.updateComplete
    const root = must(section.shadowRoot)
    const press = async () => {
      must(root.querySelector('summary')).click()
      await section.updateComplete
    }
    const seen = () =>
      must(root.querySelector('details')).open &&
      getComputedStyle(must(root.querySelector('.section-content'))).display !== 'none'
    return { section, press, seen, root }
  }
  const last = () => must(slides.at(-1))

  for (const editMode of [false, true])
    it(`is seen until it has closed, and from when it starts to open${editMode ? ', in edit mode' : ''}`, async () => {
      const { section, press, seen } = await show({ editMode })
      await press()
      expect(section.isCollapsed).to.equal(true)
      expect([last().from, last().to]).to.deep.equal(['1fr', '0fr'])
      expect(seen()).to.equal(true)
      last().end()
      await settle()
      await section.updateComplete
      expect(seen()).to.equal(false)

      await press()
      expect([last().from, last().to]).to.deep.equal(['0fr', '1fr'])
      expect(seen()).to.equal(true)
      last().end()
      await settle()
      expect(seen()).to.equal(true)
      expect(slides).to.have.length(2)
    })

  it('stops closing and opens, when it is pressed again on the way', async () => {
    const { section, press, seen } = await show()
    await press()
    const closing = last()
    await press()
    expect(closing.stopped).to.equal(true)
    expect(last().to).to.equal('1fr')
    // (the first one ends late, and says nothing of the second)
    closing.end()
    last().end()
    await settle()
    await section.updateComplete
    expect(section.isCollapsed).to.equal(false)
    expect(seen()).to.equal(true)
  })

  it('does not move when it is folded by anything but a press, and stops moving if it was', async () => {
    const { section, press, seen } = await show()
    section.isCollapsed = true
    await section.updateComplete
    expect(seen()).to.equal(false)
    expect(slides).to.have.length(0)

    await press()
    section.hideMode = 'collapse'
    await section.updateComplete
    expect(last().stopped).to.equal(true)
    expect(seen()).to.equal(false)
    expect(slides).to.have.length(1)
  })

  it('does not move when one of its Show options is pressed', async () => {
    const { section, root } = await show({ editMode: true, isCollapsed: true })
    section.addEventListener(SectionActionEvent.type, () => {
      section.isCollapsed = false
    })
    must(root.querySelector<HTMLElement>('[data-action="show-lyrics"]')).click()
    await section.updateComplete
    expect(slides).to.have.length(0)
  })
})
