import {
  type SongBar,
  SongBarStructureEvent,
  SongBarVersionEvent,
} from '../src/components/song-bar.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import { makeEntry, makeFormSection } from './builders.ts'
import { deleteDatabase, waitUntil } from './test-helpers.ts'
/**
 * What the setlist page does with a song's sections, key, tempo, capo and settings, and the state
 * it keeps. (Moving between songs and the header are in setlist-page-header.test.ts.)
 */

import { expect } from '@open-wc/testing'
import type { AppModal } from '../src/components/app-modal.ts'
import { CapoChangeEvent } from '../src/components/capo-selector.ts'
import { KeyChangeEvent } from '../src/components/key-selector.ts'
import type { MusicalMetadataDisplay } from '../src/components/musical-metadata-display.ts'
import { type SongInfoDialog, SongResetClickEvent } from '../src/components/song-info-dialog.ts'
import { SectionActionEvent, type SongSection } from '../src/components/song-section.ts'
import { BpmChangeEvent, type TempoPopover } from '../src/components/tempo-popover.ts'
import {
  DoubleClickToggleEvent,
  PadSetChoiceEvent,
  SongChangeEvent,
} from '../src/js/app/app-events.ts'
import { formOf } from '../src/js/chart/song-structures.ts'
import { keepForm } from '../src/js/import/save-waiting.ts'
import { ChartEditedEvent } from '../src/js/library/chart-edited.ts'
import { overwriteSong } from '../src/js/library/song-change.ts'
import { songNotHere } from '../src/js/library/song-read.ts'
import { getSongUserPrefs } from '../src/js/library/song-user-prefs.ts'
import { setBodyEditMode } from '../src/js/setlist/edit-mode-ui.ts'
import { loadSetlistLocalState } from '../src/js/setlist/local-state.ts'
import {
  CapoPreferenceEvent,
  SectionDefaultsEvent,
  setCapoPreference,
} from '../src/js/settings/preferences.ts'
import { setSpaceReadOnly } from '../src/js/spaces/space.ts'
import { sampleRecord } from './score-sample.ts'
import { chartOf, must, useSetlistPage } from './setlist-page-harness.ts'
import { nothingFor, settle } from './test-helpers.ts'

const { describe, it, afterEach } = window

describe('the setlist page: sections, key, tempo and capo', () => {
  const rig = useSetlistPage()
  const { $ } = rig

  afterEach(async () => {
    if (rig.db) await setSpaceReadOnly(rig.db.spaceId, false)
    localStorage.removeItem(`state-${rig.page?.currentSetlistId}`)
  })

  const section = (song: number, index: number) =>
    must(
      $(`#song-${song} song-display`)?.shadowRoot?.querySelector<SongSection>(
        `song-section[section-index="${index}"]`
      )
    )
  const popover = () => must($<TempoPopover>('#tempo-popover'))
  /** What the header has as a button, in edit mode */
  const changeable = () => must($<MusicalMetadataDisplay>('#musical-metadata')).changeable
  const setReadOnly = async () => setSpaceReadOnly(rig.db.spaceId, true)

  it('keeps an indexed song in the setlist and offers its SongSelect link when the chart is absent', async () => {
    const original = rig.db
    const db = new ChordlessDB(`test-missing-chart-${crypto.randomUUID()}`)
    await db.init()
    try {
      rig.db = db
      await new SpaceDataStore(db).apply(
        {
          songs: [
            {
              songUuid: 'missing-chart',
              songId: 'ccli-12345',
              title: 'Known song',
              ccli: '12345',
              key: 'D',
              licence: null,
              isDefault: true,
              versionOf: null,
              versionLabel: '',
              contentHash: null,
              version: 1,
              modifiedAt: '2026-11-20T10:00:00Z',
            },
          ],
          setlists: [],
          people: [],
          padSets: [],
          from: null,
        },
        'tag'
      )
      await rig.open(0, { songs: [makeEntry({ songId: 'ccli-12345', songUuid: 'missing-chart' })] })
      expect(rig.page.songs[0].title).to.equal('Known song')
      const link = must(rig.root.querySelector<HTMLAnchorElement>('#song-0 a'))
      expect(link.href).to.equal('https://songselect.ccli.com/songs/12345')
      expect(link.textContent).to.contain('Get this song')
    } finally {
      rig.page?.dispose()
      rig.db = original
      db.db?.close()
      await deleteDatabase(db.dbName)
    }
  })

  describe('the sections’ states', () => {
    it('start from the app’s defaults', async () => {
      await rig.open()
      expect(section(0, 0).hideMode).to.equal('none')
      expect(rig.page.sections.resolve(0, 0)).to.deep.equal({
        hideMode: 'none',
        isCollapsed: false,
        isHidden: false,
      })
    })

    it('follow what the user chose for every section, or for one by its name', async () => {
      localStorage.setItem(
        'section_defaults',
        JSON.stringify({ all: 'lyrics', chorus: 'hide', 'verse 1': 'collapse' })
      )
      await rig.open()
      expect(rig.page.sections.resolve(0, 0).hideMode).to.equal('collapse')
      expect(rig.page.sections.resolve(0, 1).hideMode).to.equal('hide')
    })

    it('are the setlist’s own over the user’s defaults, and never what was once saved for the song in the library', async () => {
      await rig.open()
      localStorage.setItem(
        `song-prefs-${rig.db.spaceId}`,
        JSON.stringify({
          [rig.page.songs[0].songId]: {
            sectionDefaults: { 0: { hideMode: 'lyrics', isCollapsed: true, isHidden: true } },
          },
        })
      )
      const { hideMode, ...rest } = rig.page.sections.resolve(0, 0)
      expect(rest).to.deep.equal({ isCollapsed: false, isHidden: false })
      expect(hideMode).to.not.equal('lyrics')
      const hidden = { hideMode: 'hide', isCollapsed: false, isHidden: true } as const
      rig.page.sections.states = { 0: { 0: hidden } }
      expect(rig.page.sections.resolve(0, 0)).to.deep.equal(hidden)
    })

    it('stay with their sections in a chart made from a lead sheet, by the sheet’s order and not the chart’s', async () => {
      await rig.open()
      const [song] = rig.page.songs
      // (as if its two sections were the sheet’s second and first)
      const parsed = must(song?.parsed)
      parsed.sections.forEach((each, at) => {
        each.place = 1 - at
      })
      await rig.page.sections.act(0, 0, 'show-none')
      expect(Object.keys(rig.page.sections.states[0])).to.deep.equal(['1'])
      expect(rig.page.sections.resolve(0, 0).isHidden).to.equal(true)
      expect(rig.page.sections.resolve(0, 1).isHidden).to.equal(false)
    })
  })

  describe('the whole song shown one way', () => {
    /** The first song, with an intro and an instrumental that are only chords around a verse */
    const openWithInstrumentals = async () => {
      const song = must(await rig.db.getSong(rig.songs[0].uuid))
      const chart = must(await rig.db.getChordPro(song.chordproFileId as string))
      await rig.db.saveChordPro({
        ...chart,
        content:
          '{title: Alpha}\n{key: G}\n\n{comment: Intro}\n[G] [C]\n\n{comment: Verse 1}\n[G]Amazing [C]grace\n\n{comment: Instrumental}\n[|] [G] [|] [C] [|]',
        contentHash: 'with-instrumentals',
      })
      try {
        await rig.open()
      } finally {
        await rig.db.saveChordPro(chart)
      }
    }
    const shown = async (index: number) => {
      const part = section(0, index)
      await part.updateComplete
      const content = must(part.shadowRoot?.querySelector<HTMLElement>('.section-content'))
      return getComputedStyle(content).display !== 'none'
    }

    it('collapses a part with only chords for the lyrics, and opens it to its chords for the others', async () => {
      await openWithInstrumentals()
      const { sections } = rig.page
      for (const display of ['both', 'chords'] as const) {
        await sections.setSongDisplay(0, 'lyrics')
        for (const index of [0, 2]) {
          expect(section(0, index).isCollapsed).to.equal(true)
          expect(section(0, index).hideMode).to.equal('collapse')
          expect(await shown(index)).to.equal(false)
        }
        expect(section(0, 1).hideMode).to.equal('chords')
        expect(await shown(1)).to.equal(true)
        expect(sections.songDisplay(0)).to.equal('lyrics')

        await sections.setSongDisplay(0, display)
        for (const index of [0, 2]) {
          expect(section(0, index).isCollapsed).to.equal(false)
          expect(section(0, index).hideMode).to.equal('lyrics')
          expect(await shown(index)).to.equal(true)
        }
        expect(sections.songDisplay(0)).to.equal(display)
      }
    })

    it('opens a part with only chords that the lyrics-only preference collapsed', async () => {
      localStorage.setItem('section_defaults', JSON.stringify({ all: 'lyrics' }))
      await openWithInstrumentals()
      expect(section(0, 0).hideMode).to.equal('collapse')
      await rig.page.sections.setSongDisplay(0, 'both')
      expect(section(0, 0).hideMode).to.equal('lyrics')
      expect(await shown(0)).to.equal(true)
    })

    it('leaves folded what the person folded, whichever way is chosen, and opens it to what was chosen', async () => {
      await openWithInstrumentals()
      const { sections } = rig.page
      await sections.act(0, 1, 'collapse')
      await sections.act(0, 2, 'collapse')
      for (const display of ['lyrics', 'chords', 'both', 'lyrics'] as const) {
        await sections.setSongDisplay(0, display)
        for (const index of [1, 2]) expect(await shown(index)).to.equal(false)
        // (the intro is not the person's: it folds itself for the lyrics)
        expect(await shown(0)).to.equal(display !== 'lyrics')
      }
      await sections.act(0, 1, 'collapse')
      expect(await shown(1)).to.equal(true)
      expect(section(0, 1).hideMode).to.equal('chords')
    })

    it('leaves a part with only chords that is hidden as it is', async () => {
      await openWithInstrumentals()
      await rig.page.sections.act(0, 2, 'show-none')
      for (const display of ['lyrics', 'both'] as const) {
        await rig.page.sections.setSongDisplay(0, display)
        expect(section(0, 2).isHidden).to.equal(true)
        expect(section(0, 2).isCollapsed).to.equal(false)
      }
    })
  })

  describe('a section’s controls', () => {
    const act = (song: number, index: number, action: string) =>
      $('.song-container')?.dispatchEvent(new SectionActionEvent(song, index, action))

    it('show chords, lyrics or both, as the action says', async () => {
      await rig.open()
      act(0, 0, 'show-lyrics')
      await waitUntil(() => section(0, 0).hideMode === 'chords')
      expect(section(0, 0).hideMode).to.equal('chords')
      act(0, 0, 'show-chords')
      await waitUntil(() => section(0, 0).hideMode === 'lyrics')
      expect(section(0, 0).hideMode).to.equal('lyrics')
      act(0, 0, 'show-all')
      await waitUntil(() => section(0, 0).hideMode === 'none')
      expect(section(0, 0).hideMode).to.equal('none')
    })

    it('hide a section outright, which showing it any way brings back', async () => {
      await rig.open()
      await rig.page.sections.act(0, 0, 'show-none')
      expect(section(0, 0).isHidden).to.equal(true)
      await rig.page.sections.act(0, 0, 'show-lyrics')
      expect(section(0, 0).isHidden).to.equal(false)
    })

    it('show only the chords, when opened again, of a section whose words are not the song’s', async () => {
      const song = await rig.saveSong('Echo', 'C')
      const id = song.uuid.replace('song-', '')
      await rig.db.saveChordPro({
        id: `chordpro-${id}`,
        content:
          '{title: Echo}\n{key: C}\n{comment: Instrumental}\n{x_chordless_chords_only: yes}\n[C]ooh [G]yeah',
        contentHash: `${id}-chords-only`,
        lastModified: Date.now(),
      })
      await rig.open(0, {
        songs: [makeEntry({ order: 0, songId: song.id, songUuid: song.uuid, key: 'C' })],
      })
      await rig.page.sections.act(0, 0, 'collapse')
      expect(section(0, 0).isCollapsed).to.equal(true)
      await rig.page.sections.act(0, 0, 'collapse')
      expect(section(0, 0).isCollapsed).to.equal(false)
      expect(section(0, 0).hideMode).to.equal('lyrics')
    })

    it('open a section to what it showed before it was folded', async () => {
      await rig.open()
      await rig.page.sections.act(0, 0, 'show-lyrics')
      await rig.page.sections.act(0, 0, 'collapse')
      expect(rig.page.sections.states[0][0]).to.deep.equal({
        hideMode: 'chords',
        isCollapsed: true,
        isHidden: false,
      })
      await rig.page.sections.applyAll()
      await section(0, 0).updateComplete
      expect(section(0, 0).shadowRoot?.querySelector('details')?.open).to.equal(false)
      await rig.page.sections.act(0, 0, 'collapse')
      expect(section(0, 0).isCollapsed).to.equal(false)
      expect(section(0, 0).hideMode).to.equal('chords')
    })

    it('open a collapsed section again, and collapse an open one', async () => {
      await rig.open()
      rig.page.sections.states = {
        0: { 0: { hideMode: 'collapse', isCollapsed: true, isHidden: false } },
      }
      await rig.page.sections.applyAll()
      await rig.page.sections.act(0, 0, 'show-lyrics')
      expect(rig.page.sections.states[0][0].isCollapsed).to.equal(false)

      $('.song-container')?.dispatchEvent(new SectionActionEvent(0, 1, 'collapse'))
      await waitUntil(() => rig.page.sections.states[0][1]?.isCollapsed, 'the section to fold')
      $('.song-container')?.dispatchEvent(new SectionActionEvent(0, 1, 'collapse'))
      await waitUntil(() => !rig.page.sections.states[0][1].isCollapsed, 'the section to open')
    })

    it('open a section that is folded by the user’s defaults the first time it is pressed', async () => {
      // (an instrumental, for someone who has lyrics only, is the usual one)
      localStorage.setItem(
        'section_defaults',
        JSON.stringify({ all: 'all', 'verse 1': 'collapse' })
      )
      await rig.open()
      expect(section(0, 0).shadowRoot?.querySelector('details')?.open).to.equal(false)
      $('.song-container')?.dispatchEvent(new SectionActionEvent(0, 0, 'collapse'))
      await waitUntil(
        () => section(0, 0).shadowRoot?.querySelector('details')?.open,
        'the section to open'
      )
      expect(section(0, 0).hideMode).to.equal('none')
    })

    it('do nothing for a section that is not there', async () => {
      await rig.open()
      act(0, 9, 'show-lyrics')
      $('.song-container')?.dispatchEvent(new SectionActionEvent(0, 9, 'collapse'))
      await rig.page.refreshSong(9)
      $('.song-container')?.dispatchEvent(new CustomEvent(SectionActionEvent.type, { detail: {} }))
    })

    it('are set up once', async () => {
      await rig.open()
      rig.page.sections.listen()
      let saves = 0
      rig.page.saveState = () => {
        saves++
      }
      act(0, 0, 'show-lyrics')
      await settle()
      expect(saves).to.equal(1)
    })
  })

  describe('the state it keeps', () => {
    it('reads the song models’ format, with the capos', async () => {
      setCapoPreference(true)
      const setlist = await rig.open()
      localStorage.setItem(
        `state-${setlist.id}`,
        JSON.stringify({
          sectionState: { 0: { 0: { hideMode: 'chords', isCollapsed: false, isHidden: false } } },
          capoValues: { 1: 3, 9: 2 },
        })
      )
      rig.page.loadState()
      expect(rig.page.sections.states[0][0].hideMode).to.equal('chords')
      expect(rig.page.songs[1].currentCapo).to.equal(3)
    })

    it('reads the older format, and the capos kept in it', async () => {
      setCapoPreference(true)
      const setlist = await rig.open()
      localStorage.setItem(
        `state-${setlist.id}`,
        JSON.stringify({
          0: { 1: { hideMode: 'hide', isCollapsed: false, isHidden: true } },
          capo: { 2: 4 },
        })
      )
      rig.page.loadState()
      expect(rig.page.sections.states[0][1].isHidden).to.equal(true)
      expect(rig.page.songs[2].currentCapo).to.equal(4)
    })

    it('starts again from nothing when what is kept cannot be read, or there is nothing', async () => {
      const setlist = await rig.open()
      localStorage.setItem(`state-${setlist.id}`, '{not json')
      rig.page.loadState()
      expect(rig.page.sections.states).to.deep.equal({})
      localStorage.removeItem(`state-${setlist.id}`)
      rig.page.loadState()
      expect(rig.page.sections.states).to.deep.equal({})
    })

    it('never gives a song a capo kept for the song itself, in its own key or another', async () => {
      setCapoPreference(true)
      const prefs = `song-prefs-${rig.db.spaceId}`
      // (Delta is in D, played here in G: the others in their own key)
      const kept = Object.fromEntries(rig.songs.map(song => [song.id, { capo: 4 }]))
      localStorage.setItem(prefs, JSON.stringify(kept))
      try {
        await rig.open(4)
        expect(rig.page.songs.map(song => song.currentCapo)).to.deep.equal([0, 0, 0, 0])
      } finally {
        localStorage.removeItem(prefs)
      }
    })

    it('saves the sections and the capos', async () => {
      setCapoPreference(true)
      const setlist = await rig.open()
      rig.page.songs[1].currentCapo = 4
      rig.page.sections.states = {
        0: { 0: { hideMode: 'chords', isCollapsed: false, isHidden: false } },
      }
      rig.page.saveState()
      const kept = loadSetlistLocalState(setlist.id, setlist.songs)
      expect(kept.capoValues).to.deep.equal({ 1: 4 })
      expect(kept.sectionState[0][0].hideMode).to.equal('chords')
      // (and under the songs, not their places)
      const stored = JSON.parse(must(localStorage.getItem(`state-${setlist.id}`)))
      expect(stored.capos).to.deep.equal({ [setlist.songs[1].songUuid]: 4 })
    })

    it('puts the sections back when the user’s defaults change, once the setlist is shown', async () => {
      await rig.open()
      window.dispatchEvent(new SectionDefaultsEvent('singer', { all: 'lyrics' }))
      rig.page.currentSongIndex = Number.NaN
      rig.page._handleSectionDefaultsChanged()
    })
  })

  describe('the key', () => {
    it('is changed with the selector, saved in the setlist, and shown', async () => {
      const setlist = await rig.open()
      rig.page.showSong(0, true)
      const dispatched: Array<string | undefined> = []
      document.addEventListener(
        SongChangeEvent.type,
        e => dispatched.push((e as SongChangeEvent).song?.currentKey),
        { once: true }
      )
      $('#key-selector')?.dispatchEvent(new KeyChangeEvent('A'))
      await waitUntil(
        async () => must(await rig.db.getSetlist(setlist.id)).songs[0].key === 'A',
        'the key is saved in the setlist',
        { timeout: 5000 }
      )
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].key).to.equal('A')
      expect(rig.page.songs[0].currentKey).to.equal('A')
      expect(dispatched[0]).to.equal('A')
    })

    it('is shown on the overview’s card, with the tempo, once changed on the song', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      const meta = () =>
        rig.root
          .querySelector('setlist-overview song-card')
          ?.shadowRoot?.querySelector('.meta')
          ?.textContent?.replace(/\s+/g, ' ')
      await rig.page.handleKeyChange('A')
      await rig.page.handleBPMChange(120)
      await waitUntil(
        () => meta()?.includes('Key: A Time: 4/4 BPM: 120'),
        'the card shows the new key and tempo'
      )
      await rig.page.resetCurrentSong()
      await waitUntil(
        () => meta()?.includes('Key: G Time: 4/4 BPM: 90'),
        'the card shows them put back'
      )
    })

    it('is changed by a user who can only read too, but not with no song, or with no key', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      await rig.page.handleKeyChange('')
      await rig.page.handleKeyChange('A')
      expect(rig.page.songs[0].currentKey).to.equal('A')
      await setReadOnly()
      await rig.page.handleKeyChange('B')
      expect(rig.page.songs[0].currentKey).to.equal('B')
      rig.page.showOverview(true)
      await rig.page.handleKeyChange('C')
    })

    it('is the setlist’s to change: someone who does not control it cannot, nor see the picker editable, except on a song they added', async () => {
      const setlist = await rig.open()
      await rig.view(0)
      rig.page.access.isFor = 'me'
      await rig.page.handleKeyChange('B')
      expect(rig.page.songs[0].currentKey).to.not.equal('B')
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].key).to.not.equal('B')
      // (out of edit mode it is not editable for anyone)
      document.body.classList.remove('edit-mode')
      rig.page.header.refresh()
      expect(($('#key-selector') as unknown as { editMode: boolean }).editMode).to.equal(false)
      document.body.classList.add('edit-mode')
      rig.page.header.refresh()
      expect(($('#key-selector') as unknown as { editMode: boolean }).editMode).to.equal(false)

      // (their own song is theirs to change)
      await rig.addedForOneself(0)
      await rig.page.handleKeyChange('B')
      expect(rig.page.songs[0].currentKey).to.equal('B')
      rig.page.header.refresh()
      expect(($('#key-selector') as unknown as { editMode: boolean }).editMode).to.equal(true)
      document.body.classList.remove('edit-mode')
    })

    it('is shown on the selector, editable in edit mode, for a reader too', async () => {
      await rig.open()
      await rig.view(0)
      document.body.classList.add('edit-mode')
      rig.page.header.refresh()
      expect(($('#key-selector') as unknown as { editMode: boolean }).editMode).to.equal(true)
      await setReadOnly()
      rig.page.header.refresh()
      expect(($('#key-selector') as unknown as { editMode: boolean }).editMode).to.equal(true)
    })

    it('has the selector set up once', async () => {
      await rig.open()
      rig.page.header.refresh()
      const changed: string[] = []
      rig.page.handleKeyChange = async key => {
        changed.push(key)
      }
      document.querySelector('#key-selector')?.dispatchEvent(new KeyChangeEvent('D'))
      expect(changed).to.deep.equal(['D'])
    })
  })

  describe('the tempo', () => {
    it('is kept when the key is changed after it', async () => {
      const setlist = await rig.open()
      rig.page.showSong(0, true)
      await rig.page.handleBPMChange(120)
      await rig.page.handleKeyChange('A')
      expect(rig.page.songs[0].currentBPM).to.equal(120)
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].tempo).to.equal(120)
    })

    it('is changed from the settings, saved, and shown', async () => {
      const setlist = await rig.open()
      await rig.view(0)
      popover().dispatchEvent(new BpmChangeEvent(100))
      await waitUntil(async () => must(await rig.db.getSetlist(setlist.id)).songs[0].tempo === 100)
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].tempo).to.equal(100)
      expect(rig.page.songs[0].currentBPM).to.equal(100)
      expect(popover().value).to.equal(100)
      // (the way back is to the chart's own)
      expect(popover().original).to.equal(90)
      await rig.page.handleBPMChange(100)
    })

    it('is the setlist’s to change: no button in the header, and not changed, for someone who does not control it', async () => {
      await rig.open()
      await rig.view(0)
      rig.page.access.isFor = 'me'
      await rig.page.handleBPMChange(80)
      expect(rig.page.songs[0].currentBPM).to.equal(90)
      rig.page.header.refresh()
      expect(changeable()).not.to.include('tempo')
      expect(changeable()).not.to.include('key')
      await rig.page.resetCurrentSong()
      expect(rig.page.songs[0].currentBPM).to.equal(90)
    })

    it('is changed by a user who can only read too, but not with no song', async () => {
      await rig.open()
      await rig.page.handleBPMChange(80)
      expect(rig.page.songs[0].currentBPM).to.equal(90)
      rig.page.showSong(0, true)
      await setReadOnly()
      await rig.page.handleBPMChange(80)
      expect(rig.page.songs[0].currentBPM).to.equal(80)
    })
  })

  describe('the capo', () => {
    it('is changed with its selector, saved, and shown on the song', async () => {
      setCapoPreference(true)
      await rig.open()
      rig.page.showSong(0, true)
      $('#capo-selector')?.dispatchEvent(new CapoChangeEvent(4))
      await waitUntil(
        () => ($('#song-0 song-display') as unknown as { capo: number } | null)?.capo === 4,
        'the song shown with the capo'
      )
      expect(rig.page.songs[0].currentCapo).to.equal(4)
      expect(($('#song-0 song-display') as unknown as { capo: number }).capo).to.equal(4)
      await rig.page.handleCapoChange(4)
    })

    it('is not changed while it is off, or on the overview, or for a song that is not there', async () => {
      await rig.open()
      await rig.page.handleCapoChange(3)
      rig.page.instrument.capoEnabled = true
      await rig.page.handleCapoChange(3)
      rig.page.showSong(0, true)
      rig.page.songs[0] = undefined as never
      await rig.page.handleCapoChange(3)
    })

    it('is hidden when it is off, and the selector is set up once when it is on', async () => {
      await rig.open()
      await rig.view(0)
      expect(changeable()).not.to.include('capo')
      setCapoPreference(true)
      window.dispatchEvent(new CapoPreferenceEvent(true))
      expect(changeable()).to.include('capo')
      rig.page.header.refresh()
      const changed: unknown[] = []
      const real = rig.page.handleCapoChange
      rig.page.handleCapoChange = async value => {
        changed.push(value)
      }
      $('#capo-selector')?.dispatchEvent(new CapoChangeEvent(3))
      expect(changed).to.deep.equal([3])
      rig.page.handleCapoChange = real
      setCapoPreference(false)
      window.dispatchEvent(new CapoPreferenceEvent(false))
      expect(changeable()).not.to.include('capo')
      expect(($('#song-0 song-display') as unknown as { capo: number }).capo).to.equal(0)
    })

    it('is kept while the controls are off, whatever else is saved, and is there when they are on again', async () => {
      setCapoPreference(true)
      const setlist = await rig.open()
      rig.page.showSong(0, true)
      await rig.page.handleCapoChange(3)
      setCapoPreference(false)
      await rig.page.sections.act(0, 0, 'show-lyrics')
      const kept = () =>
        loadSetlistLocalState(
          setlist.id,
          rig.page.songs.map(song => song._setlistEntry)
        ).capoValues
      expect(kept(), 'after a section was changed').to.deep.equal({ 0: 3 })

      // (and opened with them off, and turned on later)
      await rig.page.renderSetlist(setlist.id)
      await rig.page.sections.act(0, 0, 'show-all')
      expect(kept(), 'after it was opened again').to.deep.equal({ 0: 3 })
      setCapoPreference(true)
      expect(must(rig.page.songs[0]).currentCapo).to.equal(3)
    })

    it('is shown on the song being viewed when the preference is turned on', async () => {
      await rig.open()
      await rig.view(1)
      rig.page.songs[1].currentCapo = 2
      setCapoPreference(true)
      window.dispatchEvent(new CapoPreferenceEvent(true))
      expect(($('#capo-selector') as unknown as { value: number }).value).to.equal(2)
    })

    it('does not draw the capo on a selector that is not there', async () => {
      setCapoPreference(true)
      await rig.open()
      rig.root.querySelector('#capo-selector')?.remove()
      rig.page.header.refresh()
      setCapoPreference(false)
      setCapoPreference(true)
      expect(rig.errors).to.deep.equal([])
    })
  })

  describe('the song’s settings', () => {
    it('keep the pad set chosen for the song, and tell the media player', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      // (chosen in the media player)
      document.dispatchEvent(new PadSetChoiceEvent('drive-warm'))
      expect(getSongUserPrefs(rig.page.songs[0].songId, rig.db.spaceId)?.padSetId).to.equal(
        'drive-warm'
      )
      expect(SongChangeEvent.latest?.mediaPrefs.padSetId).to.equal('drive-warm')
      document.dispatchEvent(new PadSetChoiceEvent(undefined))
      expect(getSongUserPrefs(rig.page.songs[0].songId, rig.db.spaceId)).to.equal(null)
    })

    it('keep the double click from the player’s speed button, for the song being shown', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      document.dispatchEvent(new DoubleClickToggleEvent(true))
      expect(getSongUserPrefs(rig.page.songs[0].songId, rig.db.spaceId)?.doubleClick).to.equal(true)
    })

    it('are those of the song being viewed only', async () => {
      await rig.open()
      // (on the overview there is none)
      expect(changeable()).to.deep.equal([])
      popover().remove()
      rig.page.header.refresh()
    })

    it('can be reset after asking, and are left alone when not confirmed', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      let resets = 0
      rig.page.resetCurrentSong = async () => {
        resets++
      }
      const modal = must($<AppModal>('#reset-confirm-modal'))
      const dialog = must($<SongInfoDialog>('#song-info-dialog'))
      await rig.page.showSongInfo(rig.page.songs[0])
      // (offered in edit mode alone)
      expect(dialog.resettable).to.equal(false)
      setBodyEditMode(true)
      await rig.page.showSongInfo(rig.page.songs[0])
      setBodyEditMode(false)
      expect(dialog.resettable).to.equal(true)
      modal.ask = async () => false
      dialog.dispatchEvent(new SongResetClickEvent())
      await nothingFor(30)
      expect(resets).to.equal(0)
      modal.ask = async () => true
      dialog.dispatchEvent(new SongResetClickEvent())
      await waitUntil(() => resets === 1)
      expect(resets).to.equal(1)
    })
  })

  describe('resetting a song', () => {
    it('puts back the key, tempo, font size, capo and sections', async () => {
      setCapoPreference(true)
      await rig.open()
      rig.page.showSong(0, true)
      await rig.page.handleKeyChange('A')
      await rig.page.handleBPMChange(120)
      await rig.page.handleCapoChange(3)
      rig.page.sections.states = {
        0: { 0: { hideMode: 'hide', isCollapsed: false, isHidden: true } },
      }
      await rig.page.resetCurrentSong()
      expect(rig.page.songs[0].currentKey).to.equal('G')
      expect(rig.page.songs[0].currentBPM).to.equal(90)
      expect(rig.page.songs[0].currentCapo).to.equal(0)
      expect(rig.page.sections.states[0]).to.equal(undefined)
    })

    it('puts the tempo back to the song’s own, and saves it, after the song was drawn again at the setlist’s', async () => {
      const setlist = await rig.open()
      rig.page.showSong(0, true)
      await rig.page.handleBPMChange(120)
      // (drawn again: what the song was drawn with is now the setlist's tempo, not its own)
      await rig.page.handleKeyChange('A')
      await rig.page.resetCurrentSong()
      expect(rig.page.songs[0].currentBPM).to.equal(90)
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].tempo).to.equal(90)
    })

    it('leaves a song that says no tempo with none, saved and shown, and tells the media player', async () => {
      const setlist = await rig.open()
      await rig.view(0)
      const song = rig.page.songs[0]
      song._canonicalSong = { ...song._canonicalSong, tempo: null, originalTempo: null }
      song.sourceText = song.sourceText.replace(/\{tempo:[^}]*\}\n?/, '')
      await rig.page.handleBPMChange(120)
      const told: unknown[] = []
      const listen = (event: SongChangeEvent) => told.push(event.song?.currentBPM)
      document.addEventListener(SongChangeEvent.type, listen)
      await rig.page.resetCurrentSong()
      document.removeEventListener(SongChangeEvent.type, listen)
      expect(song.currentBPM).to.equal(null)
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0].tempo).to.equal(null)
      expect(must($<MusicalMetadataDisplay>('#musical-metadata')).bpm).to.equal(null)
      expect(popover().value).to.equal(null)
      expect(told.at(-1)).to.equal(null)
    })

    it('shows the key again when it was right already', async () => {
      await rig.open()
      await rig.view(0)
      await rig.page.resetCurrentSong()
      expect(($('#musical-metadata') as unknown as { keyValue: string }).keyValue).to.equal('G')
    })

    it('resets the tempo of a user who can only read too, and notes a song with no original key', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      await setReadOnly()
      await rig.page.handleBPMChange(111)
      await rig.page.resetCurrentSong()
      expect(rig.page.songs[0].currentBPM).to.equal(90)
      rig.page.songs[0].originalKey = null
      await rig.page.resetCurrentSong()
    })

    it('does nothing with no song', async () => {
      await rig.open()
      await rig.page.resetCurrentSong()
    })
  })

  describe('drawing a song again', () => {
    it('gives the tempo from the setlist, and the time from the chart, as a note', async () => {
      await rig.open()
      const setlist = must(rig.page.currentSetlist)
      setlist.songs[0].tempo = 110
      rig.giveChart(0, chartOf('Alpha', 'G', 90).replace('{time: 4/4}', '{time: 6/8}'))
      await rig.page.reRenderSong(0)
      expect(rig.page.songs[0].currentBPM).to.equal(110)
      expect(rig.page.songs[0].metadata.tempoNote).to.equal('1/8')
      expect(rig.page.songs[0].metadata.timeSignature).to.equal('6/8')
    })

    it('takes a quarter note when there is no time, and the chart’s tempo when the setlist has none', async () => {
      await rig.open()
      must(rig.page.currentSetlist).songs[0].tempo = null
      rig.giveChart(0, '{title: Alpha}\n{key: G}\n{tempo: 70 (1/2)}\n\n[G]Words')
      await rig.page.reRenderSong(0)
      expect(rig.page.songs[0].metadata.tempoNote).to.equal('1/2')
      expect(rig.page.songs[0].currentBPM).to.equal(70)
    })

    it('redraws the header when it is the song being viewed', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      await rig.page.reRenderSong(0)
      expect(($('#app-header') as unknown as { heading: string }).heading).to.equal('Alpha')
    })

    it('is not needed for a song with no entry, or a section that is not there', async () => {
      await rig.open()
      must(rig.page.currentSetlist).songs[1] = undefined as never
      await rig.page.reRenderSong(1)
      rig.root.querySelector('#song-2')?.remove()
      await rig.page.reRenderSong(2)
    })
  })

  describe('songs in the setlist', () => {
    it('are added with their key and tempo, and the setlist shown again', async () => {
      const setlist = await rig.open(2)
      const song = await rig.saveSong('Echo', 'E', 100)
      const { getSongWithContent } = await import('../src/js/library/song-read.ts')
      await rig.page.addSongToSetlist(await getSongWithContent(song.uuid, rig.db))
      expect(must(await rig.db.getSetlist(setlist.id)).songs).to.have.length(3)
    })

    it('are added with no structure, even where the library’s song has one: a leader chooses one', async () => {
      const setlist = await rig.open(2)
      const song = await rig.saveSong('Echo', 'E', 100)
      const form = {
        v: 3,
        structures: {
          sheet: { steps: ['v', 'c', 'v'], sure: true },
          chart: { steps: ['v'] },
          edited: null,
        },
        default: { structure: 'sheet', by: 'code' },
      }
      await rig.db.updateSong(song.uuid, stored => {
        stored.form = form
      })
      const { getSongWithContent } = await import('../src/js/library/song-read.ts')
      await rig.page.addSongToSetlist(await getSongWithContent(song.uuid, rig.db))
      expect(must(await rig.db.getSetlist(setlist.id)).songs[2]?.structure).to.equal(undefined)
    })

    it('take the structure a leader chooses, lose it when they remove it, and keep it when they change nothing', async () => {
      const setlist = await rig.open(2)
      const form = {
        v: 3,
        sections: [makeFormSection('v', 'Verse', 0), makeFormSection('c', 'Chorus', 1)],
        structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null },
        default: { structure: 'chart', by: 'code' },
      }
      must(rig.page.songs[0]).form = form
      const dialog = must(rig.root.querySelector('song-structure-dialog'))
      const asked: unknown[] = []
      const answer = (chosen: unknown) => {
        dialog.choose = async song => {
          asked.push(song)
          return chosen as never
        }
      }
      const stored = async () => must(await rig.db.getSetlist(setlist.id)).songs[0]?.structure
      const structure = { steps: ['c', 'v'], from: 'chart' as const, edited: true }
      answer(structure)
      await rig.page.chooseSongStructure(0)
      expect(await stored()).to.deep.equal(structure)
      expect(asked[0]).to.deep.include({ title: 'Alpha', form })
      // (asked again, with the one it has)
      answer(undefined)
      await rig.page.chooseSongStructure(0)
      expect(asked[1]).to.deep.include({ structure })
      expect(await stored()).to.deep.equal(structure)
      answer(null)
      await rig.page.chooseSongStructure(0)
      expect(await stored()).to.equal(undefined)
      // (nothing for a song that is not there)
      await rig.page.chooseSongStructure(9)
      expect(asked).to.have.length(3)
    })

    it('take a structure from the bar under the header, staying on the song in edit mode, and the bar says so', async () => {
      const setlist = await rig.open(2)
      const song = must(rig.page.songs[0])
      song.form = {
        v: 3,
        sections: [makeFormSection('v', 'Verse 1', 0), makeFormSection('c', 'Chorus', 1)],
        structures: { sheet: null, chart: { steps: ['v', 'c'] }, edited: null },
        default: { structure: 'chart', by: 'code' },
      }
      rig.page.showSong(0, true)
      rig.page.currentSongIndex = 0
      const structure = { steps: ['v', 'c', 'c'], from: 'chart' as const, edited: true }
      must(rig.root.querySelector('song-structure-dialog')).choose = async () => structure
      // (the bar's button asks for it)
      const bar = must($<SongBar>('#song-bar'))
      bar.dispatchEvent(new SongBarStructureEvent())
      await waitUntil(() => bar.structure !== null)
      expect(bar.structure?.map(run => [run.section.name, run.times])).to.deep.equal([
        ['Verse 1', 1],
        ['Chorus', 2],
      ])
      expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.structure).to.deep.equal(structure)
      expect(rig.page.currentSongIndex).to.equal(0)
    })

    it('leave a structure alone where the setlist changed while it was chosen, and offer a song with no form none', async () => {
      await rig.open(2)
      const song = must(rig.page.songs[1])
      delete song.form
      const dialog = must(rig.root.querySelector('song-structure-dialog'))
      const asked: unknown[] = []
      dialog.choose = async chosen => {
        asked.push(chosen)
        // (another song took its place meanwhile)
        must(rig.page.currentSetlist).songs[1] = { ...must(rig.page.currentSetlist?.songs[0]) }
        return { steps: ['v'], from: 'chart', edited: false }
      }
      await rig.page.chooseSongStructure(1)
      expect(asked[0]).to.deep.include({ form: null })
      expect(song._setlistEntry.structure).to.equal(undefined)
    })

    describe('play another version of the song', () => {
      /** Another version of the first song: in A, at 120, with one line of its own */
      async function another() {
        const [first] = rig.songs
        const record = must(await rig.db.getSong(must(first).uuid))
        const uuid = `other-${crypto.randomUUID()}`
        await rig.db.saveChordPro({
          id: `chordpro-${uuid}`,
          content:
            '{title: Alpha}\n{key: A}\n\n{start_of_verse: Verse 1}\n[A]Another way\n{end_of_verse}',
          contentHash: uuid,
          lastModified: Date.now(),
        })
        await rig.db.saveSong({
          ...record,
          uuid,
          versionLabel: 'Acoustic',
          isDefault: false,
          chordproFileId: `chordpro-${uuid}`,
          key: 'A',
          originalKey: 'A',
          tempo: 120,
        })
        return uuid
      }
      const dialog = () => must(rig.root.querySelector('song-version-dialog'))
      const choose = (uuid: string | undefined) => {
        const asked: { playing?: string | undefined }[] = []
        dialog().choose = async (song, _db, options = {}) => {
          asked.push(options)
          return [...must(song.versions).listed, ...must(song.versions).behind].find(
            version => version.uuid === uuid
          )
        }
        return asked
      }
      /** The words drawn (each section has its own shadow root) */
      const text = () =>
        [
          ...(rig.root
            .querySelector<SongDisplay>('#song-0 song-display')
            ?.shadowRoot?.querySelectorAll('song-section') ?? []),
        ]
          .map(section => section.shadowRoot?.textContent)
          .join(' ')
      const press = (label: string) => {
        const shown = must(document.querySelector('app-toast'))
        must(
          [...must(shown.shadowRoot).querySelectorAll('button')].find(
            button => button.textContent?.trim() === label
          )
        ).click()
      }
      const toastText = () => document.querySelector('app-toast')?.shadowRoot?.textContent ?? ''
      let made: string
      beforeEach(async () => {
        made = await another()
      })
      afterEach(async () => {
        document.querySelector('app-toast')?.remove()
        await rig.db.deleteSong(made)
      })

      it('from the bar, drawn where it is, and undone from the toast', async () => {
        setCapoPreference(true)
        const setlist = await rig.open(2, {}, { songIndex: 0 })
        const was = must(rig.songs[0]).uuid
        const stored = async () => must(must(await rig.db.getSetlist(setlist.id)).songs[0])
        const structure = { steps: ['v'], from: 'chart' as const, edited: false }
        await rig.db.updateSetlist(setlist.id, each => {
          must(each.songs[0]).structure = structure
        })
        must(rig.page.songs[0])._setlistEntry.structure = structure
        must(rig.page.songs[0]).currentCapo = 3
        const second = rig.page.songs[1]
        const bar = must($<SongBar>('#song-bar'))
        await waitUntil(() => bar.hasVersions, 'the bar offers it')
        const asked = choose(made)
        bar.dispatchEvent(new SongBarVersionEvent())
        await waitUntil(() => text().includes('Another'), 'it is drawn')
        expect(asked).to.deep.equal([{ playing: was, edit: 'me' }])
        const entry = await stored()
        expect(entry).to.deep.include({ songUuid: made, key: 'G', tempo: 90 })
        expect(entry.structure).to.equal(undefined)
        expect(rig.page.currentSongIndex).to.equal(0)
        expect(rig.page.songs[1]).to.equal(second)
        // (the capo this person set for the song goes with it)
        expect(rig.page.songs[0]?.currentCapo).to.equal(3)
        expect(bar.hasVersions).to.equal(true)

        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
        press('Undo')
        await waitUntil(() => text() && !text().includes('Another'), 'it is as it was')
        expect(await stored()).to.deep.include({ songUuid: was, key: 'G', tempo: 90 })
        expect((await stored()).structure).to.deep.include({ steps: ['v'] })
        expect(rig.page.songs[0]?.currentCapo).to.equal(3)
      })

      it('but the bar offers none where the other is a chart its lead sheet says the same as, unless that is playing', async () => {
        const { uuid } = must(rig.songs[0])
        const before = must(await rig.db.getSong(uuid))
        await rig.db.updateSong(uuid, song => {
          song.importSource = 'songselect-lead-sheet'
          song.isDefault = true
        })
        await rig.db.updateSong(made, song => {
          song.importSource = 'songselect'
          song.versionOf = uuid
          song.detection = { key: true, sections: [] }
        })
        try {
          await rig.open(2, {}, { songIndex: 0 })
          await settle()
          const bar = must($<SongBar>('#song-bar'))
          expect(bar.hasVersions).to.equal(false)
          choose(made)
          await rig.page.versions.choose(0)
          await waitUntil(() => bar.hasVersions, 'there is a way back')
        } finally {
          await rig.db.saveSong(before)
        }
      })

      it('and undoing it keeps the key set since', async () => {
        const setlist = await rig.open(2)
        choose(made)
        await rig.page.versions.choose(0)
        await rig.db.updateSetlist(setlist.id, each => {
          must(each.songs[0]).key = 'D'
        })
        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
        press('Undo')
        await waitUntil(
          () => rig.page.songs[0]?._setlistEntry.songUuid === must(rig.songs[0]).uuid,
          'it is as it was'
        )
        expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.key).to.equal('D')
      })

      it('or not, where none, the same one, or no song is chosen', async () => {
        await rig.open(2)
        const song = rig.page.songs[0]
        for (const uuid of [undefined, must(rig.songs[0]).uuid]) {
          const asked = choose(uuid)
          await rig.page.versions.choose(0)
          expect(asked).to.have.length(1)
        }
        await rig.page.versions.choose(9)
        expect(rig.page.songs[0]).to.equal(song)
      })

      it('for everyone only if they say so, where someone else leads the setlist', async () => {
        await rig.open(2)
        rig.page.access.isFor = 'ask'
        const answers = [undefined, 'everyone'] as const
        for (const answer of answers) {
          rig.page.access.ask = async () => answer
          choose(made)
          await rig.page.versions.choose(0)
          expect(rig.page.songs[0]?._setlistEntry.songUuid === made).to.equal(answer === 'everyone')
        }
      })

      it('or not, where the song was taken out while it was chosen', async () => {
        const setlist = await rig.open(2)
        dialog().choose = async song => {
          await rig.page.deleteSongFromSetlist(0)
          return must(song.versions).listed.find(version => version.uuid === made)
        }
        await rig.page.versions.choose(0)
        const { songs } = must(await rig.db.getSetlist(setlist.id))
        expect(songs.map(entry => entry.songUuid)).to.deep.equal([must(rig.songs[1]).uuid])
      })

      it('but not one the church’s library does not have yet', async () => {
        await rig.open(2)
        rig.page._space = async () => ({ team: { churchId: 'church' } }) as never
        choose(made)
        await rig.page.versions.choose(0)
        await waitUntil(() => toastText().includes('library yet'), 'it says so')
        expect(rig.page.songs[0]?._setlistEntry.songUuid).to.equal(must(rig.songs[0]).uuid)
      })

      describe('that was made by editing its chart here', () => {
        const edited = async (from: string, uuid = made) => {
          const info = must($<SongInfoDialog>('#song-info-dialog'))
          info.show = async () => {}
          await rig.page.showSongInfo(must(rig.page.songs[0]))
          const event = new ChartEditedEvent(uuid, from)
          info.dispatchEvent(event)
          return await event.also
        }
        const plays = () => rig.page.songs[0]?._setlistEntry.songUuid

        it('and goes back, but for a key set since', async () => {
          const setlist = await rig.open(2)
          const before = must(plays())
          const more = await edited(before)
          expect(more?.said).to.equal('This setlist plays it now.')
          expect(plays()).to.equal(made)
          await rig.db.updateSetlist(setlist.id, each => {
            must(each.songs[0]).key = 'D'
          })
          await must(more?.undo)()
          await waitUntil(() => plays() === before, 'it is as it was')
          expect(must(await rig.db.getSetlist(setlist.id)).songs[0]?.key).to.equal('D')
        })

        it('in the order its leader set, as the parts of the edited chart, and back', async () => {
          const setlist = await rig.open(2)
          await rig.page.showSong(0, true)
          const before = must(plays())
          const { chordproFileId } = must(await rig.db.getSong(before))
          const { content } = must(await rig.db.getChordPro(chordproFileId))
          await overwriteSong(made, `${content} again`, rig.db)
          for (const uuid of [before, made])
            await keepForm(rig.db, must(await rig.db.getSong(uuid)), null)
          const partOf = async (uuid: string) =>
            must(must(formOf(must(await rig.db.getSong(uuid)).form)).sections[0]?.chart[0]).id
          const steps = [await partOf(before), await partOf(before)]
          const structure = { steps, from: 'chart' as const, edited: true }
          await rig.page.changeEntry(0, each => Object.assign(each, { structure }), false)
          await rig.page.replaceSong(0, must(must(rig.page.currentSetlist).songs[0]))
          const stored = async () => must(must(await rig.db.getSetlist(setlist.id)).songs[0])

          const more = await edited(before)
          const part = await partOf(made)
          expect(part).to.not.equal(steps[0])
          expect((await stored()).structure).to.deep.equal({ ...structure, steps: [part, part] })
          await must(more?.undo)()
          expect(await stored()).to.deep.include({ songUuid: before, structure })
        })

        it('but not where it was changed meanwhile, or is a reader’s', async () => {
          await rig.open(2)
          const before = must(plays())
          const { changeEntry } = rig.page
          rig.page.changeEntry = async () => {}
          expect(await edited(before)).to.equal(null)
          rig.page.changeEntry = changeEntry
          rig.page.access.isFor = 'me'
          expect(await edited(before)).to.equal(null)
          expect(plays()).to.equal(before)
          // (nothing to send to: this device's own space)
          await rig.page.syncNow()
        })

        it('but not where it is not theirs to change, they say no, or it is not there', async () => {
          await rig.open(2)
          const before = must(plays())
          expect(await edited('another song')).to.equal(null)
          expect(await edited(before, 'gone')).to.equal(null)
          rig.page.access.isFor = 'ask'
          rig.page.access.ask = async () => undefined
          expect(await edited(before)).to.equal(null)
          expect(plays()).to.equal(before)
        })

        it('once it is in the church’s library, or it says how to have it later', async () => {
          await rig.open(2)
          const before = must(plays())
          rig.page._space = async () => ({ team: { churchId: 'church' } }) as never
          rig.page.syncNow = async () => {
            throw new Error('offline')
          }
          expect((await edited(before))?.said).to.contain('once it is in the church’s library')
          expect(plays()).to.equal(before)
          rig.page.syncNow = async () => {
            await rig.db.updateSong(made, each => {
              each.version = 1
            })
          }
          expect((await edited(before))?.said).to.equal('This setlist plays it now.')
          expect(plays()).to.equal(made)
        })
      })

      it('and draws it again where it is, once its chart has been edited in the song’s details', async () => {
        await rig.open(2)
        choose(made)
        await rig.page.versions.choose(0)
        await waitUntil(() => text().includes('Another'), 'it plays the other')
        const second = rig.page.songs[1]
        const info = must($<SongInfoDialog>('#song-info-dialog'))
        info.show = async () => {}
        await rig.page.showSongInfo(must(rig.page.songs[0]))
        const chart = must(
          await rig.db.getChordPro(must(await rig.db.getSong(made)).chordproFileId)
        ).content
        await overwriteSong(made, chart.replace('Another', 'Changed'), rig.db)
        info.dispatchEvent(new ChartEditedEvent(made))
        await waitUntil(() => text().includes('Changed'), 'it is drawn as it is now')
        expect(rig.page.songs[1]).to.equal(second)
      })

      it('or not, where the song, or the version, is no longer in the library', async () => {
        await rig.open(2)
        const song = must(rig.page.songs[0])
        const none = choose(made)
        must(rig.page.songs[1]).songId = 'none'
        await rig.page.versions.choose(1)
        expect(none).to.have.length(0)
        dialog().choose = async () => ({ uuid: 'deleted' }) as never
        await rig.page.versions.choose(0)
        expect(rig.page.songs[0]).to.equal(song)
        // (and what plays now can be gone itself: the entry is all there is to say which it was)
        song._setlistEntry = { ...song._setlistEntry, songUuid: 'gone' }
        song._canonicalSong = songNotHere(song._setlistEntry)
        const asked = choose(made)
        await rig.page.versions.choose(0)
        expect(asked).to.deep.equal([{ playing: 'gone' }])
        expect(rig.page.songs[0]).to.equal(song)
      })

      it('or not, where another device took the song out of the stored setlist', async () => {
        const setlist = await rig.open(2)
        await rig.db.updateSetlist(setlist.id, each => {
          each.songs.shift()
        })
        choose(made)
        await rig.page.versions.choose(0)
        const { songs } = must(await rig.db.getSetlist(setlist.id))
        expect(songs.map(entry => entry.songUuid)).to.deep.equal([must(rig.songs[1]).uuid])
      })

      it('in its lyrics, where it was shown as a lead sheet and this version has none', async () => {
        const { uuid } = must(rig.songs[0])
        await rig.db.saveScore(sampleRecord(uuid, 'G'))
        await rig.open(2, {}, { songIndex: 0 })
        await rig.page.setMelodyMode(0, true)
        expect(rig.page._melodyOn.has(0)).to.equal(true)
        const visits = rig.visited.length
        choose(made)
        await rig.page.versions.choose(0)
        expect(rig.page._melodyOn.has(0)).to.equal(false)
        expect(rig.visited.slice(visits).map(visit => visit.replace)).to.deep.equal([true])
        await rig.db.deleteScore(uuid)
      })

      it('and is saved, and can be undone, once the page has been left', async () => {
        const setlist = await rig.open(2)
        const played = async () =>
          must(await rig.db.getSetlist(setlist.id)).songs[0]?.songUuid ?? ''
        choose(made)
        const parse = rig.page.parser.parse.bind(rig.page.parser)
        rig.page.parser.parse = (...args) => {
          rig.page.dispose()
          return parse(...args)
        }
        await rig.page.versions.choose(0)
        expect(await played()).to.equal(made)
        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
        press('Undo')
        let now = made
        await waitUntil(async () => {
          now = await played()
          return now !== made
        }, 'it is as it was')
        expect(now).to.equal(must(rig.songs[0]).uuid)
      })

      it('and is not undone where the song was taken out of the setlist since', async () => {
        const setlist = await rig.open(2)
        choose(made)
        await rig.page.versions.choose(0)
        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
        await rig.page.deleteSongFromSetlist(0)
        press('Undo')
        await settle()
        const { songs } = must(await rig.db.getSetlist(setlist.id))
        expect(songs.map(entry => entry.songUuid)).to.deep.equal([must(rig.songs[1]).uuid])
        expect(toastText()).not.to.include('Couldn')
      })

      it('and says when it could not be undone', async () => {
        await rig.open(2)
        choose(made)
        await rig.page.versions.choose(0)
        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
        rig.page.editSetlist = async () => {
          throw new Error('full')
        }
        press('Undo')
        await waitUntil(() => toastText().includes('Couldn'), 'it says so')
      })

      it('and says when it could not be changed, and tries again', async () => {
        await rig.open(2)
        dialog().choose = async () => {
          throw new Error('no dialog')
        }
        await rig.page.versions.choose(0)
        await waitUntil(() => toastText().includes('Couldn'), 'it says so')
        choose(made)
        press('Try again')
        await waitUntil(() => rig.page.songs[0]?._setlistEntry.songUuid === made, 'it is changed')
        await waitUntil(() => toastText().includes('Acoustic'), 'it says so')
      })
    })

    it('fill the bar from nothing where it is not there', async () => {
      await rig.open()
      rig.page.showSong(0, true)
      rig.root.querySelector('#song-bar')?.remove()
      rig.page.header.refresh()
    })

    it('are not added to no setlist, and are not deleted from none', async () => {
      await rig.open()
      rig.page.currentSetlist = undefined
      await rig.page.addSongToSetlist({} as never)
      await rig.page.deleteSongFromSetlist(0)
      await rig.page.changeSongKeyInSetlist(0, 'A')
    })

    it('are deleted after asking, and left when not', async () => {
      const setlist = await rig.open()
      const modal = must($<AppModal>('#delete-song-modal'))
      modal.ask = async () => true
      await rig.page.showDeleteSongConfirmation(0, rig.page.songs[0])
      expect(must(await rig.db.getSetlist(setlist.id)).songs).to.have.length(2)
      modal.ask = async () => false
      await rig.page.showDeleteSongConfirmation(0, rig.page.songs[0])
      expect(must(await rig.db.getSetlist(setlist.id)).songs).to.have.length(2)
    })
  })
})
