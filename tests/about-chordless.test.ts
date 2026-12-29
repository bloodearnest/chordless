import { expect, fixture, html } from '@open-wc/testing'
import type { AboutChordless } from '../src/components/about-chordless.ts'
import { appUpdate } from '../src/js/app/app-update.ts'
import { A11Y, waitUntil } from './test-helpers.ts'
import '../src/components/about-chordless.ts'

const { describe, it, afterEach } = window

describe('about-chordless', () => {
  const real = appUpdate.runningVersion
  afterEach(() => {
    appUpdate.runningVersion = real
  })
  const version = (el: AboutChordless) => el.shadowRoot?.querySelector('#app-version')

  it('says what Chordless is, with a way in and a way to how it is on this device', async () => {
    appUpdate.runningVersion = async () => ({ version: '2026.12.23.3', released: '2026-12-23' })
    const el = await fixture<AboutChordless>(html`<about-chordless></about-chordless>`)
    await waitUntil(() => version(el), 'the version to be known')
    expect(version(el)?.textContent).to.contain('Version 2026.12.23.3')
    expect(el.shadowRoot?.querySelector('h2')?.textContent).to.equal('What is Chordless?')
    expect(
      Array.from(el.shadowRoot?.querySelectorAll('a') ?? [], link => link.getAttribute('href'))
    ).to.deep.equal(['/', '/device'])
    await expect(el).to.be.accessible(A11Y)
  })

  it('has no version to give where there is no worker to ask', async () => {
    appUpdate.runningVersion = async () => null
    const el = await fixture<AboutChordless>(html`<about-chordless></about-chordless>`)
    await el.updateComplete
    expect(version(el)).to.equal(null)
    expect(el.shadowRoot?.textContent).to.not.contain('unknown')
  })
})
