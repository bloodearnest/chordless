/** The list of a song's sections in its corner (src/components/structure-viewer.ts): what it says, opening it on a phone, tapping one */
import { expect, fixture, html } from '@open-wc/testing'
import { StructureJumpEvent, type StructureViewer } from '../src/components/structure-viewer.ts'
import '../src/components/structure-viewer.ts'
import type { ViewerEntry } from '../src/js/structure-viewer.ts'
import { must } from './must.ts'

const { describe, it } = window

const ENTRIES: ViewerEntry[] = [
  { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
  { code: 'C', name: 'Chorus', times: 2, index: 1 },
]

describe('structure-viewer', () => {
  const show = async (entries = ENTRIES) => {
    const element = await fixture<StructureViewer>(
      html`<structure-viewer .songIndex=${3} .entries=${entries}></structure-viewer>`
    )
    const inside = (selector: string) =>
      must(element.shadowRoot?.querySelector<HTMLElement>(selector))
    const toggle = async () => {
      inside('.open').click()
      await element.updateComplete
    }
    return { element, inside, toggle, isOpen: () => inside('nav').classList.contains('opened') }
  }

  it('says each section by its code, and by its name to a screen reader', async () => {
    const { element } = await show()
    const buttons = [...must(element.shadowRoot).querySelectorAll('li button')]
    expect(buttons.map(button => button.textContent?.trim())).to.deep.equal(['V1', 'C×2'])
    expect(buttons.map(button => button.getAttribute('aria-label'))).to.deep.equal([
      'Verse 1',
      'Chorus, 2 times',
    ])
  })

  it('only says a section there is none of in the chart to go to', async () => {
    const { element } = await show([
      ...ENTRIES,
      { code: 'B', name: 'Bridge', times: 1, index: null },
    ])
    const buttons = [...must(element.shadowRoot).querySelectorAll<HTMLButtonElement>('li button')]
    expect(buttons.map(button => button.disabled)).to.deep.equal([false, false, true])
  })

  it('is nothing with no sections', async () => {
    const { element } = await show([])
    expect(element.shadowRoot?.querySelector('nav')).to.equal(null)
  })

  it('asks for the section tapped, and closes', async () => {
    const { element, inside, toggle, isOpen } = await show()
    const asked: StructureJumpEvent[] = []
    element.addEventListener(StructureJumpEvent.type, event => asked.push(event))
    await toggle()
    expect(isOpen()).to.equal(true)
    expect(inside('.open').getAttribute('aria-expanded')).to.equal('true')
    expect(inside('[name^="chevron"]').getAttribute('name')).to.equal('chevron-up')
    inside('li:nth-child(2) button').click()
    await element.updateComplete
    expect(asked.map(each => [each.songIndex, each.sectionIndex])).to.deep.equal([[3, 1]])
    expect(isOpen()).to.equal(false)
    expect(inside('[name^="chevron"]').getAttribute('name')).to.equal('chevron-down')
  })

  it('closes at its button, a touch outside it, or Escape, which it otherwise leaves alone', async () => {
    const { element, inside, toggle, isOpen } = await show()
    await toggle()
    await toggle()
    expect(isOpen()).to.equal(false)

    const touch = async (target: HTMLElement) => {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
      await element.updateComplete
    }
    await toggle()
    await touch(inside('ol'))
    expect(isOpen()).to.equal(true)
    await touch(document.body)
    expect(isOpen()).to.equal(false)

    const press = async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      inside('.open').dispatchEvent(event)
      await element.updateComplete
      return event.defaultPrevented
    }
    expect(await press('Escape')).to.equal(false)
    await toggle()
    expect(await press('ArrowRight')).to.equal(false)
    expect(isOpen()).to.equal(true)
    expect(await press('Escape')).to.equal(true)
    expect(isOpen()).to.equal(false)
  })
})
