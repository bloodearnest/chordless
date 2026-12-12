import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-clash-banner.ts'
import type { SongClashBanner } from '../src/components/song-clash-banner.ts'

const { describe, it } = window

describe('song-clash-banner', () => {
  it('says the song was changed in two places, and is a link to the page that chooses', async () => {
    const banner = await fixture<SongClashBanner>(
      html`<song-clash-banner .uuid=${'a b'}></song-clash-banner>`
    )
    const link = banner.shadowRoot?.querySelector('a')
    expect(link?.getAttribute('href')).to.equal('/songs/a%20b?clash')
    expect(link?.textContent).to.equal(
      'This song was changed in two places. Choose which version to use.'
    )
  })
})
