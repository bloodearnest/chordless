import { expect, fixture, html } from '@open-wc/testing'
import '../src/components/song-sync-progress.ts'
import type { SongSyncProgress } from '../src/components/song-sync-progress.ts'
import { deleteBlob, storeBlob } from '../src/js/account/auth-db.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { forgetLibraries } from '../src/js/spaces/library-scope.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { progressLock, setChartProgress } from '../src/js/sync/chart-progress.ts'
import {
  songProgress,
  trackSongSync,
  watchSongProgress,
} from '../src/js/sync/song-sync-progress.ts'
import { emptyState } from '../src/js/sync/space-data-store.ts'
import { transactionDone } from '../src/js/utils/idb.ts'
import { must } from './must.ts'
import { deleteDatabase, waitUntil } from './test-helpers.ts'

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

describe('saved chart counts', () => {
  it('shares one live count across teams and restores the usual status on completion', async () => {
    const auth = await storeBlob('session')
    const churchId = crypto.randomUUID()
    const registry = new LibraryRegistry(churchId)
    await registry.init()
    const library = `church-${churchId}`
    const missing = await createSpace('Not yet opened')
    await updateSpace(missing.id, { server: { libraryId: 'missing', movedAt: auth.updated_at } })
    const teams = [await createSpace('Choir'), await createSpace('Band')]
    for (const { id } of teams)
      await updateSpace(id, {
        team: { id, churchId, churchName: 'Trinity', role: 'writer', followed: true },
      })
    await registry.putLibrary({
      id: library,
      kind: 'church',
      churchId,
      name: 'Trinity',
      movedFrom: [],
      movedAt: auth.updated_at,
      syncAfter: 'done',
    })
    forgetLibraries(registry)
    const db = new ChordlessDB(teams[0].id, 'sync', { library })
    await db.init()
    try {
      const home = await fixture<SongSyncProgress>(
        html`<song-sync-progress restore></song-sync-progress>`
      )
      const card = await fixture<SongSyncProgress>(
        html`<song-sync-progress restore .spaceIds=${[teams[1].id]}></song-sync-progress>`
      )
      const tx = must(db.db).transaction('space_data', 'readwrite')
      await setChartProgress(tx, { done: 4, total: 7, authUpdatedAt: auth.updated_at, runId: null })
      await transactionDone(tx)
      await waitUntil(() => card.shadowRoot?.textContent?.includes('4 of 7'))
      expect(home.shadowRoot?.querySelectorAll('progress-bar')).to.have.length(1)
      expect(home.shadowRoot?.textContent).to.contain('Trinity')
      await db.clearAll()
      await waitUntil(() => !card.shadowRoot?.querySelector('progress-bar'))
      expect(home.shadowRoot?.querySelector('progress-bar')).to.be.null
      home.remove()
      card.remove()
    } finally {
      db.db?.close()
      registry.db?.close()
      forgetLibraries(new LibraryRegistry())
      for (const { id } of [...teams, missing]) await deleteSpace(id)
      await deleteDatabase(churchId)
      await deleteDatabase(library)
      await deleteBlob()
    }
  })
  it('checks the lock on return, notices a silent stop and hides another sign-in’s counts', async function () {
    this.timeout(15000)
    const auth = await storeBlob('session')
    const { id } = await createSpace('Library')
    await updateSpace(id, { server: { libraryId: 'lib', movedAt: auth.updated_at } })
    const db = new ChordlessDB(id)
    await db.init()
    const save = async (runId: string | null, done = 3) => {
      const tx = must(db.db).transaction('space_data', 'readwrite')
      tx.objectStore('space_data').put({
        ...emptyState(),
        chartProgress: { done, total: 4, runId, authUpdatedAt: auth.updated_at },
      })
      await transactionDone(tx)
      window.dispatchEvent(new Event('pageshow'))
    }
    const home = () =>
      fixture<SongSyncProgress>(html`<song-sync-progress restore></song-sync-progress>`)
    try {
      await save(null)
      const first = await home()
      await waitUntil(() => first.shadowRoot?.textContent?.includes('queued'))
      first.remove()
      const run = crypto.randomUUID()
      await save(run)
      const page = await navigator.locks.request(progressLock(run), async () => {
        const current = await home()
        await waitUntil(() => current.shadowRoot?.textContent?.includes('Downloading charts'))
        expect(current.shadowRoot?.querySelector('progress-bar')?.percent).to.equal(75)
        return current
      })
      const root = must(page.shadowRoot)
      await waitUntil(() => root.textContent?.includes('paused'))
      expect(root.textContent).to.contain('3 of 4')
      const card = await fixture<SongSyncProgress>(
        html`<song-sync-progress restore .spaceIds=${[id]}></song-sync-progress>`
      )
      await waitUntil(() => card.shadowRoot?.textContent?.includes('paused'))
      await trackSongSync(
        id,
        'Personal',
        async report => {
          report(2, 3)
          await waitUntil(() => root.textContent?.includes('Syncing songs'))
          expect(root.querySelectorAll('progress-bar')).to.have.length(1)
        },
        0
      )
      await save(null, 5)
      await waitUntil(() => !root.querySelector('progress-bar'))
      await save(null)
      await waitUntil(() => root.textContent?.includes('queued'))
      await storeBlob('another session')
      window.dispatchEvent(new Event('pageshow'))
      await waitUntil(() => !root.querySelector('progress-bar'))
      page.remove()
      card.remove()
    } finally {
      db.db?.close()
      await deleteSpace(id)
      await deleteBlob()
    }
  })
})
