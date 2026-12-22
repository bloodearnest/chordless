/** A song's structures in its info dialog (song-structures.ts): seeing them, choosing the default, editing one, removing it */
import { expect, fixture, html } from '@open-wc/testing'
import type { SongStructures } from '../src/components/song-structures.ts'
import '../src/components/song-structures.ts'
import { ChordlessDB } from '../src/js/db.ts'
import type { FormDocument } from '../src/js/song-form-document.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/space.ts'
import { makeSong } from './builders.ts'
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

const section = (id: string, name: string) => ({
  id,
  kind: name.toLowerCase(),
  name,
  words: true,
  chart: [],
  sheet: [],
})

const FORM: FormDocument = {
  v: 2,
  made: { chart: 'c', sheet: 's', by: 5 },
  sections: [section('v', 'Verse'), section('c', 'Chorus'), section('b', 'Bridge')],
  unplaced: [],
  structures: {
    sheet: { steps: ['v', 'c', 'v', 'c'], sure: false, why: ['ending-mark'] },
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

  const show = async (form: unknown = FORM) => {
    await db.saveSong(makeSong({ uuid: 'u1', id: 'ccli-1', title: 'Song', form: form as never }))
    const element = await fixture<SongStructures>(
      html`<song-structures .uuid=${'u1'} .db=${db}></song-structures>`
    )
    await element._load()
    await element.updateComplete
    return element
  }
  const root = (element: SongStructures) => must(element.shadowRoot)
  /** The editor's own shadow root, where a structure is being edited */
  const editor = (element: SongStructures) =>
    must(root(element).querySelector('structure-editor')?.shadowRoot)
  /** What a selector names: in the editor where it starts ".editor " */
  const find = <T extends Element>(element: SongStructures, selector: string) =>
    selector.startsWith('.editor ')
      ? editor(element).querySelector<T>(selector.slice('.editor '.length))
      : root(element).querySelector<T>(selector)
  /** Choose a structure's tab, where the selector names one */
  const choose = async (element: SongStructures, selector: string) => {
    const name = /^\[data-structure="(\w+)"\]/.exec(selector)?.[1]
    if (!name) return
    must(root(element).querySelector<HTMLButtonElement>(`[data-tab="${name}"]`)).click()
    await element.updateComplete
  }
  const click = async (element: SongStructures, selector: string) => {
    await choose(element, selector)
    must(find<HTMLButtonElement>(element, selector)).click()
    await root(element).querySelector('structure-editor')?.updateComplete
    await element.updateComplete
  }
  const stored = async () => (await db.getSong('u1'))?.form as unknown as FormDocument
  const steps = async (element: SongStructures, name: string) => {
    await choose(element, `[data-structure="${name}"]`)
    return [...root(element).querySelectorAll(`[data-structure="${name}"] .steps li`)].map(li =>
      [li.querySelector('.name')?.textContent, li.querySelector('.times')?.textContent]
        .filter(Boolean)
        .join(' ')
    )
  }

  it('is closed at first, saying the default structure in a line, and opens on the default’s tab', async () => {
    const element = await show()
    const details = must(root(element).querySelector('details'))
    expect(details.open).to.equal(false)
    expect(root(element).querySelector('summary .line')?.textContent).to.equal(
      'Verse · Chorus · Bridge'
    )
    expect(
      root(element).querySelector('[aria-selected="true"]')?.getAttribute('data-tab')
    ).to.equal('chart')
    expect(root(element).querySelectorAll('[role="tabpanel"]')).to.have.length(1)
  })

  it('shows each structure by its sections, the default marked, and why the sheet’s may be wrong', async () => {
    const element = await show()
    expect(await steps(element, 'sheet')).to.deep.equal(['Verse', 'Chorus', 'Verse', 'Chorus'])
    expect(root(element).querySelector('[data-structure="sheet"] .why')?.textContent).to.contain(
      '1st ending'
    )
    expect(await steps(element, 'chart')).to.deep.equal(['Verse', 'Chorus', 'Bridge'])
    expect(root(element).querySelector('[data-tab="chart"] .default')).to.exist
    expect(root(element).querySelector('[data-tab="sheet"]')?.textContent).to.contain(
      'SongSelect lead sheet'
    )
    expect(root(element).querySelector('[data-tab="chart"]')?.textContent).to.contain(
      'SongSelect ChordPro chart'
    )
  })

  it('opens on the first tab where the default names a structure the song has not', async () => {
    const element = await show({ ...FORM, default: { structure: 'edited', by: 'person' } })
    expect(
      root(element).querySelector('[aria-selected="true"]')?.getAttribute('data-tab')
    ).to.equal('sheet')
    expect(root(element).querySelector('summary .line')?.textContent).to.equal(
      'Verse · Chorus · Verse · Chorus'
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
    // (another structure is not chosen while one is edited)
    expect(
      must(root(element).querySelector<HTMLButtonElement>('[data-tab="sheet"]')).disabled
    ).to.equal(true)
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
      () => element._editing === null && !!root(element).querySelector('[data-structure="edited"]')
    )
    expect(await steps(element, 'edited')).to.deep.equal(['Verse ×2', 'Chorus ×3'])
    expect((await stored()).structures.edited?.steps).to.deep.equal(['v', 'v', 'c', 'c', 'c'])
    expect((await stored()).default).to.deep.equal({ structure: 'edited', by: 'person' })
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
    await waitUntil(() => !root(element).querySelector('[data-tab="edited"]'))
    expect((await stored()).default).to.deep.equal({ structure: 'chart', by: 'code' })
  })

  it('removes an edited one the code chose, and changes nothing of a song with no form', async () => {
    await show({
      ...FORM,
      structures: { ...FORM.structures, edited: { steps: ['c'] } },
      default: { structure: 'edited', by: 'code' },
    })
    const { changeSongForm } = await import('../src/js/song-utils.ts')
    const { withoutEdited } = await import('../src/js/song-structures.ts')
    await changeSongForm('u1', withoutEdited, db)
    expect((await stored()).default).to.deep.equal({ structure: 'chart', by: 'code' })
    await db.saveSong(makeSong({ uuid: 'u2', id: 'ccli-2', title: 'No form' }))
    expect(await changeSongForm('u2', withoutEdited, db)).to.equal(undefined)
    expect((await db.getSong('u2'))?.form).to.equal(undefined)
  })

  it('offers no changes to a member who may not change songs', async () => {
    await updateSpace(spaceId, { team: { id: 't1', role: 'reader', churchId: 'c1' } })
    const element = await show()
    expect(root(element).querySelector('.actions')).to.equal(null)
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
