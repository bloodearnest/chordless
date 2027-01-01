/**
 * An import, or a change to several of the library's records, is saved whole or not at all (docs/IMPORT_WIZARD.md, "Saved whole"): nothing is written before it is saved, and wherever saving
 * is broken off, the library on this device is as it was, record for record. Over real databases, with the writes themselves made to fail.
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { ImportSteps } from '../src/components/import-steps.ts'
import '../src/components/import-steps.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { previewImport } from '../src/js/import/preview-import.ts'
import {
  addToSetlist,
  type ImportChoices,
  nothingAsked,
  saveWaiting,
} from '../src/js/import/save-waiting.ts'
import type { WaitingImport } from '../src/js/import/song-imports.ts'
import { saveTogether } from '../src/js/library/library-draft.ts'
import { applyRepair, planRepair } from '../src/js/library/library-repair.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { linkSong, makeDefault } from '../src/js/library/song-versions.ts'
import { createSetlist } from '../src/js/setlist/new-setlist.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, getSpaceById } from '../src/js/spaces/space.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { chartText, own, waiting } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const STORES = [
  'songs',
  'song_index',
  'chordpro',
  'scores',
  'setlists',
  'space_outbox',
  'space_data',
]

/** Every record of a library, as text */
const everything = async (db: ChordlessDB) => {
  const tx = must(db.db).transaction(STORES, 'readonly')
  const all = STORES.map(
    store =>
      new Promise((resolve, reject) => {
        const request = tx.objectStore(store).getAll()
        request.onsuccess = () => resolve([store, request.result])
        request.onerror = () => reject(request.error)
      })
  )
  return JSON.stringify(await Promise.all(all), null, 1)
}

/** Count the transactions that write, and each write in them, and break one of them off */
async function whileWritesAreWatched<T>(breakAt: number, run: () => Promise<T>) {
  const { transaction } = IDBDatabase.prototype
  const { put, add, delete: remove, clear } = IDBObjectStore.prototype
  const seen = { transactions: 0, writes: 0 }
  IDBDatabase.prototype.transaction = function (stores, mode, options) {
    if (mode === 'readwrite') seen.transactions++
    return transaction.call(this, stores, mode, options)
  }
  const watched = <A extends unknown[], R>(write: (...args: A) => R) =>
    function (this: IDBObjectStore, ...args: A): R {
      if (++seen.writes === breakAt) throw new Error('broken off')
      return write.apply(this, args)
    }
  Object.assign(IDBObjectStore.prototype, {
    put: watched(put),
    add: watched(add),
    delete: watched(remove),
    clear: watched(clear),
  })
  try {
    return { seen, result: await run() }
  } finally {
    IDBDatabase.prototype.transaction = transaction
    Object.assign(IDBObjectStore.prototype, { put, add, delete: remove, clear })
  }
}

const clashing = (title: string) =>
  chartText(title).replace('[C]Holy is the Lord', '[F#]Holy is the [B]Lord')

/** A way to save a song: what the library has first, what comes, and what is chosen */
interface Case {
  has?: string
  comes: WaitingImport
  choices?: Partial<ImportChoices>
  /** What the library is to have at the end: where each version is from, the default first */
  leaves: string[]
  /** How many of them are the default of a song: one, but where there are two songs */
  defaults?: number
}

const SHEET = 'songselect-lead-sheet'
const CASES: Record<string, Case> = {
  'a new song, whose files agree': {
    comes: waiting('Song'),
    leaves: [SHEET, 'songselect'],
  },
  'a new song, whose files differ, with the ChordPro as the default': {
    comes: waiting('Song', { chordpro: clashing('Song') }),
    choices: { byDefault: 'chart' },
    leaves: ['songselect', SHEET],
  },
  'a song of somebody’s own': { comes: own('Song'), leaves: ['file'] },
  'a song the library has without its lead sheet': {
    has: chartText('Song'),
    comes: waiting('Song'),
    leaves: [SHEET, 'songselect'],
  },
  'a song in another key, which a setlist follows': {
    has: '{title: Song}\n{key: D}\n\n{comment: Verse 1}\n[D]Holy is the Lord our God\n\n{comment: Chorus}\n[D]Sing to him for evermore\n',
    comes: waiting('Song'),
    leaves: [SHEET, 'songselect'],
  },
  'a song that is kept beside the library’s': {
    has: chartText('Song', { chord: 'G' }),
    comes: waiting('Song'),
    choices: { known: 'as-version' },
    leaves: ['songselect', SHEET, 'songselect'],
  },
  'a song that takes the library’s place': {
    has: chartText('Song', { chord: 'G' }),
    comes: waiting('Song'),
    choices: { known: 'as-original' },
    leaves: [SHEET, 'songselect', 'songselect'],
  },
  'a different song of the same title': {
    has: chartText('Song', { chord: 'G', head: '{ccli: 111}' }),
    comes: waiting('Song', { chordpro: chartText('Song', { head: '{ccli: 222}' }) }),
    choices: { known: 'separate' },
    leaves: [SHEET, 'songselect', 'songselect'],
    defaults: 2,
  },
}

describe('an import is saved whole', function () {
  this.timeout(30_000)
  let before: string | null
  let spaces: string[]

  beforeEach(() => {
    before = getDefaultSpaceId()
    spaces = []
  })

  afterEach(async () => {
    setRouter(null as never)
    for (const id of spaces) await deleteSpace(id)
    setDefaultSpaceId(before)
    await clearToasts()
  })

  const library = async () => {
    const { id } = await createSpace(`Whole ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(id)
    return openSpace(id)
  }

  /** A library with what a case starts from, and a setlist that plays it in no key or tempo of its own */
  async function started({ has, comes, choices }: Case) {
    const db = await library()
    const setlist = createSetlist({ date: '2027-01-03' } as never)
    await db.addSetlist(setlist)
    if (has) {
      const song = await createSong(has, { importSource: 'songselect' }, db)
      await addToSetlist(db, setlist.id, [{ song, key: null }])
      // (as setlists were made before the library's key and tempo were copied into them, and as many still are)
      await db.updateSetlist(setlist.id, draft => {
        for (const entry of draft.songs) Object.assign(entry, { key: null, tempo: null })
      })
    }
    const preview = await previewImport(comes as WaitingImport & { chordpro: string }, db)
    const save = () => saveWaiting(db, preview, { ...nothingAsked(preview), ...choices }, undefined)
    return { db, save, setlistId: setlist.id }
  }

  for (const [name, each] of Object.entries(CASES))
    it(`${name}: in one write, and with nothing left of it wherever that is broken off`, async () => {
      const whole = await started(each)
      const { seen } = await whileWritesAreWatched(0, whole.save)
      expect(seen.transactions).to.equal(1)
      expect(seen.writes).to.be.greaterThan(2)
      const songs = await whole.db.getAllSongs()
      expect(
        songs
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
          .map(song => song.importSource)
      ).to.have.members(each.leaves)
      const byDefault = songs.filter(song => song.isDefault)
      expect(byDefault.map(song => song.importSource)).to.have.members(
        each.leaves.slice(0, each.defaults ?? 1)
      )
      for (const song of songs) {
        expect(Boolean(await whole.db.getChordPro(song.chordproFileId))).to.equal(true)
        expect(Boolean(await whole.db.getScore(song.uuid))).to.equal(song.importSource === SHEET)
      }

      const broken = await started(each)
      await expectNothingLeft(broken.db, broken.save, seen.writes)
      // (and it can then be saved, as if nothing had happened)
      await broken.save()
      expect(await broken.db.getAllSongs()).to.have.length(each.leaves.length)
    })

  it('keeps the key that a setlist showed, in the same write', async () => {
    const { db, save, setlistId } = await started(
      must(CASES['a song in another key, which a setlist follows'])
    )
    await save()
    expect(must(await db.getSetlist(setlistId)).songs.map(({ key }) => key)).to.deep.equal(['D'])
  })

  /** What `change` writes, to a library like the one it is then broken off in */
  const writesOf = async <T>(there: T, change: (there: T) => Promise<unknown>) =>
    (await whileWritesAreWatched(0, () => change(there))).seen

  /** Break off each of the writes of `change` in turn: the library is as it was after every one */
  async function expectNothingLeft(
    db: ChordlessDB,
    change: () => Promise<unknown>,
    writes: number
  ) {
    const was = await everything(db)
    for (let at = 1; at <= writes; at++) {
      let said = ''
      await whileWritesAreWatched(at, change).catch(error => {
        said = error.message
      })
      expect(said, `write ${at}`).to.equal('broken off')
      expect(await everything(db), `after write ${at}`).to.equal(was)
    }
  }

  /** A song under two ids, each with details the other lacks, the one to be folded in having a version and a setlist that plays it */
  async function twoOfASong() {
    const db = await library()
    const verse = '\n\n{comment: Verse 1}\n[G]Amazing grace'
    const mine = await createSong(`{title: Grace}\n{key: G}\n{artist: Ann}${verse}`, {}, db)
    const uuid = crypto.randomUUID()
    await db.saveSong({ ...mine, uuid, isDefault: false, variantLabel: 'Slow' })
    const official = await createSong(
      `{title: Amazing Grace}\n{key: G}\n{ccli: 22025}\n{tempo: 80}${verse}`,
      {},
      db
    )
    const setlist = createSetlist({ date: '2027-01-03' } as never)
    await db.addSetlist(setlist)
    await addToSetlist(db, setlist.id, [{ song: mine, key: 'G' }])
    return { db, mine, official, setlist, merge: () => linkSong(db, mine.id, official.id) }
  }

  it('folds a song into another in one write, and with nothing left of it wherever that is broken off', async () => {
    const whole = await twoOfASong()
    const { seen } = await whileWritesAreWatched(0, whole.merge)
    expect(seen.transactions).to.equal(1)
    expect(await whole.db.getSongVersions(whole.mine.id)).to.have.length(0)
    const versions = await whole.db.getSongVersions(whole.official.id)
    expect(versions).to.have.length(3)
    expect(versions.filter(song => song.isDefault).map(song => song.uuid)).to.deep.equal([
      whole.official.uuid,
    ])
    expect(must(await whole.db.getSong(whole.mine.uuid)).tempo).to.equal(80)
    expect(must(await whole.db.getSong(whole.official.uuid)).author).to.equal('Ann')
    const played = must(await whole.db.getSetlist(whole.setlist.id)).songs
    expect(played.map(({ songId, songUuid }) => [songId, songUuid])).to.deep.equal([
      [whole.official.id, whole.mine.uuid],
    ])

    const broken = await twoOfASong()
    await expectNothingLeft(broken.db, broken.merge, seen.writes)
    await broken.merge()
    expect(await broken.db.getSongVersions(broken.official.id)).to.have.length(3)
  })

  it('makes another version the default in one write, so that a song is never without one', async () => {
    const { db, mine } = await twoOfASong()
    const [slow] = (await db.getSongVersions(mine.id)).filter(song => !song.isDefault)
    const change = () => makeDefault(db, must(slow).uuid)
    const { transactions, writes } = await writesOf(await twoOfASong(), async other => {
      const [version] = (await other.db.getSongVersions(other.mine.id)).filter(
        song => !song.isDefault
      )
      await makeDefault(other.db, must(version).uuid)
    })
    expect(transactions).to.equal(1)
    await expectNothingLeft(db, change, writes)
    await change()
    const defaults = (await db.getSongVersions(mine.id)).filter(song => song.isDefault)
    expect(defaults.map(song => song.uuid)).to.deep.equal([must(slow).uuid])
  })

  /** A library with something of each kind to repair: a copy of a song, which has the melody and a setlist, and the song under another id */
  async function toRepair() {
    const db = await library()
    const text = chartText('Song', { head: '{ccli: 111}' })
    const kept = await createSong(text, { importSource: 'songselect' }, db)
    const copy = { ...kept, uuid: crypto.randomUUID(), chordproFileId: `chordpro-${kept.uuid}` }
    const chart = must(await db.getChordPro(kept.chordproFileId))
    await db.saveChordPro({ ...chart, id: copy.chordproFileId })
    await db.saveSong({ ...copy, isDefault: false, variantOf: kept.uuid })
    const at = '2026-10-11T10:00:00.000Z'
    const melody = { xml: '<a/>', key: 'C', createdDate: at, modifiedDate: at, contentHash: 'h' }
    for (const { uuid } of [kept, copy]) await db.saveScore({ ...melody, uuid })
    await createSong(
      chartText('Song', { chord: 'G' }),
      { importSource: 'file', forceNew: true },
      db
    )
    const setlist = createSetlist({ date: '2027-01-03' } as never)
    await db.addSetlist(setlist)
    for (const song of [kept, copy]) await addToSetlist(db, setlist.id, [{ song, key: 'G' }])
    const plan = await planRepair(db, 'Ann')
    expect([plan.merges.length, plan.links.length]).to.deep.equal([1, 1])
    return { db, plan, setlistId: setlist.id }
  }

  it('repairs a library in one write', async () => {
    const { transactions, writes } = await writesOf(await toRepair(), ({ db, plan }) =>
      applyRepair(db, plan)
    )
    expect(transactions).to.equal(1)
    const { db, plan, setlistId } = await toRepair()
    await expectNothingLeft(db, () => applyRepair(db, plan), writes)

    const report = await applyRepair(db, plan)
    expect(report).to.include({ songsRemoved: 1, entriesMoved: 1, songsLinked: 1 })
    const [gone] = must(plan.merges[0]).remove
    const { uuid, chordproFileId } = must(gone)
    expect(await db.getSong(uuid)).to.equal(undefined)
    expect(await db.getSongIndex(uuid)).to.equal(undefined)
    expect(await db.getChordPro(chordproFileId)).to.equal(undefined)
    expect(await db.getScore(uuid)).to.equal(undefined)
    expect(await db.getAllSongs()).to.have.length(2)
    const played = must(await db.getSetlist(setlistId)).songs.map(entry => entry.songUuid)
    const keep = must(plan.merges[0]).keep.uuid
    expect(played).to.deep.equal([keep, keep])
  })

  /** The steps of a song in the default library, with what happens to it */
  async function steps(whole: WaitingImport) {
    const visited: string[] = []
    const removed: string[] = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    } as never)
    const element = document.createElement('import-steps') as ImportSteps
    element.api = {
      get: async () => whole,
      remove: async id => {
        removed.push(id)
      },
    }
    element.keep = async () => {}
    element.importId = whole.import.id
    await fixture(html`<div style="height: 600px; display: flex">${element}</div>`)
    await waitUntil(() => element._preview, 'The song was not read')
    await element.updateComplete
    const $ = (selector: string) =>
      must(must(element.shadowRoot).querySelector<HTMLElement>(selector))
    return { element, visited, removed, $ }
  }

  it('writes nothing on this device while the song is looked at', async () => {
    const db = await library()
    setDefaultSpaceId(db.spaceId)
    const known = { importSource: 'songselect', ccliNumber: '1111' }
    await createSong(chartText('Known', { chord: 'G' }), known, db)
    // (songs of the same words are others by their numbers)
    for (const [song, seen] of [
      [waiting('New', {}, { ccli: '2222' }), 'song structure'],
      [waiting('Clash', { chordpro: clashing('Clash') }, { ccli: '3333' }), 'song structure'],
      [waiting('Known', {}, { ccli: '1111' }), 'known song structure'],
    ] as const) {
      const shown: (string | undefined)[] = []
      const watched = await whileWritesAreWatched(0, async () => {
        const { element, $ } = await steps(song)
        for (;;) {
          shown.push($('.body').dataset.step)
          for (const tab of must(element.shadowRoot).querySelectorAll<HTMLElement>('[role=tab]')) {
            tab.click()
            await element.updateComplete
          }
          if ($('.next').textContent?.includes('Save')) break
          $('.next').click()
          await element.updateComplete
        }
        // (what it may have begun, and not waited for)
        await new Promise(resolve => setTimeout(resolve, 200))
      })
      expect(shown.join(' ')).to.equal(seen)
      expect(watched.seen).to.deep.equal({ transactions: 0, writes: 0 })
    }
  })

  it('says so, and leaves the song on the list, when its lead sheet cannot be kept', async () => {
    const db = await library()
    setDefaultSpaceId(db.spaceId)
    const was = await everything(db)
    const { element, visited, removed, $ } = await steps(waiting('Sheetless'))
    // (as what reads the melody found no way to)
    const sheet = must(must(element._preview).read.sheet)
    const { measures } = sheet
    sheet.measures = null as never
    $('.skip').click()
    await waitUntil(() => shownToast(), 'It said nothing')
    expect(must(shownToast()).message).to.equal("Couldn't save Sheetless.")
    expect(await everything(db)).to.equal(was)
    expect([...visited, ...removed]).to.have.length(0)
    // (Try again is then of the whole song)
    sheet.measures = measures
    must(must(shownToast()).action).run()
    await waitUntil(() => visited.length)
    expect(await db.getAllSongs()).to.have.length(2)
    expect(removed).to.have.length(1)
  })

  it('is saved though the licence number in its chart could not be noted', async () => {
    const db = await library()
    const chordpro = chartText('Licensed', { head: '{ccli_license: 471102}' })
    const preview = await previewImport(waiting('Licensed', { chordpro }) as never, db)
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'spaces') throw new Error('disk full')
      return put.apply(this, args)
    }
    try {
      await saveWaiting(db, preview, nothingAsked(preview), undefined)
    } finally {
      IDBObjectStore.prototype.put = put
    }
    expect(await db.getAllSongs()).to.have.length(2)
    expect((await getSpaceById(db.spaceId))?.ccliLicence).to.equal(undefined)
  })

  it('begins again when the library was changed meanwhile, and gives up if it goes on changing', async () => {
    const db = await library()
    const { uuid } = await createSong(chartText('Busy'), { importSource: 'file' }, db)
    /** Change the song in a draft, with somebody else changing it in the library the first `times` */
    const rename = (times: number) => {
      let runs = 0
      const done = saveTogether(db, async draft => {
        const song = must(await draft.getSong(uuid))
        if (runs++ < times)
          await db.updateSong(uuid, stored => {
            stored.author = `${times}-${runs}`
          })
        await draft.saveSong({ ...song, copyright: 'mine' })
      })
      return done.then(() => runs)
    }
    expect(await rename(1)).to.equal(2)
    expect(must(await db.getSong(uuid))).to.include({ author: '1-1', copyright: 'mine' })
    let said = ''
    await rename(99).catch(error => {
      said = error.message
    })
    expect(said).to.contain('went on changing')
  })

  it('reads a draft as if it had been written, and refuses a change that it could not hold back', async () => {
    const db = await library()
    const first = await createSong(chartText('First'), { importSource: 'file' }, db)
    await saveTogether(db, async draft => {
      const now = '2026-12-26T00:00:00.000Z'
      const chart = { ...must(await db.getChordPro(first.chordproFileId)), id: 'chordpro-0' }
      await draft.saveLibraryBundle({ ...first, uuid: '0', chordproFileId: chart.id }, chart, null)
      expect((await draft.getAllSongs()).map(song => song.uuid)).to.deep.equal(['0', first.uuid])
      await draft.updateSong('0', song => {
        song.deletedAt = now
      })
      expect(await draft.getAllSongs()).to.have.length(1)
      expect(await draft.getAllSongs({ includeDeleted: true })).to.have.length(2)
      expect(await draft.updateSong('none', () => {})).to.equal(undefined)
      expect(await draft.updateSetlist('none', () => {})).to.equal(undefined)
      // (what is given is a copy: to change it is not to change the draft)
      must(await draft.getSong('0')).title = 'Not this'
      expect(must(await draft.getSong('0')).title).to.equal('First')
      await draft.updateSong('0', song => {
        Object.assign(song, { deletedAt: null, ccliNumber: '12', titleNormalized: 'zero' })
      })
      expect((await draft.findSongByCCLI('12')).map(song => song.uuid)).to.deep.equal(['0'])
      expect(await draft.findSongByNormalizedTitle('zero')).to.have.length(1)
      expect(await draft.findSongByNormalizedTitle(first.titleNormalized)).to.have.length(1)
      await draft.saveScore({ uuid: '0', xml: '<score/>' } as never)
      expect(must(await draft.getScore('0')).xml).to.equal('<score/>')
      await draft.deleteScore('0')
      expect(await draft.getScore('0')).to.equal(undefined)
      let said = ''
      await draft.savePeople([{ id: 'p' } as never]).catch(error => {
        said = error.message
      })
      expect(said).to.contain('cannot make this change')
      expect(await db.getAllSongs({ includeDeleted: true })).to.have.length(1)
    })
    expect(await db.getAllSongs({ includeDeleted: true })).to.have.length(2)
    // (and one that changes nothing writes nothing)
    const { seen } = await whileWritesAreWatched(0, () =>
      saveTogether(db, draft => draft.getAllSongs())
    )
    expect(seen).to.deep.equal({ transactions: 0, writes: 0 })
  })
})
