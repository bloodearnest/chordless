import { expect, fixture, html } from '@open-wc/testing'
import type { WhyBoth } from '../src/components/why-both.ts'
import '../src/components/why-both.ts'
import { must } from './must.ts'

const { describe, it } = window

describe('why-both', () => {
  it('says why when it is asked, where it is asked', async () => {
    const root = must((await fixture<WhyBoth>(html`<why-both></why-both>`)).shadowRoot)
    const details = must(root.querySelector('details'))
    expect(details.open).to.equal(false)
    must(root.querySelector('summary')).click()
    expect(details.open).to.equal(true)
    expect(must(root.querySelector('p')).textContent).to.contain('The lead sheet has the melody')
  })
})
