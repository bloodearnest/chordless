/**
 * The setlist page while it is drawing its setlist: what is drawn last is the setlist as it is stored, however long each draw takes and
 * whatever is saved meanwhile (docs/STATE.md).
 */
import { expect } from '@open-wc/testing'
import type { ChordEditor } from '../src/components/chord-editor.ts'
import { DataChangeEvent } from '../src/js/data-changes.ts'
import type { Setlist } from '../src/js/data-types.ts'
import { SetlistStateTakenEvent } from '../src/js/setlist/local-state.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { clearToasts, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('the setlist page: drawing its setlist', () => {
  const rig = useSetlistPage()
  let getSetlist: typeof rig.db.getSetlist

  beforeEach(() => {
    getSetlist = rig.db.getSetlist
  })
  afterEach(() => {
    rig.db.getSetlist = getSetlist
    clearToasts()
  })

  /** Have the page's next read of the setlist it draws go on, once it has what is stored, only when `meanwhile` is done */
  function nextDraw(meanwhile: (read: Setlist) => Promise<unknown>) {
    let waiting = true
    rig.db.getSetlist = async (id, options) => {
      const read = await getSetlist.call(rig.db, id, options)
      if (waiting && options?.refreshMetadata) {
        waiting = false
        await meanwhile(must(read))
      }
      return read
    }
  }

  const withoutLast = (id: string) =>
    rig.db.updateSetlist(id, stored => {
      stored.songs.pop()
    })

  const synced = (id: string) =>
    window.dispatchEvent(
      new DataChangeEvent({
        spaceId: rig.db.spaceId,
        kind: 'setlist',
        ids: [id],
        origin: 'sync',
        remote: false,
      })
    )

  it('draws what is stored, though a draw that began before it was changed takes longer than the next', async () => {
    const { id } = await rig.open(3)
    let next: Promise<void> | undefined
    nextDraw(async () => {
      await withoutLast(id)
      next = rig.page.renderSetlist(id)
      // (long enough for the next to be drawn first, if it does not wait)
      await new Promise(resolve => setTimeout(resolve, 200))
    })
    await rig.page.renderSetlist(id)
    await must(next)
    expect(rig.page.songs).to.have.length(2)
    expect(rig.$$('.section[id^="song-"]')).to.have.length(2)
  })

  it('shows what a sync saved while the setlist was being opened', async () => {
    nextDraw(async ({ id }) => {
      await withoutLast(id)
      synced(id)
    })
    await rig.open(3)
    await waitUntil(() => rig.page.songs.length === 2, 'the synced setlist to be shown')
  })

  it('draws again with what the person keeps for the setlist, taken while it was being opened, on the song it was opened at', async () => {
    let shown: Promise<void> | undefined
    nextDraw(async ({ id }) => {
      // (nothing is laid out here for it to go by, and it would move the page on)
      rig.page.setupSectionObserver = () => {}
      const show = rig.page.showTakenState.bind(rig.page)
      rig.page.showTakenState = taken => {
        shown = show(taken)
        return shown
      }
      window.dispatchEvent(new SetlistStateTakenEvent(id))
    })
    await rig.open(3, {}, { songIndex: 1 })
    await must(shown)
    expect(rig.page.songs).to.have.length(3)
    expect(rig.page.currentSongIndex).to.equal(1)
  })

  it('hears each press of a chord once, however often it was drawn', async () => {
    const { id } = await rig.open(2)
    for (const _ of [1, 2]) {
      await rig.page.renderSetlist(id)
      await rig.flush()
    }
    const editor = must(rig.$<ChordEditor>('chord-editor'))
    let presses = 0
    editor.press = async () => {
      presses++
    }
    rig.root.dispatchEvent(new Event('chord:press'))
    expect(presses).to.equal(1)
  })
})
