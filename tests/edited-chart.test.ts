/**
 * Saving a chart a person edited as text (src/js/library/edited-chart.ts): an import is left as it was and gets a version, a version made this way
 * is changed itself, what is not a chart of the song is refused, and all of it can be undone.
 */
import { expect } from '@open-wc/testing'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import { formOf, songStructures, summaryOf, withEdited } from '../src/js/chart/song-structures.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { keepForm } from '../src/js/import/save-waiting.ts'
import { ChordSession } from '../src/js/library/chord-session.ts'
import {
  isEdited,
  problemWith,
  saveEdit,
  saveFix,
  saveOnSheet,
  saveTextFix,
  sheetToEdit,
  stepsOnto,
  textToEdit,
  undoFixes,
} from '../src/js/library/edited-chart.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { kindOf } from '../src/js/library/version-name.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { scoreRecord } from '../src/js/score/score-record.ts'
import { changeLine, type WordChange, wordsOfLine } from '../src/js/score/sheet-words.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const chart = (words = '[G]Amazing [C]grace', title = 'Amazing Grace') =>
  `{title: ${title}}\n{key: G}\n{ccli: 22025}\n\n{comment: Verse 1}\n${words}`

describe('an edited chart', () => {
  let db: ChordlessDB
  let dbName: string

  beforeEach(async () => {
    dbName = `edited-${crypto.randomUUID()}`
    db = new ChordlessDB(dbName)
    await db.init()
  })
  afterEach(async () => {
    must(db.db).close()
    await deleteDatabase(dbName)
  })

  const song = () => createSong(chart(), { importSource: 'songselect' }, db)
  const row = async (uuid: string) => must(await db.getSong(uuid))
  const text = async (uuid: string) =>
    must(await db.getChordPro((await row(uuid)).chordproFileId)).content
  const shown = async () => (await db.getSongVersions('ccli-22025')).map(({ uuid }) => uuid)
  const NEW = { label: 'Jazzy', byDefault: false, by: 'Jo' }

  describe('what a person is given', () => {
    it('is the chart, without the lines that say which part of the lead sheet a section is', () => {
      const made =
        '{comment: Verse 1}\n{x_chordless_part: 5/2}\n[G]Words\n\n{comment: Tag}\n{x_chordless_chords_only: yes}\n{x_chordless_part: 9}\n[C]Oh'
      expect(textToEdit(made)).to.equal(
        '{comment: Verse 1}\n[G]Words\n\n{comment: Tag}\n{x_chordless_chords_only: yes}\n[C]Oh'
      )
      expect(textToEdit(chart())).to.equal(chart())
    })
  })

  describe('what cannot be saved', () => {
    it('is a text with no words or chords, one of another song, or one with no key', async () => {
      const saved = await song()
      const problem = (edited: string) => problemWith(saved, chart(), edited)
      expect(problem(chart('[Em]Amazing [C]grace'))).to.equal(null)
      expect(problem('')).to.equal('empty')
      expect(
        problem('{title: Amazing Grace}\n{key: G}\n{ccli: 22025}\n{comment: Verse 1}')
      ).to.equal('empty')
      expect(problem(chart().replace('22025', '22026'))).to.equal('identity')
      expect(problem(chart('[G]Words', 'Another Song'))).to.equal('identity')
      expect(problem(chart().replace('{key: G}\n', ''))).to.equal('key')
      expect(problem(chart().replace('{key: G}', '{key: H}'))).to.equal('key')
      // (another key, or the title in other letters, is the same song)
      expect(problem(chart().replace('{key: G}', '{key: A}'))).to.equal(null)
      expect(problem(chart(undefined, 'AMAZING GRACE'))).to.equal(null)
      // (and lines that are taken out say nothing else: the song keeps its own)
      expect(problem(chart().replace('{ccli: 22025}\n', ''))).to.equal(null)
      // (a chart that never had a key needs none)
      expect(problemWith(saved, 'Just words', 'Other words')).to.equal(null)
    })
  })

  describe('of an import', () => {
    it('is a new version with its name, who made it and its structure, and the import is as it was', async () => {
      const from = await song()
      const edited = chart('[Em]Amazing [C]grace')
      const { song: saved } = await saveEdit(db, from.uuid, edited, NEW)
      expect(saved.uuid).to.not.equal(from.uuid)
      expect(saved).to.include({
        id: from.id,
        variantOf: from.uuid,
        variantLabel: 'Jazzy',
        isDefault: false,
        importUser: 'Jo',
      })
      expect(isEdited(saved)).to.equal(true)
      expect(await text(saved.uuid)).to.equal(edited)
      expect(must(formOf(saved.form)).sections.map(({ name }) => name)).to.deep.equal(['Verse 1'])
      expect(await text(from.uuid)).to.equal(chart())
      expect((await row(from.uuid)).isDefault).to.equal(true)
    })

    it('is of the same song, where the one it is made from has a CCLI number of its own', async () => {
      const from = await song()
      const arrangement = await createSong(
        chart('[D]Amazing').replace('22025', '99'),
        { importSource: 'songselect', id: from.id, forceNew: true, variantOf: from.uuid },
        db
      )
      expect(arrangement).to.include({ id: from.id, ccliNumber: '99' })
      const edited = chart('[Em]Amazing').replace('22025', '99')
      const { song: saved } = await saveEdit(db, arrangement.uuid, edited, NEW)
      expect(saved).to.include({ id: from.id, ccliNumber: '99', isDefault: false })
    })

    it('can be made the default, and undoing it hides the version and gives the default back', async () => {
      const from = await song()
      const { song: saved, undo } = await saveEdit(db, from.uuid, chart('[Em]Amazing'), {
        ...NEW,
        byDefault: true,
      })
      expect(saved.isDefault).to.equal(true)
      expect((await row(from.uuid)).isDefault).to.equal(false)
      expect(await undo()).to.equal(from.uuid)
      expect((await row(from.uuid)).isDefault).to.equal(true)
      expect(await shown()).to.deep.equal([from.uuid])
      // (its chart is still there, for a setlist that was given it meanwhile)
      expect(await text(saved.uuid)).to.contain('[Em]')
    })

    it('leaves the default alone when an undone version was not made it', async () => {
      const from = await song()
      const { undo } = await saveEdit(db, from.uuid, chart('[Em]Amazing'), NEW)
      await undo()
      expect((await row(from.uuid)).isDefault).to.equal(true)
      expect(await shown()).to.deep.equal([from.uuid])
    })
  })

  describe('of a version that was made by an edit', () => {
    it('changes that version, and undoing it gives back its text, its name and the default', async () => {
      const from = await song()
      const first = chart('[Em]Amazing [C]grace')
      const { song: mine } = await saveEdit(db, from.uuid, first, NEW)
      const again = await saveEdit(db, mine.uuid, chart('[Am]Amazing [D]grace'), {
        label: 'Jazzier',
        byDefault: true,
      })
      expect(again.song.uuid).to.equal(mine.uuid)
      expect(again.song).to.include({ variantLabel: 'Jazzier', isDefault: true })
      expect(await text(mine.uuid)).to.contain('[Am]')
      expect(await shown()).to.have.members([from.uuid, mine.uuid])

      expect(await again.undo()).to.equal(mine.uuid)
      expect(await text(mine.uuid)).to.equal(first)
      expect(await row(mine.uuid)).to.include({ variantLabel: 'Jazzy', isDefault: false })
      expect((await row(from.uuid)).isDefault).to.equal(true)
    })

    it('that is the default already stays so, and keeps its name when it is not changed', async () => {
      const from = await song()
      const choices = { ...NEW, byDefault: true }
      const { song: mine } = await saveEdit(db, from.uuid, chart('[Em]Amazing'), choices)
      const { undo } = await saveEdit(db, mine.uuid, chart('[Am]Amazing'), choices)
      await undo()
      expect(await row(mine.uuid)).to.include({ variantLabel: 'Jazzy', isDefault: true })
      expect(await text(mine.uuid)).to.contain('[Em]')
    })
  })

  describe('what was set for the song', () => {
    const PARTS =
      '{title: Amazing Grace}\n{key: G}\n{tempo: 80}\n\n{comment: Verse 1}\n[G]One\n\n{comment: Chorus}\n[C]Two'
    const order = async (uuid: string) => {
      const chosen = songStructures((await row(uuid)).form)?.structures.find(
        ({ isDefault }) => isDefault
      )
      return chosen && summaryOf(chosen.runs)
    }
    /** A song in the key and tempo the library gave it, with the order a leader set */
    async function setUp() {
      const from = await createSong(PARTS, { importSource: 'songselect' }, db)
      await keepForm(db, from, null)
      await db.updateSong(from.uuid, each => {
        const form = must(formOf(each.form))
        const [verse, chorus] = form.sections.map(({ chart: [part] }) => must(part).id)
        const steps = [verse, chorus, chorus] as string[]
        const edited = withEdited(form, steps, { at: 'then' })
        Object.assign(each, { key: 'A', tempo: 72, form: edited })
      })
      return from.uuid
    }

    it('stays with an edited chart: its key, tempo and the order it is sung in', async () => {
      const uuid = await setUp()
      expect(await order(uuid)).to.equal('Verse 1 · Chorus ×2')
      const { song: mine } = await saveEdit(db, uuid, PARTS.replace('One', 'Won'), NEW)
      expect(await row(mine.uuid)).to.include({ key: 'A', tempo: 72 })
      expect(await order(mine.uuid)).to.equal('Verse 1 · Chorus ×2')

      // Edited again, in place, and undone
      const again = await saveEdit(db, mine.uuid, PARTS.replace('One', '1'), NEW)
      expect(await row(mine.uuid)).to.include({ key: 'A', tempo: 72 })
      expect(await order(mine.uuid)).to.equal('Verse 1 · Chorus ×2')
      await again.undo()
      expect(await row(mine.uuid)).to.include({ key: 'A', tempo: 72 })
      expect(await order(mine.uuid)).to.equal('Verse 1 · Chorus ×2')
    })

    it('gives way to a key or a tempo that was edited', async () => {
      const text = PARTS.replace('{key: G}', '{key: D}').replace('80', '90')
      const { song: mine } = await saveEdit(db, await setUp(), text, NEW)
      expect(await row(mine.uuid)).to.include({ key: 'D', tempo: 90 })
    })

    it('follows a section that was renamed, and leaves out one that was taken out', async () => {
      const uuid = await setUp()
      const renamed = PARTS.replace('Chorus', 'Refrain')
      const { song: first } = await saveEdit(db, uuid, renamed, NEW)
      expect(await order(first.uuid)).to.equal('Verse 1 · Refrain ×2')
      const { song: second } = await saveEdit(
        db,
        uuid,
        PARTS.split('\n\n{comment: Chorus}')[0] as string,
        NEW
      )
      expect(await order(second.uuid)).to.equal('Verse 1')
    })

    it('is none where there is no form, or nothing of the order is left', async () => {
      const { form } = await row(await setUp())
      expect(stepsOnto(['x'], form, form)).to.equal(null)
      expect(stepsOnto(['x'], null, form)).to.equal(null)
    })
  })

  describe('chords changed on the lead sheet', () => {
    const SCORE = melodyOf(null, [
      measure(1, ['G4:2:Red', 'A4:2:sky'], {
        section: 'VERSE',
        chords: [
          [0, 'G'],
          [2, 'C'],
        ],
      }),
      measure(2, ['B4:4:night'], { section: 'CHORUS', chords: [[0, 'D']] }),
    ])
    const XML = writeMusicXml(SCORE)
    const TEXT = `{title: Amazing Grace}\n{key: G}\n{tempo: 72}\n\n${sheetChart(SCORE, null, { key: 'G' })}`
    const E_MINOR = { chords: [{ bar: 0, index: 0, to: 'Em' }], words: [] }

    /** A lead sheet's version beside the song's chart, as an import makes it */
    async function sheetVersion(importSource = 'songselect-lead-sheet') {
      const from = await song()
      const sheet = await createSong(
        TEXT,
        { importSource, forceNew: true, variantOf: from.uuid, ccliNumber: '22025' },
        db
      )
      await db.saveScore(scoreRecord(sheet.uuid, XML, 'G'))
      await keepForm(db, sheet, null)
      return row(sheet.uuid)
    }
    const xml = async (uuid: string) => (await db.getScore(uuid))?.xml

    it('are a new version with the lead sheet, and the import is as it was', async () => {
      const from = await sheetVersion()
      const { song: saved } = await saveOnSheet(db, from.uuid, E_MINOR, NEW)
      expect(saved).to.include({
        variantOf: from.uuid,
        variantLabel: 'Jazzy',
        importSource: 'edited-lead-sheet',
        importUser: 'Jo',
        isDefault: false,
      })
      expect(kindOf(saved)).to.equal(kindOf(from))
      expect(await text(saved.uuid)).to.equal(TEXT.replace('[G]', '[Em]'))
      expect(await xml(saved.uuid)).to.contain('<root-step>E</root-step>')
      expect(await text(from.uuid)).to.equal(TEXT)
      expect(await xml(from.uuid)).to.equal(XML)
    })

    it('keep the key, the tempo and the order that were set, and the sections as they are', async () => {
      const from = await sheetVersion()
      const ids = must(formOf(from.form)).sections.map(({ id }) => id)
      const steps = must(formOf(from.form)?.structures.sheet).steps.toReversed()
      await db.updateSong(from.uuid, stored => {
        stored.key = 'A'
        stored.tempo = 80
        const form = withEdited(must(formOf(stored.form)), steps, { at: '2026-12-28' })
        stored.form = form as unknown as Record<string, unknown>
      })
      const { song: saved } = await saveOnSheet(db, from.uuid, E_MINOR, NEW)
      expect(saved).to.include({ key: 'A', tempo: 80 })
      const form = must(formOf(saved.form))
      expect(form.sections.map(({ id }) => id)).to.deep.equal(ids)
      expect(must(form.structures.edited).steps).to.deep.equal(steps)
    })

    it('make no order a person’s that was only the sheet’s', async () => {
      const { song: saved } = await saveOnSheet(db, (await sheetVersion()).uuid, E_MINOR, NEW)
      expect(must(formOf(saved.form)).structures.edited).to.equal(null)
    })

    it('change the version itself when it was made this way, and undoing it gives back its sheet', async () => {
      const { song: first } = await saveOnSheet(db, (await sheetVersion()).uuid, E_MINOR, NEW)
      const before = [await text(first.uuid), await xml(first.uuid)]
      const { song: saved, undo } = await saveOnSheet(
        db,
        first.uuid,
        { chords: [{ bar: 1, index: 0, to: null }], words: [] },
        { ...NEW, label: 'Jazzier' }
      )
      expect(saved.uuid).to.equal(first.uuid)
      expect(saved.variantLabel).to.equal('Jazzier')
      expect(await text(first.uuid))
        .to.contain('[Em]Red')
        .and.not.contain('[D]')
      expect(await xml(first.uuid)).to.not.equal(before[1])
      expect(await undo()).to.equal(first.uuid)
      expect([await text(first.uuid), await xml(first.uuid)]).to.deep.equal(before)
      expect((await row(first.uuid)).variantLabel).to.equal('Jazzy')
    })

    it('stay on their sheet when the text of that version is edited: the text is a version with no sheet', async () => {
      const { song: jazzy } = await saveOnSheet(db, (await sheetVersion()).uuid, E_MINOR, NEW)
      const { song: saved } = await saveEdit(db, jazzy.uuid, chart('[Am]Red'), NEW)
      expect(saved.uuid).to.not.equal(jazzy.uuid)
      expect(await xml(saved.uuid)).to.equal(undefined)
      expect(await xml(jazzy.uuid)).to.contain('<root-step>E</root-step>')
    })

    it('can have words changed, and again in the version that made, laid out by the sheet of the one it was made from', async () => {
      const from = await sheetVersion()
      const put = async (uuid: string, to: string) => {
        const { traced } = must(await sheetToEdit(db, await row(uuid)))
        const { text: marked, places } = must(traced.change({ chords: [], words: [] }).words)
        const line = must(marked.split('\n').find(each => each.startsWith('['))).replace(
          /\[.*?\]/g,
          ''
        )
        const own = wordsOfLine(line, places)
        const typed = [to, ...own.slice(1).map(({ parts }) => parts.join('-'))].join(' ')
        const words = (changeLine(typed, own) as WordChange[]).flatMap(({ syllables }) => syllables)
        return (await saveOnSheet(db, uuid, { chords: [], words }, NEW)).song.uuid
      }
      const saved = await put(from.uuid, 'Blue')
      expect(await text(saved)).to.contain(']Blue')
      expect(await xml(saved)).to.contain('<text>Blue</text>')
      expect(await xml(from.uuid)).to.not.contain('<text>Blue</text>')
      expect(await put(saved, 'Green')).to.equal(saved)
      expect(await text(saved)).to.contain(']Green')
      // (without the sheet it was made from, its own is left to go by)
      await db.deleteScore(from.uuid)
      expect(await put(saved, 'Gold')).to.equal(saved)
      expect(await text(saved)).to.contain(']Gold')
    })

    describe('to put a mistake right', () => {
      const record = async (uuid: string) =>
        must(await db.getChordPro((await row(uuid)).chordproFileId))
      /** All that is stored of a song, but for when it was written */
      const all = async (uuid: string) => {
        const { modifiedDate: _at, metadataChangedAt: _changed, ...song } = await row(uuid)
        const { content, base, editedFrom } = await record(uuid)
        return { song, content, base, editedFrom, xml: await xml(uuid) }
      }

      it('are in the song itself, which keeps the chart from before and what was changed, and can be undone', async () => {
        const from = await sheetVersion()
        await db.updateSong(from.uuid, stored => {
          Object.assign(stored, { key: 'A', tempo: 80 })
        })
        const before = await all(from.uuid)
        const { song: fixed, undo } = await saveFix(db, from.uuid, E_MINOR)
        expect(fixed).to.include({
          uuid: from.uuid,
          key: 'A',
          tempo: 80,
          importSource: 'songselect-lead-sheet',
        })
        const after = await all(from.uuid)
        expect(after.content).to.equal(TEXT.replace('[G]', '[Em]'))
        expect([after.base, after.editedFrom]).to.deep.equal([TEXT, await sha256Hex(TEXT)])
        expect(must(readMusicXml(must(after.xml))).fixes?.chords).to.deep.equal([
          { bar: 0, index: 0, start: 0, from: 'G', to: 'Em' },
        ])
        expect(await db.getSongVersions(from.id)).to.have.length(2)
        await undo()
        expect(await all(from.uuid)).to.deep.equal(before)
      })

      it('can be added to, and all given back at once, which can be undone too', async () => {
        const from = await sheetVersion()
        const before = await all(from.uuid)
        await saveFix(db, from.uuid, E_MINOR)
        const session = must(await ChordSession.open(db, from.uuid))
        expect(session.count).to.equal(0)
        expect(session.shown.text).to.contain('[Em]Red')
        session.set({ bar: 1, index: 0 }, 'Bm')
        expect([session.count, session.lines.length]).to.deep.equal([1, 1])
        await session.fix()
        session.clear()
        const both = await all(from.uuid)
        expect(both.content).to.contain('[Em]Red').and.to.contain('[Bm]night')
        expect(both.base).to.equal(TEXT)

        const { undo } = await undoFixes(db, from.uuid)
        expect(await all(from.uuid)).to.deep.equal(before)
        await undo()
        expect(await all(from.uuid)).to.deep.equal(both)
      })

      it('are none once each is back as it was', async () => {
        const from = await sheetVersion()
        const before = await all(from.uuid)
        await saveFix(db, from.uuid, E_MINOR)
        const session = must(await ChordSession.open(db, from.uuid))
        session.set({ bar: 0, index: 0 }, 'G')
        expect(session.count).to.equal(1)
        await session.fix()
        session.clear()
        expect(await all(from.uuid)).to.deep.equal(before)
      })

      it('are in a version that is made of it, as its own', async () => {
        const from = await sheetVersion()
        await saveFix(db, from.uuid, E_MINOR)
        const session = must(await ChordSession.open(db, from.uuid))
        session.set({ bar: 1, index: 0 }, 'Bm')
        const { song: version } = await session.save(NEW)
        session.clear()
        const made = await all(version.uuid)
        expect(made.content).to.contain('[Em]Red').and.to.contain('[Bm]night')
        expect(made.base).to.equal(undefined)
        expect(must(readMusicXml(must(made.xml))).fixes).to.equal(undefined)
        expect(await ChordSession.open(db, version.uuid)).to.not.equal(null)
      })

      it('are of the text of a song that has no lead sheet, and can be given back', async () => {
        const { uuid } = await song()
        const { content } = await record(uuid)
        const right = content.replace('Amazing', 'Amazed')
        await saveTextFix(db, uuid, right)
        await saveTextFix(db, uuid, right.replace('[C]', '[Am]'))
        expect(await record(uuid)).to.include({
          content: right.replace('[C]', '[Am]'),
          base: content,
        })
        await undoFixes(db, uuid)
        expect((await record(uuid)).content).to.equal(content)
        expect(await record(uuid)).to.not.have.property('base')
        await saveTextFix(db, uuid, content)
        expect(await record(uuid)).to.not.have.property('base')
      })
    })

    it('cannot be changed where the chart was not made from its sheet, or either is not here', async () => {
      const from = await sheetVersion()
      expect(must(await sheetToEdit(db, from)).traced.chords).to.have.length(3)
      expect(await sheetToEdit(db, await row(must(from.variantOf)))).to.equal(null)
      expect(await sheetToEdit(db, { ...from, chordproFileId: 'gone' })).to.equal(null)
      await db.deleteScore(from.uuid)
      expect(await sheetToEdit(db, from)).to.equal(null)
      let said = ''
      await saveOnSheet(db, from.uuid, E_MINOR, NEW).catch(error => {
        said = String(error)
      })
      expect(said).to.contain('not on its lead sheet')
      expect(await db.getSongVersions('ccli-22025')).to.have.length(2)
    })
  })

  it('writes nothing when the song is not there', async () => {
    const error = await saveEdit(db, 'gone', chart(), NEW).catch(reason => reason)
    expect(String(error)).to.contain('Song not found')
    expect(await db.getAllSongs()).to.deep.equal([])
  })
})
