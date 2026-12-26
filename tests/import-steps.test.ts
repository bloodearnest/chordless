/**
 * The steps of importing a song that waits (src/components/import-steps.ts), over real libraries on this device: what is shown before
 * anything is saved, and what is in the library after. The Worker's calls are stood in for.
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { ImportSteps } from '../src/components/import-steps.ts'
import '../src/components/import-steps.ts'
import { type NewSetlistDialog, NewSetlistEvent } from '../src/components/new-setlist-dialog.ts'
import type { StructureEditor } from '../src/components/structure-editor.ts'
import { type ChordlessDB, createSetlist, openSpace } from '../src/js/db.ts'
import { getDefaultSpaceId, setDefaultSpaceId } from '../src/js/default-space.ts'
import { setRouter } from '../src/js/navigation.ts'
import { stepsIn } from '../src/js/save-waiting.ts'
import { formDocument } from '../src/js/song-form-document.ts'
import type { WaitingImport } from '../src/js/song-imports.ts'
import { formOf, songStructures, summaryOf } from '../src/js/song-structures.ts'
import { createSong } from '../src/js/song-utils.ts'
import { createSpace, deleteSpace, getSpaceById } from '../src/js/space.ts'
import { UserError } from '../src/js/utils/errors.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'
import { chartText, own, VERSE, waiting } from './waiting-songs.ts'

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
  async function steps(whole: WaitingImport) {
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
      /** Press Save, and wait until the song is opened */
      save: async () => {
        const from = visited.length
        $('.next').click()
        await waitUntil(() => visited.length > from, 'It was not saved')
        await waitUntil(() => removed.length || shownToast())
      },
    }
  }

  const songs = async () =>
    (await db.getAllSongs()).sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  const structureOf = (song: { form?: unknown }) => {
    const shown = songStructures(song.form)?.structures.find(({ isDefault }) => isDefault)
    return shown && `${shown.name}: ${summaryOf(shown.runs)}`
  }

  it('shows a new song and its order, and saves nothing until it is told to', async () => {
    const { step, press, $, text, save, removed, kept, has } = await steps(waiting('Holy'))
    expect(step()).to.equal('song')
    expect($('.steps').getAttribute('aria-label')).to.equal('Step 1 of 3')
    expect(text()).to.contain('Does Holy look right?')
    expect(has('input[name="default"]'), 'the two agree: nothing to choose').to.equal(false)
    expect($('#tab-sheet').getAttribute('aria-selected')).to.equal('true')
    await press('#tab-music')
    expect(has('score-view')).to.equal(true)
    await press('#tab-chart')
    expect(has('song-display')).to.equal(true)

    await press('.next')
    expect(step()).to.equal('structure')
    await press('.next')
    expect(step()).to.equal('save')
    expect(text()).to.contain('It is saved in C, as its original key.')
    await press('.back')
    expect(step()).to.equal('structure')
    await press('.next')
    expect(await songs()).to.have.length(0)

    await save()
    const [song, chart, ...others] = await songs()
    expect(others).to.have.length(0)
    expect(must(song).importSource).to.equal('songselect-lead-sheet')
    expect(must(chart).importSource).to.equal('songselect')
    expect(visited).to.deep.equal([`/songs/${must(song).uuid}`])
    expect(removed).to.deep.equal(['01WAITING0000000000000000A'])
    expect(kept).to.deep.equal([[[must(song).uuid, { import: '01WAITING0000000000000000A' }]]])
    // Its order is kept with it, as it was read from the lead sheet
    expect(structureOf(must(song))).to.equal('sheet: VERSE 1 · CHORUS · VERSE 1')
    // ...and so is the ChordPro's with its own, which knows nothing of the lead sheet
    expect(structureOf(must(chart))).to.contain('chart: Verse 1 · Chorus')
    expect(formOf(must(chart).form)?.made.sheet).to.equal(null)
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
    const { step, press, save } = await steps(own('Skipped'))
    await press('.skip')
    expect(step()).to.equal('save')
    await save()
    expect(structureOf(must((await songs())[0]))).to.contain('chart: ')
  })

  it('asks which is the default where the two differ, with the lead sheet chosen', async () => {
    const differ = (title: string) =>
      waiting(title, {
        chordpro: chartText(title)
          .replace(VERSE, 'Holy is the [B]Lord our God')
          .replace('[C]Holy', '[F#]Holy'),
      })
    const first = await steps(differ('Differs'))
    expect(first.text()).to.contain('The lead sheet and the ChordPro differ in')
    expect(first.text()).to.contain('Which should be the default?')
    expect((first.$('input[value="sheet"]') as HTMLInputElement).checked).to.equal(true)
    await first.press('.skip')
    await first.save()
    expect(must((await songs())[0]).importSource).to.equal('songselect-lead-sheet')

    const second = await steps(differ('Differs too'))
    await second.choose('chart')
    expect(second.$('#tab-chart').getAttribute('aria-selected')).to.equal('true')
    await second.press('.skip')
    await second.save()
    const made = (await db.getAllSongs()).filter(({ title }) => title === 'Differs too')
    expect(made).to.have.length(2)
    const main = must(made.find(({ isDefault }) => isDefault))
    expect(main.importSource).to.equal('songselect')
    expect(visited.at(-1)).to.equal(`/songs/${main.uuid}`)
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

    it('is kept with the new one as a variant, or the new one as the default', async () => {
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
        await press('.skip')
        await save()
        const versions = await db.getSongVariants(before.id)
        expect(versions).to.have.length(2)
        expect(must(versions.find(({ uuid }) => uuid === before.uuid)).isDefault).to.equal(
          isDefault
        )
      }
    })

    it('is replaced, and keeps its place in setlists', async () => {
      const before = await mine('Replaced')
      const { choose, press, save } = await steps(own('Replaced'))
      await choose('update')
      await press('.next')
      await press('.skip')
      await save()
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

    it('that is the same is only offered for a setlist', async () => {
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
        '{title: Moved}\n{key: D}\n\n[D]Hello [G]there',
        { importSource: 'file' },
        db
      )
      const { step, press, save } = await steps(
        own('Moved', '{title: Moved}\n{key: C}\n\n[C]Hello [F]there')
      )
      expect(step()).to.equal('song')
      await press('.skip')
      await save()
      const [song, ...others] = await songs()
      expect(others).to.have.length(0)
      expect(must(song).key).to.equal('C')
    })
  })

  it('adds it to a setlist, the next one, in the key picked on SongSelect or another', async () => {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const ids: string[] = []
    for (const offset of [30, 3, -7]) {
      const setlist = createSetlist({ date: day(offset), name: offset > 3 ? 'Later' : '' } as never)
      await db.addSetlist(setlist)
      ids.push(setlist.id)
    }
    const picked = waiting('In a setlist', {}, { pickedKey: 'D' })
    const { press, choose, element, $, save } = await steps(picked)
    await press('.skip')
    await choose('setlist')
    expect(element._setlistId).to.equal(ids[1])
    expect($('.next').textContent).to.contain('Save and add')
    await save()
    const added = must(must(await db.getSetlist(must(ids[1]))).songs[0])
    expect(added.key).to.equal('D')
    expect(visited).to.deep.equal([`/setlist/${ids[1]}`])

    const again = await steps(waiting('In another', {}, { pickedKey: 'D' }))
    await again.press('.skip')
    await again.choose('setlist')
    const select = again.$('.setlist') as HTMLSelectElement
    select.value = must(ids[0])
    select.dispatchEvent(new Event('change'))
    const { KeyChangeEvent } = await import('../src/components/key-selector.ts')
    again.$('key-selector').dispatchEvent(new KeyChangeEvent('E'))
    await again.save()
    expect(must(must(await db.getSetlist(must(ids[0]))).songs[0]).key).to.equal('E')
    // (and back to the library alone)
    const third = await steps(waiting('Alone'))
    await third.press('.skip')
    await third.choose('setlist')
    await third.choose('library')
    expect(third.has('key-selector')).to.equal(false)
  })

  it('offers the latest setlist where none is to come, and says when it has gone meanwhile', async () => {
    const setlist = createSetlist({ date: '2020-01-05' } as never)
    await db.addSetlist(setlist)
    const { press, choose, element, $ } = await steps(own('Too late'))
    await press('.skip')
    await choose('setlist')
    expect(element._setlistId).to.equal(setlist.id)
    await db.deleteSetlist(setlist.id)
    $('.next').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.equal("Couldn't save Too late.")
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
      const { element, press, step, save } = await steps(
        waiting('Only a title', { chordpro: '{title: Only a title}\n{key: C}\n' })
      )
      expect(element._preview?.differ).to.equal(false)
      await press('.skip')
      await save()
      expect(must((await songs())[0]).importUser).to.equal('Jo')
      const empty = await steps(own('Nothing', '{title: Nothing}\n{key: C}\n'))
      await empty.press('.next')
      expect(empty.step(), 'there is no order to check').to.equal('save')
      expect(step()).to.equal('save')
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

  it('adds it to a setlist that is made for it, once the person has said what that is', async () => {
    const { choose, press, $, element } = await steps(own('For a new one'))
    await press('.skip')
    await choose('new')
    expect($('.next').textContent).to.contain('Save and add')
    $('.next').click()
    const dialog = $('new-setlist-dialog') as NewSetlistDialog
    await waitUntil(() => dialog._details, 'It did not ask')
    expect(await songs(), 'nothing is saved by asking').to.have.length(0)
    dialog.close()
    // (a church's team is led by its worship leaders, and not by a name in words)
    expect(dialog.allowOtherLeader).to.equal(true)
    const alone = element._spaces
    const [space] = alone
    element._spaces = [{ ...must(space), team: { id: 't', churchId: 'c' } as never }]
    await element.updateComplete
    expect(dialog.allowOtherLeader).to.equal(false)
    element._spaces = alone
    const setlist = createSetlist({ date: '2027-01-03', name: 'Epiphany' } as never)
    const from = visited.length
    dialog.dispatchEvent(new NewSetlistEvent(setlist))
    await waitUntil(() => visited.length > from)
    expect(visited).to.deep.equal([`/setlist/${setlist.id}`])
    const made = must(await db.getSetlist(setlist.id))
    expect(made.name).to.equal('Epiphany')
    expect(made.songs.map(({ songUuid }) => songUuid)).to.deep.equal([
      must((await songs())[0]).uuid,
    ])
    await waitUntil(() => !element._saving)
  })

  it('asks for the key of a chart that does not say it, and shows the song in it', async () => {
    const { element, has, $, press, save } = await steps(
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
    await press('.skip')
    await save()
    expect(must((await songs())[0]).key).to.equal('G')
  })

  it('keeps one’s own arrangement as that, though it has CCLI’s wording in it', async () => {
    const text = chartText('Arranged', { head: '{ccli_license: 123}' })
    const { element, press, save, text: said } = await steps(own('Arranged', text))
    expect(element._preview?.read.origin).to.equal('manual')
    await press('.skip')
    expect(said()).to.contain('Its original key is C.')
    await save()
    expect(must((await songs())[0]).importSource).to.equal('manual')
  })

  it('notes the church’s licence number from a chart of SongSelect’s, where the library has none', async () => {
    const licensed = (title: string, licence: string) =>
      waiting(title, { chordpro: chartText(title, { head: `{ccli_license: ${licence}}` }) })
    const save = async (whole: WaitingImport) => {
      const { press, save } = await steps(whole)
      await press('.skip')
      await save()
      return (await getSpaceById(db.spaceId))?.ccliLicence
    }
    expect(await save(waiting('Unlicensed'))).to.equal(undefined)
    expect(await save(licensed('First', '471102'))).to.equal('471102')
    expect(await save(licensed('Second', '999'))).to.equal('471102')
  })

  it('starts again for another library', async () => {
    const other = await createSpace(`Other ${crypto.randomUUID().slice(0, 8)}`)
    spaces.push(other.id)
    const otherDb = await openSpace(other.id)
    await createSong(chartText('Elsewhere', { chord: 'G' }), { importSource: 'file' }, otherDb)
    const { element, press, $, step } = await steps(own('Elsewhere'))
    await press('.skip')
    const select = $('.space') as HTMLSelectElement
    select.value = other.id
    select.dispatchEvent(new Event('change'))
    await waitUntil(() => element._spaceId === other.id && element._step === 0)
    await element.updateComplete
    await waitUntil(() => step() === 'known')
  })

  it('waits for the server before it goes to the song, and says that it is saving', async () => {
    const { element, press, $, removed } = await steps(own('Slow'))
    let sent: (() => void) | undefined
    element.keep = () =>
      new Promise<void>(resolve => {
        sent = resolve
      })
    await press('.skip')
    $('.next').click()
    await waitUntil(() => element._saving)
    await waitUntil(async () => (await songs()).length === 1)
    await element.updateComplete
    expect($('.next').textContent).to.contain('Saving…')
    expect(($('.next') as HTMLButtonElement).disabled).to.equal(true)
    expect(visited).to.have.length(0)
    await waitUntil(() => sent)
    must(sent)()
    await waitUntil(() => visited.length)
    expect(removed).to.have.length(1)
  })

  it('goes on waiting, and says so, when it does not reach the server, and can be sent again', async () => {
    const { element, press, $, removed } = await steps(waiting('Not sent'))
    const { keep } = element
    element.keep = async () => {
      throw new Error('down')
    }
    await press('.skip')
    $('.next').click()
    await waitUntil(() => shownToast())
    expect(must(shownToast()).message).to.contain('not on the server')
    expect(await songs()).to.have.length(2)
    expect(removed).to.have.length(0)
    element.keep = keep
    must(must(shownToast()).action).run()
    await waitUntil(() => removed.length)
  })

  it('says when it could not be saved or removed, with a way to try again', async () => {
    const { element, press, $ } = await steps(own('Full'))
    const { saveLibraryBundle, saveChordPro, saveSong } = Object.getPrototypeOf(db)
    const proto = Object.getPrototypeOf(db)
    const full = async () => {
      throw new Error('disk full')
    }
    Object.assign(proto, { saveLibraryBundle: full, saveChordPro: full, saveSong: full })
    try {
      await press('.skip')
      $('.next').click()
      await waitUntil(() => shownToast())
    } finally {
      Object.assign(proto, { saveLibraryBundle, saveChordPro, saveSong })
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
