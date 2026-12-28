/**
 * Changing chords on a lead sheet: the changes that are not saved (chord-session.ts), putting typed ones in (what is typed is in line-chords.test.ts), and the bar and the
 * saving (chord-editor.ts). What a chord is on the sheet is in sheet-chords.node.test.ts, and what saving writes in edited-chart.test.ts.
 */
import { expect, fixture, html } from '@open-wc/testing'
import type { AnnotationEditor } from '../src/components/annotation-editor.ts'
import { type ChordEditor, ChordsChangedEvent } from '../src/components/chord-editor.ts'
import type { LineChordsEditor } from '../src/components/line-chords.ts'
import { AnnotationRequestEvent } from '../src/components/song-section.ts'
import { ChartEditedEvent } from '../src/js/chart-edited.ts'
import { ChordSession } from '../src/js/chord-session.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { type ChordlessDB, openSpace } from '../src/js/db.ts'
import type { LineChords } from '../src/js/line-chords.ts'
import { createSong } from '../src/js/song-utils.ts'
import { createSpace, deleteSpace, setSpaceReadOnly } from '../src/js/space.ts'
import type { ChordFrame } from '../src/js/typed-chord.ts'
import { installFakeAuthWorker } from './fake-auth-worker.ts'
import { must } from './must.ts'
import { addRedSky, RED_SKY } from './red-sky.ts'
import { A11Y, clearToasts, shownToast, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

const G = { bar: 0, index: 0 }
const C = { bar: 0, index: 2 }
const D = { bar: 1, index: 0 }

describe('changing chords', () => {
  let spaceId: string
  let db: ChordlessDB
  let song: SongRecord
  let editor: ChordEditor
  let changed: number
  let edited: ChartEditedEvent[]

  beforeEach(async () => {
    spaceId = (await createSpace(`Chords ${crypto.randomUUID().slice(0, 8)}`)).id
    db = await openSpace(spaceId)
    song = await addRedSky(db)
    editor = await fixture<ChordEditor>(html`<chord-editor></chord-editor>`)
    changed = 0
    edited = []
    editor.addEventListener(ChordsChangedEvent.type, () => changed++)
    editor.addEventListener(ChartEditedEvent.type, event => edited.push(event as ChartEditedEvent))
  })
  afterEach(async () => {
    clearToasts()
    sessionStorage.clear()
    editor.remove()
    db.db?.close()
    await deleteSpace(spaceId)
  })

  const start = async (uuid = song.uuid) => {
    const session = must(await editor.start(uuid, db))
    editor.session = session
    await editor.updateComplete
    return session
  }
  const $ = <T extends HTMLElement>(selector: string) =>
    must(editor.shadowRoot).querySelector<T>(selector)
  const bar = () => $('.bar span')?.textContent?.trim()

  describe('the changes that are not saved', () => {
    it('are shown in the chart and the sheet, and each chord says which it is and whether it changed', async () => {
      const session = await start()
      expect(session.shown.text).to.equal(RED_SKY)
      expect(session.shown).to.equal(session.shown)
      session.set(C, 'Am7')
      const { text, score, inText, inBar } = session.shown
      expect(text).to.contain('[G]Red [Am7]sky').and.to.contain('[G]Blue [Am7]sea')
      expect(must(score.measures[0]).chords.map(chord => chord.text)).to.deep.equal([
        'G',
        'softly',
        'Am7',
      ])
      expect(inText.map(place => place.changed)).to.deep.equal([false, true, false, true, false])
      // (the bar grid draws no words that are written as chords)
      expect(inBar(0, 0)).to.deep.equal({ at: G, changed: false })
      expect(inBar(0, 1)).to.deep.equal({ at: C, changed: true })
      expect(inBar(0, 2)).to.equal(undefined)
      expect(inBar(9, 0)).to.equal(undefined)
      expect(session.sungIn(C)).to.deep.equal(['VERSE 1', 'VERSE 2'])
      expect(session.sungIn(D)).to.deep.equal(['CHORUS'])
    })

    it('are the last of each chord, and none for one that is what it was; they are taken back one at a time', async () => {
      const session = await start()
      session.set(G, 'Em')
      session.set(G, null)
      session.set(D, 'Bm')
      expect(session.changes.chords).to.deep.equal([
        { ...G, to: null },
        { ...D, to: 'Bm' },
      ])
      session.undo()
      session.undo()
      expect(session.changes.chords).to.deep.equal([{ ...G, to: 'Em' }])
      session.set(G, 'G')
      expect(session.changes.chords).to.deep.equal([])
      session.undo()
      session.undo()
      expect(session.shown.text).to.equal(RED_SKY)
      expect(sessionStorage.length).to.equal(0)
    })

    it('are there again when the song is come back to, but not over another chart', async () => {
      ;(await start()).set(G, 'Em')
      expect((await start()).changes.chords).to.deep.equal([{ ...G, to: 'Em' }])
      const key = must(sessionStorage.key(0))
      sessionStorage.setItem(key, must(sessionStorage.getItem(key)).replace('Red Sky', 'Red Sea'))
      expect((await start()).changes.chords).to.deep.equal([])
    })

    it('are still there where the device has no room to keep them', async () => {
      const session = await start()
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = () => {
        throw new Error('full')
      }
      try {
        session.set(G, 'Em')
      } finally {
        Storage.prototype.setItem = setItem
      }
      expect(session.count).to.equal(1)
    })
  })

  describe('the words', () => {
    it('are known by their notes, and say which sections sing them', async () => {
      const session = await start()
      const [red, sky] = session.shown.wordsOf(0, 0)
      expect(red).to.deep.equal({
        parts: ['Red'],
        at: [{ bar: 0, voice: 0, event: 0, row: 0 }],
        sungIn: ['VERSE 1'],
      })
      expect(sky?.parts).to.deep.equal(['sky'])
      expect(session.shown.wordsOf(1, 0).map(({ parts }) => parts.join(''))).to.deep.equal([
        'Blue',
        'sea',
      ])
      expect(session.shown.wordsOf(9, 9)).to.deep.equal([])
    })

    it('are not to be changed where they are not those of the sheet, and its chords still are', async () => {
      const text = RED_SKY.replace('night', 'light').replace('Red Sky', 'Red Light')
      const other = await createSong(text, { importSource: 'songselect-lead-sheet' }, db)
      await db.saveScore({ ...must(await db.getScore(song.uuid)), uuid: other.uuid })
      const session = await start(other.uuid)
      expect(session.shown.wordsOf(2, 0)).to.deep.equal([])
      session.set(D, 'Em')
      expect(session.shown.text).to.contain('[Em]light')
    })

    it('that are changed are in the chart and the sheet, counted, taken back, and there when it is come back to', async () => {
      const session = await start()
      const sky = () => must(session.shown.wordsOf(0, 0)[1])
      const put = (to: string) =>
        editor.change(
          session,
          { chords: [], words: [{ word: sky().at, shown: sky().parts, to: [to] }] },
          { key: 'G', capo: 0, nashville: false, nashvilleMinor: 'tonic' },
          'G'
        )
      put('sun')
      expect(session.shown.text).to.contain('[G]Red [C]sun').and.to.contain('[G]Blue [C]sea')
      const note = session.shown.score.measures[0]?.voices[0]?.[1]
      expect(note?.kind === 'note' && note.syllables).to.deep.equal(['sun', 'sea'])
      await editor.updateComplete
      expect(bar()).to.equal('1 change')
      put('sum')
      session.set(D, 'Em')
      expect(session.count).to.equal(2)
      expect((await start()).shown.text)
        .to.contain('[C]sum')
        .and.to.contain('[Em]night')
      session.undo()
      session.undo()
      expect(session.shown.text).to.contain('[C]sun')
      put('sky')
      expect(session.count).to.equal(0)
      expect(session.shown.text).to.equal(RED_SKY)
    })
  })

  describe('starting', () => {
    it('is for a song made from its lead sheet, by someone who may change it', async () => {
      const typed = await createSong('{title: Typed}\n{key: G}\n[G]Words', {}, db)
      expect(await editor.start(typed.uuid, db)).to.equal(null)
      expect(await ChordSession.open(db, 'gone')).to.equal(null)
      await setSpaceReadOnly(spaceId, true)
      expect(await editor.start(song.uuid, db)).to.equal(null)
      await setSpaceReadOnly(spaceId, false)
      expect(await editor.start(song.uuid, db)).to.not.equal(null)
    })

    it('that fails leaves the song as it is', async () => {
      const broken = { spaceId, getSong: () => Promise.reject(new Error('closed')) }
      expect(await editor.start(song.uuid, broken as unknown as ChordlessDB)).to.equal(null)
    })
  })

  describe('the chords of a line', () => {
    const FRAME: ChordFrame = {
      key: 'A',
      capo: 0,
      nashville: false,
      nashvilleMinor: 'relative-major',
    }
    const asker = () => must($<AnnotationEditor>('annotation-editor'))
    const inside = <T extends HTMLElement>(selector: string) =>
      must(must(asker().shadowRoot).querySelector<T>(selector))
    const isOpen = () => Boolean(asker().shadowRoot?.querySelector('dialog')?.open)
    const LINE: LineChords = {
      units: [[{ lyrics: 'Red ', chord: 'A', at: G }], [{ lyrics: 'sky', chord: 'D', at: C }]],
      frame: FRAME,
    }
    const held = (chords: LineChords | null) =>
      new AnnotationRequestEvent(
        { songIndex: 0, sectionIndex: 0 },
        { place: 'line', line: 0 },
        document.body,
        { chords }
      )

    it('are put in the sheet’s key, and counted', async () => {
      const session = await start()
      editor.change(session, { chords: [], words: [] }, FRAME, 'A')
      expect(changed).to.equal(0)
      const typed = [
        { at: C, to: 'Bm7' },
        { at: D, to: null },
      ]
      editor.change(session, { chords: typed, words: [] }, FRAME, 'A')
      expect(session.changes.chords).to.deep.equal([
        { ...C, to: 'Am7' },
        { ...D, to: null },
      ])
      expect(changed).to.equal(1)
      await editor.updateComplete
      expect(bar()).to.equal('2 chords changed')
    })

    it('are asked for alone, where there are no annotations', async () => {
      const session = await start()
      const done = editor.ask(held(LINE), 'A')
      await waitUntil(isOpen, 'it to open')
      expect(inside('h2').textContent).to.equal('Chords of “Red sky”')
      const line = inside<LineChordsEditor>('line-chords')
      expect(line.sungIn(C)).to.deep.equal(['VERSE 1', 'VERSE 2'])
      const field = must(line.shadowRoot?.querySelector('input'))
      field.value = 'e'
      field.dispatchEvent(new Event('input'))
      inside('.primary').click()
      await done
      expect(session.changes.chords).to.deep.equal([{ ...G, to: 'D' }])
    })

    it('of a bar has no words to name it by, and nothing changes when it is cancelled', async () => {
      const session = await start()
      const units = [[{ lyrics: '', chord: 'E', at: D }]]
      const done = editor.ask(held({ units, frame: FRAME }), 'A')
      await waitUntil(isOpen, 'it to open')
      expect(inside('h2').textContent).to.equal('Chords of this bar')
      inside('.actions .btn').click()
      await done
      expect(session.changes.chords).to.deep.equal([])
    })

    it('are not asked for in a line that has none, or a song with no session', async () => {
      await editor.ask(held(LINE), 'A')
      await start()
      await editor.ask(held(null), 'A')
      expect(isOpen()).to.equal(false)
    })
  })

  describe('the bar', () => {
    const button = (selector: string) => must($(selector))
    const isAsking = () => Boolean($<HTMLElement & { open: boolean }>('app-modal')?.open)
    async function startWith(to: string) {
      const session = await start()
      session.set(D, to)
      editor.session = null
      await editor.updateComplete
      editor.session = session
      await editor.updateComplete
      return session
    }
    async function ask() {
      button('.open-save').click()
      await waitUntil(isAsking, 'the dialog to open')
      await editor.updateComplete
    }

    it('is there while the song in view has changes, and undoes them', async () => {
      await startWith('Bm')
      expect(bar()).to.equal('1 chord changed')
      expect(document.body.hasAttribute('data-chords-changed')).to.equal(true)
      button('.undo').click()
      await editor.updateComplete
      expect(bar()).to.equal(undefined)
      expect(changed).to.equal(1)
      expect(document.body.hasAttribute('data-chords-changed')).to.equal(false)
    })

    it('saves them as a variant with a name, and as the default', async () => {
      const session = await startWith('Bm')
      await ask()
      await expect(editor).to.be.accessible(A11Y)
      const name = button('.name input') as HTMLInputElement
      name.value = ' '
      name.dispatchEvent(new Event('input'))
      const byDefault = button('.default input') as HTMLInputElement
      byDefault.click()
      button('.save').click()
      button('.save').click()
      await waitUntil(() => edited.length, 'it to be saved')
      const [event] = edited
      expect(event?.from).to.equal(song.uuid)
      const saved = must(await db.getSong(must(event).uuid))
      expect(saved).to.include({
        variantLabel: 'Edited',
        isDefault: true,
        importSource: 'edited-lead-sheet',
      })
      expect(edited).to.have.length(1)
      expect(session.changes.chords).to.deep.equal([])
      expect(isAsking()).to.equal(false)
      expect(shownToast()?.message).to.contain('Saved as Edited')

      // Changed again, that variant is changed itself, and stays the default
      const again = await start(saved.uuid)
      expect(again).to.include({ inPlace: true, isDefault: true, label: 'Edited' })
      again.set(G, 'Em')
      editor.session = null
      await editor.updateComplete
      editor.session = again
      await editor.updateComplete
      await ask()
      expect($('.default')).to.equal(null)
      button('.save').click()
      await waitUntil(() => edited.length === 2, 'it to be saved again')
      expect(edited[1]?.uuid).to.equal(saved.uuid)
    })

    it('saves them with who changed them, and leaves the default as it is', async () => {
      const { worker, uninstall } = installFakeAuthWorker()
      const user = { name: 'Jo', email: 'jo@example.com' }
      worker.stored = { blob: '', metadata: { user } as never, updated_at: '' }
      try {
        await startWith('Bm')
        await ask()
        button('.save').click()
        await waitUntil(() => edited.length, 'it to be saved')
        const saved = must(await db.getSong(must(edited[0]).uuid))
        expect(saved).to.include({ importUser: 'Jo', isDefault: false })
      } finally {
        uninstall()
      }
    })

    it('says why they could not be saved, and keeps them', async () => {
      const session = await startWith('Bm')
      await ask()
      await db.deleteScore(song.uuid)
      button('.save').click()
      await waitUntil(() => $('.error'), 'the reason')
      expect($('.error')?.textContent).to.contain('could not be saved')
      expect(session.count).to.equal(1)
      button('.cancel').click()
      await waitUntil(() => !isAsking(), 'the dialog to close')
    })

    it('gives them all up, with a way back', async () => {
      const session = await startWith('Bm')
      await ask()
      button('.discard').click()
      await editor.updateComplete
      expect(session.changes.chords).to.deep.equal([])
      expect(bar()).to.equal(undefined)
      must(shownToast()?.action).run()
      await editor.updateComplete
      expect(session.count).to.equal(1)
      expect(bar()).to.equal('1 chord changed')
    })

    it('is not there for a song that is not in view, and giving up its changes can still be undone', async () => {
      const session = await startWith('Bm')
      await ask()
      button('.discard').click()
      editor.session = null
      await editor.updateComplete
      must(shownToast()?.action).run()
      await editor.updateComplete
      expect(session.count).to.equal(1)
      expect(bar()).to.equal(undefined)
      expect($('app-modal')).to.equal(null)
    })
  })
})
