import { expect } from '@open-wc/testing'
import { ChordPressEvent } from '../src/components/chord-press.ts'
import { hideEditHint, showEditHint } from '../src/js/edit-hint.ts'
import { getEditHint } from '../src/js/preferences.ts'
import { toast } from '../src/js/toast.ts'
import { DEFAULT_NASHVILLE_MINOR } from '../src/js/transpose.ts'

const { describe, it, beforeEach, afterEach } = window

describe('what edit mode says as it is turned on', () => {
  const bar = () => document.querySelector('app-toast')
  const says = () => (bar()?.isOpen ? bar()?._message : null)
  beforeEach(() => localStorage.removeItem('edit-hint'))
  afterEach(() => {
    bar()?.dismiss()
    localStorage.removeItem('edit-hint')
  })

  it('is to press and hold, each time, until it is told not to on this device', async () => {
    showEditHint('line')
    expect(says()).to.equal('Press and hold any line to edit it.')
    hideEditHint()
    expect(says()).to.equal(null)
    showEditHint('chord')
    expect(says()).to.equal('Press and hold a chord to change it.')
    await bar()?.updateComplete
    bar()?.shadowRoot?.querySelector<HTMLElement>('.btn')?.click()
    expect(says()).to.equal(null)
    expect(getEditHint()).to.equal(false)
    showEditHint('line')
    expect(says()).to.equal(null)
  })

  it('goes once something was held', () => {
    showEditHint('line')
    const chord = { at: { bar: 0, index: 0 }, changed: false }
    const frame = { key: 'G', capo: 0, nashville: false, nashvilleMinor: DEFAULT_NASHVILLE_MINOR }
    window.dispatchEvent(new ChordPressEvent(document.createElement('button'), chord, frame))
    expect(says()).to.equal(null)
  })

  it('takes no other message with it', () => {
    showEditHint('line')
    toast('Saved')
    hideEditHint()
    expect(says()).to.equal('Saved')
  })
})
