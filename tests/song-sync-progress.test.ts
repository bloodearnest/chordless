import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-sync-progress.ts'
import type { SongSyncProgress } from '../src/components/song-sync-progress.ts'
import {
  songProgress,
  trackSongSync,
  watchSongProgress,
} from '../src/js/sync/song-sync-progress.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it } = window

describe('progress of a long song sync', () => {
  it('leaves a quick check quiet', async () => {
    let updates = 0
    const stop = watchSongProgress(() => updates++)
    await trackSongSync('s', 'Choir', async report => {
      report(0, 1)
      report(1, 1)
    })
    stop()
    expect(updates).to.equal(0)
  })

  it('shows the count and bar only for the right spaces, then restores the normal status', async () => {
    const card = await fixture<SongSyncProgress>(
      html`<song-sync-progress .spaceIds=${['s']}>Starting</song-sync-progress>`
    )
    const root = card.shadowRoot as ShadowRoot
    await trackSongSync(
      's',
      'Choir',
      async report => {
        report(0, 100)
        await waitUntil(() => root.querySelector('progress-bar') !== null)
        expect(root.querySelector('slot')).to.equal(null)
        report(25, 100)
        await card.updateComplete
        expect(root.textContent).to.contain('Choir')
        expect(root.textContent).to.contain('25 of 100')
        expect(root.querySelector('progress-bar')?.percent).to.equal(25)
        const home = await fixture<SongSyncProgress>(
          html`<song-sync-progress></song-sync-progress>`
        )
        expect(home.shadowRoot?.textContent).to.contain('25 of 100')
        await trackSongSync(
          't',
          'Other',
          async more => {
            more(1, 2)
            await waitUntil(() => songProgress().length === 2)
            expect(home.shadowRoot?.querySelectorAll('progress-bar').length).to.equal(2)
            expect(root.textContent).not.to.contain('Other')
          },
          0
        )
        report(100, 100)
        await card.updateComplete
        expect(root.querySelector('progress-bar')?.percent).to.equal(100)
      },
      0
    )
    await card.updateComplete
    expect(root.querySelector('slot')).not.to.equal(null)
  })

  it('clears progress after an error, even when the index was slow to arrive', async () => {
    const failed = new Error('connection lost')
    let error: unknown
    try {
      await trackSongSync(
        's',
        'Choir',
        async report => {
          await new Promise(resolve => setTimeout(resolve, 10))
          expect(songProgress()).to.have.length(0)
          report(2, 10)
          expect(songProgress()).to.have.length(1)
          throw failed
        },
        0
      )
    } catch (e) {
      error = e
    }
    expect(error).to.equal(failed)
    expect(songProgress()).to.have.length(0)
  })
})
