/** The list of a song's sections in its corner (src/components/structure-viewer.ts): what it says, opening it on a phone, tapping one */
import { expect, fixture, html } from '@open-wc/testing'
import { StructureJumpEvent, type StructureViewer } from '../src/components/structure-viewer.ts'
import '../src/components/structure-viewer.ts'
import type { ViewerEntry } from '../src/js/chart/structure-viewer.ts'
import { must } from './must.ts'

const { describe, it, beforeEach, afterEach } = window

const ENTRIES: ViewerEntry[] = [
  { code: 'V1', name: 'Verse 1', times: 1, index: 0 },
  { code: 'C', name: 'Chorus', times: 2, index: 1 },
]

describe('structure-viewer', () => {
  const forget = () => localStorage.removeItem('structure-viewer-open')
  beforeEach(forget)
  afterEach(forget)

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

  it('says where the key changes, which goes to the section that is first in it', async () => {
    const [verse, chorus] = ENTRIES as [ViewerEntry, ViewerEntry]
    const { element } = await show([verse, { ...chorus, change: { key: 'D', up: true } }])
    const buttons = [...must(element.shadowRoot).querySelectorAll<HTMLButtonElement>('li button')]
    expect(buttons.map(button => button.textContent?.trim())).to.deep.equal(['V1', '↑D', 'C×2'])
    expect(buttons[1]?.getAttribute('aria-label')).to.equal('Key change: D')
    const asked: number[] = []
    element.addEventListener(StructureJumpEvent.type, event => asked.push(event.sectionIndex))
    buttons[1]?.click()
    expect(asked).to.deep.equal([1])
  })

  it('is nothing with no sections', async () => {
    const { element } = await show([])
    expect(element.shadowRoot?.querySelector('nav')).to.equal(null)
  })

  it('asks for the section tapped, and stays open', async () => {
    const { element, inside, toggle, isOpen } = await show()
    const asked: StructureJumpEvent[] = []
    element.addEventListener(StructureJumpEvent.type, event => asked.push(event))
    await toggle()
    inside('li:nth-child(2) button').click()
    await element.updateComplete
    expect(asked.map(each => [each.songIndex, each.sectionIndex])).to.deep.equal([[3, 1]])
    expect(isOpen()).to.equal(true)
  })

  it('opens and closes at its button and nothing else, in every song, and is as it was left', async () => {
    const { element, inside, toggle, isOpen } = await show()
    const other = await show()
    expect(isOpen()).to.equal(false)
    await toggle()
    await other.element.updateComplete
    expect([isOpen(), other.isOpen()]).to.deep.equal([true, true])
    expect(inside('.open').getAttribute('aria-expanded')).to.equal('true')
    expect(inside('[name^="chevron"]').getAttribute('name')).to.equal('chevron-up')

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    await element.updateComplete
    expect(isOpen()).to.equal(true)
    expect((await show()).isOpen()).to.equal(true)

    // (one out of the page meanwhile is put right when it is back)
    const parent = must(other.element.parentElement)
    other.element.remove()
    await toggle()
    expect(isOpen()).to.equal(false)
    expect(inside('[name^="chevron"]').getAttribute('name')).to.equal('chevron-down')
    parent.append(other.element)
    await other.element.updateComplete
    expect(other.isOpen()).to.equal(false)
  })

  it('says at which end there is more of a list too long for the screen', async () => {
    const { element, inside, toggle } = await show()
    await toggle()
    const list = inside('ol')
    const ends = async () => {
      // (the size and the scroll are told in the next frames)
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
      await element.updateComplete
      return ['above', 'below'].filter(end => list.classList.contains(end))
    }
    expect(await ends()).to.deep.equal([])
    list.style.maxHeight = '100px'
    element.entries = Array.from({ length: 5 }, () => ENTRIES).flat()
    await element.updateComplete
    expect(await ends()).to.deep.equal(['below'])
    list.scrollTop = 60
    expect(await ends()).to.deep.equal(['above', 'below'])
    list.scrollTop = list.scrollHeight
    expect(await ends()).to.deep.equal(['above'])
    list.style.maxHeight = 'none'
    expect(await ends()).to.deep.equal([])
  })
})
