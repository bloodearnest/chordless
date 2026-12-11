import { expect, fixture, html } from '@open-wc/testing'
import type { SongClash } from '../src/components/song-clash.ts'
import '../src/js/views/song-clash-view.ts'
import type { SongClashView } from '../src/js/views/song-clash-view.ts'

const { describe, it } = window

describe('song-clash-view', () => {
  it('shows the page for the song the route names, under a header', async () => {
    const view = await fixture<SongClashView>(
      html`<song-clash-view .route=${{ name: 'song-clash', songUuid: 's1' }}></song-clash-view>`
    )
    expect(view.querySelector('app-header')?.getAttribute('heading')).to.equal('Choose a version')
    expect((view.querySelector('song-clash') as SongClash).uuid).to.equal('s1')
  })

  it('shows the list of the songs waiting for a choice when the route names no song', async () => {
    const view = await fixture<SongClashView>(
      html`<song-clash-view .route=${{ name: 'song-clash' }}></song-clash-view>`
    )
    expect((view.querySelector('song-clash') as SongClash).uuid).to.equal('')
  })

  it('shows nothing of a song for a route that is not its own', async () => {
    const view = await fixture<SongClashView>(
      html`<song-clash-view .route=${{ name: 'home' }}></song-clash-view>`
    )
    expect((view.querySelector('song-clash') as SongClash).uuid).to.equal('')
  })
})
