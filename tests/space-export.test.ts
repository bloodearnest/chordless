import { expect } from '@open-wc/testing'
import { GENERATOR_VERSION } from '../src/js/chart/derived-chart.ts'
import type { SharedChartCue } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { attachLeadSheet, pairOf } from '../src/js/library/derived-rows.ts'
import { addChart } from '../src/js/library/song-add.ts'
import { PAD_FILE_KEYS } from '../src/js/media/pad-keys.ts'
import {
  listPadSets,
  padSetSize,
  setPadSources,
  uploadPadSet,
} from '../src/js/media/pad-set-service.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { collectPersonalLayer, restorePersonalLayer } from '../src/js/spaces/personal-layer.ts'
import {
  createExport,
  exportFileName,
  importIntoSpace,
  importPadSets,
  readExport,
  readPadSetsForExport,
} from '../src/js/spaces/space-export.ts'
import { readZip, writeZip } from '../src/js/utils/zip.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { MemoryStorage, PERSONAL_PADS, padSources } from './memory-storage.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'
import { buildZip } from './zip.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const ALPHA = '{title: Alpha}\n{key: G}\n[G]Alpha line'
const ALPHA_EDITED = '{title: Alpha}\n{key: G}\n[G]Alpha line, edited'
const BETA = '{title: Beta}\n{key: D}\n[D]Beta line'
const ADD = { versionLabel: 'Original', importSource: 'test', makeDefault: 'first' } as const

describe('Exporting a space, and importing one', () => {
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

  /** A space with two songs (one with a second chart), and a setlist using them */
  async function fill() {
    const alpha = await addChart(source, ALPHA, ADD)
    await addChart(source, ALPHA_EDITED, { ...ADD, versionLabel: 'Edited', makeDefault: 'first' })
    const beta = await addChart(source, BETA, ADD)
    await source.saveSong({ ...beta, key: 'E' })
    const setlist = makeSetlist({
      id: 'set-1',
      date: '2026-10-25',
      name: 'Harvest',
      songs: [
        makeEntry({ order: 0, songId: alpha.id, songUuid: alpha.uuid, key: 'A', tempo: 100 }),
        makeEntry({ order: 1, songId: beta.id, songUuid: beta.uuid, key: 'E', tempo: 80 }),
      ],
    })
    await source.saveSetlist({
      ...setlist,
    })
    return { alpha, beta }
  }

  it('keeps the chart and its deletion state when importing a setlist that used it', async () => {
    const { beta } = await fill()
    await source.setSongDeleted(beta.uuid, true)
    const file = await readExport(await createExport(source, 'Grace Church'))
    await importIntoSpace(file, destination)
    const last = must(await destination.getSetlist('set-1')).songs[1]
    expect((await destination.getSong(last.songUuid))?.deletedAt).to.be.a('string')
    expect((await destination.getAllSongs()).map(song => song.title)).not.to.include('Beta')
  })

  it('makes a zip of the charts and setlists, with nothing of Drive in it', async () => {
    await fill()
    const zip = await readZip(await createExport(source, 'Grace Church'))
    const names = zip.entries.map(entry => entry.fileName)
    expect(names).to.include('manifest.json')
    expect(names).to.include('songs.json')
    expect(names.filter(name => name.startsWith('songs/') && name.endsWith('.cho'))).to.have.length(
      3
    )
    expect(names.filter(name => name.startsWith('setlists/'))).to.deep.equal([
      `setlists/2026-10-25-Harvest-set1.json`,
    ])
    expect(names.some(name => name.startsWith('pads/'))).to.equal(false)

    const everything = await Promise.all(
      zip.entries.map(async entry => new TextDecoder().decode(await zip.read(entry)))
    )
    const all = everything.join('\n')
    expect(all).to.not.contain('drive-1')
    expect(all).to.not.contain('bundleHash')
    expect(all).to.not.contain('fileRef')
  })

  it('reads a file from before January 2027, when a version was a variant and a cue an annotation', async () => {
    const { alpha } = await fill()
    const cues = [{ id: 'cue', anchor: { kind: 'song' } }] as unknown as SharedChartCue[]
    await source.updateSetlist('set-1', setlist => {
      setlist.songs[0].cues = cues
    })
    const zip = await readZip(await createExport(source, 'Grace Church'))
    const was = (text: string) =>
      text
        .replaceAll('"versionOf"', '"variantOf"')
        .replaceAll('"versionLabel"', '"variantLabel"')
        .replaceAll('"cues"', '"annotations"')
    const files = await Promise.all(
      zip.entries.map(async entry => {
        const data = new TextDecoder().decode(await zip.read(entry))
        return { name: entry.fileName, data: entry.fileName.endsWith('.json') ? was(data) : data }
      })
    )
    expect(must(files.find(each => each.name === 'songs.json')).data).to.contain('"variantLabel"')
    expect(must(files.find(each => each.name.startsWith('setlists/'))).data).to.contain(
      '"annotations"'
    )

    const read = await readExport(await writeZip(files, new Date()))
    expect(must(read.songs.find(each => each.uuid === alpha.uuid))).to.include({
      versionOf: null,
      versionLabel: 'Original',
    })
    await importIntoSpace(read, destination)
    const labels = (await destination.getAllSongs()).map(each => each.versionLabel)
    expect(labels.sort()).to.deep.equal(['Edited', 'Original', 'Original'])
    expect(must(await destination.getSetlist('set-1')).songs[0].cues).to.deep.equal(cues)
  })

  it('puts the people in the file, with nothing of this device in them', async () => {
    await fill()
    await source.savePeople([
      {
        id: 'ann',
        name: 'Ann Lee',
        emails: ['ann@example.com'],
        modifiedDate: '2026-10-19T00:00:00Z',
      },
    ])
    const zip = await readZip(await createExport(source, 'Grace Church'))
    const entry = must(zip.entries.find(each => each.fileName === 'people.json'))
    const people = JSON.parse(new TextDecoder().decode(await zip.read(entry)))
    expect(people.map((person: { name: string }) => person.name)).to.deep.equal(['Ann Lee'])
  })

  it('says in its manifest what it holds and where from', async () => {
    await fill()
    const exported = await readExport(
      await createExport(source, 'Grace Church', [], new Date('2026-10-19T21:00:00Z'))
    )
    expect(exported.manifest).to.deep.include({
      format: 'chordless-export',
      version: 2,
      space: 'Grace Church',
      created: '2026-10-19T21:00:00.000Z',
      counts: { songs: 3, setlists: 1, padSets: 0, scores: 0 },
    })
  })

  it('imports the charts, their versions and keys, and the setlist with its id and songs', async () => {
    await fill()
    const exported = await readExport(await createExport(source, 'Grace Church'))
    const report = await importIntoSpace(exported, destination)
    expect(report.songsAdded).to.equal(3)
    expect(report.setlistsAdded).to.equal(1)

    const songs = await destination.getAllSongs()
    expect(songs.map(song => song.title).sort()).to.deep.equal(['Alpha', 'Alpha', 'Beta'])
    expect(songs.filter(song => song.id === 'title-alpha' && song.isDefault)).to.have.length(1)
    expect(songs.find(song => song.title === 'Beta')?.key).to.equal('E')
    // (where the songs came from is kept; that they arrived by an import is not what a source is)
    expect(songs.every(song => song.importSource === 'test')).to.equal(true)

    const setlist = must(await destination.getSetlist('set-1'))
    expect(setlist.name).to.equal('Harvest')
    expect(setlist.songs.map(entry => entry.key)).to.deep.equal(['A', 'E'])
    for (const entry of setlist.songs) {
      expect(await destination.getSong(entry.songUuid), 'the song is in the space').to.not.equal(
        undefined
      )
    }
  })

  it('adds nothing the second time, and leaves what the space has', async () => {
    await fill()
    const exported = await readExport(await createExport(source, 'Grace Church'))
    await importIntoSpace(exported, destination)
    const again = await importIntoSpace(exported, destination)
    expect(again.songsAdded).to.equal(0)
    expect(again.songsSkipped).to.equal(3)
    expect(again.setlistsAdded).to.equal(0)
    expect(again.setlistsSkipped).to.equal(1)
    expect(await destination.getAllSongs()).to.have.length(3)
    expect(await destination.getAllSetlists()).to.have.length(1)

    // A setlist the space has under that id is left as it is
    await destination.saveSetlist({ ...must(await destination.getSetlist('set-1')), name: 'Mine' })
    await importIntoSpace(exported, destination)
    expect(must(await destination.getSetlist('set-1')).name).to.equal('Mine')
  })

  it('leaves out a setlist that was received by link or deleted', async () => {
    await fill()
    await source.saveSetlist(makeSetlist({ id: 'gone', deletedAt: '2026-10-01T00:00:00Z' }))
    await source.saveSetlist(
      makeSetlist({
        id: 'share-1',
        received: { key: 'k', etag: 'e', expires: '2026-11-01', setlistId: 's' } as never,
      })
    )
    const exported = await readExport(await createExport(source, 'Grace Church'))
    expect(exported.setlists.map(setlist => setlist.id)).to.deep.equal(['set-1'])
  })

  it('leaves out a chart whose text is missing, and imports a list that names one that is', async () => {
    await fill()
    await source.saveSong({ ...must((await source.getAllSongs())[0]), chordproFileId: 'nowhere' })
    const exported = await readExport(await createExport(source, 'Grace Church'))
    expect(exported.songs).to.have.length(2)

    // An export in memory whose list names a chart it does not hold: that chart is skipped
    const damaged = { ...exported, chordpro: new Map() }
    const report = await importIntoSpace(damaged, destination)
    expect(report.songsAdded).to.equal(0)
    expect(await destination.getAllSongs()).to.have.length(0)
  })

  describe('with lead sheets', () => {
    const SHEET = '<score-partwise>alpha</score-partwise>'

    /** A song with a sheet, one without, and a sheet whose song is gone */
    async function sheets() {
      const alpha = await addChart(source, ALPHA, ADD)
      await addChart(source, BETA, ADD)
      await source.saveScore(scoreRecord(alpha.uuid, SHEET, 'G'))
      await source.saveScore(scoreRecord('a-song-that-was-deleted', SHEET, 'G'))
      return alpha
    }

    it("puts each song's sheet in as plain MusicXML beside the charts, and says how many", async () => {
      await sheets()
      const blob = await createExport(source, 'Grace Church')
      const zip = await readZip(blob)
      const names = zip.entries.map(entry => entry.fileName)
      expect(names).to.include('scores.json')
      expect(names.filter(name => name.endsWith('.lead-sheet.musicxml'))).to.have.length(1)
      expect((await readExport(blob)).manifest.counts.scores).to.equal(1)
    })

    it('imports them onto the songs, which are new in the space, in the key they were written in', async () => {
      const alpha = await sheets()
      const exported = await readExport(await createExport(source, 'Grace Church'))
      expect(exported.scores.map(score => score.uuid)).to.deep.equal([alpha.uuid])

      const report = await importIntoSpace(exported, destination)

      expect(report.scoresAdded).to.equal(1)
      const [song] = (await destination.getAllSongs()).filter(each => each.title === 'Alpha')
      const there = must(await destination.getScore(must(song).uuid))
      expect(there.xml).to.equal(SHEET)
      expect(there.key).to.equal('G')
      expect(await destination.getAllScores()).to.have.length(1)
    })

    it('restores a generated chart as a version of its original song with its lead sheet', async () => {
      const original = await addChart(source, `${ALPHA}\nCCLI Song # 1234`, ADD)
      const detection = {
        detector: 1,
        generator: GENERATOR_VERSION,
        chart: 'chart-hash',
        sheet: 'sheet-hash',
        key: false,
        sections: [],
        sheetSections: [],
      }
      await attachLeadSheet(source, original, {
        musicxml: SHEET,
        derived: {
          generated: '[A]Alpha from its lead sheet',
          sheetKey: 'A',
          detection,
          proposal: 'two-rows',
        },
        range: null,
      })

      const exported = await readExport(await createExport(source, 'Grace Church'))
      await importIntoSpace(exported, destination)

      const songs = await destination.getAllSongs()
      expect(songs.map(song => song.id)).to.deep.equal(['ccli-1234', 'ccli-1234'])
      const imported = must(songs.find(song => song.isDefault))
      expect(imported.detection).to.deep.equal(detection)
      const version = must((await pairOf(destination, imported)).sheet)
      expect(version.ccliNumber).to.equal('1234')
      expect(version.generator).to.equal(GENERATOR_VERSION)
      expect((await destination.getScore(version.uuid))?.xml).to.equal(SHEET)
    })

    it('restores a song that is its lead sheet’s version, with the chart as a version of it', async () => {
      const text = `${ALPHA}\nCCLI Song # 1234`
      const original = await addChart(source, text, { ...ADD, importSource: 'songselect' })
      await attachLeadSheet(source, original, {
        musicxml: SHEET,
        derived: {
          generated: '[G]Alpha from its lead sheet',
          sheetKey: 'G',
          detection: null,
          proposal: 'one-row',
        },
        range: null,
      })

      const exported = await readExport(await createExport(source, 'Grace Church'))
      await importIntoSpace(exported, destination)

      const songs = await destination.getAllSongs()
      expect(songs).to.have.length(2)
      const { chart, sheet } = await pairOf(destination, must(songs.find(song => song.isDefault)))
      expect(sheet?.isDefault).to.equal(true)
      expect(chart?.versionOf).to.equal(sheet?.uuid)
      expect((await destination.getChordPro(must(chart).chordproFileId))?.content).to.equal(text)
      expect((await destination.getScore(must(sheet).uuid))?.xml).to.equal(SHEET)
      expect(await destination.getScore(must(chart).uuid)).to.equal(undefined)
    })

    it('adds none the second time, and replaces none the space has', async () => {
      await sheets()
      const exported = await readExport(await createExport(source, 'Grace Church'))
      await importIntoSpace(exported, destination)
      const [song] = (await destination.getAllSongs()).filter(each => each.title === 'Alpha')
      await destination.saveScore(
        scoreRecord(must(song).uuid, '<score-partwise>mine</score-partwise>', 'A')
      )

      const again = await importIntoSpace(exported, destination)

      expect(again.scoresAdded).to.equal(0)
      expect(must(await destination.getScore(must(song).uuid)).xml).to.contain('mine')
    })

    it('reads an export from before there were any, and one whose list names a file that is not there', async () => {
      await sheets()
      const blob = await createExport(source, 'Grace Church')
      const zip = await readZip(blob)
      const files = await Promise.all(
        zip.entries.map(async entry => ({ name: entry.fileName, data: await zip.read(entry) }))
      )

      const old = await readExport(
        await writeZip(
          files.filter(
            file => file.name !== 'scores.json' && !file.name.endsWith('.lead-sheet.musicxml')
          )
        )
      )
      expect(old.scores).to.deep.equal([])
      expect((await importIntoSpace(old, destination)).songsAdded).to.equal(2)

      const damaged = await readExport(
        await writeZip(files.filter(file => !file.name.endsWith('.lead-sheet.musicxml')))
      )
      expect(damaged.scores).to.deep.equal([])
    })
  })

  describe('with what the person keeps for themselves', () => {
    const keys = [
      'state-set-1',
      `song-prefs-${sourceId}`,
      'tuning',
      'use-nashville',
      'font_ui',
      'theme',
    ]
    const clear = () => {
      for (const key of keys) localStorage.removeItem(key)
    }
    beforeEach(clear)
    afterEach(clear)

    /** Set up what a person keeps, and the songs they added, beside `fill()` */
    async function keep() {
      const { alpha } = await fill()
      localStorage.setItem(
        'state-set-1',
        JSON.stringify({ v: 2, sections: { x: {} }, capos: { y: 2 } })
      )
      localStorage.setItem(`song-prefs-${sourceId}`, JSON.stringify({ [alpha.id]: { capo: 3 } }))
      localStorage.setItem('tuning', '-1')
      localStorage.setItem('use-nashville', '1')
      localStorage.setItem('font_ui', 'serif')
      localStorage.setItem('theme', 'dark')
      const setlist = must(await source.getSetlist('set-1'))
      await source.saveSetlist({
        ...setlist,
        songs: [
          ...setlist.songs,
          makeEntry({ order: 2, songId: 'mine', songUuid: 'mine-uuid', local: true }),
        ],
      })
    }

    it('is left out unless asked for, and so are the songs added for the person alone', async () => {
      await keep()
      const none = await readExport(await createExport(source, 'Grace Church'))
      expect(none.personal).to.equal(null)
      expect(none.manifest.personal).to.equal(undefined)
      const asked = await readExport(
        await createExport(source, 'Grace Church', [], new Date(), true)
      )
      expect(asked.manifest.personal).to.equal(true)
      expect(asked.setlists[0].songs.map(entry => entry.songId)).to.not.include('mine')
      // (and the device's own settings stay out)
      expect(Object.keys(must(asked.personal).preferences).sort()).to.deep.equal([
        'tuning',
        'use-nashville',
      ])
    })

    it('puts back what a person kept in a file from before January 2027', async () => {
      await keep()
      const cues = [{ id: 'mine' }] as unknown as SharedChartCue[]
      await source.updateSetlist('set-1', setlist => {
        must(setlist.songs.find(entry => entry.local)).cues = cues
      })
      const exported = await readExport(
        await createExport(source, 'Grace Church', [], new Date(), true)
      )
      const layer = must(exported.personal)
      const old = JSON.parse(JSON.stringify(layer).replaceAll('"cues"', '"annotations"'))
      old.setlists['set-1'].state = { v: 2, sections: {}, capos: {}, notes: { a: cues } }
      old.preferences.chart_colours_dark = '{"annotation_tint":"#445566"}'
      localStorage.clear()

      await importIntoSpace(exported, destination)
      await destination.updateSetlist('set-1', setlist => {
        setlist.songs = setlist.songs.filter(entry => !entry.local)
      })
      await restorePersonalLayer(old, destination)
      const there = must(await destination.getSetlist('set-1'))
      expect(must(there.songs.find(entry => entry.local)).cues).to.deep.equal(cues)
      expect(JSON.parse(must(localStorage.getItem('state-set-1')))).to.deep.equal({
        v: 2,
        sections: {},
        capos: {},
        cues: { a: cues },
      })
      expect(localStorage.getItem('chart_colours_dark')).to.equal('{"cue_tint":"#445566"}')
      localStorage.clear()
    })

    it('is put back where nothing is kept, and never over what is', async () => {
      await keep()
      const exported = await readExport(
        await createExport(source, 'Grace Church', [], new Date(), true)
      )
      await importIntoSpace(exported, destination)
      clear()
      localStorage.setItem('tuning', '0')

      const report = await restorePersonalLayer(must(exported.personal), destination)

      expect(report).to.deep.equal({ setlists: 1, songs: 1, preferences: 1 })
      expect(JSON.parse(localStorage.getItem('state-set-1') ?? '').capos).to.deep.equal({ y: 2 })
      expect(localStorage.getItem('tuning')).to.equal('0')
      expect(localStorage.getItem('use-nashville')).to.equal('1')
      expect(localStorage.getItem('font_ui')).to.equal(null)
      expect(localStorage.getItem('theme')).to.equal(null)
      expect(JSON.parse(localStorage.getItem(`song-prefs-${destinationId}`) ?? '')).to.deep.equal({
        'title-alpha': { capo: 3 },
      })
      const there = must(await destination.getSetlist('set-1'))
      expect(there.songs.map(entry => [entry.songId, Boolean(entry.local)])).to.deep.equal([
        [there.songs[0].songId, false],
        [there.songs[1].songId, false],
        ['mine', true],
      ])

      // again: nothing new
      localStorage.setItem('state-set-1', 'kept')
      const again = await restorePersonalLayer(must(exported.personal), destination)
      expect(again).to.deep.equal({ setlists: 0, songs: 0, preferences: 0 })
      expect(localStorage.getItem('state-set-1')).to.equal('kept')
      localStorage.removeItem(`song-prefs-${destinationId}`)
    })

    it('skips a setlist the space does not have, and a setting that is not the person’s', async () => {
      const report = await restorePersonalLayer(
        {
          setlists: { nowhere: { state: { v: 2 } } },
          songPrefs: {},
          preferences: { theme: 'dark', tuning: '2' },
        },
        destination
      )
      expect(report).to.deep.equal({ setlists: 0, songs: 0, preferences: 1 })
      expect(localStorage.getItem('state-nowhere')).to.equal(null)
      expect(localStorage.getItem('theme')).to.equal(null)
    })

    it('keeps the songs a person added even with no state, and skips unreadable state and a setlist that is gone', async () => {
      await keep()
      localStorage.removeItem('state-set-1')
      localStorage.setItem('state-broken', '{not json')
      try {
        const layer = must(await collectPersonalLayer(source, ['set-1', 'broken', 'gone']))
        expect(Object.keys(layer.setlists)).to.deep.equal(['set-1'])
        expect(layer.setlists['set-1']).to.not.have.property('state')
        expect(must(layer.setlists['set-1'].local).map(entry => entry.songId)).to.deep.equal([
          'mine',
        ])
      } finally {
        localStorage.removeItem('state-broken')
      }
    })

    it('has nothing to keep for a person who has set nothing, and reads a file whose list is broken', async () => {
      await fill()
      expect(await collectPersonalLayer(source, ['set-1'])).to.equal(null)
      const zip = await readZip(await createExport(source, 'Grace Church'))
      const files = await Promise.all(
        zip.entries.map(async entry => ({ name: entry.fileName, data: await zip.read(entry) }))
      )
      const broken = await writeZip([...files, { name: 'personal.json', data: 'not json' }])
      expect((await readExport(broken)).personal).to.equal(null)
    })
  })

  describe('the church an export may hold', () => {
    const church = {
      name: 'Grace Church',
      country: 'GB',
      city: 'York',
      postcode: null,
      ccliLicence: '123',
      teams: [{ id: 't1', name: 'Sunday', colour: '#d0661f', archived: false, people: ['m1'] }],
      members: [{ id: 'm1', name: 'Pat', email: 'pat@example.com', role: 'admin' as const }],
    }

    it('is kept in church.json, and read back, and an export made without one holds none', async () => {
      const without = await readExport(await createExport(source, 'Grace Church'))
      expect(without.church).to.equal(null)
      expect(without.manifest.church).to.equal(undefined)
      const zip = await readZip(
        await createExport(source, 'Grace Church', [], new Date(), false, church)
      )
      expect(zip.entries.map(entry => entry.fileName)).to.include('church.json')
      const read = await readExport(
        await createExport(source, 'Grace Church', [], new Date(), false, church)
      )
      expect(read.manifest.church).to.equal(true)
      expect(read.church).to.deep.equal(church)
    })

    it('is left out, and the rest read, when its file is broken', async () => {
      const zip = await readZip(
        await createExport(source, 'Grace Church', [], new Date(), false, church)
      )
      const files = await Promise.all(
        zip.entries
          .filter(entry => entry.fileName !== 'church.json')
          .map(async entry => ({ name: entry.fileName, data: await zip.read(entry) }))
      )
      const broken = await writeZip([...files, { name: 'church.json', data: 'not json' }])
      expect((await readExport(broken)).church).to.equal(null)
    })
  })

  it('names the file by the space and the day', () => {
    expect(exportFileName('Grace Church – Évry!', new Date('2026-10-19T21:00:00Z'))).to.equal(
      'chordless-export-Grace-Church-Evry-2026-10-19.zip'
    )
    expect(exportFileName('???', new Date('2026-10-19T21:00:00Z'))).to.equal(
      'chordless-export-untitled-2026-10-19.zip'
    )
  })

  describe('refuses a file that is not an export of this version', () => {
    const reason = async (blob: Blob) => {
      try {
        await readExport(blob)
      } catch (error) {
        return (error as Error).message
      }
      return null
    }
    const manifest = (changes: object = {}) => ({
      format: 'chordless-export',
      version: 2,
      created: 'x',
      space: 'S',
      counts: { songs: 0, setlists: 0, padSets: 0 },
      padSets: [],
      ...changes,
    })

    it('says so for something that is not a zip, or has no manifest', async () => {
      expect(await reason(new Blob(['hello']))).to.contain('not a ZIP file')
      expect(await reason(await writeZip([{ name: 'a.txt', data: 'x' }]))).to.contain(
        'manifest.json is missing'
      )
      expect(
        await reason(await writeZip([{ name: 'manifest.json', data: '{not json' }]))
      ).to.contain('manifest cannot be read')
    })

    it('says so for another kind of file, and for a newer version', async () => {
      const zip = (m: object) =>
        writeZip([
          { name: 'manifest.json', data: JSON.stringify(m) },
          { name: 'songs.json', data: '[]' },
        ])
      expect(await reason(await zip(manifest({ format: 'something-else' })))).to.contain(
        'not a Chordless export'
      )
      expect(await reason(await zip(manifest({ version: 3 })))).to.contain('newer Chordless')
      expect(await reason(await zip(manifest()))).to.equal(null)
    })

    it('says so for a chart the songs list names but the zip lacks', async () => {
      const blob = await writeZip([
        { name: 'manifest.json', data: JSON.stringify(manifest()) },
        { name: 'songs.json', data: JSON.stringify([{ file: 'songs/gone.cho' }]) },
      ])
      expect(await reason(blob)).to.contain('songs/gone.cho is missing')
    })
  })

  describe('with pad sets', () => {
    let storage: MemoryStorage
    const audioOf = (key: string) =>
      new Uint8Array([...new TextEncoder().encode(`audio:${key}`), 0, 255])
    const PAD_CACHE_NAME = 'padsets-cache-v1'

    beforeEach(() => {
      storage = new MemoryStorage()
      setPadSources(padSources(storage))
    })

    afterEach(async () => {
      setPadSources(null)
      await caches.delete(PAD_CACHE_NAME)
      localStorage.removeItem('padset-cache-state')
      localStorage.removeItem('padset-selection')
    })

    async function uploadSet(name: string) {
      const zip = await buildZip(
        PAD_FILE_KEYS.map(key => ({ name: `${name} - ${key}.mp3`, data: audioOf(key) })),
        `${name}.zip`
      )
      return uploadPadSet(zip, name, undefined, PERSONAL_PADS)
    }

    it('are left out unless asked for, and their size is known beforehand', async () => {
      await fill()
      const set = await uploadSet('Warm')
      expect(await padSetSize(set)).to.equal(
        PAD_FILE_KEYS.reduce((total, key) => total + audioOf(key).length, 0)
      )
      const zip = await readZip(await createExport(source, 'S'))
      expect(zip.entries.some(entry => entry.fileName.startsWith('pads/'))).to.equal(false)
    })

    it('are put in the zip when asked, and imported from it', async () => {
      await fill()
      const set = await uploadSet('Warm Pad')
      const blob = await createExport(source, 'S', await readPadSetsForExport([set]))
      const exported = await readExport(blob)
      expect(exported.manifest.counts.padSets).to.equal(1)
      expect(exported.manifest.padSets.map(each => each.name)).to.deep.equal(['Warm Pad'])
      const audio = await exported.padAudio(must(exported.manifest.padSets[0]).dir)
      expect([...audio.keys()].sort()).to.deep.equal([...PAD_FILE_KEYS].sort())

      // Gone from the storage, then imported from the export (only the sets asked for)
      storage = new MemoryStorage()
      setPadSources(padSources(storage))
      expect(await importPadSets(exported, ['Not in it'], PERSONAL_PADS)).to.deep.equal([])
      expect(await importPadSets(exported, ['Warm Pad'], PERSONAL_PADS)).to.deep.equal(['Warm Pad'])

      const imported = must((await listPadSets(true)).find(each => each.name === 'Warm Pad'))
      const files = await storage.pads.listFiles(imported.id)
      expect(files).to.have.length(PAD_FILE_KEYS.length)
      for (const file of files) {
        expect([...new Uint8Array(await storage.pads.read(file.ref))]).to.deep.equal([
          ...audioOf(must(file.padKey)),
        ])
      }
    })

    it('has a pad set with a pad missing in the zip imported as far as the set allows', async () => {
      const exported = await readExport(
        await createExport(source, 'S', [{ name: 'Short', audio: new Map([['C', audioOf('C')]]) }])
      )
      let message = ''
      try {
        await importPadSets(exported, ['Short'], PERSONAL_PADS)
      } catch (error) {
        message = (error as Error).message
      }
      expect(message).to.contain('Missing keys')
    })
  })
})
