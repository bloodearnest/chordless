/**
 * The order a song is sung in, beside it in a setlist (docs/RECONCILE.md, "The structure viewer"): the library's or the leader's, over
 * its chart and its lead sheet. What is in the list is in structure-viewer.node.test.ts, and how it looks in structure-viewer.test.ts.
 */
import { expect } from '@open-wc/testing'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongCard } from '../src/components/song-card.ts'
import type { SongContent } from '../src/components/song-content.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import type { StructureViewer } from '../src/components/structure-viewer.ts'
import { SongChangeEvent } from '../src/js/app/app-events.ts'
import { changesKey } from '../src/js/chart/key-changes.ts'
import type { FormDocument } from '../src/js/chart/song-form-document.ts'
import { orderLine } from '../src/js/chart/structure-viewer.ts'
import { wantsPads } from '../src/js/media/media-player-loader.ts'
import { buildPrintSongs, printChoices } from '../src/js/setlist/print-controller.ts'
import { setStructureViewer } from '../src/js/settings/preferences.ts'
import { makeEntry } from './builders.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { CHANGES_KEY, saveStructuredSong } from './structured-song.ts'
import { clearToasts, shownToast, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach } = window

describe('the setlist page: the order a song is sung in', () => {
  const rig = useSetlistPage()
  let form: FormDocument
  let uuid = ''

  beforeEach(async () => {
    ;({ uuid, form } = await saveStructuredSong(rig.db))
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
  const listed = () => viewer() !== null
  const codes = () => {
    const shown = viewer()
    return shown ? orderLine(shown.entries) : undefined
  }
  const places = () => viewer()?.entries.map(each => each.index)

  it('says so when the order that the leader set cannot be saved, and shows the one there was', async () => {
    await open('VERSE 1', 'CHORUS')
    const before = shown()
    const realSave = rig.db.updateSetlist
    rig.db.updateSetlist = async () => {
      throw new Error('disk full')
    }
    try {
      await change('CHORUS', 'VERSE 1')
    } finally {
      rig.db.updateSetlist = realSave
    }
    expect(shownToast()).to.include({
      message: "Couldn't change the structure of the song.",
      details: 'disk full',
    })
    expect(shown()).to.deep.equal(before)
    clearToasts()
  })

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
      await rig.page.sections.setSongDisplay(0, 'lyrics')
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
      expect(host.resolve(0, 1).isHidden).to.equal(false)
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
    // (one viewer, the same one, before the song; and the song is not made again)
    expect(rig.$$('#song-0 structure-viewer')).to.have.length(1)
    expect(viewer() === first).to.equal(true)
    expect(viewer()?.nextElementSibling === display).to.equal(true)
    expect(rig.$('#song-0 song-display') === display).to.equal(true)
  })

  it('stays when the song’s key changes', async () => {
    await open('VERSE 1', 'CHORUS')
    await rig.page.handleKeyChange('D')
    expect(codes()).to.equal('V1 C')
    expect(rig.$$('#song-0 structure-viewer')).to.have.length(1)
    expect(labels()).to.deep.equal(['Verse 1', 'Chorus', 'Intro'])
    expect(shown()).to.deep.equal(['Verse 1', 'Chorus'])
  })

  it('says where the key changes, on paper and on the overview’s card too, in whatever key the song is moved to', async () => {
    await open()
    const bar = () => must(rig.$<SongBar>('#song-bar'))
    await waitUntil(() => bar().pads === wantsPads())
    ;({ uuid, form } = await saveStructuredSong(rig.db, CHANGES_KEY))
    await open()
    expect(codes()).to.equal('Intro V1 ↑D C')
    await rig.page.handleKeyChange('G')
    expect(codes()).to.equal('Intro V1 ↑A C')
    const [song] = await buildPrintSongs(rig.page._printHost(), 'everything', {})
    expect(song?.structure).to.equal('Intro V1 ↑A C')
    const card = must(rig.$<SongCard>('.overview-song-card song-card, song-card'))
    await card.updateComplete
    expect(card.shadowRoot?.querySelector('.meta')?.textContent).to.contain('G → A')
    // (it has no pads, so there are none to choose; the player is told of the song)
    await waitUntil(() => bar().pads === false)
    expect(changesKey(SongChangeEvent.latest?.song?.parsed)).to.equal(true)
  })

  it('is turned off, and on again, in the page that is open and on paper', async () => {
    await open('VERSE 1', 'CHORUS')
    const printed = async () =>
      (await buildPrintSongs(rig.page._printHost(), 'everything', {}))[0]?.structure
    const drawn = () => must(rig.$<SongContent>('#song-0 song-content')).updateComplete
    expect(await printed()).to.equal('V1 C')
    setStructureViewer(false)
    await drawn()
    expect(listed()).to.equal(false)
    expect(await printed()).to.equal('')
    setStructureViewer(true)
    await drawn()
    expect(codes()).to.equal('V1 C')
  })

  it('is as it was last turned, on or off, for a song that is drawn since', async () => {
    await open()
    rig.page.drawing.takeAway(0)
    setStructureViewer(false)
    await rig.page._drawSong(0)
    expect(listed()).to.equal(false)
    rig.page.drawing.takeAway(0)
    setStructureViewer(true)
    await rig.page._drawSong(0)
    expect(codes()).to.equal('Intro V1 C')
  })

  it('is not there for a song with no structure but the one suggested from its chart', async () => {
    await rig.open(1)
    expect(listed()).to.equal(false)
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
      expect(sheet() === null).to.equal(false)
      expect(listed()).to.equal(false)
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
      expect(listed()).to.equal(false)
    })
  })
})
