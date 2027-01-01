/**
 * The steps of importing a song that waits (src/components/import-steps.ts), over real libraries on this device: what is shown before
 * anything is saved, and what is in the library after. The Worker's calls are stood in for.
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { ImportSteps } from '../src/components/import-steps.ts'
import '../src/components/import-steps.ts'
import type { NameSections } from '../src/components/name-sections.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import {
  type StructureEditor,
  StructureEditorChangeEvent,
} from '../src/components/structure-editor.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import { formDocument } from '../src/js/chart/song-form-document.ts'
import { formOf, songStructures, summaryOf } from '../src/js/chart/song-structures.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { markedFromPdf } from '../src/js/import/pdf-chart.ts'
import { previewImport } from '../src/js/import/preview-import.ts'
import {
  lookAt,
  nothingAsked,
  saveWaiting,
  stepsIn,
  suggestedFor,
} from '../src/js/import/save-waiting.ts'
import { savedSongsUrl } from '../src/js/import/saved-songs.ts'
import type { WaitingImport } from '../src/js/import/song-imports.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/spaces/default-space.ts'
import { createSpace, deleteSpace, getSpaceById } from '../src/js/spaces/space.ts'
import { UserError } from '../src/js/utils/errors.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { CHORUS, chartText, own, sheetOf, VERSE, waiting } from './waiting-songs.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('import-steps', () => {
  let before: string | null
  let spaces: string[]
  let db: ChordlessDB
  let visited: string[]

  beforeEach(async () => {
    before = getDefaultSpaceId()
    const space = await createSpace(`Steps ${crypto.randomUUID().slice(0, 8)}`)
    spaces = [space.id]
    setDefaultSpaceId(space.id)
    db = await openSpace(space.id)
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    } as never)
  })

  afterEach(async () => {
    setRouter(null as never)
    for (const id of spaces) await deleteSpace(id)
    setDefaultSpaceId(before)
    await clearToasts()
  })

  /** The steps of a song, once it is read */
  async function steps(whole: WaitingImport, from: { emailId?: string; spaceId?: string } = {}) {
    const element = document.createElement('import-steps') as ImportSteps
    const removed: string[] = []
    const kept: [string, unknown][][] = []
    element.api = {
      get: async () => whole,
      remove: async id => {
        removed.push(id)
      },
    }
    element.keep = async (_space, pdfs) => {
      kept.push([...pdfs])
    }
    element.importId = whole.import.id
    Object.assign(element, from)
    await fixture(html`<div style="height: 600px; display: flex">${element}</div>`)
    await waitUntil(() => element._preview || element._failed, 'The song was not read')
    await element.updateComplete
    const root = must(element.shadowRoot)
    const $ = (selector: string) => must(root.querySelector<HTMLElement>(selector))
    const press = async (selector: string) => {
      $(selector).click()
      await element.updateComplete
    }
    const choose = async (value: string) => {
      ;($(`input[value="${value}"]`) as HTMLInputElement).click()
      await element.updateComplete
    }
    return {
      element,
      removed,
      kept,
      $,
      press,
      choose,
      has: (selector: string) => root.querySelector(selector) !== null,
      step: () => $('.body').dataset.step,
      text: () => must(root.textContent).replace(/\s+/g, ' '),
      /** Press Save, or the way past the checks, and wait until it goes on */
      save: async (button = '.next') => {
        const from = visited.length
        $(button).click()
        await waitUntil(() => visited.length > from, 'It was not saved')
        await waitUntil(() => removed.length || shownToast())
      },
    }
  }

  const songs = async () =>
    (await db.getAllSongs()).sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  /** The address that asks whether a song is to go in a setlist, in its own key */
  const askedOf = (uuid: string) =>
    savedSongsUrl({ spaceId: must(spaces[0]), songs: [{ uuid, key: 'C' }] })
  const structureOf = (song: { form?: unknown }) => {
    const shown = songStructures(song.form)?.structures.find(({ isDefault }) => isDefault)
    return shown && `${shown.name}: ${summaryOf(shown.runs)}`
  }

  // ---- a chart from a PDF ----

  const fromPdf = (title: string, text = chartText(title), unsure: string[] = []) =>
    own(title, markedFromPdf(text, unsure))
  /** A song of the library, by its chart */
  const have = (title: string, text = chartText(title)) =>
    createSong(text, { title, importSource: 'songselect' }, db)

  it('suggests the library’s song for a PDF with the same chords, and goes on to a setlist', async () => {
    const mine = await have('Holy')
    // (it is called by its first line, and is found by its words)
    const { step, text, element, removed, press } = await steps(fromPdf('Holy is the Lord (Holy)'))
    expect(step()).to.equal('known')
    expect(text()).to.contain('You already have Holy ')
    expect(text()).to.contain(
      'Its chords are the same as yours. We suggest using the one you have.'
    )
    expect(element._known).to.equal('skip')
    await press('.next')
    await waitUntil(() => visited.length, 'It did not go on')
    expect(visited).to.deep.equal([askedOf(mine.uuid)])
    expect(removed).to.have.length(1)
    expect(await songs()).to.have.length(1)
  })

  it('says which chords differ, and any choice can be made', async () => {
    const mine = await have('Holy')
    const { text, element, choose, press, save } = await steps(
      fromPdf('Holy', chartText('Holy', { chord: 'Bb' }))
    )
    expect(text()).to.contain('One chord is not the same as yours: Bb on “Holy”.')
    expect(element._known).to.equal('skip')
    await choose('both')
    await press('.next')
    expect(text()).to.contain('Does Holy look right?')
    await save('.skip')
    const [first, second] = await songs()
    expect(first?.uuid, 'the default is not changed').to.equal(mine.uuid)
    expect(first?.isDefault).to.equal(true)
    expect(second?.id).to.equal(first?.id)
    expect((await db.getChordPro(second?.chordproFileId as string))?.content).not.to.contain(
      'x_chordless'
    )
  })

  it('suggests a version for a PDF with four other chords, and lists the first few', async () => {
    await have('Holy')
    const words = VERSE.split(' ')
    const other = ['Bb', 'F#', 'Eb', 'G#', 'C#m', 'Bbm', 'F#m'].map(
      (c, i) => `[${c}]${words[i] ?? ''}`
    )
    const { text, element } = await steps(
      fromPdf('Holy', chartText('Holy').replace(`[C]${VERSE}`, other.join(' ')))
    )
    expect(element._known).to.equal('both')
    expect(text()).to.contain('7 chords are not the same as yours')
    expect(text()).to.contain('and 1 more.')
    expect(text()).to.contain('we suggest keeping both')
  })

  it('suggests a version for a PDF with mostly other words, and says how many', async () => {
    await have('Holy')
    const verses =
      '{title: Holy}\n{comment: Verse 1}\n[C]Nothing like the other\n[C]Not in any line'
    const { text, element, has } = await steps(fromPdf('Holy', verses))
    expect(element._known).to.equal('both')
    expect(text()).to.contain('2 of its 2 lines have words that yours does not.')
    expect(text()).not.to.contain('Its chords are the same')
    expect(has('input[value="separate"]'), 'it may be another song').to.equal(true)
  })

  it('shows the lines of a PDF that were hard to read', async () => {
    const { step, $ } = await steps(
      fromPdf('New One', `${chartText('New One')}G C hold D\n`, ['G C hold D'])
    )
    expect(step()).to.equal('song')
    expect($('.unsure').textContent).to.contain('G C hold D')
  })

  it('needs no lead sheet for SongSelect’s PDF of a song the library has with it', async () => {
    const whole = waiting(
      'Holy',
      { chordpro: markedFromPdf(chartText('Holy'), []), musicxml: null },
      { sheet: null, chart: { key: 'C', name: 'Holy.pdf' } }
    )
    await have('Holy')
    const without = await steps(whole)
    expect(without.element._failed).to.contain('still needs something')
    const both = await previewImport(waiting('Holy') as WaitingImport & { chordpro: string }, db)
    await saveWaiting(db, both, nothingAsked(both), undefined)
    const { step, element } = await steps(whole)
    expect(step()).to.equal('known')
    expect(element._known).to.equal('skip')
  })

  it('goes back to the emailed setlist a chart came with, whatever is done with it, and into its library', async () => {
    const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(other.id)
    const from = { emailId: '01ONE', spaceId: other.id }
    const saving = await steps(fromPdf('New One'), from)
    expect(saving.element._spaceId).to.equal(other.id)
    expect(saving.$('.back').textContent).to.contain('Back to setlist')
    expect(saving.$('.back').getAttribute('href')).to.equal('/import-setlist/01ONE')
    await saving.press('.next')
    await saving.press('.next')
    await saving.save()
    expect(visited.at(-1)).to.equal('/import-setlist/01ONE')
    expect(await (await openSpace(other.id)).getAllSongs()).to.have.length(1)
    // The library's own is the one wanted
    await have('Holy')
    const using = await steps(fromPdf('Holy is the Lord (Holy)'), { emailId: '01ONE' })
    await using.press('.next')
    await waitUntil(() => visited.length === 2, 'It did not go back')
    expect(visited.at(-1)).to.equal('/import-setlist/01ONE')
    // One that cannot be opened
    const failed = await steps(waiting('Holy', { chordpro: null }), { emailId: '01ONE' })
    expect(failed.$('a.btn').getAttribute('href')).to.equal('/import-setlist/01ONE')
  })

  // ---- a song the library has under another name ----

  /** The library's own of the words, as a leader calls it, in a setlist */
  const underAnotherName = async (text = chartText('How Great The Chasm')) => {
    const mine = await createSong(text, { importSource: 'file' }, db)
    await db.saveSetlist(
      makeSetlist({ id: 'one', songs: [makeEntry({ songId: mine.id, songUuid: mine.uuid })] })
    )
    return mine
  }
  const songSelects = () => {
    const chordpro = chartText('Living Hope', { head: '{ccli: 7106807}' })
    return waiting('Living Hope', { chordpro }, { ccli: '7106807' })
  }

  it('finds a song by its words, and suggests bringing it up to date where the chords are the same', async () => {
    const mine = await underAnotherName()
    const { step, text, element, press, save, has } = await steps(songSelects())
    expect(step()).to.equal('known')
    expect(text()).to.contain('You already have How Great The Chasm')
    expect(text()).to.contain('This one is called “Living Hope”. It was found by its words.')
    expect(element._known).to.equal('update')
    expect(has('input[value="separate"]')).to.equal(true)
    expect(text()).to.contain('They only share some words.')
    await press('.next')
    await save('.skip')
    // It is the same song, with SongSelect's name and number, where it was in the setlist
    const all = await db.getAllSongs()
    expect([...new Set(all.map(({ title }) => title))]).to.deep.equal(['Living Hope'])
    expect([...new Set(all.map(({ ccliNumber }) => ccliNumber))]).to.deep.equal(['7106807'])
    expect(new Set(all.map(({ id }) => id)).size).to.equal(1)
    expect(all.map(({ uuid }) => uuid)).to.include(mine.uuid)
    const [entry] = must(await db.getSetlist('one')).songs
    expect(all.map(({ uuid }) => uuid)).to.include(must(entry).songUuid)
  })

  it('suggests keeping both where the chords are others', async () => {
    const mine = await underAnotherName(chartText('How Great The Chasm', { chord: 'F#' }))
    const { element, press, save } = await steps(songSelects())
    expect(element._known).to.equal('both')
    await press('.next')
    await save('.skip')
    const all = await songs()
    expect(must(all[0]).uuid, 'the default is not changed').to.equal(mine.uuid)
    expect(new Set(all.map(({ id }) => id)).size, 'they are one song').to.equal(1)
  })

  it('saves it as another song when they say that it is', async () => {
    const mine = await underAnotherName()
    const { choose, press, save } = await steps(songSelects())
    await choose('separate')
    await press('.next')
    await save('.skip')
    const all = await db.getAllSongs()
    expect(must(all.find(({ uuid }) => uuid === mine.uuid)).title).to.equal('How Great The Chasm')
    expect(new Set(all.map(({ id }) => id)).size).to.equal(2)
  })

  it('does not take a song with another CCLI number for it, though the words are the same', async () => {
    await createSong(chartText('Holy'), { importSource: 'songselect', ccliNumber: '1111' }, db)
    const { step } = await steps(songSelects())
    expect(step()).to.equal('song')
  })

  it('leaves a PDF to be looked at when all are saved at once', async () => {
    const look = async (whole: WaitingImport) =>
      lookAt(await previewImport(whole as WaitingImport & { chordpro: string }, db))
    expect(await look(fromPdf('New One'))).to.equal(null)
    expect(
      await look(fromPdf('New One', `${chartText('New One')}G C hold D\n`, ['G C hold D']))
    ).to.equal('unsure')
    await have('Holy')
    expect(await look(fromPdf('Holy', chartText('Holy', { chord: 'F' })))).to.equal('known')
  })

  it('suggests nothing for SongSelect’s PDF with the lead sheet the song lacks', async () => {
    await have('Holy')
    const whole = waiting('Holy', {
      chordpro: markedFromPdf(chartText('Holy', { chord: 'F' }), []),
    })
    const { element } = await steps(whole)
    expect(suggestedFor(must(element._preview))).to.equal(null)
  })

  it('shows a new song and its order, and saves nothing until it is told to', async () => {
    const { step, press, $, text, save, removed, kept, has } = await steps(waiting('Holy'))
    expect(step()).to.equal('song')
    expect($('.steps').getAttribute('aria-label')).to.equal('Step 1 of 2')
    expect(text()).to.contain('Does Holy look right?')
    expect(has('input[name="default"]'), 'the two agree: nothing to choose').to.equal(false)
    expect($('#tab-sheet').getAttribute('aria-selected')).to.equal('true')
    // (drawn with the bars of its lead sheet, as it will be once it is saved; the ChordPro has none)
    const barsOf = () => ($('song-display') as SongDisplay).bars?.placements.filter(Boolean).length
    expect(barsOf()).to.be.greaterThan(1)
    await press('#tab-music')
    expect(has('score-view')).to.equal(true)
    await press('#tab-chart')
    expect(barsOf()).to.equal(undefined)

    expect(text()).to.not.contain('It is saved in C')
    await press('.next')
    expect(step()).to.equal('structure')
    // (the last step says so, and has nothing to skip)
    expect(text()).to.contain('It is saved in C, as its original key.')
    expect($('.next').textContent).to.contain('Save')
    expect(has('.skip')).to.equal(false)
    await press('.back')
    expect(step()).to.equal('song')
    expect($('.next').textContent).to.contain('Looks right')
    await press('.next')
    expect(await songs()).to.have.length(0)

    await save()
    const [song, chart, ...others] = await songs()
    expect(others).to.have.length(0)
    expect(must(song).importSource).to.equal('songselect-lead-sheet')
    expect(must(chart).importSource).to.equal('songselect')
    expect(visited).to.deep.equal([askedOf(must(song).uuid)])
    expect(removed).to.deep.equal(['01WAITING0000000000000000A'])
    expect(kept).to.deep.equal([[[must(song).uuid, { import: '01WAITING0000000000000000A' }]]])
    // Its order is kept with it, as it was read from the lead sheet
    expect(structureOf(must(song))).to.equal('sheet: VERSE 1 · CHORUS · VERSE 1')
    // ...and so is the ChordPro's with its own, which knows nothing of the lead sheet
    expect(structureOf(must(chart))).to.contain('chart: Verse 1 · Chorus')
    expect(formOf(must(chart).form)?.made.sheet).to.equal(null)
  })

  it('has the sections of a chart named before anything else, where it names none', async () => {
    const plain = `{title: Unnamed}\n{key: C}\n\n[C]${VERSE}\n\n[C]${CHORUS}\n\n[F]And more\n\n[C]Another verse\n`
    const { element, step, press, $, text, save, has } = await steps(own('Unnamed', plain))
    expect(step()).to.equal('sections')
    expect(text()).to.contain('Name the sections of Unnamed')
    expect(has('.skip'), 'it cannot be skipped').to.equal(false)
    const parts = $('name-sections') as NameSections
    const choices = [...must(parts.shadowRoot).querySelectorAll('select')]
    expect(must(parts.shadowRoot).textContent).to.contain('And more')
    expect(choices).to.have.length(4)
    for (const [i, name] of ['Verse', 'Chorus', '+', 'Verse'].entries()) {
      expect($('.next').hasAttribute('disabled')).to.equal(true)
      const choice = must(choices[i])
      choice.value = name
      choice.dispatchEvent(new Event('change'))
      await element.updateComplete
    }
    await press('.next')
    await waitUntil(() => step() === 'song', 'It did not go on')
    expect(await songs()).to.have.length(0)
    await press('.next')
    await save()
    const [song] = await songs()
    const { content } = must(await db.getChordPro(must(song).chordproFileId))
    expect(content.match(/\{comment: .*\}/g)).to.deep.equal([
      '{comment: Verse 1}',
      '{comment: Chorus}',
      '{comment: Verse 2}',
    ])
    expect(structureOf(must(song))).to.contain('Verse 1 · Chorus · Verse 2')
  })

  it('cannot be saved by any way in while its sections have no names', async () => {
    const { element } = await steps(own('Refused', `{title: Refused}\n{key: C}\n\n[C]${VERSE}`))
    const preview = must(element._preview)
    let refused = ''
    await saveWaiting(db, preview, nothingAsked(preview), undefined).catch(
      error => (refused = error.message)
    )
    expect(refused).to.equal('This chart has no sections')
    expect(await songs()).to.have.length(0)
  })

  it('puts right a song of the library with no sections, when it is imported again', async () => {
    // (as long as a song is: in two lines, the names would be too many of its words for it to be the same)
    const lines = (words: string) => `[C]${words}\n`.repeat(4)
    const plain = `{title: Typed}\n{key: C}\n\nVerse 1\n${lines(VERSE)}\nChorus\n${lines(CHORUS)}`
    const before = await createSong(plain, { importSource: 'paste' }, db)
    const { step, press, text, save } = await steps(own('Typed', plain))
    expect(step()).to.equal('song')
    expect(text()).to.contain('Saving brings it up to date')
    await press('.next')
    await save()
    const [song, ...others] = await songs()
    expect(others).to.have.length(0)
    expect(must(song).uuid).to.equal(before.uuid)
    expect(must(await db.getChordPro(must(song).chordproFileId)).content).to.equal(
      plain.replace('Verse 1', '{comment: Verse 1}').replace('Chorus', '{comment: Chorus}')
    )
    expect(structureOf(must(song))).to.contain('Verse 1 · Chorus')
  })

  it('keeps the order a person set', async () => {
    const { press, $, save, element, text } = await steps(waiting('Reordered'))
    await press('.next')
    await press('.edit')
    expect(text()).to.not.contain('Looks right')
    const editor = $('structure-editor') as StructureEditor
    await editor.updateComplete
    must(editor.shadowRoot?.querySelector<HTMLElement>('.cancel')).click()
    await element.updateComplete
    await press('.edit')
    const again = $('structure-editor') as StructureEditor
    await again.updateComplete
    must(again.shadowRoot?.querySelector<HTMLElement>('.take-out')).click()
    await again.updateComplete
    must(again.shadowRoot?.querySelector<HTMLElement>('.save')).click()
    await element.updateComplete
    await press('.next')
    await save()
    expect(structureOf(must((await songs())[0]))).to.equal('edited: CHORUS · VERSE 1')
  })

  it('says that an order with no lead sheet is a guess, and keeps it once it is said to be right', async () => {
    const { step, press, text, save, has, kept } = await steps(own('Mine'))
    expect(has('[role="tablist"]')).to.equal(false)
    await press('.next')
    expect(step()).to.equal('structure')
    expect(text()).to.contain('Check whether a section is missing')
    expect(has('.edit'), 'it is open to be put right').to.equal(false)
    await press('.next')
    await save()
    const [song] = await songs()
    expect(must(song).importSource).to.equal('file')
    expect(structureOf(must(song))).to.contain('edited: Verse 1 · Chorus')
    expect(kept).to.deep.equal([[]])
  })

  it('keeps a guess that was put right, and waits while there is nothing left of it', async () => {
    const { press, $, save, element } = await steps(own('Put right'))
    await press('.next')
    const editor = $('structure-editor') as StructureEditor
    const inEditor = async (selector: string) => {
      must(editor.shadowRoot?.querySelector<HTMLElement>(selector)).click()
      await editor.updateComplete
      await element.updateComplete
      await editor.updateComplete
    }
    await editor.updateComplete
    expect(Boolean(editor.shadowRoot?.querySelector('.save'))).to.equal(false)
    await inEditor('.take-out')
    await inEditor('.take-out')
    expect(($('.next') as HTMLButtonElement).disabled).to.equal(true)
    const add = must(editor.shadowRoot?.querySelector<HTMLSelectElement>('.add'))
    for (const at of [2, 1]) {
      add.selectedIndex = at
      add.dispatchEvent(new Event('change'))
      await element.updateComplete
      await editor.updateComplete
    }
    expect(($('.next') as HTMLButtonElement).disabled).to.equal(false)
    await press('.next')
    await save()
    expect(structureOf(must((await songs())[0]))).to.equal('edited: Chorus · Verse 1')
  })

  it('leaves a guess as a guess when the checks are skipped', async () => {
    const { $, press, save } = await steps(own('Skipped'))
    expect($('.skip').textContent).to.contain('Save without checking')
    // (on the guess itself too, though every section was taken out of it: that is no order)
    await press('.next')
    const editor = $('structure-editor') as StructureEditor
    editor.dispatchEvent(new StructureEditorChangeEvent([]))
    await save('.skip')
    expect(structureOf(must((await songs())[0]))).to.contain('chart: ')
  })

  it('asks which is the default where the two differ, with the lead sheet chosen', async () => {
    // (two songs of the same words are two by their numbers)
    const differ = (title: string, ccli: string) =>
      waiting(
        title,
        {
          chordpro: chartText(title)
            .replace(VERSE, 'Holy is the [B]Lord our God')
            .replace('[C]Holy', '[F#]Holy'),
        },
        { ccli }
      )
    const first = await steps(differ('Differs', '1111'))
    expect(first.text()).to.contain('The lead sheet and the ChordPro differ in')
    expect(first.text()).to.contain('Which should be the default?')
    expect((first.$('input[value="sheet"]') as HTMLInputElement).checked).to.equal(true)
    await first.save('.skip')
    expect(must((await songs())[0]).importSource).to.equal('songselect-lead-sheet')

    const second = await steps(differ('Differs too', '2222'))
    await second.choose('chart')
    expect(second.$('#tab-chart').getAttribute('aria-selected')).to.equal('true')
    await second.save('.skip')
    const made = (await db.getAllSongs()).filter(({ title }) => title === 'Differs too')
    expect(made).to.have.length(2)
    const main = must(made.find(({ isDefault }) => isDefault))
    expect(main.importSource).to.equal('songselect')
    expect(visited.at(-1)).to.equal(askedOf(main.uuid))
  })

  describe('a lead sheet that may have been read wrong', () => {
    // (the sheet has "ever", for the ChordPro's "evermore")
    const CUT = 'Sing to him for so ever'
    const cut = (title: string, song = {}) =>
      waiting(
        title,
        { chordpro: chartText(title, { chorus: `${CUT}more` }), musicxml: sheetOf(CUT) },
        { ccli: '3333', ...song }
      )

    it('says where, in words and on the song, and the ChordPro can be the default', async () => {
      const { text, $, element, press, choose, save } = await steps(cut('Cut'))
      expect(element._preview?.differ).to.equal(false)
      expect(text()).to.contain('CHORUS has “ever”, which may be part of a word')
      expect(text()).to.contain('Which should be the default?')
      const notes = () => {
        const { annotations } = $('song-display') as SongDisplay
        return annotations?.sections.map(({ title }) => title.map(each => each.text).join())
      }
      expect(notes()).to.deep.equal(['', 'Check “ever”', ''])
      await press('#tab-chart')
      expect(notes()).to.equal(undefined)
      await choose('chart')
      await save('.skip')
      const [main, other] = await songs()
      expect(main?.importSource).to.equal('songselect')
      expect(other?.importSource).to.equal('songselect-lead-sheet')
    })

    it('says each kind of fault', async () => {
      const { element, text } = await steps(cut('Kinds'))
      const preview = must(element._preview)
      const about = { section: 'VERSE 1', index: 0 }
      element._preview = {
        ...preview,
        faults: [
          { ...about, kind: 'start', words: 'Holy' },
          { ...about, kind: 'end', words: 'God' },
          { ...about, kind: 'bracket', words: '' },
        ],
      }
      await element.updateComplete
      expect(text()).to.contain('VERSE 1 may be missing its first words: “Holy”')
      expect(text()).to.contain('VERSE 1 may be missing its last words: “God”')
      expect(text()).to.contain('VERSE 1 has a bracket on its own')
    })

    it('is not saved with the others, and asks for no default where only one version is kept', async () => {
      const look = async (whole: WaitingImport) =>
        lookAt(await previewImport(whole as WaitingImport & { chordpro: string }, db))
      expect(await look(cut('Held'))).to.equal('faults')
      expect(await look(waiting('Fine'))).to.equal(null)
      const { text } = await steps(cut('Mine', { songSelect: false, ccli: null }))
      expect(text()).to.contain('Some words may have been misread')
      expect(text()).not.to.contain('Which should be the default?')
    })
  })

  it('moves between the ways to see the song with the arrow keys', async () => {
    const { $, element } = await steps(waiting('Keys'))
    const key = async (name: string) => {
      $('[role="tablist"]').dispatchEvent(new KeyboardEvent('keydown', { key: name }))
      await element.updateComplete
      return element._tab
    }
    expect(await key('ArrowRight')).to.equal('music')
    expect(await key('ArrowLeft')).to.equal('sheet')
    expect(await key('ArrowLeft')).to.equal('chart')
    expect(await key('Enter')).to.equal('chart')
  })

  describe('a song the library has', () => {
    const mine = (title: string, chord = 'G') =>
      createSong(chartText(title, { chord }), { importSource: 'file' }, db)

    it('is kept with the new one as a version, or the new one as the default', async () => {
      for (const [which, isDefault] of [
        ['mine', true],
        ['new', false],
      ] as const) {
        const title = `Both ${which}`
        const before = await mine(title)
        const { step, text, choose, press, element, $, save } = await steps(own(title))
        expect(step()).to.equal('known')
        expect(text()).to.contain(`You already have ${title}`)
        expect(element._known, 'other chords: both are suggested').to.equal('both')
        await choose('both')
        const select = $('.which') as HTMLSelectElement
        select.value = which
        select.dispatchEvent(new Event('change'))
        await press('.next')
        await save('.skip')
        const versions = await db.getSongVersions(before.id)
        expect(versions).to.have.length(2)
        expect(must(versions.find(({ uuid }) => uuid === before.uuid)).isDefault).to.equal(
          isDefault
        )
      }
    })

    it('gives the one that is not the default the name it is given: the new one, or the library’s, which may have one', async () => {
      const type = (input: HTMLElement, value: string) => {
        ;(input as HTMLInputElement).value = value
        input.dispatchEvent(new Event('input'))
      }
      const labels = async (id: string) =>
        (await db.getSongVersions(id))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
          .map(({ variantLabel }) => variantLabel)
      const first = await mine('Named new')
      const one = await steps(own('Named new'))
      expect(one.$('.name').getAttribute('aria-label')).to.equal('Name for the new version')
      type(one.$('.name'), ' Acoustic ')
      await one.press('.next')
      await one.save('.skip')
      expect(await labels(first.id)).to.deep.equal(['Original', 'Acoustic'])

      const second = await mine('Named mine')
      await db.updateSong(second.uuid, song => {
        song.variantLabel = 'With the band'
      })
      const two = await steps(own('Named mine'))
      const which = two.$('.which') as HTMLSelectElement
      which.value = 'new'
      which.dispatchEvent(new Event('change'))
      await two.element.updateComplete
      expect(two.$('.name').getAttribute('aria-label')).to.equal('Name for the one you have')
      expect((two.$('.name') as HTMLInputElement).value).to.equal('With the band')
      await two.press('.next')
      await two.save('.skip')
      expect(await labels(second.id)).to.deep.equal(['Original', 'With the band'])

      // (one that differs from its lead sheet is two versions: the name is of both)
      const third = await mine('Named both')
      const clash = chartText('Named both').replace(
        '[C]Holy is the Lord',
        '[F#]Holy is the [B]Lord'
      )
      const three = await steps(waiting('Named both', { chordpro: clash }))
      type(three.$('.name'), 'Youth')
      await three.press('.next')
      await three.save('.skip')
      expect((await labels(third.id)).sort()).to.deep.equal(['Original', 'Youth', 'Youth'])
    })

    it('with another CCLI number is a version with its own, named by who arranged it, and leaves the library’s as it is', async () => {
      const hymn = (ccli: string, arranger: string, chord: string) =>
        chartText('Faithful', {
          chord,
          head: `{ccli: ${ccli}}\n{artist: Words by J. F. Wade}\n{artist: Arranged by ${arranger}}`,
        })
      const first = await createSong(
        hymn('111', 'W. H. Monk', 'C'),
        { importSource: 'songselect' },
        db
      )
      const numbers = async () =>
        Object.fromEntries(
          (await db.getAllSongs()).map(song => [song.variantLabel, song.ccliNumber])
        )

      // (the same words and chords: it would be brought up to date with nothing asked, but for its number)
      const { step, text, $, element, press, save } = await steps(
        own('Faithful', hymn('222', 'D. Willcocks', 'C'))
      )
      expect(step()).to.equal('known')
      expect(element._known).to.equal('both')
      expect(text()).to.contain('It has another CCLI number: yours is 111, and this is 222.')
      expect(($('.name') as HTMLInputElement).value).to.equal('Arr. D. Willcocks')
      await press('.next')
      await save('.skip')
      expect(await numbers()).to.deep.equal({ Original: '111', 'Arr. D. Willcocks': '222' })

      // (the new one as the default: the library's is then named, by its arranger; and a chart of one's own has no number to give)
      const again = await steps(own('Faithful', hymn('333', 'J. Rutter', 'G')))
      const which = again.$('.which') as HTMLSelectElement
      which.value = 'new'
      which.dispatchEvent(new Event('change'))
      await again.element.updateComplete
      expect((again.$('.name') as HTMLInputElement).value).to.equal('Arr. W. H. Monk')
      await again.press('.next')
      await again.save('.skip')
      expect(await numbers()).to.deep.equal({
        Original: '333',
        'Arr. W. H. Monk': '111',
        'Arr. D. Willcocks': '222',
      })
      // (they are one song still, and each is found by its own number)
      expect(new Set((await db.getAllSongs()).map(({ id }) => id))).to.deep.equal(
        new Set([first.id])
      )
      expect((await db.findSongByCCLI('222')).map(({ ccliNumber }) => ccliNumber)).to.deep.equal([
        '222',
      ])
    })

    it('with another CCLI number can be a different song, which is then found by its number, or by its chart', async () => {
      const text = (ccli: string, words: string) =>
        chartText('Holy', { chorus: words, head: ccli && `{ccli: ${ccli}}` })
      const first = await createSong(text('111', 'One of them'), { importSource: 'songselect' }, db)
      const other = waiting('Holy', { chordpro: text('222', CHORUS) })
      const { element, choose, has, press, save, step } = await steps(other)
      expect(element._known, 'most are of one hymn').to.equal('both')
      await choose('separate')
      // (nothing to name, nor to say which is the default)
      expect(has('.name') || has('.which')).to.equal(false)
      await press('.next')
      expect(step()).to.equal('song')
      await save('.skip')
      const all = await db.getAllSongs()
      const added = all.filter(({ id }) => id !== first.id)
      expect(added).to.have.length(2)
      expect(new Set(added.map(({ id }) => id))).to.deep.equal(new Set(['ccli-222']))
      expect(added.filter(({ isDefault }) => isDefault)).to.have.length(1)
      expect(await db.getSong(first.uuid)).to.include({ isDefault: true, ccliNumber: '111' })

      // (again it is the same song; and a chart with no number is of the one that it is like)
      expect((await steps(other)).step()).to.equal('save')
      for (const [words, id] of [
        [CHORUS, 'ccli-222'],
        ['One of them', first.id],
      ] as const) {
        const mine = await steps(own('Holy', text('', words)))
        expect(must(mine.element._preview?.read.existing).song.id).to.equal(id)
        expect(mine.has('input[value="separate"]')).to.equal(false)
      }
    })

    it('with another CCLI number, and no arranger, is named by the number, and takes only the place of the one it replaces', async () => {
      const text = (ccli: string, chord: string) =>
        chartText('Numbers', { chord, head: `{ccli: ${ccli}}` })
      await createSong(text('111', 'C'), { importSource: 'songselect' }, db)
      const one = await steps(waiting('Numbers', { chordpro: text('222', 'C') }))
      expect((one.$('.name') as HTMLInputElement).value).to.equal('CCLI 222')
      await one.choose('update')
      await one.press('.next')
      await one.save('.skip')
      // (its lead sheet's version is of the same number, and again when the two are replaced)
      const numbers = async () => (await db.getAllSongs()).map(({ ccliNumber }) => ccliNumber)
      expect(await numbers()).to.deep.equal(['222', '222'])
      const two = await steps(waiting('Numbers', { chordpro: text('333', 'C') }))
      await two.choose('update')
      await two.press('.next')
      await two.save('.skip')
      expect(await numbers()).to.deep.equal(['333', '333'])
    })

    it('of more than one CCLI number has a chart of one’s own reported as the one the person says', async () => {
      const hymn = (ccli: string, arranger: string, chord: string) =>
        chartText('Carol', { chord, head: `{ccli: ${ccli}}\n{artist: Arranged by ${arranger}}` })
      const mine = (chord: string) => own('Carol', chartText('Carol', { chord }))
      const reported = async (label: string) =>
        (await db.getAllSongs()).find(song => song.variantLabel === label)?.ccliNumber
      const keep = async (whole: WaitingImport, name: string, as?: string) => {
        const { $, has, press, save } = await steps(whole)
        const input = $('.name') as HTMLInputElement
        input.value = name
        input.dispatchEvent(new Event('input'))
        const asked = has('.reported')
        if (as) {
          const select = $('.reported') as HTMLSelectElement
          expect([...select.options].map(({ text }) => text)).to.deep.equal([
            'CCLI 111, arr. A',
            'CCLI 222, arr. B',
          ])
          expect(select.value, 'the library’s own, to begin with').to.equal('111')
          select.value = as
          select.dispatchEvent(new Event('change'))
        }
        await press('.next')
        await save('.skip')
        return asked
      }
      await createSong(hymn('111', 'A', 'C'), { importSource: 'songselect' }, db)
      // (with one number there is nothing to ask: it is that)
      expect(await keep(mine('G'), 'One')).to.equal(false)
      expect(await reported('One')).to.equal('111')
      // (nor of one that has its own)
      expect(await keep(own('Carol', hymn('222', 'B', 'D')), 'Two')).to.equal(false)
      expect(await reported('Two')).to.equal('222')
      expect(await keep(mine('A'), 'Three', '222')).to.equal(true)
      expect(await reported('Three')).to.equal('222')
      expect(await keep(mine('E'), 'Four', '111')).to.equal(true)
      expect(await reported('Four')).to.equal('111')
    })

    it('is replaced, and keeps its place in setlists', async () => {
      const before = await mine('Replaced')
      const { choose, press, save } = await steps(own('Replaced'))
      await choose('update')
      await press('.next')
      await save('.skip')
      const [song, ...others] = await songs()
      expect(others).to.have.length(0)
      expect(must(song).uuid).to.equal(before.uuid)
      const text = must(await db.getChordPro(must(song).chordproFileId)).content
      expect(text).to.contain('[C]Holy')
    })

    it('is left as it is when the new one is not wanted, which goes from the list', async () => {
      await mine('Unwanted')
      const { choose, press, removed, $ } = await steps(own('Unwanted'))
      await choose('skip')
      expect($('.next').textContent).to.contain('Remove from the list')
      await press('.next')
      await waitUntil(() => visited.length)
      expect(visited).to.deep.equal(['/import-song'])
      expect(removed).to.have.length(1)
      expect(await songs()).to.have.length(1)
    })

    it('has nothing suggested where the words differ, and waits for an answer', async () => {
      await createSong('{title: Other}\n{key: C}\n\n[C]Nothing like it at all', {}, db)
      const { element, $, text } = await steps(own('Other'))
      expect(element._known).to.equal(null)
      expect(($('.next') as HTMLButtonElement).disabled).to.equal(true)
      expect(text()).to.contain('Different words')
    })

    it('without its lead sheet says so, and is given it, with no song made twice', async () => {
      await createSong(chartText('Lacking'), { importSource: 'songselect' }, db)
      const { step, text, press, save } = await steps(waiting('Lacking'))
      expect(step()).to.equal('song')
      expect(text()).to.contain('You already have this song, without its lead sheet.')
      await press('.next')
      await save()
      const [sheet, chart, ...others] = await songs()
      expect(others).to.have.length(0)
      expect(must(sheet).importSource).to.equal('songselect-lead-sheet')
      expect(must(chart).id).to.equal(must(sheet).id)
      // (and once it has it, there is nothing left to say but that)
      const again = await steps(waiting('Lacking'))
      expect(again.text()).to.contain('Lacking is already in your library')
    })

    it('without its lead sheet, which differs, has the default that is chosen', async () => {
      const clash = chartText('Clash').replace('[C]Holy is the Lord', '[F#]Holy is the [B]Lord')
      await createSong(clash, { importSource: 'songselect' }, db)
      const { choose, has, press, save } = await steps(waiting('Clash', { chordpro: clash }))
      expect(has('input[name="default"]')).to.equal(true)
      await choose('chart')
      await press('.next')
      await save()
      expect((await songs()).map(({ importSource }) => importSource)).to.deep.equal([
        'songselect',
        'songselect-lead-sheet',
      ])
      // (now it has both, it keeps the default it has: an answer would change nothing, so it is not asked)
      const tempo = clash.replace('{key: C}', '{key: C}\n{tempo: 90}')
      const again = await steps(waiting('Clash', { chordpro: tempo }))
      expect(again.text()).to.contain('You already have this song. Saving brings it up to date.')
      expect(again.text()).to.contain('The lead sheet and the ChordPro differ')
      expect(again.has('input[name="default"]')).to.equal(false)
    })

    it('that is the same goes straight to whether to add it to a setlist', async () => {
      await createSong(chartText('Same'), { importSource: 'file' }, db)
      const { step, text, has, save } = await steps(own('Same'))
      expect(step()).to.equal('save')
      expect(has('.steps')).to.equal(false)
      expect(text()).to.contain('Same is already in your library')
      await save()
      expect(await songs()).to.have.length(1)
    })

    it('is asked about where SongSelect’s would be replaced by one that is not', async () => {
      await createSong(chartText('Theirs'), { importSource: 'songselect' }, db)
      const { step, text } = await steps(
        own('Theirs', chartText('Theirs', { head: '{tempo: 90}' }))
      )
      expect(step()).to.equal('known')
      expect(text()).to.contain('The same words and chords, with other details.')
    })

    it('that is the same song in another key is brought up to date with nothing asked', async () => {
      await createSong(
        '{title: Moved}\n{key: D}\n\n{comment: Verse}\n[D]Hello [G]there',
        { importSource: 'file' },
        db
      )
      const { text, step, save } = await steps(
        own('Moved', '{title: Moved}\n{key: C}\n\n{comment: Verse}\n[C]Hello [F]there')
      )
      expect(step()).to.equal('song')
      expect(text()).to.contain('Its chart goes from D to C. Setlists keep their keys.')
      await save('.skip')
      const [song, ...others] = await songs()
      expect(others).to.have.length(0)
      expect(must(song).key).to.equal('C')
    })
  })

  it('goes on to ask about a setlist once it is saved, in the key picked on SongSelect', async () => {
    const { save, element } = await steps(waiting('Picked', {}, { pickedKey: 'D' }))
    await save('.skip')
    const [song] = await songs()
    expect(visited).to.deep.equal([
      savedSongsUrl({
        spaceId: element._spaceId,
        songs: [{ uuid: must(song).uuid, key: 'D' }],
      }),
    ])
  })

  it('takes nobody away from another page they have gone to while it was saved', async () => {
    const { element, $, removed } = await steps(own('Left'))
    $('.skip').click()
    element.remove()
    await waitUntil(() => removed.length)
    await waitUntil(() => !element._saving)
    expect(visited).to.have.length(0)
  })

  it('says who imported it, and goes straight to saving a chart with nothing in it', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    worker.stored = {
      blob: '',
      metadata: { user: { name: 'Jo', email: 'jo@example.com' } } as never,
      updated_at: '',
    }
    try {
      const { element, save } = await steps(
        waiting('Only a title', { chordpro: '{title: Only a title}\n{key: C}\n' })
      )
      expect(element._preview?.differ).to.equal(false)
      await save('.skip')
      expect(must((await songs())[0]).importUser).to.equal('Jo')
      const empty = await steps(own('Nothing', '{title: Nothing}\n{key: C}\n'))
      expect(empty.has('.steps'), 'there is no order to check').to.equal(false)
      expect(empty.has('.skip')).to.equal(false)
      expect(empty.has('.key')).to.equal(true)
      const keyless = await steps(own('Keyless', '{title: Keyless}\n'))
      expect(keyless.has('.key'), 'it has none to say').to.equal(false)
      await empty.save()
      expect((await songs()).map(({ title }) => title)).to.include('Nothing')
    } finally {
      uninstall()
    }
  })

  it('finds the parts of an order in a form that was worked out again, or none if they are not there', async () => {
    const [one, again, other] = await Promise.all(
      [chartText('A'), chartText('A'), '{comment: Bridge}\n[C]Else'].map(text =>
        formDocument(text, null)
      )
    )
    const { steps: order } = must(one).structures.chart
    expect(stepsIn(must(one), must(again), order)).to.deep.equal(must(again).structures.chart.steps)
    expect(stepsIn(must(one), must(other), order)).to.equal(null)
    expect(stepsIn(must(one), must(again), ['no such part'])).to.equal(null)
  })

  it('asks for the key of a chart that does not say it, and shows the song in it', async () => {
    const { element, has, $, save } = await steps(
      own('Numbers', '{title: Numbers}\n\n{comment: Verse}\n[1]One [4]four\n')
    )
    const choose = async (value: string) => {
      const select = $('#no-key') as HTMLSelectElement
      select.value = value
      select.dispatchEvent(new Event('change'))
    }
    await choose('')
    expect(has('#no-key')).to.equal(true)
    await choose('G')
    await waitUntil(() => element._preview?.read.chordproText.includes('{key: G}'))
    await element.updateComplete
    expect(has('#no-key')).to.equal(false)
    await save('.skip')
    expect(must((await songs())[0]).key).to.equal('G')
  })

  it('keeps one’s own arrangement as that, though it has CCLI’s wording in it', async () => {
    const text = chartText('Arranged', { head: '{ccli_license: 123}' })
    const { element, press, save, text: said } = await steps(own('Arranged', text))
    expect(element._preview?.read.origin).to.equal('manual')
    await press('.next')
    expect(said()).to.contain('Its original key is C.')
    await save()
    expect(must((await songs())[0]).importSource).to.equal('manual')
  })

  it('notes the church’s licence number from a chart of SongSelect’s, where the library has none', async () => {
    const licensed = (title: string, licence: string, ccli: string) =>
      waiting(
        title,
        { chordpro: chartText(title, { head: `{ccli_license: ${licence}}` }) },
        { ccli }
      )
    const save = async (whole: WaitingImport) => {
      const { save } = await steps(whole)
      await save('.skip')
      return (await getSpaceById(db.spaceId))?.ccliLicence
    }
    expect(await save(waiting('Unlicensed', {}, { ccli: '1111' }))).to.equal(undefined)
    expect(await save(licensed('First', '471102', '2222'))).to.equal('471102')
    expect(await save(licensed('Second', '999', '3333'))).to.equal('471102')
  })

  it('starts again for another library', async () => {
    const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(other.id)
    const otherDb = await openSpace(other.id)
    await createSong(chartText('Elsewhere', { chord: 'G' }), { importSource: 'file' }, otherDb)
    const { element, press, $, step, text } = await steps(own('Elsewhere'))
    // (which library is a step of its own, where there is more than one)
    expect($('.steps').getAttribute('aria-label')).to.equal('Step 1 of 3')
    await press('.next')
    await press('.next')
    expect(step()).to.equal('save')
    await press('.back')
    expect($('.skip').textContent).to.contain('Skip the checks')
    await press('.skip')
    expect(step()).to.equal('save')
    expect(text()).to.contain('Its original key is C.')
    const select = $('.space') as HTMLSelectElement
    select.value = other.id
    select.dispatchEvent(new Event('change'))
    await waitUntil(() => element._spaceId === other.id && element._step === 0)
    await element.updateComplete
    await waitUntil(() => step() === 'known')
  })

  it('waits for the server before it goes to the song, and says that it is saving', async () => {
    const { element, $, removed } = await steps(own('Slow'))
    let sent: (() => void) | undefined
    element.keep = () =>
      new Promise<void>(resolve => {
        sent = resolve
      })
    $('.skip').click()
    await waitUntil(() => element._saving)
    await waitUntil(async () => (await songs()).length === 1)
    await element.updateComplete
    expect($('.next').textContent).to.contain('Saving…')
    expect($('.next .spinner').getAttribute('aria-hidden')).to.equal('true')
    expect(($('.next') as HTMLButtonElement).disabled).to.equal(true)
    expect(visited).to.have.length(0)
    await waitUntil(() => sent)
    must(sent)()
    await waitUntil(() => visited.length)
    expect(removed).to.have.length(1)
  })

  it('goes on waiting, and says so, when it does not reach the server, and can be sent again', async () => {
    const { element, $, removed } = await steps(waiting('Not sent'))
    const { keep } = element
    element.keep = async () => {
      throw new Error('down')
    }
    $('.skip').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.contain('not on the server')
    expect(await songs()).to.have.length(2)
    expect(removed).to.have.length(0)
    element.keep = keep
    must(must(shownToast()).action).run()
    await waitUntil(() => removed.length)
  })

  it('says when it could not be saved or removed, with a way to try again', async () => {
    const { element, $ } = await steps(own('Full'))
    const proto = Object.getPrototypeOf(db)
    const { saveChanges } = proto
    const full = async () => {
      throw new Error('disk full')
    }
    proto.saveChanges = full
    try {
      $('.skip').click()
      await waitUntil(() => shownToast())
    } finally {
      proto.saveChanges = saveChanges
    }
    expect(must(shownToast()).message).to.equal("Couldn't save Full.")
    expect(visited).to.have.length(0)
    must(must(shownToast()).action).run()
    await waitUntil(() => visited.length)
    expect(await songs()).to.have.length(1)

    await clearToasts()
    const unwanted = await steps(own('Full', chartText('Full', { chord: 'Am' })))
    unwanted.element.api = {
      ...unwanted.element.api,
      remove: async () => {
        throw new Error('down')
      },
    }
    await unwanted.choose('skip')
    unwanted.$('.next').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.contain("Couldn't remove Full")
    unwanted.element.api = { ...unwanted.element.api, remove: async () => {} }
    must(must(shownToast()).action).run()
    await waitUntil(() => visited.length === 2)
    expect(element.importId).to.not.equal('')
  })

  it('says when a song cannot be opened, or still needs something', async () => {
    const unready = await steps(waiting('Unready', { musicxml: null }, { sheet: null }))
    expect(unready.element._failed).to.contain('still needs something')
    expect(unready.$('a').getAttribute('href')).to.equal('/import-song')
    const element = document.createElement('import-steps') as ImportSteps
    element.api = {
      get: async () => {
        throw new UserError('That song is not waiting any more')
      },
      remove: async () => {},
    }
    element.importId = 'gone'
    await fixture(html`<div>${element}</div>`)
    await waitUntil(() => element._failed)
    expect(element._failed).to.contain('That song is not waiting any more')
  })
})
