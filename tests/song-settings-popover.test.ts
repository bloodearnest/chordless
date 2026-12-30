import { expect, fixture, html } from '@open-wc/testing'
import {
  BpmChangeEvent,
  SongResetClickEvent,
  type SongSettingsPopover,
} from '../src/components/song-settings-popover.ts'
import { settle } from './test-helpers.ts'
import '../src/components/song-settings-popover.ts'

const { describe, it } = window

describe('song-settings-popover', () => {
  const show = () =>
    fixture<SongSettingsPopover>(html`<song-settings-popover></song-settings-popover>`)
  const button = (el: SongSettingsPopover, label: string) =>
    el.shadowRoot?.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement

  it('says when the key and tempo are changed for everyone', async () => {
    const el = await show()
    const said = () => el.shadowRoot?.querySelector('.said-for-everyone')?.textContent
    expect(said()).to.equal(undefined)
    el.everyone = true
    await el.updateComplete
    expect(said()).to.equal('For everyone')
  })

  describe('the BPM', () => {
    it('steps down and up by one, and says the new value', async () => {
      const el = await show()
      const seen: number[] = []
      el.addEventListener(BpmChangeEvent.type, event => seen.push((event as BpmChangeEvent).value))
      el.bpmValue = 100
      await el.updateComplete
      button(el, 'Decrease BPM').click()
      button(el, 'Increase BPM').click()
      expect(seen).to.deep.equal([99, 101])
      expect(el.shadowRoot?.querySelector('.bpm-value')?.textContent).to.equal('100')
    })

    it('cannot be stepped when it is the setlist’s and not this person’s to change', async () => {
      const el = await show()
      el.bpmValue = 100
      el.bpmLocked = true
      await el.updateComplete
      expect(button(el, 'Decrease BPM').disabled).to.equal(true)
      expect(button(el, 'Increase BPM').disabled).to.equal(true)
      expect(el.shadowRoot?.querySelector('.bpm-value')?.textContent).to.equal('100')
    })

    it('stops at its limits', async () => {
      const el = await show()
      const seen: number[] = []
      el.addEventListener(BpmChangeEvent.type, event => seen.push((event as BpmChangeEvent).value))
      el.bpmValue = el.bpmMin
      await el.updateComplete
      expect(button(el, 'Decrease BPM').disabled).to.equal(true)
      el._handleBPMDecrement()
      el.bpmValue = el.bpmMax
      await el.updateComplete
      expect(button(el, 'Increase BPM').disabled).to.equal(true)
      el._handleBPMIncrement()
      expect(seen).to.deep.equal([])
    })

    it('shows a dash for none', async () => {
      const el = await show()
      el.bpmValue = 0
      await el.updateComplete
      expect(el.shadowRoot?.querySelector('.bpm-value')?.textContent).to.equal('—')
    })
  })

  it('says when Reset is pressed', async () => {
    const el = await show()
    let resets = 0
    el.addEventListener(SongResetClickEvent.type, () => resets++)
    const reset = el.shadowRoot?.querySelector('.reset-button') as HTMLButtonElement
    expect(reset.textContent?.trim()).to.equal('Reset to Defaults')
    reset.click()
    expect(resets).to.equal(1)
  })

  describe('as a popup', () => {
    it('opens under its trigger, and closes', async () => {
      const container = await fixture(html`
        <div>
          <button id="trigger" style="position: fixed; top: 10px; left: 20px; height: 30px">Settings</button>
          <song-settings-popover></song-settings-popover>
        </div>
      `)
      const el = container.querySelector('song-settings-popover') as SongSettingsPopover
      await el.updateComplete
      el.setTriggerButton(container.querySelector('#trigger'))
      expect(el.isOpen()).to.equal(false)
      el.show()
      await settle()
      expect(el.isOpen()).to.equal(true)
      expect(el.dialog?.style.top).to.equal('44px')
      el.close()
      await settle()
      expect(el.isOpen()).to.equal(false)
      el.toggle()
      await settle()
      expect(el.isOpen()).to.equal(true)
      el.toggle()
    })

    it('opens where it is without a trigger', async () => {
      const el = await show()
      el.show()
      await settle()
      expect(el.isOpen()).to.equal(true)
      el.close()
    })
  })
})
