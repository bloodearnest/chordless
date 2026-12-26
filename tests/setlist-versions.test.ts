/** Moving setlists to another version of a song (src/js/setlist-versions.ts), and the list that offers it (setlists-on-another.ts) */
import { expect, fixture, html } from '@open-wc/testing'
import type { SetlistsOnAnother } from '../src/components/setlists-on-another.ts'
import '../src/components/setlists-on-another.ts'
import type { Setlist, SongRecord } from '../src/js/data-types.ts'
import { ChordlessDB, openSpace } from '../src/js/db.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import { playInstead, replacementFor, setlistsOnAnother } from '../src/js/setlist-versions.ts'
import { createSong } from '../src/js/song-utils.ts'
import { deleteVariant, makeDefault } from '../src/js/song-versions.ts'
import { createSpace, deleteSpace, getSpaceById, updateSpace } from '../src/js/space.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const chart = (key: string, chord: string) =>
  `{title: Holy}\n{key: ${key}}\n{ccli: 12}\n\n{comment: Verse 1}\n[${chord}]Holy is the Lord`

describe('setlists that play another version', () => {
  let db: ChordlessDB
  let before: string | null
  let old: SongRecord
  let now: SongRecord

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`Moving ${crypto.randomUUID().slice(0, 8)}`)
    setDefaultSpaceId(space.id)
    db = await openSpace(space.id)
    old = await createSong(chart('D', 'D'), { importSource: 'songselect' }, db)
    now = await createSong(
      chart('C', 'F'),
      { importSource: 'songselect', forceNew: true, variantLabel: 'Leadsheet' },
      db
    )
    await makeDefault(db, now.uuid)
    now = must(await db.getSong(now.uuid))
  })

  afterEach(async () => {
    await deleteSpace(db.spaceId)
    setDefaultSpaceId(before)
    await clearToasts()
  })

  const setlistOn = async (date: string, uuid: string, over: Partial<Setlist> = {}) =>
    must(
      await db.addSetlist(
        makeSetlist({
          id: `setlist-${crypto.randomUUID()}`,
          date,
          songs: [makeEntry({ songId: old.id, songUuid: uuid, key: null, tempo: null, order: 0 })],
          ...over,
        })
      )
    )
  const entryOf = async ({ id }: Setlist) => must(must(await db.getSetlist(id)).songs[0])

  it('are those to come, the soonest first, with what each plays', async () => {
    const later = await setlistOn('2099-02-01', old.uuid)
    const soon = await setlistOn('2099-01-04', old.uuid)
    await setlistOn('2020-01-05', old.uuid)
    await setlistOn('2099-01-11', now.uuid)
    await setlistOn('2099-01-18', old.uuid, { received: { at: '' } as never })
    const found = must(await setlistsOnAnother(db, old.id))
    expect(found.to.uuid).to.equal(now.uuid)
    expect(found.setlists.map(({ setlist }) => setlist.id)).to.deep.equal([soon.id, later.id])
    expect(must(found.setlists[0]).version.uuid).to.equal(old.uuid)

    // (none, for a song nothing plays, or of which nothing is left)
    await playInstead(db, found.to, [soon.id, later.id])
    expect(await setlistsOnAnother(db, old.id)).to.equal(null)
    expect(await setlistsOnAnother(db, 'no-such-song')).to.equal(null)
  })

  it('are only those the person may change: none for one who can only read, and another team’s by their role there', async () => {
    await setlistOn('2099-01-04', old.uuid)
    const team = (id: string, role: string) => ({ id, role, churchId: 'church', followed: true })
    await updateSpace(db.spaceId, { team: team('mine', 'reader') as never })
    expect(await setlistsOnAnother(db, old.id)).to.equal(null)
    const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
    try {
      await updateSpace(other.id, { team: team('theirs', 'writer') as never })
      const theirs = await setlistOn('2099-01-11', old.uuid, { teamId: 'theirs' })
      const found = must(await setlistsOnAnother(db, old.id))
      expect(found.setlists.map(({ setlist }) => setlist.id)).to.deep.equal([theirs.id])
    } finally {
      await deleteSpace(other.id)
    }
  })

  it('are moved in the key each showed, and put back as they were but for what was changed since', async () => {
    const one = await setlistOn('2099-01-04', old.uuid)
    const structure = { steps: ['v'], from: 'chart', edited: false } as never
    await db.updateSetlist(one.id, each => {
      must(each.songs[0]).structure = structure
    })
    const two = await setlistOn('2099-01-11', old.uuid)
    const left = await setlistOn('2099-01-18', old.uuid)
    const undo = await playInstead(db, now, [one.id, two.id])
    // (it showed the key of the version it played, and has it as its own now)
    expect(await entryOf(one)).to.include({ songUuid: now.uuid, key: 'D' })
    expect((await entryOf(one)).structure).to.equal(undefined)
    expect((await entryOf(left)).songUuid).to.equal(old.uuid)
    // (again, there is nothing to change; nor of the other songs of a setlist)
    const { modifiedDate } = must(await db.getSetlist(one.id))
    await db.updateSetlist(two.id, each => {
      each.songs.push(makeEntry({ songId: 'title-other', songUuid: 'other', order: 1 }))
    })
    await playInstead(db, now, [one.id, two.id])
    expect(must(await db.getSetlist(one.id)).modifiedDate).to.equal(modifiedDate)

    await db.updateSetlist(two.id, each => {
      must(each.songs[0]).key = 'E'
    })
    await undo()
    expect(await entryOf(one)).to.include({ songUuid: old.uuid, key: null })
    expect((await entryOf(one)).structure).to.deep.equal(structure)
    expect(await entryOf(two)).to.include({ songUuid: now.uuid, key: 'E' })
  })

  it('has another version in place of one that was deleted, or the song that came again, or nothing', async () => {
    await deleteVariant(db, old.uuid)
    const song = { id: old.id, ccliNumber: old.ccliNumber, title: old.title }
    expect((await replacementFor(db, song))?.uuid).to.equal(now.uuid)
    // (the same song under another id: made by hand, and then come from SongSelect)
    const gone = { id: 'title-holy', ccliNumber: null, title: 'HOLY' }
    expect((await replacementFor(db, gone))?.uuid).to.equal(now.uuid)
    expect(await replacementFor(db, { ...gone, title: 'Another' })).to.equal(null)
  })

  describe('the list of them', () => {
    const show = async () => {
      const element = await fixture<SetlistsOnAnother>(
        html`<setlists-on-another
          .songId=${old.id}
          .versions=${[old, now]}
        ></setlists-on-another>`
      )
      const root = must(element.shadowRoot)
      return {
        element,
        root,
        text: () => must(root.textContent).replace(/\s+/g, ' '),
        shown: () => waitUntil(() => root.querySelector('section'), 'It shows none'),
        button: () => must(root.querySelector<HTMLButtonElement>('.move')),
        ticks: () => [...root.querySelectorAll<HTMLInputElement>('input')],
      }
    }

    it('moves those that are ticked, says so, and can undo it', async () => {
      const one = await setlistOn('2099-01-04', old.uuid, { name: 'Epiphany' })
      const two = await setlistOn('2099-01-11', old.uuid)
      await deleteVariant(db, old.uuid)
      const { element, root, text, shown, button, ticks } = await show()
      await shown()
      expect(text()).to.contain('Epiphany')
      expect(text()).to.contain('which was deleted')
      expect(button().textContent).to.contain('Play “Leadsheet” in 2 setlists')
      for (const tick of ticks()) tick.click()
      await element.updateComplete
      expect(button().disabled).to.equal(true)
      must(ticks()[0]).click()
      await element.updateComplete
      button().click()
      const undo = () => root.querySelector<HTMLButtonElement>('.undo')
      await waitUntil(() => undo(), 'It does not say what was done')
      expect(text()).to.contain('1 setlist now plays “Leadsheet”.')
      expect((await entryOf(one)).songUuid).to.equal(now.uuid)
      expect((await entryOf(two)).songUuid).to.equal(old.uuid)
      await waitUntil(() => ticks().length === 1, 'It is on the list still')
      must(undo()).click()
      await waitUntil(() => ticks().length === 2, 'It was not undone')
      await waitUntil(() => !undo(), 'It can be undone twice')
      expect((await entryOf(one)).songUuid).to.equal(old.uuid)
    })

    it('says when it could not be done, or undone, and is nothing where there are none', async () => {
      const none = await show()
      await none.element._load()
      expect(none.root.querySelector('section')).to.equal(null)

      await setlistOn('2099-01-04', old.uuid)
      const { element, shown, button } = await show()
      await shown()
      const { updateLibrarySetlists, getAllSetlists } = ChordlessDB.prototype
      const full = async () => {
        throw new Error('disk full')
      }
      ChordlessDB.prototype.updateLibrarySetlists = full
      try {
        button().click()
        await waitUntil(() => shownToast()?.message.includes("Couldn't change the setlists."))
        await clearToasts()
        await element._undo(full)
        expect(must(shownToast()).message).to.contain("Couldn't change the setlists.")
        ChordlessDB.prototype.getAllSetlists = full
        await element._load()
        expect(element._found).to.equal(null)
      } finally {
        Object.assign(ChordlessDB.prototype, { updateLibrarySetlists, getAllSetlists })
      }
    })

    it('waits for a version that the church’s library has not got yet', async () => {
      await setlistOn('2099-01-04', old.uuid)
      const team = { id: 'mine', role: 'admin', churchId: 'church' }
      await updateSpace(db.spaceId, { team: team as never })
      expect((await getSpaceById(db.spaceId))?.team?.churchId).to.equal('church')
      const { shown, button } = await show()
      await shown()
      button().click()
      await waitUntil(() => shownToast()?.message.includes("isn't in the church's library yet"))
    })
  })
})
