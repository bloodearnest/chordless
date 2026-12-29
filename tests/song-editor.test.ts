/** Changing a song itself, in a dialog over the page (song-editor.ts). What typing in a line does is in line-chords.test.ts, and the changes in chord-session.test.ts */
import { expect, fixture, html } from '@open-wc/testing'
import type { BarGrid } from '../src/components/bar-grid.ts'
import type { ChartEditor } from '../src/components/chart-editor.ts'
import { ChordDisplay } from '../src/components/chord-display.ts'
import type { LineChordsEditor } from '../src/components/line-chords.ts'
import type { EditFrom, SongEditor } from '../src/components/song-editor.ts'
import '../src/components/song-editor.ts'
import type { SongSection } from '../src/components/song-section.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import { ChartEditedEvent } from '../src/js/library/chart-edited.ts'
import { createSong } from '../src/js/library/song-add.ts'
import { createSpace, deleteSpace } from '../src/js/spaces/space.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { addRedSky, addStars } from './red-sky.ts'
import { A11Y, clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('song-editor', () => {
  let spaceId: string
  let db: ChordlessDB
  let song: SongRecord
  let editor: SongEditor
  let edited: ChartEditedEvent[]

  beforeEach(async () => {
    spaceId = (await createSpace(`Songs ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
    song = await addRedSky(db)
    editor = await fixture<SongEditor>(html`<song-editor></song-editor>`)
    edited = []
    editor.addEventListener(ChartEditedEvent.type, event => edited.push(event as ChartEditedEvent))
  })
  afterEach(async () => {
    clearToasts()
    sessionStorage.clear()
    editor.remove()
    db.db?.close()
    await deleteSpace(spaceId)
  })

  const $ = <T extends HTMLElement>(selector: string) =>
    must(editor.shadowRoot).querySelector<T>(selector)
  const isOpen = () => Boolean($<HTMLElement & { open: boolean }>('app-modal')?.open)
  /** What is in an element, and in the components in it */
  const within = (root: ParentNode, selector: string): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>('*')].flatMap(each => [
      ...(each.matches(selector) ? [each] : []),
      ...(each.shadowRoot ? within(each.shadowRoot, selector) : []),
    ])
  const drawn = () => within(must(editor.shadowRoot), 'song-section') as SongSection[]
  const lines = () => within(must(editor.shadowRoot), '.choice')
  /** The words of a line, each with the chord that is over it */
  const shown = () =>
    lines().map(line =>
      within(line, 'chord-display, .lyrics')
        .map(each => (each instanceof ChordDisplay ? each.chord : each.textContent))
        .join('')
        .trim()
    )
  const press = async (selector: string) => {
    must($(selector)).click()
    await editor.updateComplete
  }
  const choice = (isFix: boolean) =>
    must(editor.shadowRoot).querySelectorAll<HTMLInputElement>('.what input')[
      isFix ? 0 : 1
    ] as HTMLInputElement
  /** Open a song, and say what for, where it is asked */
  const open = async (from?: EditFrom, which = song, { isFix = false } = {}) => {
    await editor.edit(which, db, from)
    await editor.updateComplete
    if (!$('.what')) return
    choice(isFix).click()
    await editor.updateComplete
    must($('.go')).click()
    await waitUntil(() => !$('.what'), 'the question is answered')
    await waitUntil(
      () => isOpen() || $<ChartEditor>('chart-editor')?._modal.value?.open,
      'it opens'
    )
    await editor.updateComplete
  }
  const inLine = () => must($<LineChordsEditor>('line-chords'))
  const box = <K extends 'input' | 'textarea'>(name: K) => {
    const root = must(inLine().shadowRoot)
    return must(root.querySelector(name)) as HTMLElementTagNameMap[K]
  }
  const openLine = async (nth: number) => {
    must(lines()[nth]).click()
    await waitUntil(() => $('line-chords'), 'the line to open')
    await inLine().updateComplete
  }
  const type = async (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await inLine().updateComplete
  }
  const typeWords = async (nth: number, text: string) => {
    await openLine(nth)
    await type(box('textarea'), text)
  }
  const isDisabled = (selector: string) => must($<HTMLButtonElement>(selector)).disabled

  it('shows all of the song, in the key it is in where it was opened', async () => {
    await open({ key: 'A' })
    expect(isOpen()).to.equal(true)
    await expect(editor).to.be.accessible(A11Y)
    expect(shown()).to.deep.equal(['ARed Dsky', 'ABlue Dsea', 'Enight'])
    expect($('.hint')?.textContent).to.equal('Tap the line you want to change')
    expect($('.key')?.textContent).to.equal('The chords are in A.')
    expect(isDisabled('.next')).to.equal(true)
    expect(isDisabled('.undo')).to.equal(true)
    await open()
    expect(shown()[0]).to.equal('GRed Csky')
  })

  it('draws the song as the page does: an intro in its bars, which are changed together, under them', async () => {
    await open({}, await addStars(db))
    const grid = () => within(must(editor.shadowRoot), 'bar-grid')[0] as BarGrid
    // (which are laid out apart from those of the page behind)
    expect(grid().group).to.equal('editor')
    expect(lines()[0]?.contains(grid())).to.equal(true)
    await openLine(0)
    expect(grid().isConnected).to.equal(true)
    expect(inLine().shadowRoot?.querySelectorAll('button.chord')).to.have.length(2)
    await type(box('input'), 'Em')
    await press('.done')
    expect(shown()[0]).to.contain('Em')
    expect(lines().map(line => line.classList.contains('changed'))).to.deep.equal([
      true,
      false,
      false,
    ])
  })

  it('has the sections in the order of the setlist it is opened from, those not sung too', async () => {
    await open({ order: { sung: [2, 0], notSung: [1] } })
    expect(drawn().map(({ label }) => label)).to.deep.equal(['CHORUS', 'VERSE 1', 'VERSE 2'])
    await openLine(0)
    expect(box('textarea').value).to.equal('night')
  })

  it('opens a line with a tap, and takes its words and chords together, marked and counted', async () => {
    await open({ key: 'A' })
    await openLine(0)
    await expect(editor).to.be.accessible(A11Y)
    expect(box('textarea').value).to.equal('Red sky')
    must(inLine().shadowRoot?.querySelectorAll<HTMLElement>('button.chord')[1]).click()
    await inLine().updateComplete
    expect(inLine().shadowRoot?.querySelector('.sung-in')?.textContent).to.contain(
      'VERSE 1 and VERSE 2'
    )
    await type(box('input'), 'bm7')
    await type(box('textarea'), 'Red sun')
    await press('.done')
    expect(shown()).to.deep.equal(['ARed Bm7sun', 'ABlue Bm7sea', 'Enight'])
    expect(lines().map(line => line.classList.contains('changed'))).to.deep.equal([
      true,
      true,
      false,
    ])
    expect($('.count')?.textContent).to.equal('2 changes')
    await waitUntil(() => drawn()[0]?.shadowRoot?.activeElement === lines()[0], 'it is on the line')
    await press('.undo')
    await press('.undo')
    expect(shown()[0]).to.equal('ARed Dsky')
    expect($('.count')?.textContent).to.equal('')
  })

  it('shows a line whose chords are taken out as its words alone', async () => {
    await open()
    await openLine(2)
    const root = must(inLine().shadowRoot)
    must(root.querySelector<HTMLElement>('button.chord')).click()
    await inLine().updateComplete
    must(root.querySelector<HTMLElement>('.none')).click()
    await press('.done')
    expect(shown()[2]).to.equal('night')
    expect(within(must(lines()[2]), 'chord-display')).to.deep.equal([])
  })

  it('goes from one line to the next, but not from one that says something that cannot be', async () => {
    await open()
    await typeWords(0, 'Red sun')
    // (the line that is open is no button, so the next is the first of them)
    await openLine(0)
    expect(box('textarea').value).to.equal('Blue sea')
    await type(box('textarea'), 'Blue green sea')
    must(lines()[1]).click()
    await inLine().updateComplete
    expect(inLine().shadowRoot?.querySelector('.error')).to.not.equal(null)
    await press('.next')
    expect($('form')).to.equal(null)
    await press('.done')
    expect($('line-chords')).to.not.equal(null)
    await press('.leave')
    await editor.updateComplete
    expect(shown()).to.deep.equal(['GRed Csun', 'GBlue Csea', 'Dnight'])
  })

  it('closes a line with Enter in a box, but not on a chord', async () => {
    await open()
    await typeWords(0, 'Red sun')
    const enter = (on: Element, key = 'Enter') =>
      on.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true })
      )
    enter(must(inLine().shadowRoot?.querySelector('button.chord')))
    enter(box('textarea'), 'a')
    await editor.updateComplete
    expect($('line-chords')).to.not.equal(null)
    enter(box('textarea'))
    await editor.updateComplete
    expect(shown()[0]).to.equal('GRed Csun')
  })

  it('has nothing to look over where a line was opened and left as it was', async () => {
    await open()
    await openLine(0)
    await press('.next')
    expect($('form')).to.equal(null)
    expect($('line-chords')).to.equal(null)
  })

  it('looks over what was changed, and saves it as a variant that the setlist can play', async () => {
    await open({ key: 'A', inSetlist: true })
    await typeWords(0, 'Red sun')
    await press('.done')
    await press('.next')
    await expect(editor).to.be.accessible(A11Y)
    expect($('li')?.textContent).to.equal('VERSE 1[A]Red [D]sky[A]Red [D]sun')
    await press('.back')
    expect(lines()).to.have.length(3)
    await press('.next')
    const name = must($<HTMLInputElement>('.name input'))
    name.value = 'Evening'
    name.dispatchEvent(new Event('input'))
    must($('.save')).click()
    must($('.save')).click()
    await waitUntil(() => edited.length, 'it to be saved')
    expect(edited[0]?.from).to.equal(song.uuid)
    expect(await db.getSong(must(edited[0]).uuid)).to.include({
      variantLabel: 'Evening',
      isDefault: false,
      importSource: 'edited-lead-sheet',
    })
    expect(isOpen()).to.equal(false)
    expect(shownToast()?.message).to.contain('Saved as Evening')
    await waitUntil(() => sessionStorage.length === 0, 'nothing is left to save')
    expect(edited).to.have.length(1)
  })

  it('leaves the setlist as it is where that is asked, and can make it the default', async () => {
    const { worker, uninstall } = installFakeAuthWorker()
    const user = { name: 'Jo', email: 'jo@example.com' }
    worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
    try {
      await open({ inSetlist: true })
      await typeWords(0, 'Red sun')
      await press('.next')
      await press('.use-here input')
      await press('.default input')
      const name = must($<HTMLInputElement>('.name input'))
      name.value = ' '
      name.dispatchEvent(new Event('input'))
      await press('.save')
      await waitUntil(() => edited.length, 'it to be saved')
      expect(edited[0]?.from).to.equal(null)
      const saved = must(await db.getSong(must(edited[0]).uuid))
      expect(saved).to.include({ variantLabel: 'Edited', isDefault: true, importUser: 'Jo' })

      // Changed again, that variant is changed itself, which asks for neither
      await open({ inSetlist: true }, saved)
      await typeWords(0, 'Red sea')
      await press('.next')
      expect($('.use-here')).to.equal(null)
      expect($('.default')).to.equal(null)
      expect($('.save')?.textContent?.trim()).to.equal('Save')
      await press('.save')
      await waitUntil(() => edited.length === 2, 'it to be saved again')
      expect(edited[1]?.uuid).to.equal(saved.uuid)
    } finally {
      uninstall()
    }
  })

  it('says why it could not be saved, and keeps what was changed for the next time', async () => {
    await open()
    await typeWords(0, 'Red sun')
    await press('.next')
    const score = must(await db.getScore(song.uuid))
    await db.deleteScore(song.uuid)
    await press('.save')
    await waitUntil(() => $('.error'), 'the reason')
    expect($('.error')?.textContent).to.contain('could not be saved')
    await db.saveScore(score)
    must($<HTMLElement & { close(): void }>('app-modal')).close()
    await waitUntil(() => shownToast(), 'it says so')
    expect(shownToast()?.message).to.contain('not saved')

    await open()
    expect(shown()[0]).to.equal('GRed Csun')
    expect($('.resumed')).to.not.equal(null)
    await press('.again')
    expect(shown()[0]).to.equal('GRed Csky')
    expect($('.resumed')).to.equal(null)
    clearToasts()
    must($<HTMLElement & { close(): void }>('app-modal')).close()
    await waitUntil(() => !$('app-modal'), 'it is closed')
    expect(shownToast()).to.equal(null)
  })

  it('has the lines that are chords alone too, and says of one that it is gone', async () => {
    await open({}, await addStars(db))
    expect(shown()).to.deep.equal(['GC', 'DStars', 'GCEm'])
    await openLine(2)
    for (const nth of [0, 1, 2]) {
      const root = must(inLine().shadowRoot)
      must(root.querySelectorAll<HTMLElement>('button.chord')[nth]).click()
      await inLine().updateComplete
      must(root.querySelector<HTMLElement>('.none')).click()
      await inLine().updateComplete
    }
    expect(inLine().shadowRoot?.querySelector('.lyrics')).to.equal(null)
    await press('.next')
    expect($('li del')?.textContent).to.equal('[G] [C] [Em]')
    expect($('li ins')).to.equal(null)
  })

  describe('asks what one is doing', () => {
    it('with a mistake to put right first, and can be left', async () => {
      await editor.edit(song, db)
      await editor.updateComplete
      await expect(editor).to.be.accessible(A11Y)
      expect($('legend')?.textContent).to.equal('What are you doing?')
      expect(choice(true).checked).to.equal(true)
      await press('.foot .btn')
      await waitUntil(() => !$('.what'), 'it is closed')
      expect($('app-modal')).to.equal(null)
    })

    it('but only for a variant of a song that has a sheet its chart is not on', async () => {
      const odd = await createSong('{title: Odd}\n{key: G}\n[G]Words', {}, db)
      await db.saveScore({ ...must(await db.getScore(song.uuid)), uuid: odd.uuid })
      await editor.edit(odd, db)
      await editor.updateComplete
      expect([choice(true).disabled, choice(false).checked]).to.deep.equal([true, true])
      expect($('.what')?.textContent).to.contain('no longer matches its lead sheet')
    })
  })

  describe('putting a mistake right', () => {
    it('changes the song itself, for all its setlists, and says how to go back', async () => {
      await db.saveSetlist(
        makeSetlist({ id: 'sunday', songs: [makeEntry({ songId: song.id, songUuid: song.uuid })] })
      )
      await open({ key: 'A', inSetlist: true }, song, { isFix: true })
      expect($<HTMLElement & { heading: string }>('app-modal')?.heading).to.equal('Fixing Red Sky')
      await typeWords(0, 'Red sun')
      await press('.next')
      await expect(editor).to.be.accessible(A11Y)
      expect($('.name')).to.equal(null)
      expect($('form p')?.textContent).to.contain('It is in 1 setlist.')
      expect($('.save')?.textContent?.trim()).to.equal('Fix the song')
      await press('.save')
      await waitUntil(() => edited.length, 'it to be saved')
      expect([edited[0]?.uuid, edited[0]?.from]).to.deep.equal([song.uuid, song.uuid])
      expect(await db.getSongVariants(song.id)).to.have.length(1)
      expect(shownToast()?.message).to.equal('Fixed Red Sky.')

      // Opened again, it is as it was put right, with nothing to save
      await open({}, must(await db.getSong(song.uuid)), { isFix: true })
      expect(shown()[0]).to.equal('GRed Csun')
      expect(isDisabled('.next')).to.equal(true)
    })

    it('says nothing of setlists where none has it', async () => {
      await open({}, song, { isFix: true })
      await typeWords(0, 'Red sun')
      await press('.next')
      expect($('form p')?.textContent).to.contain('for everyone who has it')
      expect($('form p')?.textContent).to.not.contain('setlist')
    })

    it('is of its text where it has no lead sheet', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Wrods', {}, db)
      await open({}, typed, { isFix: true })
      const text = must($<ChartEditor>('chart-editor')?.shadowRoot)
      const area = must(text.querySelector('textarea'))
      area.value = area.value.replace('Wrods', 'Words')
      area.dispatchEvent(new Event('input'))
      await $<ChartEditor>('chart-editor')?.updateComplete
      expect(text.querySelector('.name')).to.equal(null)
      expect(text.textContent).to.contain('go back to the original')
      must(text.querySelector<HTMLElement>('.save')).click()
      await waitUntil(() => edited.length, 'it to be saved')
      expect(edited[0]?.uuid).to.equal(typed.uuid)
      expect(must(await db.getChordPro(typed.chordproFileId)).base).to.contain('Wrods')
      expect(shownToast()?.message).to.equal('Fixed Typed.')
    })
  })

  describe('as text', () => {
    const text = () => must($<ChartEditor>('chart-editor'))
    const isTextOpen = () => Boolean(text()._modal.value?.open)

    it('is how a song with no lead sheet is edited, or one that cannot be read', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Words', {}, db)
      await open({}, typed)
      expect($('app-modal')).to.equal(null)
      expect(isTextOpen()).to.equal(true)
      text()._modal.value?.close()
      const broken = Object.create(db, {
        getScore: { value: () => Promise.reject(new Error('no')) },
      })
      await editor.edit(song, broken as ChordlessDB).catch(() => undefined)
      expect($('.line')).to.equal(null)
    })

    it('can be chosen for one that has', async () => {
      await open()
      await press('.as-text')
      await waitUntil(isTextOpen, 'its text is open')
      expect($('app-modal')).to.equal(null)
    })
  })
})
