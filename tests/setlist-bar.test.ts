/** The bar under the header of a setlist's overview, in edit mode (setlist-bar.ts): the setlist's tuning and instrument pitch */
import { expect, fixture, html } from '@open-wc/testing'
import type { BarMenu } from '../src/components/bar-menu.ts'
import {
  type SetlistBar,
  SetlistBarPitchEvent,
  SetlistBarTuningEvent,
} from '../src/components/setlist-bar.ts'
import '../src/components/setlist-bar.ts'
import { must } from './must.ts'

const { describe, it } = window

describe('setlist-bar', () => {
  const show = async (set: Partial<SetlistBar> = {}) => {
    const element = await fixture<SetlistBar>(html`<setlist-bar edit-mode></setlist-bar>`)
    Object.assign(element, set)
    await element.updateComplete
    return element
  }
  const menu = (element: SetlistBar, name: string) =>
    element.shadowRoot?.querySelector<BarMenu>(`[data-menu="${name}"]`)
  const options = async (element: SetlistBar, name: string) => {
    const list = must(menu(element, name))
    await list.updateComplete
    return [...must(list.shadowRoot).querySelectorAll<HTMLButtonElement>('[role="option"]')]
  }
  const words = (option: HTMLElement) => option.textContent?.replace(/\s+/g, ' ').trim()

  it('is there in edit mode only', async () => {
    const element = await show({ showTuning: true })
    expect(element.offsetHeight).to.be.greaterThan(0)
    element.editMode = false
    await element.updateComplete
    expect(element.offsetHeight).to.equal(0)
  })

  it('has each control only where it is turned on, and takes no room with neither', async () => {
    const element = await show()
    expect(element.offsetHeight).to.equal(0)
    element.showTuning = true
    await element.updateComplete
    expect(menu(element, 'tuning')).to.not.equal(null)
    expect(menu(element, 'pitch')).to.equal(null)
    element.showTuning = false
    element.showPitch = true
    await element.updateComplete
    expect(menu(element, 'tuning')).to.equal(null)
    expect(menu(element, 'pitch')).to.not.equal(null)
  })

  it('shows the setlist’s own tuning, or the device’s when it has none, and offers each, the device’s first', async () => {
    const element = await show({ showTuning: true, deviceTuning: 2 })
    expect(menu(element, 'tuning')?.label).to.equal('Tuning: D standard (-2)')
    expect((await options(element, 'tuning')).map(words)).to.deep.equal([
      'Same as my device D standard (-2)',
      'Standard (E)',
      'E♭ standard (-1)',
      'D standard (-2)',
      'D♭ standard (-3)',
      'C standard (-4)',
      'B standard (-5)',
    ])
    expect(menu(element, 'tuning')?.current).to.equal('')
    element.tuning = 0
    await element.updateComplete
    expect(menu(element, 'tuning')?.value).to.equal('Standard (E)')
    expect(menu(element, 'tuning')?.current).to.equal('0')
  })

  it('says which tuning was chosen, and null for the device’s', async () => {
    const element = await show({ showTuning: true, tuning: 1 })
    const seen: (number | null)[] = []
    element.addEventListener(SetlistBarTuningEvent.type, event => seen.push(event.tuning))
    const [device, standard] = await options(element, 'tuning')
    must(standard).click()
    must(device).click()
    expect(seen).to.deep.equal([0, null])
  })

  it('shows the setlist’s own instrument pitch, or the device’s, and says which was chosen', async () => {
    const element = await show({ showPitch: true, devicePitch: 'eb' })
    expect(menu(element, 'pitch')?.label).to.equal('Instrument: E♭')
    element.pitch = 'bb'
    await element.updateComplete
    expect(menu(element, 'pitch')?.value).to.equal('B♭')
    const seen: (string | null)[] = []
    element.addEventListener(SetlistBarPitchEvent.type, event => seen.push(event.pitch))
    const [device, concert] = await options(element, 'pitch')
    expect(words(must(device))).to.equal('Same as my device E♭')
    must(concert).click()
    must(device).click()
    expect(seen).to.deep.equal(['concert', null])
  })
})
