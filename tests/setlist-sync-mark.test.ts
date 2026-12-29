/** A setlist says whether what was changed in it here is on the server (src/js/sync/setlist-sync.ts, <setlist-sync-mark>) */
import { expect, fixture, html } from '@open-wc/testing'
import type { SetlistGroup } from '../src/components/setlist-group.ts'
import '../src/components/setlist-group.ts'
import type { SetlistSyncMark } from '../src/components/setlist-sync-mark.ts'
import '../src/components/setlist-sync-mark.ts'
import { announceDataChange } from '../src/js/data-changes.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { withSpace } from '../src/js/spaces/all-spaces.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { SETTLE_MS, setlistSync, settlesIn } from '../src/js/sync/setlist-sync.ts'
import { ulid, ulidTime } from '../src/js/ulid.ts'
import { transactionDone } from '../src/js/utils/idb.ts'
import { makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { A11Y, clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, afterEach } = window

const INVALID = { status: 'invalid', reason: 'A song is not in the library' }

describe('what there is to say of a setlist’s changes', () => {
  it('is nothing for one that is on the server, and which of the three it is for one that is not', () => {
    expect(setlistSync(undefined)).to.equal(null)
    const id = ulid()
    expect(setlistSync({ id })).to.deep.equal({ state: 'waiting', since: ulidTime(id) })
    expect(setlistSync({ id: 'old' })).to.deep.equal({ state: 'waiting', since: 0 })
    expect(setlistSync({ id, refusal: INVALID })).to.deep.equal({
      state: 'refused',
      reason: INVALID.reason,
    })
    expect(setlistSync({ id, refusal: { ...INVALID, status: 'forbidden' } })).to.deep.equal({
      state: 'mine',
    })
  })

  it('is not said yet of a change that is about to go', () => {
    const waiting = { state: 'waiting', since: 1000 } as const
    expect(settlesIn(waiting, 1000)).to.equal(SETTLE_MS)
    expect(settlesIn(waiting, 1000 + SETTLE_MS)).to.equal(0)
    expect(settlesIn({ state: 'mine' })).to.equal(0)
    expect(settlesIn(null)).to.equal(0)
  })
})

describe('<setlist-sync-mark>', () => {
  const spaces: string[] = []
  afterEach(async () => {
    clearToasts()
    for (const id of spaces.splice(0)) await deleteSpace(id)
  })

  /** A space with a setlist, and what is in its outbox */
  async function space() {
    const { id } = await createSpace(`Mark ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(id)
    await withSpace(id, db => db.saveSetlist(makeSetlist({ id: 'sunday' })))
    const queue = (entries: { id: string; setlist?: string; refusal?: typeof INVALID }[]) =>
      withSpace(id, async db => {
        const tx = must(db.db).transaction('space_outbox', 'readwrite')
        const store = tx.objectStore('space_outbox')
        store.clear()
        for (const { setlist = 'sunday', ...entry } of entries)
          store.put({
            ...entry,
            base: null,
            change: { kind: 'setlist', id: setlist, op: 'put', baseVersion: null, record: {} },
          })
        await transactionDone(tx)
        announceDataChange({ spaceId: id, kind: 'setlist', ids: null, origin: 'sync' })
      })
    return { id, queue }
  }
  const markOf = (spaceId: string) =>
    fixture<SetlistSyncMark>(
      html`<setlist-sync-mark .setlistId=${'sunday'} .spaceId=${spaceId}></setlist-sync-mark>`
    )
  const button = (mark: SetlistSyncMark) => mark.shadowRoot?.querySelector('button')
  const old = () => ulid(Date.now() - SETTLE_MS - 1000)

  it('is not there for a setlist that is on the server, comes when a change has waited, and goes when it is sent', async () => {
    const { id, queue } = await space()
    await queue([])
    const mark = await markOf(id)
    expect(button(mark)).to.equal(null)
    expect(getComputedStyle(mark).display, 'it takes no room').to.equal('none')

    await queue([{ id: 'made-long-ago' }])
    await waitUntil(() => button(mark), 'the mark')
    expect(must(button(mark)).getAttribute('aria-label')).to.equal('Not synced yet')
    await expect(mark).to.be.accessible(A11Y)
    must(button(mark)).click()
    expect(must(shownToast()).message).to.contain('saved on this device')

    await queue([])
    await waitUntil(() => !button(mark), 'the mark to go')
  })

  it('says nothing of a change that was made just now', async () => {
    const { id, queue } = await space()
    await queue([{ id: ulid() }])
    const mark = await markOf(id)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(button(mark)).to.equal(null)
  })

  it('says why the server did not take a setlist, and sends that one again, and no other', async () => {
    const { id, queue } = await space()
    await queue([
      { id: 'one', refusal: INVALID },
      { id: 'two', setlist: 'another', refusal: INVALID },
    ])
    const mark = await markOf(id)
    await waitUntil(() => button(mark), 'the mark')
    must(button(mark)).click()
    const toast = must(shownToast())
    expect(toast.details).to.equal(INVALID.reason)
    // (a space that is on this device alone has nowhere to send it: it waits)
    must(toast.action).run()
    await waitUntil(() => mark.sync?.state === 'waiting', 'it to be sent again')
    const refusals = await withSpace(id, async db =>
      [...(await db.getUnsentSetlists())].map(([setlist, entry]) => [setlist, !!entry.refusal])
    )
    expect(Object.fromEntries(refusals)).to.deep.equal({ sunday: false, another: true })
  })

  it('says so where the setlist could not be sent again, and stays; and where the outbox cannot be read, says nothing', async () => {
    const { id, queue } = await space()
    await queue([{ id: 'one', refusal: INVALID }])
    const mark = await markOf(id)
    await waitUntil(() => button(mark), 'the mark')
    const { retrySetlist, getUnsentSetlists } = ChordlessDB.prototype
    const broken = async () => {
      throw new Error('disk full')
    }
    try {
      ChordlessDB.prototype.retrySetlist = broken
      must(button(mark)).click()
      must(must(shownToast()).action).run()
      await waitUntil(() => shownToast()?.kind === 'error', 'it to be told')
      expect(must(shownToast()).details).to.contain('disk full')
      expect(mark.sync?.state).to.equal('refused')

      ChordlessDB.prototype.getUnsentSetlists = broken
      const other = await markOf(id)
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(button(other)).to.equal(null)
    } finally {
      Object.assign(ChordlessDB.prototype, { retrySetlist, getUnsentSetlists })
    }
  })

  it('says of a change that is not the person’s to make for everyone that it is theirs alone, and does not warn', async () => {
    const { id, queue } = await space()
    await queue([{ id: old(), refusal: { ...INVALID, status: 'forbidden' } }])
    const mark = await markOf(id)
    await waitUntil(() => button(mark), 'the mark')
    must(button(mark)).click()
    expect(must(shownToast()).message).to.contain('for you alone')
    expect(must(shownToast()).action).to.not.exist
  })

  it('is a mark beside a setlist in the list, and is not on the others', async () => {
    const group = await fixture<SetlistGroup>(html`<setlist-group
      heading="Upcoming"
      expanded
      .setlists=${[
        { id: 'a', name: 'A', sync: { state: 'refused', reason: 'x' } },
        { id: 'b', name: 'B', sync: null },
      ]}
    ></setlist-group>`)
    const marks = must(group.shadowRoot).querySelectorAll('setlist-sync-mark')
    expect(marks).to.have.length(1)
    const image = must(must(marks[0]).shadowRoot?.querySelector('[role="img"]'))
    expect(image.getAttribute('aria-label')).to.equal('Not synced')
    await expect(group).to.be.accessible(A11Y)
  })
})
