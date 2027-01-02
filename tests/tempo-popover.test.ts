import { expect, fixture, html } from '@open-wc/testing'
import { BpmChangeEvent, type TempoPopover } from '../src/components/tempo-popover.ts'
import '../src/components/tempo-popover.ts'
import { must } from './must.ts'
import { settle } from './test-helpers.ts'

const { describe, it } = window

describe('tempo-popover', () => {
  const show = async (set: Partial<TempoPopover> = {}) => {
    const element = await fixture<TempoPopover>(html`<tempo-popover></tempo-popover>`)
    Object.assign(element, set)
    await element.updateComplete
    const seen: number[] = []
    element.addEventListener(BpmChangeEvent.type, event => seen.push(event.value))
    return { element, seen }
  }
  const $ = <T extends HTMLElement>(element: TempoPopover, selector: string) =>
    element.shadowRoot?.querySelector<T>(selector) ?? null
  const button = (element: TempoPopover, label: string) =>
    must($<HTMLButtonElement>(element, `[aria-label="${label}"]`))

  it('says who has the change, where there is somebody else', async () => {
    const { element } = await show()
    expect($(element, '.who')).to.equal(null)
    element.who = 'everyone'
    await element.updateComplete
    expect($(element, '.who')?.textContent).to.equal('For everyone')
  })

  it('steps down and up by one, and shows what it is given', async () => {
    const { element, seen } = await show({ value: 100 })
    button(element, 'Decrease BPM').click()
    button(element, 'Increase BPM').click()
    expect(seen).to.deep.equal([99, 101])
    expect($(element, '.bpm-value')?.textContent).to.equal('100')
  })

  it('stops at its limits', async () => {
    const { element } = await show({ value: 40 })
    expect(button(element, 'Decrease BPM').disabled).to.equal(true)
    element.value = 240
    await element.updateComplete
    expect(button(element, 'Increase BPM').disabled).to.equal(true)
  })

  it('shows no tempo as none, and starts at 120 with either button', async () => {
    const { element, seen } = await show({ value: null })
    expect($(element, '.bpm-value')?.textContent).to.equal('-')
    button(element, 'Decrease BPM').click()
    button(element, 'Increase BPM').click()
    expect(seen).to.deep.equal([120, 120])
  })

  it('goes back to the song’s own tempo, where it has one and another is in use', async () => {
    const { element, seen } = await show({ value: 80 })
    expect($(element, '.back')).to.equal(null)
    element.original = 72
    await element.updateComplete
    const back = must($(element, '.back'))
    expect(back.textContent?.trim()).to.equal('Back to 72')
    back.click()
    expect(seen).to.deep.equal([72])
    element.value = 72
    await element.updateComplete
    expect($(element, '.back')).to.equal(null)
  })

  it('opens under the button it is opened from, and closes', async () => {
    const { element } = await show()
    const from = await fixture<HTMLElement>(
      html`<button style="position: fixed; top: 10px; left: 20px; height: 30px">BPM</button>`
    )
    expect(element.isOpen).to.equal(false)
    element.openFrom(from)
    await settle()
    expect(element.isOpen).to.equal(true)
    expect($(element, 'dialog')?.style.top).to.equal(`${from.getBoundingClientRect().bottom + 4}px`)
    element.close()
    await settle()
    expect(element.isOpen).to.equal(false)
  })
})
