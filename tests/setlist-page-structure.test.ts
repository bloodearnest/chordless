/**
 * A song of a setlist drawn in its lead sheet's structure (docs/RECONCILE.md, "Structures"; src/js/structure-drawing.ts): the page draws
 * the sheet's own parts, and its keys, sections, annotations and notes go on working on them. What is drawn is in
 * structure-drawing.node.test.ts; the chart's structure in setlist-page-songs.test.ts.
 */
import { expect } from '@open-wc/testing'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import {
  AnnotationRequestEvent,
  SectionToggleEvent,
  type SongSection,
} from '../src/components/song-section.ts'
import { SongDisplayChangeEvent } from '../src/components/song-settings-popover.ts'
import type { StructureViewer } from '../src/components/structure-viewer.ts'
import { setStructureViewer } from '../src/js/preferences.ts'
import type { ScoreMeasure } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { loadSetlistAnnotations } from '../src/js/setlist/local-state.ts'
import { buildPrintSongs, printChoices } from '../src/js/setlist/print-controller.ts'
import { type FormDocument, formDocument } from '../src/js/song-form-document.ts'
import { makeEntry, makeSong } from './builders.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach } = window

const CHART = [
  '{title: Echo}',
  '{key: C}',
  '{comment: Intro}',
  '[C] [G]',
  '{comment: Verse 1}',
  '[C]baco bado [G]bafo bago',
  '{comment: Chorus}',
  '[F]caco cado cafo cago',
].join('\n')

/** Two bars with two words each, a chord at the start of each */
const box = (name: string, chords: string[], words: string[]): ScoreMeasure[] =>
  [0, 1].map(k =>
    bar(
      [0, 1].map(i =>
        note('C', 4, { start: i * 2, duration: 2, syllables: [words[k * 2 + i] ?? ''] })
      ),
      { section: k ? null : name, chords: [{ start: 0, text: chords[k] ?? '' }] }
    )
  )
const SHEET = melodyOf(
  'Echo',
  [
    // (a beat to lead in, and the last chord held for a bar)
    bar([note('C', 4, { duration: 1, syllables: ['mm'] })], {
      section: 'INTRO',
      chords: [{ start: 0, text: 'F' }],
      length: 1,
      full: false,
    }),
    ...box('', ['C', 'G'], ['ooh', 'yeah', 'ooh', 'yeah']).map(each => ({
      ...each,
      section: null,
    })),
    bar([note('C', 4, { duration: 4, syllables: ['ooh'] })]),
    ...box('VERSE 1', ['C', 'Am'], ['baco', 'bado', 'bafo', 'bago']),
    ...box('CHORUS', ['F', 'G'], ['caco', 'cado', 'cafo', 'cago']),
  ].map((measure, i) => ({ ...measure, number: i + 1 }))
)

describe('the setlist page: a song in its lead sheet’s structure', () => {
  const rig = useSetlistPage()
  let form: FormDocument
  let uuid = ''

  beforeEach(async () => {
    const xml = writeMusicXml(SHEET)
    form = await formDocument(CHART, { score: SHEET, musicxml: xml })
    uuid = `song-${crypto.randomUUID()}`
    await rig.db.saveChordPro({
      id: `chordpro-${uuid}`,
      content: CHART,
      contentHash: uuid,
      lastModified: Date.now(),
    })
    await rig.db.saveSong(
      makeSong({
        uuid,
        id: `title-${uuid}`,
        title: 'Echo',
        titleNormalized: 'echo',
        chordproFileId: `chordpro-${uuid}`,
        key: 'C',
        originalKey: 'C',
        form: { ...form },
      })
    )
    await rig.db.saveScore({
      uuid,
      xml,
      key: 'C',
      createdDate: '2026-12-23T00:00:00Z',
      modifiedDate: '2026-12-23T00:00:00Z',
      contentHash: uuid,
    })
  })

  const part = (name: string) =>
    must(form.sections.flatMap(section => section.sheet).find(each => each.name === name)).id
  const open = (...names: string[]) => {
    const structure = { steps: names.map(part), from: 'sheet' as const, edited: true }
    return rig.open(0, {
      songs: [
        makeEntry({ order: 0, songId: `title-${uuid}`, songUuid: uuid, key: 'C', structure }),
      ],
    })
  }
  const parts = () => [
    ...(must(rig.$<SongDisplay>('#song-0 song-display')).shadowRoot?.querySelectorAll<SongSection>(
      'song-section'
    ) ?? []),
  ]
  const chordsOf = (section: SongSection | undefined) =>
    section?.lines?.flatMap(line => line.segments.map(segment => segment.chord)).filter(Boolean)
  const shown = () => parts().map(each => [each.label, each.times, chordsOf(each)])

  it('draws the sheet’s parts, with its names and chords, and again in another key', async () => {
    await open('VERSE 1', 'CHORUS', 'CHORUS')
    expect(shown()).to.deep.equal([
      ['VERSE 1', 1, ['C', 'Am']],
      ['CHORUS', 2, ['F', 'G']],
    ])
    await rig.page.changeSongKeyInSetlist(0, 'D')
    await rig.page._drawSong(0)
    await waitUntil(() => chordsOf(parts()[0])?.[0] === 'D', 'the song in D')
    expect(shown()).to.deep.equal([
      ['VERSE 1', 1, ['D', 'Bm']],
      ['CHORUS', 2, ['G', 'A']],
    ])
  })

  it('is drawn in its structure again when its key is changed from the header', async () => {
    await open('VERSE 1', 'CHORUS')
    rig.page.showSong(0, true)
    rig.page.currentSongIndex = 0
    await rig.page.handleKeyChange('E')
    expect(shown()).to.deep.equal([
      ['VERSE 1', 1, ['E', 'C#m']],
      ['CHORUS', 1, ['A', 'B']],
    ])
    // (two at once: the first to have been overtaken draws nothing)
    await Promise.all([rig.page.reRenderSong(0), rig.page.reRenderSong(0)])
    expect(parts().map(each => each.label)).to.deep.equal(['VERSE 1', 'CHORUS'])
  })

  it('keeps the last structure chosen where one is chosen while another is being drawn, and one chosen for a song not drawn yet', async () => {
    await open('VERSE 1', 'CHORUS')
    const dialog = must(rig.root.querySelector('song-structure-dialog'))
    const choose = (steps: string[] | null) => {
      dialog.choose = async () => steps && { steps: steps.map(part), from: 'sheet', edited: true }
      return rig.page.chooseSongStructure(0)
    }
    const real = rig.db.getScore
    let asked = false
    let go = () => {}
    const held = new Promise<void>(resolve => {
      go = resolve
    })
    rig.db.getScore = async (...args) => {
      asked = true
      await held
      return real.apply(rig.db, args)
    }
    try {
      const first = choose(['CHORUS'])
      await waitUntil(() => asked, 'the first to be drawn')
      const second = choose(null)
      await waitUntil(() => !rig.page.songs[0]?._setlistEntry.structure, 'the second to be kept')
      go()
      await Promise.all([first, second])
    } finally {
      rig.db.getScore = real
    }
    expect(rig.page.songs[0]?.drawn).to.equal(null)
    expect(parts().map(each => each.label)).to.deep.equal(['Intro', 'Verse 1', 'Chorus'])
    must(rig.$('#song-0 song-display')).remove()
    await choose(['CHORUS'])
    expect(rig.$('#song-0 song-display')).to.equal(null)
    expect(rig.page.songs[0]?.drawn?.order).to.have.length(1)
  })

  it('has every bar of the sheet’s intro, from the beat that leads in to the one its last chord is held for', async () => {
    await open('INTRO', 'VERSE 1')
    const bars = () => parts()[0]?.placement?.bars ?? []
    await rig.page.applyMelodyMode(0)
    expect(
      bars().map(each => [each.lead ?? 0, each.chords.map(chord => chord.text)])
    ).to.deep.equal([
      [3, ['N.C.', 'F']],
      [0, ['C']],
      [0, ['G']],
      [0, []],
    ])
  })

  it('shows a part with words that are not the song’s as its chords, and so again when it is opened again, in each of its places', async () => {
    await open('INTRO', 'VERSE 1', 'INTRO')
    const intros = () => parts().filter(each => each.label === 'INTRO')
    const modes = () => intros().map(each => [each.hideMode, each.isCollapsed])
    expect(modes()).to.deep.equal([
      ['lyrics', false],
      ['lyrics', false],
    ])
    const at = must(intros()[0]).sectionIndex
    // (the second of the two pressed)
    const press = () => must(intros()[1]).dispatchEvent(new SectionToggleEvent(0, at))
    press()
    await waitUntil(() => modes().every(([, folded]) => folded), 'both places to fold')
    press()
    await waitUntil(() => modes().every(([, folded]) => !folded), 'both places to open')
    expect(modes()).to.deep.equal([
      ['lyrics', false],
      ['lyrics', false],
    ])
    // (the words are there for who asks for them)
    await rig.page.sections.setHideMode(0, at, 'show-all')
    expect(modes()).to.deep.equal([
      ['none', false],
      ['none', false],
    ])
    await rig.page.sections.setHideMode(0, at, 'hide')
    await rig.page.sections.setHideMode(0, at, 'hide')
    expect(intros().map(each => [each.hideMode, each.isHidden])).to.deep.equal([
      ['lyrics', false],
      ['lyrics', false],
    ])
  })

  it('keeps an annotation put on a part against the song’s chart, and draws it wherever the part is', async () => {
    const setlist = await open('VERSE 1', 'CHORUS', 'VERSE 1')
    const verse = must(parts()[0])
    verse.dispatchEvent(
      new AnnotationRequestEvent(
        { songIndex: 0, sectionIndex: verse.sectionIndex },
        { place: 'text', line: 0, offset: 5 },
        verse
      )
    )
    const editor = () => rig.root.querySelector('annotation-editor')?.shadowRoot
    await waitUntil(() => editor()?.querySelector('dialog')?.open, 'the editor to open')
    const field = must(editor()?.querySelector('textarea'))
    field.value = 'softly'
    field.dispatchEvent(new Event('input'))
    must(
      [...(editor()?.querySelectorAll('button') ?? [])].find(
        each => each.textContent?.trim() === 'Done'
      )
    ).click()
    const marks = () =>
      parts().map(each =>
        [...(each.shadowRoot?.querySelectorAll('.annotation') ?? [])].map(mark => mark.textContent)
      )
    await waitUntil(() => marks()[0]?.length, 'the annotation to be drawn')
    expect(marks()).to.deep.equal([['softly'], [], ['softly']])
    const kept = loadSetlistAnnotations(setlist.id, { songId: `title-${uuid}`, songUuid: uuid })
    expect(kept[0]?.anchor).to.include({ kind: 'text', label: 'Verse 1', line: 0, offset: 5 })
    // (nor is it moved to the chart's words when the setlist is read again, or edited)
    await rig.page.annotations.healShared()
    expect(
      loadSetlistAnnotations(setlist.id, { songId: `title-${uuid}`, songUuid: uuid })
    ).to.deep.equal(kept)
  })

  describe('and its sheet music (docs/SONG_VERSIONS.md)', () => {
    const sheet = () => rig.$<HTMLElement>('#song-0 score-view:not([hidden])')
    const bar = () => must(rig.$<SongBar>('#song-bar'))
    const change = (...names: string[]) => {
      const dialog = must(rig.root.querySelector('song-structure-dialog'))
      dialog.choose = async () =>
        names.length ? { steps: names.map(part), from: 'sheet', edited: true } : null
      return rig.page.chooseSongStructure(0)
    }
    const show = async (...names: string[]) => {
      await open(...names)
      rig.page.showSong(0, true)
      rig.page.currentSongIndex = 0
      await rig.page.header.showScore(rig.page.songs[0] ?? null)
    }
    const offered = () => [bar().sheetUnavailable, bar().sheetOtherOrder]
    const printed = async () => {
      const host = rig.page._printHost()
      const [choice] = await printChoices(host)
      const [song] = await buildPrintSongs(host, 'everything', { 0: 'sheet' })
      return [choice?.hasSheet, choice?.otherOrder, Boolean(song?.sheet)]
    }

    it('has the sheet in the sheet’s order, however often a part is sung', async () => {
      await show('INTRO', 'VERSE 1', 'CHORUS', 'CHORUS')
      expect(offered()).to.deep.equal([false, false])
      expect(await printed()).to.deep.equal([true, false, true])
      await rig.page.setMelodyMode(0, true)
      expect(sheet()).to.not.equal(null)
    })

    it('has it on neither page nor paper in another order, even where it is asked for', async () => {
      await show('CHORUS', 'VERSE 1')
      expect(offered()).to.deep.equal([true, true])
      expect(await printed()).to.deep.equal([false, true, false])
      await rig.page.setMelodyMode(0, true)
      expect(sheet()).to.equal(null)
      expect(rig.page._routeFor(0)).to.not.have.property('melody')
    })

    it('puts the sheet away when the order changes, and brings it back with the sheet’s order', async () => {
      await show('INTRO', 'VERSE 1', 'CHORUS')
      await rig.page.setMelodyMode(0, true)
      await change('CHORUS', 'VERSE 1')
      expect(sheet()).to.equal(null)
      expect(parts().map(each => each.label)).to.deep.equal(['CHORUS', 'VERSE 1'])
      expect(offered()).to.deep.equal([true, true])
      await change()
      expect(sheet()).to.not.equal(null)
      expect(bar().display).to.equal('sheet')
      expect(offered()).to.deep.equal([false, false])
    })

    it('leaves the sheet away where another way to show the song was chosen meanwhile', async () => {
      await show('INTRO', 'VERSE 1', 'CHORUS')
      await rig.page.setMelodyMode(0, true)
      await change('CHORUS', 'VERSE 1')
      bar().dispatchEvent(new SongDisplayChangeEvent('lyrics'))
      await change()
      expect(sheet()).to.equal(null)
    })

    it('brings the sheet back when the setlist is drawn again without the structure', async () => {
      const setlist = await open('CHORUS', 'VERSE 1')
      rig.page.showSong(0, true)
      rig.page.currentSongIndex = 0
      await rig.page.setMelodyMode(0, true)
      expect(sheet()).to.equal(null)
      await rig.page.editSetlist(stored => {
        delete must(stored.songs[0]).structure
      })
      await rig.page.renderSetlist(setlist.id)
      await rig.page._drawSong(0)
      await waitUntil(() => sheet(), 'the sheet to come back')
    })
  })

  describe('and the structure viewer (docs/RECONCILE.md)', () => {
    const viewer = () => rig.$<StructureViewer>('#song-0 structure-viewer')
    const entries = () => viewer()?.entries.map(each => [each.code, each.times, each.name])
    const labels = () => parts().map(each => [each.label, each.times])
    const turn = async (on: boolean) => {
      setStructureViewer(on)
      await waitUntil(() => Boolean(viewer()) === on, `the viewer ${on ? 'on' : 'off'}`)
    }
    /** The song with no structure of the leader's */
    const plain = () =>
      rig.open(0, {
        songs: [makeEntry({ order: 0, songId: `title-${uuid}`, songUuid: uuid, key: 'C' })],
      })

    it('is not there, and changes nothing, unless it is turned on', async () => {
      await open('VERSE 1', 'CHORUS', 'VERSE 1')
      expect(viewer()).to.equal(null)
      expect(labels()).to.deep.equal([
        ['VERSE 1', 1],
        ['CHORUS', 1],
        ['VERSE 1', 1],
      ])
      const [song] = await buildPrintSongs(rig.page._printHost(), 'everything', {})
      expect(song?.structure).to.equal('')
    })

    it('has the order sung, over a song with each section once, on and off in the page that is open', async () => {
      await open('VERSE 1', 'CHORUS', 'VERSE 1', 'CHORUS', 'CHORUS')
      rig.page.showSong(0, true)
      rig.page.currentSongIndex = 0
      await turn(true)
      expect(entries()).to.deep.equal([
        ['V1', 1, 'VERSE 1'],
        ['C', 1, 'CHORUS'],
        ['V1', 1, 'VERSE 1'],
        ['C', 2, 'CHORUS'],
      ])
      await waitUntil(() => parts().length === 2, 'each section once')
      expect(labels()).to.deep.equal([
        ['VERSE 1', 1],
        ['CHORUS', 1],
      ])
      const printed = async (as: 'both' | 'sheet') =>
        (await buildPrintSongs(rig.page._printHost(), 'everything', { 0: as }))[0]
      expect((await printed('both'))?.structure).to.equal('V1 C V1 C ×2')
      expect((await printed('both'))?.order).to.have.length(2)
      await turn(false)
      await waitUntil(() => parts().length === 4, 'the song written out')
    })

    it('shows a song the leader set no structure for in its lead sheet’s, and as its chart again when it is off', async () => {
      await plain()
      expect(labels().map(([label]) => label)).to.deep.equal(['Intro', 'Verse 1', 'Chorus'])
      await turn(true)
      expect(entries()?.map(([code]) => code)).to.deep.equal(['I', 'V1', 'C'])
      await waitUntil(() => parts()[1]?.label === 'VERSE 1', 'the sheet’s sections')
      await turn(false)
      await waitUntil(() => parts()[1]?.label === 'Verse 1', 'the chart’s sections')
    })

    it('has none for a song with no structure but its chart’s, which stays as it is written', async () => {
      setStructureViewer(true)
      const [song] = rig.songs
      await rig.open(1)
      expect(rig.page.songs[0]?.title).to.equal(song?.title)
      expect(viewer()).to.equal(null)
      expect(rig.page.songs[0]?.drawn).to.equal(null)
    })

    it('goes by the last of two changes made at once', async () => {
      await open('VERSE 1', 'CHORUS', 'VERSE 1')
      setStructureViewer(true)
      setStructureViewer(false)
      await rig.page.reRenderSong(0)
      expect(viewer()).to.equal(null)
      expect(parts()).to.have.length(3)
    })

    it('keeps up with the key and the structure the leader sets', async () => {
      setStructureViewer(true)
      await open('VERSE 1', 'CHORUS')
      await rig.page.changeSongKeyInSetlist(0, 'D')
      await rig.page._drawSong(0)
      await waitUntil(() => chordsOf(parts()[0])?.[0] === 'D', 'the song in D')
      const first = viewer()
      const dialog = must(rig.root.querySelector('song-structure-dialog'))
      dialog.choose = async () => ({ steps: [part('CHORUS')], from: 'sheet', edited: true })
      await rig.page.chooseSongStructure(0)
      expect(entries()?.map(([code]) => code)).to.deep.equal(['C'])
      // (one viewer, the same one, before the song)
      expect(rig.$$('#song-0 structure-viewer')).to.deep.equal([first])
      expect(rig.$('#song-0')?.firstElementChild).to.equal(first)
    })

    it('scrolls the song to the section tapped, or to the next one shown where that is hidden', async () => {
      setStructureViewer(true)
      await open('INTRO', 'VERSE 1', 'CHORUS')
      const section = must(rig.$('#song-0'))
      const asked: number[] = []
      section.scrollBy = ((options: ScrollToOptions) => {
        asked.push(Math.round(options.top ?? 0))
      }) as typeof section.scrollBy
      const topOf = (at: number) =>
        Math.round(
          must(parts()[at]).getBoundingClientRect().top -
            section.getBoundingClientRect().top -
            Number.parseFloat(getComputedStyle(section).paddingTop)
        )
      const press = (at: number) =>
        must(viewer()?.shadowRoot?.querySelectorAll<HTMLElement>('li button')[at]).click()
      press(2)
      expect(asked).to.deep.equal([topOf(2)])
      must(parts()[1]).style.display = 'none'
      press(1)
      expect(asked[1]).to.equal(topOf(2))
      // (nothing from there on is shown: it stays where it is)
      must(parts()[2]).style.display = 'none'
      press(1)
      expect(asked).to.have.length(2)
    })
  })

  it('draws the chart where the lead sheet cannot be read, and says so to no one but telemetry', async () => {
    const real = rig.db.getScore
    rig.db.getScore = async () => {
      throw new Error('no store')
    }
    try {
      await open('VERSE 1', 'CHORUS')
    } finally {
      rig.db.getScore = real
    }
    expect(rig.page.songs[0]?.drawn).to.equal(null)
    expect(parts().map(each => each.label)).to.deep.equal(['Intro', 'Verse 1', 'Chorus'])
    expect(rig.errors.some(([message]) => String(message).startsWith('[Structure]'))).to.equal(true)
  })
})
