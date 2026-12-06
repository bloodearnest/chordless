/** The chips over the home page's setlists (home-filter.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import { type HomeFilter, HomeFilterEvent } from '../src/components/home-filter.ts'
import '../src/components/home-filter.ts'

const { describe, it } = window

const CHIPS = [
  { id: 'a', label: 'Sunday', colour: '#2477ad' },
  { id: 'b', label: 'Youth', colour: '#d0661f' },
]

const buttons = (el: HomeFilter) => [...(el.shadowRoot?.querySelectorAll('button') ?? [])]

describe('home filter', () => {
  it('draws nothing for one place', async () => {
    const el = await fixture<HomeFilter>(html`<home-filter .chips=${[CHIPS[0]]}></home-filter>`)
    expect(buttons(el)).to.have.length(0)
  })

  it('has All first, then a chip for each, and marks the one chosen', async () => {
    const el = await fixture<HomeFilter>(
      html`<home-filter .chips=${CHIPS} selected="b"></home-filter>`
    )
    expect(buttons(el).map(button => button.textContent?.trim())).to.deep.equal([
      'All',
      'Sunday',
      'Youth',
    ])
    expect(buttons(el).map(button => button.getAttribute('aria-pressed'))).to.deep.equal([
      'false',
      'false',
      'true',
    ])
  })

  it('says which chip was chosen, All as an empty id, and a second tap goes back to All', async () => {
    const el = await fixture<HomeFilter>(html`<home-filter .chips=${CHIPS}></home-filter>`)
    const chosen: string[] = []
    el.addEventListener(HomeFilterEvent.type, event => chosen.push((event as HomeFilterEvent).id))
    buttons(el)[1].click()
    el.selected = 'a'
    await el.updateComplete
    buttons(el)[1].click()
    expect(chosen).to.deep.equal(['a', ''])
  })

  it('writes a chip’s name in black or white, whichever reads on its colour', async () => {
    const el = await fixture<HomeFilter>(
      html`<home-filter .chips=${[{ id: 'a', label: 'Light', colour: '#ffff00' }, CHIPS[0]]}></home-filter>`
    )
    expect(buttons(el)[1].style.getPropertyValue('--tag-text')).to.equal('#000000')
    expect(buttons(el)[2].style.getPropertyValue('--tag-text')).to.equal('#ffffff')
  })

  it('draws All with a visible background and text when it is the one chosen', async () => {
    const el = await fixture<HomeFilter>(html`<home-filter .chips=${CHIPS}></home-filter>`)
    const all = buttons(el)[0]
    // An empty custom property is still defined, so it would defeat the var() fallbacks
    expect(all.style.getPropertyValue('--tag')).to.equal('')
    expect(all.style.cssText).to.equal('')
    expect(getComputedStyle(all).backgroundColor).to.not.equal('rgba(0, 0, 0, 0)')
    expect(getComputedStyle(all).color).to.not.equal(getComputedStyle(all).backgroundColor)
  })

  it('tags a chip with its colour', async () => {
    const el = await fixture<HomeFilter>(html`<home-filter .chips=${CHIPS}></home-filter>`)
    expect(buttons(el)[1].style.getPropertyValue('--tag')).to.equal('#2477ad')
    expect(buttons(el)[0].classList.contains('tagged')).to.equal(false)
  })
})
