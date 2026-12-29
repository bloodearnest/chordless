/** Asking what a new setlist is (src/components/new-setlist-dialog.ts): next Sunday morning's, led by the person, until they say otherwise */
import { expect, fixture, html } from '@open-wc/testing'
import type { NewSetlistDialog, NewSetlistEvent } from '../src/components/new-setlist-dialog.ts'
import '../src/components/new-setlist-dialog.ts'
import {
  SetlistDetailsIdentifyEvent,
  SetlistDetailsSaveEvent,
} from '../src/components/setlist-details-form.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { getNextSunday } from '../src/js/setlist/new-setlist.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { toLocalDateString } from '../src/js/utils/date-utils.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('new-setlist-dialog', () => {
  let db: ChordlessDB
  let spaceId: string

  beforeEach(async () => {
    spaceId = (await createSpace(`New ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
  })
  afterEach(() => deleteSpace(spaceId))

  async function opened() {
    const made: NewSetlistEvent[] = []
    const dialog = await fixture<NewSetlistDialog>(html`
      <new-setlist-dialog
        .db=${db}
        submit-label="Make it"
        @new-setlist-dialog:create=${(event: NewSetlistEvent) => made.push(event)}
      ></new-setlist-dialog>
    `)
    await dialog.open()
    await dialog.updateComplete
    const form = must(dialog.shadowRoot?.querySelector('setlist-details-form'))
    return { dialog, form, made }
  }

  it('starts as next Sunday’s, and gives what the person says, unsaved', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    const user = { name: 'Jo', email: 'jo@example.com' }
    worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
    try {
      const { dialog, form, made } = await opened()
      expect(dialog._details?.date).to.equal(toLocalDateString(getNextSunday()))
      expect(dialog._details?.time).to.equal('10:30')
      const details = { ...must(dialog._details), name: 'Harvest' }
      form.dispatchEvent(new SetlistDetailsSaveEvent(details as never))
      await waitUntil(() => made.length)
      expect(must(made[0]).setlist.name).to.equal('Harvest')
      expect(must(made[0]).setlist.createdBy).to.equal('jo@example.com')
      expect(await db.getAllSetlists()).to.have.length(0)
    } finally {
      uninstall()
    }
  })

  it('has the person lead it once they have said who they are, unless somebody does', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    // (two of one name: the app cannot tell which of them is signed in, and asks)
    const user = { name: 'Dee', email: 'dee@home.example' }
    worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
    const modifiedDate = new Date().toISOString()
    await db.savePeople([
      { id: 'dee', name: 'Dee', emails: ['dee@work.example'], modifiedDate },
      { id: 'ann', name: 'Ann', emails: ['ann@example.com'], modifiedDate },
    ])
    try {
      const { dialog, form } = await opened()
      expect(dialog._askWho).to.equal(true)
      expect(dialog._details?.leaderId).to.equal('')
      form.dispatchEvent(new SetlistDetailsIdentifyEvent('dee'))
      await waitUntil(() => dialog._details?.leaderId === 'dee')
      expect(dialog._askWho).to.equal(false)
      // (one who is chosen already stays)
      form.dispatchEvent(new SetlistDetailsIdentifyEvent('ann'))
      await waitUntil(() => dialog._meId === 'ann')
      expect(dialog._details?.leaderId).to.equal('dee')
    } finally {
      uninstall()
    }
  })
})
