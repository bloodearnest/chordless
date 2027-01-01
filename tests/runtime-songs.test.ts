import { expect } from '@open-wc/testing'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { SetlistEntry, TempoInput } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { createSong, createVersion } from '../src/js/library/song-add.ts'
import { createSetlistSongModel } from '../src/js/library/song-model-factory.ts'
import {
  buildRuntimeSongs,
  parseTempoMetadata,
  type RuntimeSong,
} from '../src/js/setlist/runtime-songs.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, before } = window

describe('parseTempoMetadata', () => {
  const cases: [TempoInput, { bpm: number | null; tempoNote: string | null }][] = [
    [120, { bpm: 120, tempoNote: null }],
    ['96', { bpm: 96, tempoNote: null }],
    ['72.5', { bpm: 72.5, tempoNote: null }],
    ['60 (1/8)', { bpm: 60, tempoNote: '1/8' }],
    [' 80( 1/2 ) ', { bpm: 80, tempoNote: '1/2' }],
    [undefined, { bpm: null, tempoNote: null }],
    [null, { bpm: null, tempoNote: null }],
    ['', { bpm: null, tempoNote: null }],
    ['fast', { bpm: null, tempoNote: null }],
  ]
  for (const [raw, expected] of cases) {
    it(`${JSON.stringify(raw) ?? 'undefined'} is ${JSON.stringify(expected)}`, () => {
      expect(parseTempoMetadata(raw)).to.deep.equal(expected)
    })
  }
})

describe('buildRuntimeSongs', () => {
  let db
  let parser

  suppressConsoleLogs()

  before(async () => {
    db = await openDefaultSpace()
    parser = new ChordProParser()
  })

  /** Save a library song with the chart given, and return its id */
  async function addSong(
    chart,
    { tempo, key, versionLabel }: { tempo?: TempoInput; key?: string; versionLabel?: string } = {}
  ) {
    const unique = crypto.randomUUID()
    await db.saveChordPro({
      id: `chordpro-${unique}`,
      content: chart,
      contentHash: unique,
      lastModified: Date.now(),
    })
    await db.saveSong({
      uuid: `song-${unique}`,
      id: `title-${unique}`,
      title: 'A song',
      titleNormalized: unique,
      tempo,
      key,
      isDefault: true,
      versionLabel,
      chordproFileId: `chordpro-${unique}`,
      modifiedDate: new Date().toISOString(),
    })
    return `title-${unique}`
  }

  const build = (entries: Partial<SetlistEntry>[]) =>
    buildRuntimeSongs(makeSetlist({ songs: entries.map(entry => makeEntry(entry)) }), {
      db,
      parser,
    })
  const chart = (extra = '') =>
    `{title: Grace}\n{key: G}\n${extra}\n\n{comment: Verse 1}\n[G]Amazing [C]grace`

  it('parses the library song, in its own key when the setlist gives none', async () => {
    const songId = await addSong(chart())
    const [song] = await build([{ songId, order: 0 }])
    expect(song.title).to.equal('Grace')
    expect(song.originalKey).to.equal('G')
    expect(song.currentKey).to.equal('G')
    expect(song.songId).to.equal(songId)
    expect(song.songIndex).to.equal(0)
    expect(song.currentCapo).to.equal(0)
  })

  it('plays a deleted version at its original setlist position and labels it until restored', async () => {
    const name = `Grace ${crypto.randomUUID().slice(0, 8)}`
    const original = await createSong(`{title: ${name}}\n{key: G}\n[G]Original`)
    const version = await createVersion(
      original.uuid,
      'Alternate',
      `{title: ${name}}\n{key: G}\n[G]Alternate`
    )
    const entries = [{ songId: original.id, songUuid: version.uuid }]
    await db.setSongDeleted(version.uuid, true)
    await createSong(`{title: ${name}}\n{key: G}\n[G]Alternate`, { forceNew: true }, db).then(
      () => expect.fail('the exact chart should be restored from Deleted songs'),
      error => expect(error.message).to.contain('Restore it from the library')
    )
    const [archived] = await build(entries)
    expect(archived.title).to.equal(`${name} (Deleted)`)
    expect(archived.sourceText).to.contain('Alternate')
    expect((await db.getSongVersions(original.id)).map(song => song.uuid)).to.deep.equal([
      original.uuid,
    ])
    await db.setSongDeleted(version.uuid, false)
    const [restored] = await build(entries)
    expect(restored.title).to.equal(name)
  })

  it('plays the version the entry names, though it is not the default, and the default if it is not there', async () => {
    const title = `Versions ${crypto.randomUUID().slice(0, 8)}`
    const original = await createSong(`{title: ${title}}\n{key: D}\n[D]Original words`)
    const newday = await createVersion(
      original.uuid,
      'Newday',
      `{title: ${title}}\n{key: A}\n[A]Newday words`
    )
    const played = async (songUuid: string) => {
      const [song] = await build([{ songId: original.id, songUuid, order: 0 }])
      return song
    }
    const named = await played(newday.uuid)
    expect(named.versionLabel).to.equal('Newday')
    expect(named.originalKey).to.equal('A')
    expect(JSON.stringify(named.parsed)).to.include('Newday words')

    const other = await played(original.uuid)
    expect(other.originalKey).to.equal('D')
    expect(JSON.stringify(other.parsed)).to.include('Original words')

    // (a version that is not in the library: the song's default)
    expect((await played('not-here')).originalKey).to.equal('D')
  })

  it('carries what the detector found of the version it plays, and nothing for one that was not checked', async () => {
    const checked = await addSong(chart())
    const found = { detector: 1, key: true, sections: [{ label: 'Verse 1', differences: 1 }] }
    const record = await db.getSong(`song-${checked.replace('title-', '')}`)
    await db.saveSong({ ...record, detection: found })
    const [song] = await build([{ songId: checked, order: 0 }])
    expect(song.detection).to.deep.equal(found)
    const [plain] = await build([{ songId: await addSong(chart()), order: 0 }])
    expect(plain.detection).to.equal(undefined)
  })

  it("carries the song's version label, for the card to show", async () => {
    const songId = await addSong(chart(), { versionLabel: 'Simon, acoustic' })
    const [song] = await build([{ songId, order: 0 }])
    expect(song.versionLabel).to.equal('Simon, acoustic')
  })

  it('says where the version it plays is from, followed to what it was made from', async () => {
    const text = (words: string) => `{title: From ${name}}\n{key: G}\n[G]${words}`
    const name = crypto.randomUUID().slice(0, 8)
    const original = await createSong(text('Theirs'), { importSource: 'songselect' })
    const mine = await createVersion(original.uuid, 'Mine', text('Mine'))
    const own = await createSong(`{title: Own ${name}}\n[G]Own`, { importSource: 'file' })
    const songs = await build([
      { songId: original.id, songUuid: original.uuid, order: 0 },
      { songId: original.id, songUuid: mine.uuid, order: 1 },
      { songId: own.id, songUuid: own.uuid, order: 2 },
    ])
    expect(songs.map(({ badge }) => badge)).to.deep.equal(['songselect', 'based-on', null])
    expect(songs[0].importSource).to.equal('songselect')
  })

  it("transposes to the setlist's key, keeping the original", async () => {
    const songId = await addSong(chart())
    const [song] = await build([{ songId, key: 'A', order: 0 }])
    expect(song.originalKey).to.equal('G')
    expect(song.currentKey).to.equal('A')
    expect(song.parsed.metadata.key).to.equal('A')
    expect(song.metadata.key).to.equal('A')
    // [G]Amazing [C]grace, up a tone
    const chords = JSON.stringify(song.parsed)
    expect(chords).to.include('"A"')
    expect(chords).to.include('"D"')
  })

  it('gives the key the setlist asks for to a chart that has none', async () => {
    const songId = await addSong('{title: Grace}\n\n{comment: Verse 1}\n[G]Amazing [C]grace')
    const [song] = await build([{ songId, key: 'D', order: 0 }])
    expect(song.originalKey).to.equal(null)
    expect(song.parsed.metadata.key).to.equal('D')
    expect(JSON.stringify(song.parsed), 'the chords are as written').to.include('"G"')
  })

  it("falls back to the library song's key and tempo for an old setlist", async () => {
    const songId = await addSong(chart(), { key: 'A', tempo: 80 })
    const [song] = await build([{ songId, key: null, tempo: null, order: 0 }])
    expect(song.originalKey).to.equal('G')
    expect(song.currentKey).to.equal('A')
    expect(song.currentBPM).to.equal(80)
  })

  it("prefers the setlist's own key and tempo to the library song's", async () => {
    const songId = await addSong(chart(), { key: 'A', tempo: 80 })
    const [song] = await build([{ songId, key: 'C', tempo: 100, order: 0 }])
    expect(song.currentKey).to.equal('C')
    expect(song.currentBPM).to.equal(100)
  })

  it('keeps the place of a song that is not in the library, with what its entry says of it', async () => {
    const songId = await addSong(chart())
    const songs = await build([
      { songId: 'ccli-1', order: 0, title: 'Gone Missing', ccli: '1', key: 'D', tempo: 72 },
      { songId: 'title-older', order: 1 },
      { songId, order: 2 },
    ])
    expect(songs.map(({ title, missing = false }) => [title, missing])).to.deep.equal([
      ['Gone Missing', true],
      ['Song 2', true],
      ['Grace', false],
    ])
    expect(songs[0]).to.include({ ccliNumber: '1', currentKey: 'D', currentBPM: 72 })
    expect(songs[2].songId).to.equal(songId)
  })

  it('names a song with no title after its place in the setlist', async () => {
    const songId = await addSong('{key: C}\n\n[C]Words')
    const [song] = await build([{ songId, order: 3 }])
    expect(song.title).to.equal('Song 4')
  })

  describe('tempo, and the note it counts', () => {
    // [what happens, the chart's extra lines, the setlist's tempo, what the song gets]
    const cases: [
      string,
      string,
      number | undefined,
      { bpm: number | null; note: string; time?: string },
    ][] = [
      ["the setlist's tempo wins over the chart's", '{tempo: 72}', 90, { bpm: 90, note: '1/4' }],
      [
        "the chart's tempo is used when the setlist has none",
        '{tempo: 72}',
        undefined,
        { bpm: 72, note: '1/4' },
      ],
      ['there is no BPM when neither has a tempo', '', undefined, { bpm: null, note: '1/4' }],
      [
        '6/8 counts in eighths',
        '{tempo: 100}\n{time: 6/8}',
        undefined,
        { bpm: 100, note: '1/8', time: '6/8' },
      ],
      [
        'a note written with the tempo is kept',
        '{tempo: 60 (1/2)}',
        undefined,
        { bpm: 60, note: '1/2' },
      ],
    ]
    for (const [what, extra, tempo, expected] of cases) {
      it(what, async () => {
        const songId = await addSong(chart(extra))
        const [song] = await build([{ songId, tempo, order: 0 }])
        expect(song.currentBPM).to.equal(expected.bpm)
        expect(song.metadata.tempo).to.equal(expected.bpm)
        expect(song.metadata.tempoNote).to.equal(expected.note)
        if (expected.time) expect(song.metadata.timeSignature).to.equal(expected.time)
      })
    }
  })

  it('keeps the setlist entry, and the library song, for the models', async () => {
    const songId = await addSong(chart())
    const entry = makeEntry({ songId })
    const [song] = await buildRuntimeSongs(makeSetlist({ songs: [entry] }), {
      db,
      parser,
    })
    expect(song._setlistEntry).to.equal(entry)
    expect(must(song._canonicalSong).id).to.equal(songId)
  })
})

describe('createSetlistSongModel', () => {
  it('makes a model for a song with its own edits, which has no canonical song', () => {
    const parsed = new ChordProParser().parse('{title: Edited}\n{key: D}\n\n[D]Edited words')
    const entry = makeEntry({ songId: 'title-edited', songUuid: 'uuid-edited', key: 'D' })
    const runtimeSong = {
      title: 'Edited',
      parsed,
      songIndex: 0,
      originalKey: 'D',
      currentKey: 'E',
      currentCapo: 0,
      metadata: {},
    } as unknown as RuntimeSong

    const db = new ChordlessDB('unused')
    const model = createSetlistSongModel(runtimeSong, entry, null, 'setlist-1', db, 'org-1')

    expect(model.id).to.equal('title-edited')
    expect(model.uuid).to.equal('uuid-edited')
    expect(model.title).to.equal('Edited')
    expect(model.parsed).to.equal(parsed)
    expect(model.getOriginalKey()).to.equal('D')
    expect(model.getKey()).to.equal('D')
    expect(model.getCapo()).to.equal(0)
  })

  it('starts with nothing to save, whatever the page shows: a change to one thing writes no other', () => {
    const parsed = new ChordProParser().parse('{title: A}\n{key: G}\n\n[G]One')
    const entry = makeEntry({ songId: 'title-a', songUuid: 'uuid-a', key: 'G', tempo: 80 })
    const runtimeSong = {
      title: 'A',
      parsed,
      songIndex: 0,
      originalKey: 'G',
      currentKey: 'G',
      currentCapo: 3,
      currentBPM: 100,
      metadata: { tempo: 80 },
    } as unknown as RuntimeSong
    const model = createSetlistSongModel(
      runtimeSong,
      entry,
      null,
      'setlist-1',
      new ChordlessDB('unused'),
      'org-1'
    )
    expect(model.getTempo()).to.equal(80)
    expect(model.getCapo()).to.equal(0)
  })
})
