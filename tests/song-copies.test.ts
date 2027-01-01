/**
 * A song goes from one place to another whole: into a backup and back, over the song it was, and into another space. Each way names a
 * song's fields for itself, and one that was forgotten was lost without a word. A field added to `SongRecord` or `ChordProRecord` does not
 * compile here until it is given a value, and then is lost by a way only if that way says so, and why.
 */
import { expect } from '@open-wc/testing'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { ChordProRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { createExport, importIntoSpace, readExport } from '../src/js/spaces/space-export.ts'
import { planReset, resetToExport } from '../src/js/spaces/space-restore.ts'
import { copySongs } from '../src/js/spaces/space-transfer.ts'
import { syncLibrarySongs } from '../src/js/sync/library-song-sync.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { useDevices } from './device-harness.ts'
import { must } from './must.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it } = window

suppressConsoleLogs()

const TEXT =
  '{title: Alpha}\n{artist: Ann}\n{key: G}\n{tempo: 80}\n{time: 4/4}\n{copyright: 2026 Ann}\n[G]Alpha, edited'
const BEFORE =
  '{title: Alpha}\n{artist: Ann}\n{key: G}\n{tempo: 80}\n{time: 4/4}\n{copyright: 2026 Ann}\n[G]Alpha'
const THEN = '2026-01-02T03:04:05.000Z'

/** The order a leader set, and what is around it in a form that the app does not work out here */
const formWith = (steps: string[]) => ({
  v: 3,
  made: { chart: 'c', sheet: null, by: 1 },
  sections: [],
  unplaced: [],
  structures: { sheet: null, chart: { steps: ['a'] }, edited: { steps } },
  default: { structure: 'edited', by: 'person' },
  split: null,
})

const SONG: Required<SongRecord> = {
  uuid: 'alpha',
  id: 'ccli-42',
  versionOf: null,
  isDefault: true,
  versionLabel: 'Acoustic',
  chordproFileId: 'chordpro-alpha',
  ccliNumber: '42',
  title: 'Alpha',
  titleNormalized: 'alpha',
  author: 'Ann',
  copyright: '2026 Ann',
  key: 'A',
  originalKey: 'G',
  tempo: 72,
  originalTempo: 80,
  time: '4/4',
  importDate: THEN,
  importUser: 'ann@example.com',
  importSource: 'songselect',
  sourceUrl: 'https://example.com/alpha',
  modifiedDate: THEN,
  contentHash: hashText(TEXT),
  licence: '123456',
  generator: 4,
  detection: { detector: 1 },
  form: formWith(['a', 'a']),
  deletedAt: null,
  deletionChange: 'change',
  version: 3,
  created: { at: THEN, by: 'Ann' },
  libraryHash: 'hash',
  libraryMetadataHash: 'metadata',
  libraryAttempts: [{ hash: 'hash', metadata: 'metadata' }],
  libraryClash: { kind: 'chart', version: 3, found: THEN },
  metadataChangedAt: THEN,
}

const CHART: Required<ChordProRecord> = {
  id: 'chordpro-alpha',
  content: TEXT,
  contentHash: hashText(TEXT),
  createdDate: THEN,
  modifiedDate: THEN,
  lastModified: 1,
  base: BEFORE,
  editedFrom: 'hash-of-before',
  unknown: { fork: { of: 'alpha' } },
}

const SHEET = { xml: '<score-partwise>edited</score-partwise>', base: '<score-partwise/>' }

/** Between this device and the library it is in: no part of the song */
const THE_LIBRARYS = {
  deletionChange: 'a deletion that this library has not been told of',
  version: 'the library’s',
  created: 'the library says',
  libraryHash: 'the library’s',
  libraryMetadataHash: 'the library’s',
  libraryAttempts: 'the library’s',
  libraryClash: 'the library’s',
  metadataChangedAt: 'for sync',
}
const NEW_RECORD = {
  uuid: 'a song of its own',
  chordproFileId: 'a chart of its own',
  modifiedDate: 'when it was copied',
}
const NEW_CHART = {
  id: 'a chart of its own',
  createdDate: 'when it was copied',
  modifiedDate: 'when it was copied',
  lastModified: 'no longer written',
  unknown: 'a newer app’s, for the library it is in',
}

type Lost<T> = Partial<Record<keyof T, string>>

/** The fields that are not as they were, but for those that are said to be lost */
function changed<T extends object>(was: T, is: T, lost: Lost<T>): string[] {
  return (Object.keys(was) as (keyof T & string)[]).filter(
    field =>
      !(field in lost) && JSON.stringify(was[field] ?? null) !== JSON.stringify(is[field] ?? null)
  )
}

async function expectWhole(
  db: ChordlessDB,
  uuid: string,
  lost: Lost<SongRecord>,
  lostOfChart: Lost<ChordProRecord>
) {
  const song = must(await db.getSong(uuid))
  const chart = must(await db.getChordPro(song.chordproFileId))
  expect(changed<SongRecord>(SONG, song, lost), 'of the song').to.deep.equal([])
  expect(changed<ChordProRecord>(CHART, chart, lostOfChart), 'of its chart').to.deep.equal([])
  const { xml, base } = must(await db.getScore(uuid))
  expect({ xml, base }, 'of its lead sheet').to.deep.equal(SHEET)
}

describe('A song that is copied, backed up or put back', () => {
  const { makeDevice } = useDevices()

  async function deviceWithSong(song: Partial<SongRecord> = {}) {
    const { db } = await makeDevice('phone')
    await db.saveChordPro(structuredClone(CHART))
    await db.saveSong({ ...structuredClone(SONG), ...song })
    await db.saveScore({ ...scoreRecord('alpha', SHEET.xml, 'G'), base: SHEET.base })
    return db
  }
  const fileOf = async (db: ChordlessDB) => readExport(await createExport(db, 'Space'))

  it('is whole when it is copied to another space', async () => {
    const source = await deviceWithSong()
    const { db } = await makeDevice('other')
    const copied = must((await copySongs(source, db, null)).get('alpha'))
    await expectWhole(db, copied, { ...THE_LIBRARYS, ...NEW_RECORD }, NEW_CHART)
  })

  it('is whole when a backup is imported', async () => {
    const file = await fileOf(await deviceWithSong())
    const { db } = await makeDevice('other')
    await importIntoSpace(file, db)
    const [added] = await db.getAllSongs()
    await expectWhole(db, added.uuid, { ...THE_LIBRARYS, ...NEW_RECORD }, NEW_CHART)
  })

  it('is whole when a space is put back to a backup that has it and the space does not', async () => {
    const file = await fileOf(await deviceWithSong())
    const { db } = await makeDevice('other')
    await resetToExport(file, db)
    const { uuid: _own, ...lost } = NEW_RECORD
    await expectWhole(db, 'alpha', { ...THE_LIBRARYS, ...lost }, NEW_CHART)
  })

  it('is whole when it is put back over the song as it was changed since', async () => {
    const db = await deviceWithSong()
    const file = await fileOf(db)
    // (everything the file is to put back is another here)
    await db.updateSong('alpha', song => {
      Object.assign(song, {
        title: 'Changed',
        titleNormalized: 'changed',
        key: 'C',
        tempo: 100,
        licence: '999',
        versionLabel: 'Changed',
        form: formWith(['b']),
        generator: null,
        detection: null,
      })
    })
    const { base: _base, editedFrom: _from, ...plain } = CHART
    await db.saveChordPro({ ...plain, content: BEFORE, contentHash: hashText(BEFORE) })

    await resetToExport(file, db)

    // (its place in the library stays the one it has here, and when it was changed is now)
    await expectWhole(
      db,
      'alpha',
      { modifiedDate: 'now', metadataChangedAt: 'now, for sync to send it' },
      { ...NEW_CHART, id: '' }
    )
    expect(must(await db.getSong('alpha')).chordproFileId).to.equal('chordpro-alpha')
    expect((await planReset(file, db)).songsSame, 'nothing is left to put back').to.equal(1)
  })

  describe('put back from a file that says less', () => {
    /** A file as it was made before it said the order a song is sung in, its licence and what an edited chart was */
    async function olderFile(db: ChordlessDB) {
      const file = await fileOf(db)
      file.edits.clear()
      for (const song of file.songs) {
        delete song.form
        delete song.licence
      }
      return file
    }

    it('finds nothing to put back in a song that is otherwise the same', async () => {
      const db = await deviceWithSong()
      const plan = await planReset(await olderFile(db), db)
      expect(plan.songsReplaced).to.deep.equal([])
      expect(plan.songsSame).to.equal(1)
    })

    it('leaves here what it does not say', async () => {
      const db = await deviceWithSong()
      const file = await olderFile(db)
      await db.updateSong('alpha', song => {
        song.title = 'Changed'
      })
      await resetToExport(file, db)
      await expectWhole(
        db,
        'alpha',
        { modifiedDate: 'now', metadataChangedAt: 'now, for sync to send it' },
        { ...NEW_CHART, id: '' }
      )
    })

    it('does not take a chart a person wrote for one made from the lead sheet that it replaces', async () => {
      const db = await deviceWithSong({ generator: null, detection: null })
      const file = await olderFile(db)
      const { base: _base, editedFrom: _from, ...plain } = CHART
      await db.saveChordPro({ ...plain, content: BEFORE, base: 'made', editedFrom: 'x' })
      await db.updateSong('alpha', song => {
        Object.assign(song, { generator: 9, detection: { detector: 2 } })
      })
      await resetToExport(file, db)
      const song = must(await db.getSong('alpha'))
      expect([song.generator, song.detection]).to.deep.equal([null, null])
      expect(await db.getChordPro('chordpro-alpha')).to.not.have.property('base')
    })
  })

  it('is given the order the file has where the song here has none, or one nobody chose', async () => {
    const db = await deviceWithSong()
    const file = await fileOf(db)
    const guessed = {
      ...formWith([]),
      structures: { sheet: null, chart: { steps: ['a'] }, edited: null },
      default: { structure: 'chart', by: 'code' },
    }
    for (const form of [null, guessed]) {
      await db.updateSong('alpha', song => {
        song.form = form
      })
      expect((await planReset(file, db)).songsReplaced).to.have.length(1)
      await resetToExport(file, db)
      expect(must(await db.getSong('alpha')).form).to.deep.equal(SONG.form)
    }
  })

  it('is not put back for a form that was only worked out again', async () => {
    const db = await deviceWithSong()
    const file = await fileOf(db)
    await db.updateSong('alpha', song => {
      song.form = { ...formWith(['a', 'a']), made: { chart: 'c', sheet: null, by: 2 } }
    })
    expect((await planReset(file, db)).songsSame).to.equal(1)
  })

  it('is read without its text before the edit when the file lists that and lacks it', async () => {
    const { readZip, writeZip } = await import('../src/js/utils/zip.ts')
    const zip = await readZip(await createExport(await deviceWithSong(), 'Space'))
    const kept = zip.entries.filter(entry => !entry.fileName.includes('before-edit'))
    expect(zip.entries.length - kept.length).to.equal(2)
    const files = await Promise.all(
      kept.map(async entry => ({ name: entry.fileName, data: await zip.read(entry) }))
    )
    const file = await readExport(await writeZip(files))
    expect(file.edits.size).to.equal(0)
    expect(file.songs).to.have.length(1)
    expect(file.scores.map(({ xml, base }) => [xml, base])).to.deep.equal([[SHEET.xml, undefined]])
  })

  it('is sent to its library as an edit of the song once it is put back, and is no clash', async () => {
    // (a song this device has not sent yet)
    const db = await deviceWithSong({
      version: null,
      libraryHash: null,
      libraryMetadataHash: null,
      libraryAttempts: undefined,
      libraryClash: undefined,
      deletionChange: undefined,
    })
    let library: Record<string, unknown> | null = null
    const sent: { baseVersion: number | null; title: unknown; form: unknown }[] = []
    const connection: WorkerConnection = {
      origin: 'https://example.test',
      async fetch(input, init) {
        if (String(input).endsWith('/song-creators')) return Response.json({ creators: [] })
        if (init?.method !== 'PUT') return Response.json({ songs: library ? [library] : [] })
        const { baseVersion, song, bundle } = JSON.parse(String(init.body))
        sent.push({ baseVersion, title: song.title, form: song.form })
        library = {
          ...song,
          songUuid: 'alpha',
          contentHash: await sha256Hex(JSON.stringify(bundle)),
          version: (baseVersion ?? 0) + 1,
          modifiedAt: THEN,
        }
        return Response.json({ song: library })
      },
    }
    await syncLibrarySongs('team', db, connection)
    const file = await fileOf(db)
    await db.updateSong('alpha', song => {
      Object.assign(song, { title: 'Changed', form: formWith(['b']), metadataChangedAt: THEN })
    })
    await syncLibrarySongs('team', db, connection)

    await resetToExport(file, db)
    await syncLibrarySongs('team', db, connection)

    expect(sent).to.deep.equal([
      { baseVersion: null, title: 'Alpha', form: SONG.form },
      { baseVersion: 1, title: 'Changed', form: formWith(['b']) },
      { baseVersion: 2, title: 'Alpha', form: SONG.form },
    ])
    expect((await db.getSong('alpha'))?.libraryClash).to.equal(undefined)
  })
})
