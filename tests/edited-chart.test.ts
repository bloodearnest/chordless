/**
 * Saving a chart a person edited as text (src/js/edited-chart.ts): an import is left as it was and gets a variant, a variant made this way
 * is changed itself, what is not a chart of the song is refused, and all of it can be undone.
 */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { isEdited, problemWith, saveEdit, stepsOnto, textToEdit } from '../src/js/edited-chart.ts'
import { keepForm } from '../src/js/save-waiting.ts'
import { formOf, songStructures, summaryOf, withEdited } from '../src/js/song-structures.ts'
import { createSong } from '../src/js/song-utils.ts'
import { must } from './must.ts'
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
  const shown = async () => (await db.getSongVariants('ccli-22025')).map(({ uuid }) => uuid)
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
    it('is a new variant with its name, who made it and its structure, and the import is as it was', async () => {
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

    it('can be made the default, and undoing it hides the variant and gives the default back', async () => {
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

    it('leaves the default alone when an undone variant was not made it', async () => {
      const from = await song()
      const { undo } = await saveEdit(db, from.uuid, chart('[Em]Amazing'), NEW)
      await undo()
      expect((await row(from.uuid)).isDefault).to.equal(true)
      expect(await shown()).to.deep.equal([from.uuid])
    })
  })

  describe('of a variant that was made by an edit', () => {
    it('changes that variant, and undoing it gives back its text, its name and the default', async () => {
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

  it('writes nothing when the song is not there', async () => {
    const error = await saveEdit(db, 'gone', chart(), NEW).catch(reason => reason)
    expect(String(error)).to.contain('Song not found')
    expect(await db.getAllSongs()).to.deep.equal([])
  })
})
