/** A song's structures in its info dialog (song-structures.ts): seeing them, choosing the default, editing one, removing it */
import { expect, fixture, html } from '@open-wc/testing'
import type { SongStructures } from '../src/components/song-structures.ts'
import '../src/components/song-structures.ts'
import type { FormDocument } from '../src/js/chart/song-form-document.ts'
import { libraryStructure } from '../src/js/chart/structure-viewer.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { makeFormSection, makeSong } from './builders.ts'
import { must } from './must.ts'
import {
  clearToasts,
  deleteDatabase,
  shownToast,
  suppressConsoleLogs,
  waitUntil,
} from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

/** One whose lead sheet leaves out the chart's Bridge, so both structures are offered */
const FORM: FormDocument = {
  v: 3,
  made: { chart: 'c', sheet: 's', by: 8 },
  sections: [
    makeFormSection('v', 'Verse', 0),
    makeFormSection('c', 'Chorus', 1),
    makeFormSection('b', 'Bridge', 2),
  ],
  unplaced: [],
  structures: {
    sheet: { steps: ['sv', 'sc', 'sv', 'sc'], sure: false, why: ['missing-section'] },
    chart: { steps: ['v', 'c', 'b'] },
    edited: null,
  },
  default: { structure: 'chart', by: 'code' },
  split: null,
}

describe('song-structures', () => {
  let spaceId: string
  let db: ChordlessDB

  beforeEach(async () => {
    spaceId = (await createSpace(`Structures ${crypto.randomUUID().slice(0, 8)}`)).id
    db = new ChordlessDB(spaceId)
    await db.init()
  })

  afterEach(async () => {
    clearToasts()
    db.db?.close()
    await deleteDatabase(spaceId)
    await deleteSpace(spaceId)
  })

  const show = async (form: unknown = FORM, editable = true) => {
    await db.saveSong(makeSong({ uuid: 'u1', id: 'ccli-1', title: 'Song', form: form as never }))
    const element = await fixture<SongStructures>(
      html`<song-structures .uuid=${'u1'} .db=${db} ?editable=${editable}></song-structures>`
    )
    await element._load()
    await element.updateComplete
    return element
  }
  const root = (element: SongStructures) => must(element.shadowRoot)
  /** The editor's own shadow root, where a structure is being edited */
  const editor = (element: SongStructures) =>
    must(root(element).querySelector('structure-editor')?.shadowRoot)
  /** The columns' own shadow root, where the structures and their sections are */
  const columns = (element: SongStructures) =>
    must(root(element).querySelector('structure-columns')?.shadowRoot)
  /**
   * What a selector names: in the editor where it starts ".editor "; a structure's own buttons where it starts
   * '[data-structure="…"] ' (they are the screen's, slotted under its column)
   */
  const find = <T extends Element>(element: SongStructures, selector: string) =>
    selector.startsWith('.editor ')
      ? editor(element).querySelector<T>(selector.slice('.editor '.length))
      : root(element).querySelector<T>(
          selector.replace(/^\[data-structure="(\w+)"\] /, '[data-actions="$1"] ')
        )
  const click = async (element: SongStructures, selector: string) => {
    must(find<HTMLButtonElement>(element, selector)).click()
    await root(element).querySelector('structure-editor')?.updateComplete
    await element.updateComplete
  }
  const stored = async () => (await db.getSong('u1'))?.form as unknown as FormDocument
  const steps = (element: SongStructures, name: string) =>
    [...columns(element).querySelectorAll(`[data-structure="${name}"] .steps li`)].map(li =>
      [li.querySelector('.name')?.textContent, li.querySelector('.times')?.textContent]
        .filter(Boolean)
        .join(' ')
    )

  it('is closed at first, saying the default structure in a line, and shows the structures it offers side by side', async () => {
    const element = await show()
    const details = must(root(element).querySelector('details'))
    expect(details.open).to.equal(false)
    expect(root(element).querySelector('summary .line')?.textContent).to.equal(
      'Verse · Chorus · Bridge'
    )
    expect(
      [...columns(element).querySelectorAll('[data-structure]')].map(column =>
        column.getAttribute('data-structure')
      )
    ).to.deep.equal(['sheet', 'chart'])
  })

  it('shows each structure by its sections, the default marked, and why the sheet’s may be wrong', async () => {
    const element = await show()
    expect(steps(element, 'sheet')).to.deep.equal(['VERSE', 'CHORUS', 'VERSE', 'CHORUS'])
    expect(columns(element).querySelector('[data-structure="sheet"] .why')?.textContent).to.contain(
      'leaves out a section'
    )
    expect(steps(element, 'chart')).to.deep.equal(['Verse', 'Chorus', 'Bridge'])
    expect(columns(element).querySelector('[data-structure="chart"] .default')).to.exist
    expect(columns(element).querySelector('[data-structure="sheet"] h4')?.textContent).to.contain(
      'SongSelect lead sheet'
    )
    expect(columns(element).querySelector('[data-structure="chart"] h4')?.textContent).to.contain(
      'Suggested from the chart'
    )
  })

  it('shows only the lead sheet’s, the default, where it has every section, even one that may be wrong', async () => {
    const element = await show({
      ...FORM,
      structures: {
        ...FORM.structures,
        sheet: { steps: ['sv', 'sc', 'sb'], sure: false, why: ['ending-mark'] },
      },
    })
    expect(root(element).querySelector('summary .line')?.textContent).to.equal(
      'VERSE · CHORUS · BRIDGE'
    )
    expect(columns(element).querySelectorAll('[data-structure]')).to.have.length(1)
    expect(columns(element).querySelector('[data-structure="sheet"] .default')).to.exist
    expect(columns(element).querySelector('[data-structure="sheet"] .why')?.textContent).to.contain(
      '1st ending'
    )
  })

  it('says the code’s choice in its line where the default names a structure the song has not', async () => {
    const element = await show({ ...FORM, default: { structure: 'edited', by: 'person' } })
    expect(root(element).querySelector('summary .line')?.textContent).to.equal(
      'Verse · Chorus · Bridge'
    )
  })

  it('shows nothing for a song with no form', async () => {
    const element = await show(null)
    expect(root(element).querySelector('details')).to.equal(null)
  })

  it('makes another the default, as a person’s choice', async () => {
    const element = await show()
    await click(element, '[data-structure="sheet"] .use')
    await waitUntil(async () => (await stored()).default.structure === 'sheet')
    expect((await stored()).default).to.deep.equal({ structure: 'sheet', by: 'person' })
  })

  it('edits one: moves, takes out, adds and repeats sections, and saves it as the edited one, which is then used', async () => {
    const element = await show()
    await click(element, '[data-structure="chart"] .edit')
    // (the one edited alone is shown)
    expect(columns(element).querySelectorAll('[data-structure]')).to.have.length(1)
    const rows = () =>
      [...editor(element).querySelectorAll('li')].map(
        row =>
          `${row.querySelector('.name')?.textContent} ${row.querySelector('.times')?.textContent}`
      )
    expect(rows()).to.deep.equal(['Verse ×1', 'Chorus ×1', 'Bridge ×1'])
    await click(element, '.editor li:nth-child(2) .up')
    expect(rows()).to.deep.equal(['Chorus ×1', 'Verse ×1', 'Bridge ×1'])
    await click(element, '.editor li:nth-child(1) .down')
    await click(element, '.editor li:nth-child(3) .take-out')
    expect(rows()).to.deep.equal(['Verse ×1', 'Chorus ×1'])
    // (sung once more, and once fewer, never fewer than once)
    await click(element, '.editor li:nth-child(2) .more')
    await click(element, '.editor li:nth-child(2) .more')
    await click(element, '.editor li:nth-child(2) .fewer')
    expect(rows()).to.deep.equal(['Verse ×1', 'Chorus ×2'])
    expect(
      must(find<HTMLButtonElement>(element, '.editor li:nth-child(1) .fewer')).disabled
    ).to.equal(true)
    // (a section added after itself is sung once more)
    const add = must(find<HTMLSelectElement>(element, '.editor .add'))
    add.value = 'c'
    add.dispatchEvent(new Event('change'))
    await element.updateComplete
    expect([rows(), add.value]).to.deep.equal([['Verse ×1', 'Chorus ×3'], ''])
    add.value = 'v'
    add.dispatchEvent(new Event('change'))
    await element.updateComplete
    // (moved next to another of it, they are one)
    await click(element, '.editor li:nth-child(3) .up')
    expect(rows()).to.deep.equal(['Verse ×2', 'Chorus ×3'])
    await click(element, '.editor .save')
    await waitUntil(
      () =>
        element._editing === null && !!columns(element).querySelector('[data-structure="edited"]')
    )
    expect(steps(element, 'edited')).to.deep.equal(['Verse ×2', 'Chorus ×3'])
    expect((await stored()).structures.edited?.steps).to.deep.equal(['v', 'v', 'c', 'c', 'c'])
    expect((await stored()).default).to.deep.equal({ structure: 'edited', by: 'person' })
  })

  it('takes the order suggested from the chart as right when it is saved as it is, so that setlists list it', async () => {
    const guessed = { ...FORM, structures: { ...FORM.structures, sheet: null } }
    const element = await show(guessed)
    expect(libraryStructure(await stored())).to.equal(undefined)
    await click(element, '[data-structure="chart"] .edit')
    await click(element, '.editor .save')
    await waitUntil(async () => Boolean((await stored()).structures.edited))
    expect(libraryStructure(await stored())?.steps).to.deep.equal(['v', 'c', 'b'])
  })

  it('will not save one with no section, and leaves it as it was when cancelled', async () => {
    const element = await show()
    await click(element, '[data-structure="sheet"] .edit')
    for (let left = 4; left > 0; left--) await click(element, '.editor li .take-out')
    expect(find(element, '.editor .why')).to.exist
    expect(must(find<HTMLButtonElement>(element, '.editor .save')).disabled).to.equal(true)
    // (choosing no section adds none)
    must(find<HTMLSelectElement>(element, '.editor .add')).dispatchEvent(new Event('change'))
    await click(element, '.editor .cancel')
    expect(root(element).querySelector('structure-editor')).to.equal(null)
    expect((await stored()).structures.edited).to.equal(null)
  })

  it('removes the edited one, and the default goes back to the code’s choice', async () => {
    const element = await show({
      ...FORM,
      structures: { ...FORM.structures, edited: { steps: ['c'] } },
      default: { structure: 'edited', by: 'person' },
    })
    await click(element, '[data-structure="edited"] .remove')
    await waitUntil(() => !columns(element).querySelector('[data-structure="edited"]'))
    expect((await stored()).default).to.deep.equal({ structure: 'chart', by: 'code' })
  })

  it('removes an edited one the code chose, and changes nothing of a song with no form', async () => {
    await show({
      ...FORM,
      structures: { ...FORM.structures, edited: { steps: ['c'] } },
      default: { structure: 'edited', by: 'code' },
    })
    const { changeSongForm } = await import('../src/js/library/song-change.ts')
    const { withoutEdited } = await import('../src/js/chart/song-structures.ts')
    await changeSongForm('u1', withoutEdited, db)
    expect((await stored()).default).to.deep.equal({ structure: 'chart', by: 'code' })
    await db.saveSong(makeSong({ uuid: 'u2', id: 'ccli-2', title: 'No form' }))
    expect(await changeSongForm('u2', withoutEdited, db)).to.equal(undefined)
    expect((await db.getSong('u2'))?.form).to.equal(undefined)
  })

  it('offers no changes from a setlist: they are the library’s, and a setlist keeps its own', async () => {
    const element = await show(FORM, false)
    expect(root(element).querySelector('.actions')).to.equal(null)
    // (the structures are still shown)
    expect(steps(element, 'chart')).to.deep.equal(['Verse', 'Chorus', 'Bridge'])
  })

  it('offers no changes to a member who may not change songs', async () => {
    await updateSpace(spaceId, { team: { id: 't1', role: 'reader', churchId: 'c1' } })
    const element = await show()
    expect(root(element).querySelector('.actions')).to.equal(null)
  })

  it('says first that it changes the song in the library, and for whom, to those who may', async () => {
    const note = (element: SongStructures) =>
      root(element).querySelector('.library')?.textContent?.trim()
    const mine = await show()
    expect(note(mine)).to.contain('changes the song in your library.')
    expect(await show(FORM, false).then(note), 'from a setlist').to.equal(undefined)
    await click(mine, '[data-structure="chart"] .edit')
    expect(find(mine, '.editor .save')?.textContent).to.equal('Save to library')

    const team = { id: 't1', role: 'writer', churchId: 'c1', churchName: 'St Mark’s' } as const
    await updateSpace(spaceId, { team })
    expect(note(await show())).to.contain('for everyone in St Mark’s.')
    // (a church whose name this device has not been told: the team’s)
    await updateSpace(spaceId, { team: { ...team, churchName: undefined } })
    expect(note(await show())).to.contain('for everyone in Structures ')
  })

  it('goes back to how it was, after each change, and is then as it was', async () => {
    const edited = { ...FORM.structures, edited: { steps: ['c'] } }
    const form = { ...FORM, structures: edited, default: { structure: 'edited', by: 'person' } }
    for (const change of ['[data-structure="sheet"] .use', '[data-structure="edited"] .remove']) {
      const element = await show(form)
      const undo = () => find<HTMLButtonElement>(element, '.changed .undo')
      expect(undo(), 'nothing to undo yet').to.equal(null)
      await click(element, change)
      await waitUntil(undo, 'the way back')
      expect((await stored()).default).to.not.deep.equal(form.default)
      expect(root(element).querySelector('.changed')?.textContent).to.contain(
        'Changed in the library.'
      )
      must(undo()).click()
      await waitUntil(() => !undo(), 'it to be undone')
      expect(await stored()).to.deep.equal(form)
    }
  })

  it('offers no way back once another song is shown', async () => {
    const element = await show()
    await click(element, '[data-structure="sheet"] .use')
    await waitUntil(() => find(element, '.changed .undo'), 'the way back')
    await db.saveSong(makeSong({ uuid: 'u2', id: 'ccli-2', title: 'Another', form: FORM as never }))
    element.uuid = 'u2'
    await element.updateComplete
    expect(find(element, '.changed .undo')).to.equal(null)
  })

  it('says so when the structure could not be saved, and offers to try again', async () => {
    const element = await show()
    const failing = db.updateSong.bind(db)
    db.updateSong = async () => {
      throw new Error('disk full')
    }
    await click(element, '[data-structure="sheet"] .use')
    await waitUntil(() => shownToast() !== null)
    expect(shownToast()?.message).to.contain('save the structure')
    db.updateSong = failing
    // (Try again saves it)
    must(shownToast()?.action).run()
    await waitUntil(async () => (await stored()).default.structure === 'sheet')
  })
})
