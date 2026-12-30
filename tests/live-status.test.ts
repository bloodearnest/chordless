/** The live icon of a setlist's header (live-status.ts): what it says for each state, and when it can be pressed */
import { expect, fixture, html } from '@open-wc/testing'
import { LiveLeadEvent, type LiveStatusIcon } from '../src/components/live-status.ts'
import { must } from './must.ts'
import { A11Y } from './test-helpers.ts'

const { describe, it } = window

describe('live-status', () => {
  type Told = Partial<Pick<LiveStatusIcon, 'sync' | 'leader' | 'others' | 'onSong'>>
  const show = async (told: Told) => {
    const element = await fixture<LiveStatusIcon>(html`<live-status></live-status>`)
    Object.assign(element, told)
    await element.updateComplete
    const button = must(element.querySelector('button'))
    let led = 0
    element.addEventListener(LiveLeadEvent.type, () => led++)
    /** Press it: how many times it has been said by then */
    const press = () => {
      button.click()
      return led
    }
    return { element, button, press }
  }

  it('is not there with no channel, whoever the person is', async () => {
    const { button, press } = await show({ leader: true, others: 3, onSong: true })
    expect(button.hidden).to.equal(true)
    expect({ ...button.dataset }).to.deep.equal({})
    expect(press()).to.equal(0)
  })

  it('can be pressed by a leader on a song, and by nobody else', async () => {
    const leader = await show({ sync: 'connected', leader: true, onSong: true })
    expect(leader.button.getAttribute('aria-disabled')).to.equal('false')
    expect(leader.press()).to.equal(1)
    await expect(leader.element).to.be.accessible(A11Y)
    for (const told of [
      { leader: false, onSong: true },
      { leader: true, onSong: false },
    ]) {
      const { button, press } = await show({ sync: 'connected', ...told })
      expect(button.getAttribute('aria-disabled')).to.equal('true')
      expect(press()).to.equal(0)
    }
  })

  it('counts the other devices for a leader, up to 9+', async () => {
    const counted = async (others: number, leader = true) =>
      (await show({ sync: 'connected', leader, others })).button.dataset.others
    expect(await Promise.all([0, 9, 10].map(each => counted(each)))).to.deep.equal([
      undefined,
      '9',
      '9+',
    ])
    expect(await counted(5, false)).to.equal(undefined)
  })
})
