/**
 * The versions of a song (song-versions.ts): which is the default, what each is called, folding one
 * song into another as a variant of it, and deleting a variant: what the songs and the setlists
 * that use them look like afterwards.
 */
import { expect } from '@open-wc/testing'
import { detailsOf, withDetails } from '../src/js/chart/chart-details.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { createSong } from '../src/js/library/song-add.ts'
import {
  deleteOnlyVersion,
  deleteVariant,
  entryPlaying,
  linkSong,
  makeDefault,
  ownDetails,
  renameVariant,
  setlistsUsing,
  usageOfShown,
  variantsOf,
} from '../src/js/library/song-versions.ts'
import { buildRuntimeSongs } from '../src/js/setlist/runtime-songs.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('the versions of a song', () => {
  let db: ChordlessDB
  let dbName: string

  beforeEach(async () => {
    dbName = `versions-${crypto.randomUUID()}`
    db = new ChordlessDB(dbName)
    await db.init()
  })

  afterEach(async () => {
    must(db.db).close()
    await deleteDatabase(dbName)
  })

  const add = (uuid: string, overrides: Partial<SongRecord> = {}) =>
    db.saveSong({
      ...makeSong({
        uuid,
        id: 'ccli-1',
        ccliNumber: '1',
        title: 'Amazing',
        titleNormalized: 'amazing',
        variantLabel: 'Original',
        importDate: '2026-01-01',
        key: 'G',
        ...overrides,
      }),
    })
  const get = async (uuid: string) => must(await db.getSong(uuid))

  it('has what its own text says, where it was made from a lead sheet and the chart that came with it is gone', async () => {
    await db.saveChordPro({
      id: 'made',
      content: '{title: Amazing}\n{ccli: 1}\n{arranger: Ann}\n[G]Grace',
      contentHash: 'made',
    })
    const sheet = await add('sheet', {
      importSource: 'songselect-lead-sheet',
      chordproFileId: 'made',
    })
    expect((await ownDetails(db, [sheet], true)).get('sheet')).to.deep.equal({
      ccliNumber: '1',
      arranger: 'Ann',
      saysNumber: true,
    })
  })

  it('was played when it was in a setlist, or the chart its lead sheet stands for, and not when another was', async () => {
    const detection = { key: true, sections: [] }
    await add('sheet', { importSource: 'songselect-lead-sheet', detection })
    await add('chart', { importSource: 'songselect', isDefault: false, variantOf: 'sheet' })
    // (made from the chart, which does not make it the same)
    await add('mine', { importSource: 'file', isDefault: false, variantOf: 'chart' })
    await add('unused', { importSource: 'file', isDefault: false })
    await add('gone', { importSource: 'file', isDefault: false })
    await db.setSongDeleted('gone', true)
    // ('lost' is no version of the song: its default is played for it)
    for (const [day, songUuid] of ['sheet', 'chart', 'mine', 'gone', 'lost'].entries())
      await db.saveSetlist(
        makeSetlist({
          id: songUuid,
          date: `2026-01-0${day + 1}`,
          songs: [makeEntry({ songUuid, songId: 'ccli-1' })],
        })
      )
    const usage = await db.getSongUsageFromSetlists('ccli-1')
    const versions = await db.getSongVariants('ccli-1', { includeDeleted: true })
    const played = (uuid: string) =>
      usageOfShown(uuid, usage, versions).map(({ setlistId }) => setlistId)
    expect(played('sheet')).to.deep.equal(['lost', 'chart', 'sheet'])
    expect(played('chart')).to.deep.equal(['lost', 'chart', 'sheet'])
    expect(played('mine')).to.deep.equal(['mine'])
    expect(played('gone')).to.deep.equal(['gone'])
    expect(played('unused')).to.deep.equal([])

    // (a setlist that has it twice is one time it was played, and one that has two versions of it is one of each)
    const entries = ['mine', 'mine', 'sheet', 'chart'].map(songUuid =>
      makeEntry({ songUuid, songId: 'ccli-1' })
    )
    await db.saveSetlist(makeSetlist({ id: 'twice', date: '2026-01-09', songs: entries }))
    const more = await db.getSongUsageFromSetlists('ccli-1')
    const times = (uuid: string) =>
      usageOfShown(uuid, more, versions).filter(({ setlistId }) => setlistId === 'twice').length
    expect(['mine', 'sheet', 'chart', 'unused'].map(times)).to.deep.equal([1, 1, 1, 0])
  })

  describe('an entry of a setlist that is to play another version', () => {
    const plays = (uuid: string, key: string, tempo: number) =>
      makeSong({ uuid, id: 'ccli-1', key, originalKey: key, tempo }) as SongRecord
    const [was, now] = [plays('one', 'G', 90), plays('two', 'A', 100)]

    it('keeps the key and tempo it has of its own', () => {
      const entry = makeEntry({ songId: 'ccli-1', songUuid: 'one', key: 'D', tempo: 80 })
      expect(entryPlaying(entry, was, now)).to.deep.equal({ ...entry, songUuid: 'two' })
    })

    it('is given those it showed, where it had none', () => {
      const entry = makeEntry({ songId: 'ccli-1', songUuid: 'one', key: null, tempo: null })
      expect(entryPlaying(entry, was, now)).to.deep.include({ key: 'G', tempo: 90 })
      // (though the two are the same: the library's may change)
      const same = plays('two', 'G', 90)
      expect(entryPlaying(entry, was, same)).to.deep.include({ key: 'G', tempo: 90 })
    })
  })

  it('are still played by the setlists of the church’s other teams, once the song is folded into another', async () => {
    const team = async (teamId: string) => {
      const handle = new ChordlessDB(teamId, 'local', { library: dbName, teamId })
      await handle.init()
      return handle
    }
    const [sunday, youth] = [await team('sunday'), await team('youth')]
    const ours = await createSong('{title: Grace}\n{key: G}\n\n[G]Amazing', {}, sunday)
    const official = await createSong(
      '{title: Amazing Grace}\n{key: G}\n{ccli: 22025}\n\n[G]Amazing',
      {},
      sunday
    )
    const songs = [makeEntry({ songId: ours.id, songUuid: ours.uuid, key: 'G' })]
    await sunday.saveSetlist(makeSetlist({ id: 's', songs }))
    await youth.saveSetlist(makeSetlist({ id: 'y', songs }))

    await linkSong(sunday, ours.id, official.id)

    for (const [handle, id] of [
      [sunday, 's'],
      [youth, 'y'],
    ] as const) {
      const setlist = must(await handle.getSetlist(id, { refreshMetadata: true }))
      const [song] = await buildRuntimeSongs(setlist, { db: handle, parser: new ChordProParser() })
      expect(song, id).to.include({ songId: official.id, title: 'Grace' })
      expect(song?.missing, id).to.equal(undefined)
      expect(song?._canonicalSong.uuid, id).to.equal(ours.uuid)
    }
    for (const handle of [sunday, youth]) handle.db?.close()
  })

  describe('listing, renaming and the default', () => {
    it('lists the default first, then the oldest first', async () => {
      await add('newer', { isDefault: false, importDate: '2026-03-01' })
      await add('older', { isDefault: false, importDate: '2026-02-01' })
      await add('default', { isDefault: true, importDate: '2026-04-01' })
      expect((await variantsOf(db, 'ccli-1')).map(song => song.uuid)).to.deep.equal([
        'default',
        'older',
        'newer',
      ])
    })

    it('renames a variant, with nothing meaning "Original", and marks it changed for sync', async () => {
      await add('a')
      expect((await renameVariant(db, 'a', '  Acoustic  ')).variantLabel).to.equal('Acoustic')
      expect((await get('a')).metadataChangedAt).to.be.a('string')
      expect((await renameVariant(db, 'a', ' ')).variantLabel).to.equal('Original')
      let failure = ''
      await renameVariant(db, 'nobody', 'x').catch(error => {
        failure = error.message
      })
      expect(failure).to.contain('Song not found')
    })

    it('makes another variant the default, marking both changed', async () => {
      await add('a')
      await add('b', { isDefault: false, variantOf: 'a' })
      await makeDefault(db, 'b')
      expect((await get('a')).isDefault).to.equal(false)
      expect((await get('b')).isDefault).to.equal(true)
      expect((await get('a')).metadataChangedAt).to.be.a('string')
      expect((await get('b')).metadataChangedAt).to.be.a('string')
    })
  })

  describe('folding one song into another', () => {
    const handMade = (extra: Partial<SongRecord> = {}) =>
      add('hand', {
        id: 'title-amazing',
        ccliNumber: null,
        title: 'amazing',
        variantLabel: 'Original',
        ...extra,
      })

    it('leaves a CCLI number that the song has of its own', async () => {
      await add('official', { importDate: '2026-02-01' })
      await add('other', { id: 'ccli-2', ccliNumber: '2', importDate: '2026-03-01' })
      await linkSong(db, 'ccli-2', 'ccli-1', 'Another arrangement')
      const { id, ccliNumber } = await get('other')
      expect({ id, ccliNumber }).to.deep.equal({ id: 'ccli-1', ccliNumber: '2' })
    })

    it('makes the song a variant of the other with its identity, and the setlists keep their songs', async () => {
      await add('official', { importDate: '2026-02-01' })
      await handMade()
      const setlist = makeSetlist({
        songs: [makeEntry({ songUuid: 'hand', songId: 'title-amazing' })],
      })
      await db.saveSetlist(setlist)

      await linkSong(db, 'title-amazing', 'ccli-1', 'Simon, acoustic')

      const hand = await get('hand')
      expect(hand.id).to.equal('ccli-1')
      expect(hand.ccliNumber).to.equal('1')
      expect(hand.title).to.equal('Amazing')
      expect(hand.isDefault).to.equal(false)
      expect(hand.variantOf).to.equal('official')
      expect(hand.variantLabel).to.equal('Simon, acoustic')
      expect(hand.metadataChangedAt).to.be.a('string')
      expect((await get('official')).isDefault).to.equal(true)
      expect(must(await db.getSetlist(setlist.id)).songs[0]).to.include({
        songUuid: 'hand',
        songId: 'ccli-1',
      })
      expect((await variantsOf(db, 'ccli-1')).map(song => song.uuid)).to.deep.equal([
        'official',
        'hand',
      ])
      expect(await variantsOf(db, 'title-amazing')).to.deep.equal([])
    })

    it('calls it what it was called, else "Alternate", when no name is given', async () => {
      await add('official')
      await handMade({ variantLabel: 'Kings Kaleidoscope version' })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect((await get('hand')).variantLabel).to.equal('Kings Kaleidoscope version')

      await db.deleteSong('hand')
      await handMade()
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect((await get('hand')).variantLabel).to.equal('Alternate')
    })

    it("takes all of the song's variants, the others staying variants", async () => {
      await add('official')
      await handMade()
      await add('hand-two', {
        id: 'title-amazing',
        ccliNumber: null,
        isDefault: false,
        variantOf: 'hand',
        variantLabel: 'Acoustic',
      })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect((await variantsOf(db, 'ccli-1')).map(song => song.uuid).sort()).to.deep.equal([
        'hand',
        'hand-two',
        'official',
      ])
      expect((await get('hand-two')).isDefault).to.equal(false)
      expect((await get('hand-two')).variantOf).to.equal('hand')
      expect((await get('hand-two')).variantLabel).to.equal('Acoustic')
    })

    it('will not fold a song into itself, or into one that is not there', async () => {
      await add('official')
      const failure = async (from: string, into: string) => {
        let message = ''
        await linkSong(db, from, into).catch(error => {
          message = error.message
        })
        return message
      }
      expect(await failure('ccli-1', 'ccli-1')).to.contain('itself')
      expect(await failure('ccli-1', 'nothing')).to.contain('not found')
      expect(await failure('nothing', 'ccli-1')).to.contain('not found')
    })
  })

  describe('deleting a variant', () => {
    it('hides a variant and leaves existing setlist entries on that version', async () => {
      await add('default', { key: 'Eb' })
      await add('variant', { isDefault: false, variantOf: 'default', key: 'E', tempo: 70 })
      const setlist = makeSetlist({
        songs: [makeEntry({ songUuid: 'variant', songId: 'ccli-1', key: null, tempo: null })],
      })
      await db.saveSetlist(setlist)

      const kept = await deleteVariant(db, 'variant')

      expect(kept.uuid).to.equal('default')
      expect((await db.getSong('variant'))?.deletedAt).to.be.a('string')
      expect(must(await db.getSetlist(setlist.id)).songs[0]).to.include({
        songUuid: 'variant',
        key: null,
        tempo: null,
      })
    })

    it('falls back to an active version and restores the original default', async () => {
      await add('default')
      await add('old', { isDefault: false, variantOf: 'default', importDate: '2026-02-01' })
      await add('new', { isDefault: false, variantOf: 'default', importDate: '2026-03-01' })
      const kept = await deleteVariant(db, 'default')
      expect(kept.uuid).to.equal('old')
      expect((await db.getSongVariants('ccli-1')).map(song => song.uuid).sort()).to.deep.equal([
        'new',
        'old',
      ])
      expect((await get('new')).variantOf).to.equal('default')
      await db.setSongDeleted('default', false)
      expect((await db.getDefaultSongVariant('ccli-1'))?.uuid).to.equal('default')
    })

    it('keeps a new default when restoring a former default', async () => {
      await add('original')
      await db.setSongDeleted('original', true)
      await add('new-default')
      await db.setSongDeleted('original', false)
      expect((await db.getDefaultSongVariant('ccli-1'))?.uuid).to.equal('new-default')
      expect((await get('original')).deletedAt).to.equal(null)
    })

    it('leaves the others alone when a variant nothing hangs from is deleted', async () => {
      await add('default')
      await add('a', { isDefault: false, variantOf: 'default' })
      await add('b', { isDefault: false, variantOf: 'default' })
      await deleteVariant(db, 'a')
      expect((await get('b')).variantOf).to.equal('default')
      expect((await get('default')).metadataChangedAt).to.equal(undefined)
    })

    it("will not delete a song's only version, or one that is not there", async () => {
      await add('only')
      const failure = async (uuid: string) => {
        let message = ''
        await deleteVariant(db, uuid).catch(error => {
          message = error.message
        })
        return message
      }
      expect(await failure('only')).to.contain('at least one version')
      expect(await failure('nobody')).to.contain('Song not found')
      expect(await db.getSong('only')).to.not.equal(undefined)
    })
  })

  describe("deleting a song's only version", () => {
    it('hides the song and keeps it on the setlists that use it', async () => {
      await add('gone')
      await add('stays', {
        id: 'ccli-2',
        ccliNumber: '2',
        title: 'Other',
        titleNormalized: 'other',
      })
      const has = makeSetlist({
        id: 'has',
        songs: [
          makeEntry({ songUuid: 'stays', songId: 'ccli-2', order: 0 }),
          makeEntry({ songUuid: 'gone', songId: 'ccli-1', order: 1 }),
          makeEntry({ songUuid: 'stays', songId: 'ccli-2', order: 2 }),
        ],
      })
      const hasNot = makeSetlist({
        id: 'has-not',
        songs: [makeEntry({ songUuid: 'stays', songId: 'ccli-2', order: 0 })],
      })
      await db.saveSetlist(has)
      await db.saveSetlist(hasNot)
      expect(await setlistsUsing(db, 'gone')).to.equal(1)

      await deleteOnlyVersion(db, 'gone')

      expect((await db.getSong('gone'))?.deletedAt).to.be.a('string')
      expect((await db.getAllSongs()).map(song => song.uuid)).to.deep.equal(['stays'])
      expect(
        must(await db.getSetlist('has')).songs.map(entry => [entry.songUuid, entry.order])
      ).to.deep.equal([
        ['stays', 0],
        ['gone', 1],
        ['stays', 2],
      ])
      expect(await setlistsUsing(db, 'gone')).to.equal(1)
      expect(await setlistsUsing(db, 'stays')).to.equal(2)
    })

    it('hides the chart that is not listed, as its lead sheet says the same, with it', async () => {
      await add('sheet', {
        importSource: 'songselect-lead-sheet',
        detection: { key: true, sections: [] },
      })
      await add('chart', { importSource: 'songselect', isDefault: false, variantOf: 'sheet' })
      await deleteOnlyVersion(db, 'sheet')
      expect(await db.getAllSongs()).to.deep.equal([])
      expect((await db.getSong('chart'))?.deletedAt).to.be.a('string')
    })

    it('is not for a song with other versions, or a song that is not there', async () => {
      await add('a')
      await add('b', { isDefault: false, variantOf: 'a' })
      const failure = async (uuid: string) => {
        let message = ''
        await deleteOnlyVersion(db, uuid).catch(error => {
          message = error.message
        })
        return message
      }
      expect(await failure('a')).to.contain('other versions')
      expect(await failure('nobody')).to.contain('Song not found')
      expect(await db.getSong('a')).to.not.equal(undefined)
    })
  })

  describe('the details a chart gives', () => {
    it('are who wrote it, its copyright, tempo and time, from the directives', () => {
      expect(
        detailsOf(
          '{title: X}\n{artist: Keith Getty}\n{copyright: 2001 Thankyou}\n{tempo: 60}\n{time: 3/4}\n[G]x'
        )
      ).to.deep.equal({
        artist: 'Keith Getty',
        copyright: '2001 Thankyou',
        tempo: '60',
        time: '3/4',
      })
      expect(detailsOf('{title: X}\n{author: Jo}\n[G]x')).to.deep.equal({ artist: 'Jo' })
      expect(detailsOf('{title: X}\n{artist:  }\n[G]x')).to.deep.equal({})
    })

    it('are added under the title line, or at the top when there is none, or replace what is there', () => {
      expect(withDetails('{title: X}\n{key: G}\n[G]x', { artist: 'Jo', tempo: '60' })).to.equal(
        '{title: X}\n{artist: Jo}\n{tempo: 60}\n{key: G}\n[G]x'
      )
      expect(withDetails('[G]x', { time: '3/4' })).to.equal('{time: 3/4}\n[G]x')
      // (one it has is given the new value, in the directive it was in, as artist)
      expect(
        withDetails('{title: X}\n{author: Old}\n{tempo: 50}\n[G]x', { artist: 'New', tempo: '60' })
      ).to.equal('{title: X}\n{artist: New}\n{tempo: 60}\n[G]x')
      expect(withDetails('{title: X}\n[G]x', {})).to.equal('{title: X}\n[G]x')
    })
  })

  describe('folding one song into another, with the details each lacks', () => {
    const OFFICIAL =
      '{title: Amazing}\n{artist: Keith Getty}\n{copyright: 2001 Thankyou}\n{key: Eb}\n[Eb]Amazing grace'
    const HAND = '{title: Amazing}\n{tempo: 61 bpm}\n{copyright: Mine}\n{key: E}\n[E]Amazing grace'
    async function addChart(uuid: string, text: string, overrides: Partial<SongRecord> = {}) {
      await db.saveChordPro({
        id: `chordpro-${uuid}`,
        content: text,
        contentHash: hashText(text),
        lastModified: 1,
      })
      await add(uuid, {
        chordproFileId: `chordpro-${uuid}`,
        contentHash: hashText(text),
        ...overrides,
      })
    }
    const textOf = async (uuid: string) =>
      must(await db.getChordPro(must(await db.getSong(uuid)).chordproFileId)).content

    it('gives each chart what the other has and it lacks, and changes none it has, when neither is the authority', async () => {
      await addChart('official', OFFICIAL)
      await addChart('hand', HAND, { id: 'title-amazing', ccliNumber: null })

      await linkSong(db, 'title-amazing', 'ccli-1')

      expect(detailsOf(await textOf('hand'))).to.deep.equal({
        artist: 'Keith Getty',
        copyright: 'Mine',
        tempo: '61 bpm',
      })
      expect(detailsOf(await textOf('official'))).to.deep.equal({
        artist: 'Keith Getty',
        copyright: '2001 Thankyou',
        tempo: '61 bpm',
      })
      const hand = await get('hand')
      expect(hand.author).to.equal('Keith Getty')
      expect(hand.contentHash).to.equal(hashText(await textOf('hand')))
    })

    it('leaves a SongSelect chart as it is, and gives the other its details, replacing those that differ', async () => {
      await addChart('official', OFFICIAL, { importSource: 'songselect' })
      await addChart('hand', HAND, { id: 'title-amazing', ccliNumber: null })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect(await textOf('official')).to.equal(OFFICIAL)
      // (its artist and copyright; the tempo it has not got is not for it to give)
      expect(detailsOf(await textOf('hand'))).to.deep.equal({
        artist: 'Keith Getty',
        copyright: '2001 Thankyou',
        tempo: '61 bpm',
      })

      // ... whichever of the two is the SongSelect one
      await db.deleteSong('hand')
      await db.deleteSong('official')
      await addChart('hand2', HAND, {
        id: 'title-amazing',
        ccliNumber: null,
        importSource: 'songselect',
      })
      await addChart('official2', OFFICIAL)
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect(await textOf('hand2')).to.equal(HAND)
      expect(detailsOf(await textOf('official2')).copyright).to.equal('Mine')
    })

    it('has no authority when both are from SongSelect, and gives only what is lacking', async () => {
      await addChart('official', OFFICIAL, { importSource: 'songselect' })
      await addChart('other', HAND, {
        id: 'title-amazing',
        ccliNumber: null,
        importSource: 'songselect',
      })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect(detailsOf(await textOf('other')).copyright).to.equal('Mine')
      expect(detailsOf(await textOf('official')).copyright).to.equal('2001 Thankyou')
      expect(detailsOf(await textOf('official')).tempo).to.equal('61 bpm')
    })

    it('does not change a detail that differs only in spacing or case', async () => {
      await addChart('official', OFFICIAL, { importSource: 'songselect' })
      const hand = '{title: Amazing}\n{copyright:  2001 THANKYOU }\n[E]x'
      await addChart('hand', hand, { id: 'title-amazing', ccliNumber: null })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect(detailsOf(await textOf('hand')).copyright).to.equal('2001 THANKYOU')
    })

    it('changes nothing when told not to, or when there is nothing to give', async () => {
      await addChart('official', OFFICIAL)
      await addChart('hand', HAND, { id: 'title-amazing', ccliNumber: null })
      await linkSong(db, 'title-amazing', 'ccli-1', '', { fillGaps: false })
      expect(await textOf('hand')).to.equal(HAND)
      expect(await textOf('official')).to.equal(OFFICIAL)

      await db.deleteSong('hand')
      await addChart('same', OFFICIAL, { id: 'title-same', ccliNumber: null })
      await linkSong(db, 'title-same', 'ccli-1')
      expect(await textOf('same')).to.equal(OFFICIAL)
    })

    it('skips a song with no chart', async () => {
      await add('official')
      await add('hand', { id: 'title-amazing', ccliNumber: null })
      await linkSong(db, 'title-amazing', 'ccli-1')
      expect((await get('hand')).variantOf).to.equal('official')
    })
  })
})
