/** Changing the chords of a setlist's songs on their lead sheets, on the setlist page (setlist/chords-controller.ts). What is asked is in chord-editor.test.ts */
import { expect } from '@open-wc/testing'
import type { ChordEditor } from '../src/components/chord-editor.ts'
import type { SongSection } from '../src/components/song-section.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { setSpaceReadOnly } from '../src/js/space.ts'
import { makeEntry } from './builders.ts'
import { addRedSky } from './red-sky.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { settle, waitUntil } from './test-helpers.ts'

const { describe, it, before, after, afterEach } = window

describe('the setlist page: the songs’ chords', () => {
  const rig = useSetlistPage()
  const { $ } = rig
  let song: SongRecord

  before(async () => {
    song = await addRedSky(rig.db)
  })
  after(() => rig.db.deleteSong(song.uuid))
  afterEach(async () => {
    sessionStorage.clear()
    await setSpaceReadOnly(rig.db.spaceId, false)
  })

  const editor = () => must($<ChordEditor>('chord-editor'))
  const sections = (index = 0) => [
    ...($(`#song-${index} song-display`)?.shadowRoot?.querySelectorAll('song-section') ?? []),
  ]
  const pressable = (index = 0) =>
    sections(index).flatMap(section => [
      ...must(section.shadowRoot).querySelectorAll<HTMLElement>('.chord-press'),
    ])
  const words = (index = 0) =>
    sections(index)
      .map(section => section.shadowRoot?.querySelector('.section-content')?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, '')
  const toggle = () =>
    must(
      $('#app-header')?.shadowRoot?.querySelector<HTMLElement>('[aria-label="Toggle edit mode"]')
    ).click()

  /** A setlist of it, in A, and a song with no lead sheet; the first is in view */
  async function open() {
    const other = must(rig.songs[0])
    const setlist = await rig.open(2, {
      songs: [
        makeEntry({ order: 0, songId: song.id, songUuid: song.uuid, key: 'A' }),
        makeEntry({ order: 1, songId: other.id, songUuid: other.uuid, key: 'G' }),
      ],
    })
    await rig.page.showSong(0, true)
    rig.page.currentSongIndex = 0
    return setlist
  }
  async function edit() {
    toggle()
    await waitUntil(() => pressable().length > 0, 'the chords can be pressed')
  }
  /** Change the chorus's chord */
  async function change(to: string | null = 'Bm') {
    const session = must(editor().session)
    session.set({ bar: 1, index: 0 }, to)
    editor().dispatchEvent(
      new (await import('../src/components/chord-editor.ts')).ChordsChangedEvent(session)
    )
    await settle()
    await rig.page.refreshSong(0)
    return session
  }

  it('can be pressed in edit mode, for a song that was made from its lead sheet', async () => {
    await open()
    expect(pressable()).to.have.length(0)
    await edit()
    expect(pressable().map(each => each.textContent?.trim())).to.deep.equal([
      'A',
      'D',
      'A',
      'D',
      'E',
    ])
    toggle()
    await waitUntil(() => pressable().length === 0, 'not outside it')

    await rig.page.showSong(1, true)
    rig.page.currentSongIndex = 1
    rig.page.chords.follow()
    toggle()
    await rig.page.chords.prepare()
    expect(editor().session).to.equal(null)
    expect(pressable(1)).to.have.length(0)
  })

  it('cannot, by someone who may not change the library’s songs', async () => {
    await setSpaceReadOnly(rig.db.spaceId, true)
    await open()
    toggle()
    await rig.page.chords.prepare()
    await settle()
    expect(pressable()).to.have.length(0)
  })

  it('ask what to change one to, in the key the setlist has it in', async () => {
    await open()
    await edit()
    const asked: unknown[] = []
    editor().press = async (event, key) => void asked.push([event.at, event.shown, key])
    // (a tap is too easily made by accident)
    must(pressable()[4]).dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))
    expect(asked).to.deep.equal([])
    must(pressable()[4]).click()
    expect(asked).to.deep.equal([[{ bar: 1, index: 0 }, 'E', 'A']])
  })

  it('leave the words of their line to be held for an annotation, and open none themselves', async () => {
    await open()
    await edit()
    editor().press = async () => undefined
    must(pressable()[4]).click()
    expect($('annotation-editor')).to.equal(null)
    must(sections()[2]?.shadowRoot?.querySelector<HTMLElement>('.lyrics')).click()
    await waitUntil(
      () => $('annotation-editor')?.shadowRoot?.querySelector<HTMLDialogElement>('dialog')?.open,
      'the annotation editor opens'
    )
  })

  it('can be pressed in the bar grid, one that was changed marked', async () => {
    await open()
    await rig.page.applyMelodyMode(0)
    await edit()
    await change()
    const [verse, , chorus] = sections() as [SongSection, SongSection, SongSection]
    for (const section of [verse, chorus]) {
      section.hideMode = 'lyrics'
      await section.updateComplete
    }
    const inGrid = async (section: SongSection) => {
      const grid = must(section.shadowRoot?.querySelector('bar-grid'))
      await grid.updateComplete
      return [...must(grid.shadowRoot).querySelectorAll<HTMLElement>('.chord-press')]
    }
    const asked: unknown[] = []
    editor().press = async event => void asked.push([event.at, event.shown])
    const [first, second] = await inGrid(verse)
    must(second).click()
    const [last] = await inGrid(chorus)
    must(last).click()
    // (the words written as a chord, between the two of the verse, are no chord)
    expect(asked).to.deep.equal([
      [{ bar: 0, index: 2 }, 'D'],
      [{ bar: 1, index: 0 }, 'C#m'],
    ])
    expect(must(first).classList.contains('changed')).to.equal(false)
    expect(must(last).classList.contains('changed')).to.equal(true)
  })

  it('are drawn as they were changed, in edit mode or not, and still are when the setlist is made again in another key', async () => {
    const setlist = await open()
    await edit()
    await change()
    expect(words()).to.contain('C#mnight')
    const content = must($('#song-0 song-content')) as HTMLElement & { parsed: unknown }
    const { parsed } = content
    await rig.page.refreshSong(0)
    expect(content.parsed).to.equal(parsed)
    toggle()
    await waitUntil(() => pressable().length === 0, 'edit mode is left')
    expect(words()).to.contain('C#mnight')
    // (one that is taken out leaves its word, with none to press)
    toggle()
    await waitUntil(() => pressable().length === 5, 'edit mode is on again')
    must(editor().session).undo()
    await change(null)
    expect(pressable()).to.have.length(4)
    expect(words()).to.contain('night')
    must(editor().session).undo()
    await change()
    await rig.page.changeSongKeyInSetlist(0, 'D')
    await waitUntil(() => words().includes('F#mnight'), 'it is in the new key')
    expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.key).to.equal('D')
    rig.page.currentSongIndex = 0
    rig.page.chords.follow()
    expect(editor().session?.changes).to.have.length(1)
  })

  it('are on its lead sheet too', async () => {
    await open()
    await rig.page.applyMelodyMode(0)
    await edit()
    const content = must($('#song-0 song-content')) as HTMLElement & {
      score: { melody: { measures: { chords: { text: string }[] }[] } } | null
    }
    const chorus = () => content.score?.melody.measures[1]?.chords[0]?.text
    expect(chorus()).to.equal('D')
    await change()
    expect(chorus()).to.equal('Bm')
  })

  it('are saved as a variant the setlist then plays, whose chords can be pressed at once', async () => {
    const setlist = await open()
    await edit()
    const session = await change()
    const saved = await session.save({ label: 'Evening', byDefault: false })
    session.clear()
    const { tellEdited } = await import('../src/js/chart-edited.ts')
    tellEdited(editor(), saved, { from: song.uuid, label: 'Evening', defaultIn: null })
    await waitUntil(
      () => rig.page.songs[0]?._setlistEntry.songUuid === saved.song.uuid,
      'the setlist plays it'
    )
    await waitUntil(() => editor().session?.uuid === saved.song.uuid, 'it can be changed again')
    await waitUntil(() => pressable().length === 5, 'its chords can be pressed')
    expect(words()).to.contain('C#mnight')
    expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.songUuid).to.equal(saved.song.uuid)
    await saved.undo()
  })

  it('are left alone where the song was taken out while they were looked for', async () => {
    await open()
    const { start } = editor()
    editor().start = async (...args) => {
      const session = await start.apply(editor(), args)
      rig.page.songs.shift()
      return session
    }
    toggle()
    await rig.page.chords.prepare()
    await settle()
    expect(editor().session).to.equal(null)
  })

  it('are nothing to a page with no editor, as a received share has', async () => {
    editor().remove()
    await open()
    toggle()
    await rig.page.chords.prepare()
    rig.page.chords.follow()
    expect(pressable()).to.have.length(0)
  })
})
