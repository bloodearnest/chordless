import { expect, fixture, html } from '@open-wc/testing'
import type { MediaPage } from '../src/components/media-page.ts'
import { suppressConsoleLogs } from './test-helpers.ts'
import '../src/components/media-page.ts'

const { describe, it } = window

suppressConsoleLogs()

describe('media-page', () => {
  it('has the media player settings, none of them folded away', async () => {
    const el = await fixture<MediaPage>(html`<media-page></media-page>`)
    const settings = el.shadowRoot?.querySelector('media-player-settings')
    expect(settings).to.not.equal(null)
    expect(settings?.folds).to.equal(false)
    expect(el.shadowRoot?.querySelector('pad-set-manager')).to.equal(null)
  })
})
