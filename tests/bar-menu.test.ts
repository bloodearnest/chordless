/** The parts of the bar under the header (bar-button.ts, bar-menu.ts), apart from the song's: song-bar.test.ts has them in use */
import { expect, fixture, html } from '@open-wc/testing'
import type { BarButton } from '../src/components/bar-button.ts'
import { type BarMenu, BarMenuChooseEvent } from '../src/components/bar-menu.ts'
import '../src/components/bar-menu.ts'
import { must } from './must.ts'

const { describe, it } = window

const button = (element: BarButton) => must(element.shadowRoot?.querySelector('button'))

describe('bar-button', () => {
  it('has its name for a screen reader and on hover, its value always, and is as high as the header’s round buttons', async () => {
    const element = await fixture<BarButton>(
      html`<bar-button icon="capo" label="Capo: 2" value="2"></bar-button>`
    )
    expect(button(element).getAttribute('aria-label')).to.equal('Capo: 2')
    expect(button(element).title).to.equal('Capo: 2')
    expect(button(element).textContent?.trim()).to.equal('2')
    expect(button(element).hasAttribute('aria-haspopup')).to.equal(false)
    expect(button(element).getBoundingClientRect().height).to.equal(40)
  })

  it('gives the focus it is given to its button', async () => {
    const element = await fixture<BarButton>(html`<bar-button label="Structure"></bar-button>`)
    element.focus()
    expect(element.shadowRoot?.activeElement).to.equal(button(element))
  })
})

describe('bar-menu', () => {
  it('opens over its button where there is no room under it', async () => {
    const menu = await show()
    Object.assign(menu.style, { position: 'fixed', bottom: '4px', left: '4px' })
    const opener = must(menu.shadowRoot?.querySelector('bar-button'))
    button(opener).click()
    const list = must(menu.shadowRoot?.querySelector<HTMLElement>('[popover]'))
    const { top, bottom } = list.getBoundingClientRect()
    expect(bottom).to.be.at.most(button(opener).getBoundingClientRect().top)
    expect(top).to.be.at.least(0)
  })

  const show = () =>
    fixture<BarMenu>(html`<bar-menu
      icon="pitch"
      label="Instrument: B♭"
      value="B♭"
      heading="Instrument"
      current="b"
      .options=${[{ value: 'a', label: 'Concert' }, { value: 'b', label: 'B♭', hint: 'Trumpet' }]}
    ></bar-menu>`)

  it('opens its list at the current choice, on the screen, and tells of another being chosen', async () => {
    const menu = await show()
    const opener = must(menu.shadowRoot?.querySelector('bar-button'))
    expect(button(opener).getAttribute('aria-haspopup')).to.equal('listbox')
    const list = must(menu.shadowRoot?.querySelector<HTMLElement>('[popover]'))
    button(opener).click()
    expect(list.matches(':popover-open')).to.equal(true)
    const place = list.getBoundingClientRect()
    expect(place.left).to.be.at.least(8)
    expect(place.right).to.be.at.most(innerWidth)
    const [first, second] = list.querySelectorAll('button')
    expect(menu.shadowRoot?.activeElement).to.equal(second)
    // (with no icons in the list there is no column for them)
    expect(list.querySelector('.slot')).to.equal(null)

    const chosen: string[] = []
    menu.addEventListener(BarMenuChooseEvent.type, event => chosen.push(event.value))
    must(second).click()
    expect(list.matches(':popover-open')).to.equal(false)
    must(first).click()
    expect(chosen).to.deep.equal(['a'])
    // (it shows what it is given: the choice is the owner's to make)
    expect(second?.getAttribute('aria-selected')).to.equal('true')
  })
})
