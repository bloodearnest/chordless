import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { mayChangeSetlist, mayDeleteSong } from '../src/js/spaces/team-roles.ts'
import { makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('ChordlessDB.removeSetlist', () => {
  let db: ChordlessDB

  suppressConsoleLogs()

  beforeEach(async () => {
    db = new ChordlessDB(`test-delete-setlist-${crypto.randomUUID()}`)
    await db.init()
  })

  afterEach(() => db.db?.close())

  it('leaves other setlists alone', async () => {
    await db.saveSetlist(makeSetlist({ id: 'a' }))
    await db.saveSetlist(makeSetlist({ id: 'b' }))

    await db.removeSetlist('a')

    expect((await db.getAllSetlists()).map(setlist => setlist.id)).to.deep.equal(['b'])
  })

  describe('restoreSetlist', () => {
    it('puts back a setlist that was never in Drive as it was', async () => {
      await db.saveSetlist(makeSetlist({ id: 'local-only', name: 'Mine' }))
      const removed = must(await db.removeSetlist('local-only'))

      await db.restoreSetlist(removed)

      expect(must(await db.getSetlist('local-only')).name).to.equal('Mine')
    })
  })
})

describe('mayChangeSetlist', () => {
  it('lets anyone in a personal space', () => {
    expect(mayChangeSetlist(null, false)).to.equal(true)
  })

  it('lets an admin or the owner delete any setlist of a team', () => {
    expect(mayChangeSetlist('admin', false)).to.equal(true)
    expect(mayChangeSetlist('owner', false)).to.equal(true)
  })

  it('lets a worship leader delete only the setlists they lead', () => {
    expect(mayChangeSetlist('writer', true)).to.equal(true)
    expect(mayChangeSetlist('writer', false)).to.equal(false)
  })

  it('does not let a team member delete any', () => {
    expect(mayChangeSetlist('reader', true)).to.equal(false)
  })
})

describe('mayDeleteSong', () => {
  it('lets anyone in a personal space, and an admin or the owner of a team', () => {
    expect(mayDeleteSong(null)).to.equal(true)
    expect(mayDeleteSong('admin')).to.equal(true)
    expect(mayDeleteSong('owner')).to.equal(true)
  })

  it('does not let a worship leader or a team member', () => {
    expect(mayDeleteSong('writer')).to.equal(false)
    expect(mayDeleteSong('reader')).to.equal(false)
  })
})
