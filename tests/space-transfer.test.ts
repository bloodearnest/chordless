import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import {
  bringAcross,
  contentsOf,
  copySongs,
  emptyReport,
  transferSetlists,
  transferSpace,
} from '../src/js/spaces/space-transfer.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import { makeEntry, makeLocalState, makeSetlist, makeSong } from './builders.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const ALPHA = '{title: Alpha}\n{key: G}\n[G]Alpha line'
const ALPHA_EDITED = '{title: Alpha}\n{key: G}\n[G]Alpha line, edited'
const BETA = '{title: Beta}\n{key: D}\n[D]Beta line'
const ADD = { versionLabel: 'Test', importSource: 'test', makeDefault: 'first' } as const

describe('Copying and moving between spaces', () => {
  const sourceId = `space-${crypto.randomUUID()}`
  const destinationId = `space-${crypto.randomUUID()}`
  let source: ChordlessDB
  let destination: ChordlessDB

  beforeEach(async () => {
    source = new ChordlessDB(sourceId)
    await source.init()
    destination = new ChordlessDB(destinationId)
    await destination.init()
  })

  afterEach(async () => {
    source.db?.close()
    destination.db?.close()
    await deleteDatabase(sourceId)
    await deleteDatabase(destinationId)
  })

  /** A setlist in the source using these songs */
  async function setlistWith(id: string, ...songs: { uuid: string; id: string }[]) {
    const setlist = makeSetlist({
      id,
      date: '2026-10-25',
      songs: songs.map((song, order) =>
        makeEntry({ order, songId: song.id, songUuid: song.uuid, key: 'A' })
      ),
    })
    await source.saveSetlist(setlist)
    return setlist
  }

  describe('leaders', () => {
    const NOW = '2026-10-29T10:00:00.000Z'
    const led = (id: string, leaderId?: string, date = '2026-10-25') =>
      source.saveSetlist(makeSetlist({ id, date, ...(leaderId ? { leaderId } : {}) }))

    it('goes to the person the destination has for them, by email then name, else a new one', async () => {
      await source.savePeople([
        { id: 'a', name: 'Ann', emails: ['ann@example.com'], modifiedDate: NOW },
        { id: 'b', name: 'Ben Jones', emails: [], modifiedDate: NOW },
        { id: 'c', name: 'Cat', emails: ['cat@example.com'], modifiedDate: NOW },
      ])
      await destination.savePeople([
        {
          id: 'dest-ann',
          name: 'Annie',
          emails: ['ANN@example.com'.toLowerCase()],
          modifiedDate: NOW,
        },
        { id: 'dest-ben', name: 'ben jones', emails: [], modifiedDate: NOW },
      ])
      await led('s1', 'a', '2026-11-01')
      await led('s2', 'a', '2026-11-08')
      await led('s3', 'b', '2026-11-15')
      await led('s4', 'c', '2026-11-22')
      await led('s5', 'nobody-known', '2026-11-29')
      await led('s6', undefined, '2026-12-06')

      await transferSetlists(source, destination, null, 'move')

      const moved = Object.fromEntries((await destination.getAllSetlists()).map(s => [s.id, s]))
      expect(moved.s1.leaderId).to.equal('dest-ann')
      expect(moved.s2.leaderId).to.equal('dest-ann')
      expect(moved.s3.leaderId).to.equal('dest-ben')
      const cat = must((await destination.getAllPeople()).find(p => p.name === 'Cat'))
      expect(cat.emails).to.deep.equal(['cat@example.com'])
      expect(moved.s4.leaderId).to.equal(cat.id)
      expect('leaderId' in moved.s5).to.equal(false)
      expect('leaderId' in moved.s6).to.equal(false)
      expect(await destination.getAllPeople()).to.have.length(3)
    })

    it('makes a person for a leader with no email, from their name', async () => {
      await source.savePeople([{ id: 'v', name: 'Visiting Vic', emails: [], modifiedDate: NOW }])
      await led('s1', 'v')
      await transferSetlists(source, destination, null, 'copy')
      const [made] = await destination.getAllPeople()
      expect(made.name).to.equal('Visiting Vic')
      expect(must((await destination.getAllSetlists())[0]).leaderId).to.equal(made.id)
    })
  })

  describe('lead sheets', () => {
    const SHEET = '<score-partwise>source</score-partwise>'
    const OTHER_SHEET = '<score-partwise>already here</score-partwise>'

    it("go with the songs copied, onto the destination's own songs, in the key they are written in", async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await source.saveScore(scoreRecord(alpha.uuid, SHEET, 'G'))
      await addChart(source, BETA, ADD)

      const report = emptyReport()
      const map = await copySongs(source, destination, null, report)

      const copied = must(await destination.getScore(must(map.get(alpha.uuid))))
      expect(copied.xml).to.equal(SHEET)
      expect(copied.key).to.equal('G')
      expect(report.scoresAdded).to.equal(1)
      expect(await destination.getAllScores()).to.have.length(1)
    })

    it('go to a song the destination already had, but never replace one it has', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      const beta = await addChart(source, BETA, ADD)
      await source.saveScore(scoreRecord(alpha.uuid, SHEET, 'G'))
      await source.saveScore(scoreRecord(beta.uuid, SHEET, 'D'))
      await source.saveSong({ ...beta, detection: { key: true } })
      const there = await addChart(destination, ALPHA, ADD)
      const bethere = await addChart(destination, BETA, ADD)
      await destination.saveScore(scoreRecord(bethere.uuid, OTHER_SHEET, 'D'))
      await destination.saveSong({ ...bethere, detection: { key: false } })

      const report = emptyReport()
      await copySongs(source, destination, null, report)

      expect(must(await destination.getScore(there.uuid)).xml).to.equal(SHEET)
      expect(must(await destination.getScore(bethere.uuid)).xml).to.equal(OTHER_SHEET)
      expect((await destination.getSong(bethere.uuid))?.detection).to.deep.equal({ key: false })
      expect(report.scoresAdded).to.equal(1)
    })

    it('keep a version with a CCLI number of its own with its song', async () => {
      const hymn = (ccli: string, words: string) => `{title: Hymn}\n{ccli: ${ccli}}\n[G]${words}`
      const { id } = await addChart(source, hymn('111', 'One'), ADD)
      await addChart(source, hymn('222', 'Other words'), { ...ADD, id })
      await copySongs(source, destination, null)
      const songs = await destination.getSongVersions('ccli-111')
      expect(songs.map(({ ccliNumber }) => ccliNumber).sort()).to.deep.equal(['111', '222'])
    })

    it('come with a transferred space, once, and a second run adds none', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await source.saveScore(scoreRecord(alpha.uuid, SHEET, 'G'))
      await setlistWith('s1', alpha)

      const first = await transferSpace(source, destination, 'copy')
      const second = await transferSpace(source, destination, 'copy')

      expect(first.scoresAdded).to.equal(1)
      expect(second.scoresAdded).to.equal(0)
      expect(await destination.getAllScores()).to.have.length(1)
    })

    it('are only those of the songs a setlist uses, when only setlists are brought', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      const beta = await addChart(source, BETA, ADD)
      await source.saveScore(scoreRecord(alpha.uuid, SHEET, 'G'))
      await source.saveScore(scoreRecord(beta.uuid, SHEET, 'D'))
      await setlistWith('s1', alpha)

      const report = await transferSetlists(source, destination, null, 'copy')

      expect(report.scoresAdded).to.equal(1)
      expect(await destination.getAllScores()).to.have.length(1)
    })

    it('are left out when the source has none to give (an export from before there were any)', async () => {
      await addChart(source, ALPHA, ADD)
      const report = emptyReport()
      await copySongs({ ...bareSource(source) }, destination, null, report)
      expect(report.scoresAdded).to.equal(0)
    })

    /** A source that does not offer lead sheets, as an export file from before had none */
    function bareSource(db: ChordlessDB) {
      return {
        getAllSongs: () => db.getAllSongs(),
        getChordPro: (id: string) => db.getChordPro(id),
        getAllSetlists: () => db.getAllSetlists(),
        getAllPeople: () => db.getAllPeople(),
      }
    }
  })

  it('copies songs, and a chart the destination has is not added twice', async () => {
    await addChart(source, ALPHA, ADD)
    await addChart(source, BETA, ADD)
    await addChart(destination, BETA, ADD)
    const map = await copySongs(source, destination, null)
    expect(map.size).to.equal(2)
    expect((await destination.getAllSongs()).map(song => song.title).sort()).to.deep.equal([
      'Alpha',
      'Beta',
    ])
  })

  it('keeps two different charts with colliding hashes and reuses the right one on retry', async () => {
    const first = await addChart(source, '{title: Aa}', ADD)
    const second = await addChart(source, '{title: BB}', ADD)
    expect(first.contentHash).to.equal(second.contentHash)
    expect(first.uuid).not.to.equal(second.uuid)
    const existing = await addChart(destination, '{title: BB}', ADD)
    const report = emptyReport()
    const songs = await copySongs(source, destination, null, report)
    expect(songs.get(second.uuid)).to.equal(existing.uuid)
    expect(songs.get(first.uuid)).not.to.equal(existing.uuid)
    expect([report.songsAdded, report.songsSkipped]).to.deep.equal([1, 1])
    expect(await copySongs(source, destination, null)).to.deep.equal(songs)
  })

  it('finishes a move interrupted after the destination was written', async () => {
    const song = await addChart(source, ALPHA, ADD)
    await setlistWith('interrupted', song)
    await transferSpace(source, destination, 'import')
    await transferSpace(source, destination, 'move')
    expect(await source.getSetlist('interrupted')).to.equal(undefined)
    expect(await destination.getSetlist('interrupted')).to.exist
  })

  it('counts what it added and skipped, and a second run adds nothing', async () => {
    await addChart(source, ALPHA, ADD)
    await addChart(source, BETA, ADD)
    const first = await transferSpace(source, destination, 'copy')
    expect(first.songsAdded).to.equal(2)
    const second = await transferSpace(source, destination, 'copy')
    expect(second.songsAdded).to.equal(0)
    expect(second.songsSkipped).to.equal(2)
    expect(await destination.getAllSongs()).to.have.length(2)
  })

  it('brings a different chart of a song the destination has as a version, not the default', async () => {
    await addChart(destination, ALPHA, ADD)
    await addChart(source, ALPHA_EDITED, ADD)
    await copySongs(source, destination, null)
    const songs = await destination.getAllSongs()
    expect(songs).to.have.length(2)
    expect(songs.filter(song => song.isDefault)).to.have.length(1)
    expect(songs.find(song => !song.isDefault)?.versionOf).to.equal(
      songs.find(song => song.isDefault)?.uuid
    )
  })

  it("keeps the library's own key for a song", async () => {
    const song = await addChart(source, ALPHA, ADD)
    await source.saveSong({ ...song, key: 'B' })
    await copySongs(source, destination, null)
    expect((await destination.getAllSongs())[0].key).to.equal('B')
  })

  it('labels a copied chart that had no label, and skips a song whose chart is missing', async () => {
    await addChart(source, ALPHA, { ...ADD, versionLabel: '' })
    await source.saveSong(makeSong({ uuid: 'broken', chordproFileId: 'nowhere' }))
    const map = await copySongs(source, destination, null)
    expect(map.has('broken')).to.equal(false)
    const copied = await destination.getAllSongs()
    expect(copied).to.have.length(1)
    expect(copied[0].versionLabel).to.equal('Copied')
  })

  it('copies a setlist with new ids, pointing at the destination songs, with nothing of Drive', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    const original = await setlistWith('set-1', alpha)
    await source.saveSetlist({
      ...original,
    })
    const report = await transferSetlists(source, destination, null, 'copy')
    expect(report.setlistsAdded).to.equal(1)

    const [copy] = await destination.getAllSetlists()
    expect(copy.id).to.not.equal('set-1')
    expect(copy.songs[0].key).to.equal('A')
    const song = must(await destination.getSong(copy.songs[0].songUuid))
    expect(song.title).to.equal('Alpha')
    // the source is untouched
    expect(await source.getSetlist('set-1')).to.not.equal(undefined)
  })

  it('does not copy the same setlist twice', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    await setlistWith('set-1', alpha)
    await transferSetlists(source, destination, null, 'copy')
    const again = await transferSetlists(source, destination, null, 'copy')
    expect(again.setlistsSkipped).to.equal(1)
    expect(await destination.getAllSetlists()).to.have.length(1)
  })

  it('copies only the setlists asked for', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    const beta = await addChart(source, BETA, ADD)
    await setlistWith('set-1', alpha)
    await setlistWith('set-2', beta)
    await transferSetlists(source, destination, ['set-2'], 'copy')
    expect(await destination.getAllSetlists()).to.have.length(1)
    expect((await destination.getAllSongs()).map(song => song.title)).to.deep.equal(['Beta'])
  })

  it('moves a setlist keeping its id, and removes it and its device state from the source', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    await setlistWith('set-1', alpha)
    await source.saveLocalState(makeLocalState('set-1'))
    const report = await transferSetlists(source, destination, null, 'move')
    expect(report.setlistsAdded).to.equal(1)
    expect(await destination.getSetlist('set-1')).to.not.equal(undefined)
    expect(await source.getSetlist('set-1')).to.equal(undefined)
  })

  it('moves from a source that cannot delete (an export file) by adding only', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    await setlistWith('set-1', alpha)
    const readOnly = {
      getAllSongs: () => source.getAllSongs(),
      getChordPro: (id: string) => source.getChordPro(id),
      getAllSetlists: () => source.getAllSetlists(),
      getAllPeople: () => source.getAllPeople(),
    }
    const report = await transferSetlists(readOnly, destination, null, 'move')
    expect(report.setlistsAdded).to.equal(1)
    expect(await destination.getSetlist('set-1')).to.not.equal(undefined)
    expect(await source.getSetlist('set-1')).to.not.equal(undefined)
  })

  it('does not move over a setlist the destination has under that id, nor delete the source', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    await setlistWith('set-1', alpha)
    await destination.saveSetlist(makeSetlist({ id: 'set-1', name: 'Theirs' }))
    const report = await transferSetlists(source, destination, null, 'move')
    expect(report.setlistsSkipped).to.equal(1)
    expect((await destination.getSetlist('set-1'))?.name).to.equal('Theirs')
    expect(await source.getSetlist('set-1')).to.not.equal(undefined)
  })

  it('preserves both setlists when the destination gets the same id during a move', async () => {
    await setlistWith('set-1')
    const sourceCopy = await source.getSetlist('set-1')
    const sync = new SpaceDataStore(destination)
    await sync.probe()
    let pending: Awaited<ReturnType<typeof sync.pending>> = []
    const getAllSetlists = destination.getAllSetlists.bind(destination)
    destination.getAllSetlists = async () => {
      const snapshot = await getAllSetlists()
      await destination.saveSetlist(makeSetlist({ id: 'set-1', name: 'Newer destination copy' }))
      pending = await sync.pending()
      return snapshot
    }

    const report = await transferSetlists(source, destination, null, 'move')
    expect([report.setlistsAdded, report.setlistsSkipped]).to.deep.equal([0, 1])
    expect((await destination.getSetlist('set-1'))?.name).to.equal('Newer destination copy')
    expect(await source.getSetlist('set-1')).to.deep.equal(sourceCopy)
    expect(pending).to.have.length(1)
    expect(await sync.pending()).to.deep.equal(pending)
  })

  it('does not take a received setlist or a deleted one', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    const set = await setlistWith('set-1', alpha)
    await source.saveSetlist({ ...set, id: 'gone', deletedAt: '2026-10-01T00:00:00Z' })
    await transferSetlists(source, destination, null, 'copy')
    expect((await destination.getAllSetlists()).map(setlist => setlist.name)).to.have.length(1)
  })

  it('counts an entry whose song the source does not have', async () => {
    await source.saveSetlist(
      makeSetlist({ id: 'set-1', songs: [makeEntry({ songUuid: 'missing' })] })
    )
    const report = await transferSetlists(source, destination, null, 'copy')
    expect(report.entriesWithoutSong).to.equal(1)
  })

  it('moves a whole space: every song, including those no setlist uses, and the setlists', async () => {
    const alpha = await addChart(source, ALPHA, ADD)
    await addChart(source, BETA, ADD)
    await setlistWith('set-1', alpha)
    const report = await transferSpace(source, destination, 'move')
    expect(report.songsAdded).to.equal(2)
    expect(report.setlistsAdded).to.equal(1)
    expect(await destination.getAllSongs()).to.have.length(2)
    // songs are copied, not moved
    expect(await source.getAllSongs()).to.have.length(2)
    expect(await source.getAllSetlists()).to.have.length(0)
  })

  describe('where a song came from', () => {
    it('is kept by a copy, with when and by whom it was first imported, and never says it was copied', async () => {
      const chart = await addChart(source, ALPHA, { ...ADD, importSource: 'songselect' })
      await source.saveSong({
        ...chart,
        importDate: '2026-05-04T16:24:37.261Z',
        importUser: 'ann',
        sourceUrl: 'https://songselect.example/7102401',
      })
      await copySongs(source, destination, null)
      const copy = must((await destination.getAllSongs()).find(song => song.title === 'Alpha'))
      expect(copy.importSource).to.equal('songselect')
      expect(copy.importDate).to.equal('2026-05-04T16:24:37.261Z')
      expect(copy.importUser).to.equal('ann')
      expect(copy.sourceUrl).to.equal('https://songselect.example/7102401')
    })

    it('is empty, not "copy" or "drive", for a song that came with no known source', async () => {
      const arrived = await addChart(source, ALPHA, ADD)
      await source.saveSong({ ...arrived, importSource: 'drive' })
      await addChart(source, BETA, ADD)
      const unknown = must((await source.getAllSongs()).find(song => song.title === 'Beta'))
      await source.saveSong({ ...unknown, importSource: '' })
      await transferSpace(source, destination, 'copy')
      const sources = (await destination.getAllSongs()).map(song => song.importSource)
      expect(sources).to.deep.equal(['', ''])
    })
  })

  describe('what a space holds, and bringing it across', () => {
    it('counts the charts and setlists, and their size, leaving out deleted and received setlists', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await addChart(source, BETA, ADD)
      await setlistWith('mine', alpha)
      await source.saveSetlist(makeSetlist({ id: 'gone', deletedAt: '2026-10-01T00:00:00Z' }))
      await source.saveSetlist(makeSetlist({ id: 'sent', received: { from: 'x' } } as never))

      const contents = await contentsOf(source)
      expect(contents.songs.count).to.equal(2)
      expect(contents.songs.bytes).to.equal(new Blob([ALPHA]).size + new Blob([BETA]).size)
      expect(contents.setlists.count).to.equal(1)
      expect(contents.setlists.bytes).to.be.greaterThan(50)
      expect(await contentsOf(destination)).to.deep.equal({
        songs: { count: 0, bytes: 0 },
        setlists: { count: 0, bytes: 0 },
      })
    })

    it('counts a song once, with the size of all its versions', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      const version = await addChart(source, ALPHA_EDITED, { ...ADD, versionLabel: 'Second' })
      expect(version.uuid).not.to.equal(alpha.uuid)
      expect(version.id).to.equal(alpha.id)
      expect((await contentsOf(source)).songs).to.deep.equal({
        count: 1,
        bytes: new Blob([ALPHA]).size + new Blob([ALPHA_EDITED]).size,
      })
    })

    it('does not count a chart whose text is missing', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      const sparse = {
        getAllSongs: () => source.getAllSongs(),
        getChordPro: async () => undefined,
        getAllSetlists: async () => [],
        getAllPeople: async () => [],
      }
      expect(alpha.title).to.equal('Alpha')
      expect((await contentsOf(sparse)).songs.count).to.equal(0)
    })

    it('brings both: every song, and the setlists', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await addChart(source, BETA, ADD)
      await setlistWith('mine', alpha)
      const report = await bringAcross(source, destination, {
        songs: true,
        setlists: true,
        mode: 'copy',
      })
      expect(report.songsAdded).to.equal(2)
      expect(report.setlistsAdded).to.equal(1)
    })

    it('brings only the setlists, with the songs they use and no others', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await addChart(source, BETA, ADD)
      await setlistWith('mine', alpha)
      const report = await bringAcross(source, destination, {
        songs: false,
        setlists: true,
        mode: 'copy',
      })
      expect(report.setlistsAdded).to.equal(1)
      expect((await destination.getAllSongs()).map(song => song.title)).to.deep.equal(['Alpha'])
    })

    it('brings only the songs, and no setlist', async () => {
      const alpha = await addChart(source, ALPHA, ADD)
      await setlistWith('mine', alpha)
      const report = await bringAcross(source, destination, {
        songs: true,
        setlists: false,
        mode: 'move',
      })
      expect(report.songsAdded).to.equal(1)
      expect(await destination.getAllSetlists()).to.have.length(0)
      expect(await source.getAllSetlists()).to.have.length(1)
    })

    it('brings nothing when asked for nothing', async () => {
      await addChart(source, ALPHA, ADD)
      const report = await bringAcross(source, destination, {
        songs: false,
        setlists: false,
        mode: 'copy',
      })
      expect(report.songsAdded + report.setlistsAdded).to.equal(0)
      expect(await destination.getAllSongs()).to.have.length(0)
    })
  })
})
