/**
 * The order a song is sung in, beside it in a setlist (docs/RECONCILE.md, "The structure viewer"): the library's or the leader's, over
 * its chart and its lead sheet. What is in the list is in structure-viewer.node.test.ts, and how it looks in structure-viewer.test.ts.
 */
import { expect } from '@open-wc/testing'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import type { StructureViewer } from '../src/components/structure-viewer.ts'
import { setStructureViewer } from '../src/js/preferences.ts'
import type { ScoreMeasure } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { buildPrintSongs, printChoices } from '../src/js/setlist/print-controller.ts'
import { type FormDocument, formDocument } from '../src/js/song-form-document.ts'
import { codeWithTimes } from '../src/js/structure-viewer.ts'
import { makeEntry, makeSong } from './builders.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'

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

describe('the setlist page: the order a song is sung in', () => {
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
  const steps = (names: string[]) =>
    names.length ? { steps: names.map(part), from: 'sheet' as const, edited: true } : null
  /** The setlist, with the song in the order the leader set, or with none set */
  const open = async (...names: string[]) => {
    const structure = steps(names)
    await rig.open(0, {
      songs: [
        makeEntry({
          order: 0,
          songId: `title-${uuid}`,
          songUuid: uuid,
          key: 'C',
          ...(structure ? { structure } : {}),
        }),
      ],
    })
    rig.page.showSong(0, true)
    rig.page.currentSongIndex = 0
    await rig.page.header.showScore(rig.page.songs[0] ?? null)
  }
  /** The leader sets another order, or none */
  const change = (...names: string[]) => {
    must(rig.root.querySelector('song-structure-dialog')).choose = async () => steps(names)
    return rig.page.chooseSongStructure(0)
  }
  const parts = () => [
    ...(must(rig.$<SongDisplay>('#song-0 song-display')).shadowRoot?.querySelectorAll<SongSection>(
      'song-section'
    ) ?? []),
  ]
  const labels = () => parts().map(each => each.label)
  /** The sections that are not hidden */
  const shown = () =>
    parts()
      .filter(each => !each.isHidden)
      .map(each => each.label)
  const WRITTEN = ['Intro', 'Verse 1', 'Chorus']
  const viewer = () => rig.$<StructureViewer>('#song-0 structure-viewer')
  const codes = () => viewer()?.entries.map(codeWithTimes).join(' ')
  const places = () => viewer()?.entries.map(each => each.index)

  it('is the library’s where the leader set none, by the names of the chart’s sections, without being turned on', async () => {
    await open()
    expect(viewer()?.entries).to.deep.equal([
      { code: 'Intro', name: 'Intro', times: 1, index: 0 },
      { code: 'V1', name: 'Verse 1', times: 1, index: 1 },
      { code: 'C', name: 'Chorus', times: 1, index: 2 },
    ])
    expect(labels()).to.deep.equal(WRITTEN)
    expect(rig.page.songs[0]?._setlistEntry.structure).to.equal(undefined)
  })

  it('is the leader’s where they set one, with the song drawn in it: each section once, those not sung last', async () => {
    await open('CHORUS', 'VERSE 1', 'CHORUS', 'CHORUS')
    expect(codes()).to.equal('C V1 C×2')
    expect(places()).to.deep.equal([2, 1, 2])
    expect(labels()).to.deep.equal(['Chorus', 'Verse 1', 'Intro'])
    expect(shown()).to.deep.equal(['Chorus', 'Verse 1'])
  })

  it('leaves the song as its chart is written where the leader’s is a copy they have not edited', async () => {
    await open('CHORUS')
    const song = must(rig.page.songs[0])
    must(song._setlistEntry.structure).edited = false
    await rig.page.reRenderSong(0)
    expect(shown()).to.deep.equal(WRITTEN)
  })

  describe('and the sections that are not sung', () => {
    const press = async (label: string, action: string) => {
      await rig.page.sections.act(0, WRITTEN.indexOf(label), action)
    }
    const kept = (label: string) => rig.page.sections.states[0]?.[WRITTEN.indexOf(label)]

    it('are struck through in edit mode, where a person shows one for themselves, and hides it again', async () => {
      await open('CHORUS')
      expect(shown()).to.deep.equal(['Chorus'])
      await press('Verse 1', 'show-lyrics')
      expect(shown()).to.deep.equal(['Chorus', 'Verse 1'])
      expect(kept('Verse 1')).to.deep.include({ hideMode: 'chords', showsNotSung: true })
      await press('Verse 1', 'show-none')
      expect(shown()).to.deep.equal(['Chorus'])
      // (not hidden by the person: it is there again when it is sung)
      expect(kept('Verse 1')).to.deep.equal({
        hideMode: 'chords',
        isCollapsed: false,
        isHidden: false,
      })
      await press('Verse 1', 'show-none')
      expect(shown()).to.deep.equal(['Chorus'])
      await press('Verse 1', 'show-all')
      expect(shown()).to.deep.equal(['Chorus', 'Verse 1'])
      await press('Verse 1', 'show-none')
      await change('VERSE 1')
      expect(shown()).to.deep.equal(['Verse 1'])
    })

    it('are shown, when they are asked for, where the person had hidden it too', async () => {
      await open()
      await press('Verse 1', 'show-none')
      await change('CHORUS')
      await press('Verse 1', 'show-all')
      expect(shown()).to.deep.equal(['Chorus', 'Verse 1'])
      expect(kept('Verse 1')?.hideMode).to.equal('none')
    })

    it('are hidden though the person had chosen how the whole song is shown, and come back as they had it', async () => {
      await open()
      rig.page.sections.setSongDisplay(0, 'lyrics')
      await change('CHORUS')
      expect(shown()).to.deep.equal(['Chorus'])
      await change()
      expect(labels()).to.deep.equal(WRITTEN)
      expect(shown()).to.deep.equal(WRITTEN)
      expect(must(parts()[1]).hideMode).to.equal('chords')
    })

    it('are offered for the paper, and printed as the person has them, not as hidden', async () => {
      await open('CHORUS')
      const host = rig.page._printHost()
      expect((await printChoices(host))[0]?.notSung).to.equal(true)
      const [song] = await buildPrintSongs(host, 'as-set', {})
      expect(song?.order).to.deep.equal({ sung: [2], notSung: [0, 1] })
      expect(song?.notSung).to.equal(true)
      expect(host.resolve(0, 1, must(parts()[2])).isHidden).to.equal(false)
      const [without] = await buildPrintSongs(host, 'as-set', {}, { notSung: false })
      expect(without?.notSung).to.equal(false)
      await change()
      expect((await printChoices(rig.page._printHost()))[0]?.notSung).to.equal(false)
    })
  })

  it('changes with the leader’s, and goes back to the library’s without it, in the same place', async () => {
    await open()
    const first = viewer()
    const display = rig.$('#song-0 song-display')
    await change('CHORUS')
    expect(codes()).to.equal('C')
    await change()
    expect(codes()).to.equal('Intro V1 C')
    // (one viewer, the same one, before the song; and the song is not drawn again)
    expect(rig.$$('#song-0 structure-viewer')).to.deep.equal([first])
    expect(rig.$('#song-0')?.firstElementChild).to.equal(first)
    expect(rig.$('#song-0 song-display')).to.equal(display)
  })

  it('stays when the song’s key changes', async () => {
    await open('VERSE 1', 'CHORUS')
    await rig.page.handleKeyChange('D')
    expect(codes()).to.equal('V1 C')
    expect(rig.$$('#song-0 structure-viewer')).to.have.length(1)
    expect(labels()).to.deep.equal(['Verse 1', 'Chorus', 'Intro'])
    expect(shown()).to.deep.equal(['Verse 1', 'Chorus'])
  })

  it('is turned off, and on again, in the page that is open and on paper', async () => {
    await open('VERSE 1', 'CHORUS')
    const printed = async () =>
      (await buildPrintSongs(rig.page._printHost(), 'everything', {}))[0]?.structure
    expect(await printed()).to.equal('V1 C')
    setStructureViewer(false)
    expect(viewer()).to.equal(null)
    expect(await printed()).to.equal('')
    setStructureViewer(true)
    expect(codes()).to.equal('V1 C')
  })

  it('waits for a song that is not drawn yet', async () => {
    await open()
    must(rig.$('#song-0 song-display')).remove()
    setStructureViewer(false)
    // (left as it was: it is put right when the song is drawn)
    expect(viewer()).to.not.equal(null)
    await rig.page._drawSong(0)
    expect(viewer()).to.equal(null)
  })

  it('is not there for a song with no structure but the one suggested from its chart', async () => {
    await rig.open(1)
    expect(viewer()).to.equal(null)
  })

  it('scrolls the song to the section tapped, or to the next one shown where that is hidden', async () => {
    await open()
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

  describe('and its lead sheet', () => {
    const sheet = () => rig.$<HTMLElement>('#song-0 score-view:not([hidden])')
    const printed = async () => {
      const host = rig.page._printHost()
      const [choice] = await printChoices(host)
      const [song] = await buildPrintSongs(host, 'everything', { 0: 'sheet' })
      return [choice?.hasSheet, Boolean(song?.sheet), song?.structure]
    }

    it('has no list over the sheet, which says the order itself, and has it again over the chart', async () => {
      await open()
      await rig.page.setMelodyMode(0, true)
      expect(sheet()).to.not.equal(null)
      expect(viewer()).to.equal(null)
      expect(await printed()).to.deep.equal([true, true, ''])
      await rig.page.setMelodyMode(0, false)
      expect(codes()).to.equal('Intro V1 C')
    })

    it('is offered whatever order the leader set, with that order over it to read', async () => {
      await open('CHORUS', 'VERSE 1')
      expect(must(rig.$<SongBar>('#song-bar')).sheetUnavailable).to.equal(false)
      await rig.page.setMelodyMode(0, true)
      expect(sheet()).to.not.equal(null)
      expect(codes()).to.equal('C V1')
      expect(places()).to.deep.equal([null, null])
      expect(await printed()).to.deep.equal([true, true, 'C V1'])
      // (and the sheet stays as the order changes)
      await change('VERSE 1')
      expect(sheet()).to.not.equal(null)
      expect(codes()).to.equal('V1')
      await change()
      expect(viewer()).to.equal(null)
    })
  })
})
