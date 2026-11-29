/** The tabs over the home page's setlists (home-tabs.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import { HomeTabSelectEvent, type HomeTabs } from '../src/components/home-tabs.ts'
import '../src/components/home-tabs.ts'
import { must } from './must.ts'

const { describe, it } = window

const TABS = [
  { id: 'a', label: 'Sunday' },
  { id: 'b', label: 'Youth' },
  { id: 'c', label: 'Personal' },
]

const tabs = (el: HomeTabs) => [
  ...(el.shadowRoot?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
]

describe('home tabs', () => {
  it('draws nothing for one place', async () => {
    const el = await fixture<HomeTabs>(
      html`<home-tabs .tabs=${[TABS[0]]} selected="a"></home-tabs>`
    )
    expect(el.shadowRoot?.querySelector('[role="tablist"]')).to.equal(null)
  })

  it('marks the one in view, and tells which was chosen', async () => {
    const el = await fixture<HomeTabs>(html`<home-tabs .tabs=${TABS} selected="b"></home-tabs>`)
    expect(tabs(el).map(tab => tab.getAttribute('aria-selected'))).to.deep.equal([
      'false',
      'true',
      'false',
    ])
    expect(tabs(el).map(tab => tab.tabIndex)).to.deep.equal([-1, 0, -1])
    const chosen: string[] = []
    el.addEventListener(HomeTabSelectEvent.type, event =>
      chosen.push((event as HomeTabSelectEvent).id)
    )
    tabs(el)[2].click()
    expect(chosen).to.deep.equal(['c'])
  })

  it('moves with the arrow keys, round the ends, and to the first and last with Home and End', async () => {
    const el = await fixture<HomeTabs>(html`<home-tabs .tabs=${TABS} selected="a"></home-tabs>`)
    const chosen: string[] = []
    el.addEventListener(HomeTabSelectEvent.type, event =>
      chosen.push((event as HomeTabSelectEvent).id)
    )
    const list = must(el.shadowRoot?.querySelector('[role="tablist"]'))
    const press = (key: string) =>
      list.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    press('ArrowRight')
    press('ArrowLeft')
    press('End')
    press('Home')
    press('x')
    expect(chosen).to.deep.equal(['b', 'c', 'c', 'a'])
  })
})
