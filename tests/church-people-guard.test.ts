/**
 * A church team's people are its administration, changed on Chordless first (the church console) and only ever read on a
 * device, from what a sync brings (db.ts, `churchAdmin`): nothing else on the device can add or change one.
 */
import { expect } from '@open-wc/testing'
import { openSpace } from '../src/js/db.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { deleteDatabase } from './test-helpers.ts'

const { it } = window

const person = {
  id: 'acct-pat',
  name: 'Pat Leader',
  emails: [],
  createdDate: '2026-01-01T00:00:00Z',
  modifiedDate: '2026-01-01T00:00:00Z',
}

it('refuses to save or add a person in a church team, except from a sync', async () => {
  const church = await createSpace(`Church team ${crypto.randomUUID().slice(0, 8)}`)
  const own = await createSpace(`Own ${crypto.randomUUID().slice(0, 8)}`)
  try {
    await updateSpace(church.id, {
      team: { id: church.id, role: 'writer', churchId: 'c-guard', followed: true },
    })
    const db = await openSpace(church.id)
    try {
      expect(db.churchAdmin).to.equal(true)
      let refused = ''
      await db.savePeople([person]).catch(error => {
        refused = (error as Error).message
      })
      expect(refused).to.contain('changed on Chordless')
      refused = ''
      await db.addPeople([person]).catch(error => {
        refused = (error as Error).message
      })
      expect(refused).to.contain('changed on Chordless')
      expect(await db.getAllPeople()).to.deep.equal([])
      // (nothing to save is nothing refused)
      await db.savePeople([])
    } finally {
      db.db?.close()
    }
    const sync = await openSpace(church.id, 'sync')
    try {
      await sync.savePeople([person])
      expect((await sync.getAllPeople()).map(each => each.id)).to.deep.equal(['acct-pat'])
    } finally {
      sync.db?.close()
    }
    // A space of the person's own keeps its people on the device
    const mine = await openSpace(own.id)
    try {
      expect(mine.churchAdmin).to.equal(false)
      await mine.savePeople([person])
    } finally {
      mine.db?.close()
    }
  } finally {
    for (const id of [church.id, own.id]) {
      await deleteSpace(id)
      await deleteDatabase(id)
    }
  }
})
