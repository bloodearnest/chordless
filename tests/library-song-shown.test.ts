/**
 * How the library shows a song (docs/PERSONAL_LAYER.md, "Looking through the library"): as the person has every song to begin with, the
 * whole of it another way from the bar, and the order it is sung in beside it. (Its sections one by one, its key and the lead sheet's
 * button are in library-view.test.ts, and that nothing is saved in library-tries-model.test.ts.)
 */

import { expect } from '@open-wc/testing'
import { KeyChangeEvent, type KeySelector } from '../src/components/key-selector.ts'
import type { ScoreView } from '../src/components/score-view.ts'
import type { SongBar } from '../src/components/song-bar.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import {
  SongDisplayChangeEvent,
  SongResetClickEvent,
} from '../src/components/song-settings-popover.ts'
import { StructureJumpEvent, type StructureViewer } from '../src/components/structure-viewer.ts'
import { setRouter } from '../src/js/app/navigation.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import type { TriedSong } from '../src/js/library/add-library-song.ts'
import { changeSongForm } from '../src/js/library/song-change.ts'
import { setBodyEditMode } from '../src/js/setlist/edit-mode-ui.ts'
import { setLyricsOnlyPreference, setStructureViewer } from '../src/js/settings/preferences.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import '../src/js/views/library-view.ts'
import type { LibraryView } from '../src/js/views/library-view.ts'
import { must } from './must.ts'
import { saveStructuredSong } from './structured-song.ts'
import { nothingFor, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, before, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('how the library shows a song', function () {
  this.timeout(10_000)
  let db: ChordlessDB
  let uuid = ''
  let view: LibraryView
  let outlet: HTMLElement
  let visited: string[]

  before(async () => {
    db = await openDefaultSpace()
  })
  beforeEach(async () => {
    ;({ uuid } = await saveStructuredSong(db))
    visited = []
    setRouter({
      navigate: async (url: string) => {
        visited.push(url)
        return true
      },
    })
    localStorage.removeItem('section_defaults')
    localStorage.removeItem('structure-viewer')
    outlet = document.createElement('div')
    document.body.append(outlet)
  })
  afterEach(() => {
    outlet.remove()
    setRouter(null)
    setBodyEditMode(false)
    localStorage.removeItem('section_defaults')
    localStorage.removeItem('musician_type')
    localStorage.removeItem('structure-viewer')
  })

  const until = (condition: () => unknown, what: string) =>
    waitUntil(condition, what, { interval: 10, timeout: 5000 })
  const parts = () => [
    ...(view.querySelector('song-display')?.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []), // biome-ignore format: one line
  ]
  const modes = () => parts().map(({ hideMode }) => hideMode)
  const folded = () => parts().map(each => each.isCollapsed || each.hideMode === 'collapse')
  const bar = () => must(view.querySelector<SongBar>('song-bar'))
  const show = (as: 'lyrics' | 'chords' | 'both' | 'sheet') =>
    bar().dispatchEvent(new SongDisplayChangeEvent(as))
  const sheet = () => view.querySelector<ScoreView>('score-view')
  const list = () => view.querySelector<StructureViewer>('structure-viewer')
  const codes = () => list()?.entries.map(({ code }) => code)

  /** Open the song, and wait until its lead sheet has been found */
  async function open() {
    view = document.createElement('library-view')
    view.route = { name: 'songs', songUuid: uuid }
    outlet.append(view)
    await until(() => parts().length === 3 && !bar().sheetUnavailable, 'the song to be shown')
  }

  describe('to begin with', () => {
    it('is as the person has every song: here lyrics only, with what has none folded', async () => {
      setLyricsOnlyPreference(true)
      await open()
      expect(folded()).to.deep.equal([true, false, false])
      expect(modes().slice(1)).to.deep.equal(['chords', 'chords'])
      expect(bar().display).to.equal('lyrics')
    })

    it('follows that when it is changed over the page, but for a section that was set here', async () => {
      await open()
      expect(bar().display).to.equal('both')
      parts()[2]?.shadowRoot?.querySelector<HTMLElement>('[data-action="show-chords"]')?.click()
      await until(() => modes()[2] === 'lyrics', 'the chorus as its chords')
      setLyricsOnlyPreference(true)
      await until(() => modes()[1] === 'chords', 'the verse as its lyrics')
      expect(modes()[2]).to.equal('lyrics')
      expect(folded()).to.deep.equal([true, false, false])
      expect(bar().display).to.equal('')
    })

    it('shows only the chords of a section whose words are not the song’s', async () => {
      const chart = must(await db.getChordPro(`chordpro-${uuid}`))
      await db.saveChordPro({
        ...chart,
        content: chart.content.replace(
          '{comment: Chorus}',
          '{comment: Chorus}\n{x_chordless_chords_only: yes}'
        ),
        contentHash: `${uuid}-chords-only`,
      })
      await open()
      expect(modes()).to.deep.equal(['lyrics', 'none', 'lyrics'])
    })
  })

  describe('the whole of it another way', () => {
    it('is offered in edit mode, with nothing that is of a setlist', async () => {
      await open()
      expect(getComputedStyle(bar()).display).to.equal('none')
      must(view.querySelector('app-header')).dispatchEvent(
        new CustomEvent('app-header:edit-mode-toggle')
      )
      await until(() => getComputedStyle(bar()).display !== 'none', 'the bar')
      const offered = () =>
        [...(bar().shadowRoot?.querySelectorAll<HTMLElement>('[data-menu]') ?? [])].map(
          each => each.dataset.menu
        )
      // (whose song it is to change is found once it is open)
      await until(() => offered().includes('edit'), 'the edit button')
      expect(offered()).to.deep.equal(['edit', 'show'])

      view.route = { name: 'songs' }
      await until(() => bar().hidden, 'no bar over the list')
    })

    it('is its lyrics, its chords or both, and back to how it began with a reset', async () => {
      await open()
      show('lyrics')
      await until(() => bar().display === 'lyrics', 'the lyrics')
      await until(() => folded()[0], 'the intro folded')
      expect(modes().slice(1)).to.deep.equal(['chords', 'chords'])
      show('chords')
      await until(() => modes()[1] === 'lyrics', 'the chords')
      expect(folded()).to.deep.equal([false, false, false])
      must(view.querySelector('#library-song-settings')).dispatchEvent(new SongResetClickEvent())
      await until(() => modes()[1] === 'none', 'both')
      expect(bar().display).to.equal('both')
      expect(visited).to.deep.equal([])
    })

    it('is its lead sheet, and any other choice puts that away', async () => {
      await open()
      show('sheet')
      await until(() => sheet() && !sheet()?.hidden, 'the lead sheet')
      expect(bar().display).to.equal('sheet')
      expect(visited).to.deep.equal([`/songs/${uuid}?melody`])
      show('lyrics')
      await until(() => sheet()?.hidden, 'the chart')
      expect(bar().display).to.equal('lyrics')
      expect(visited.at(-1)).to.equal(`/songs/${uuid}`)
    })
  })

  describe('added to a setlist', () => {
    const add = () =>
      view.querySelector('app-header')?.shadowRoot?.querySelector<HTMLButtonElement>('.add-button')
    /** What the dialog is asked to add */
    async function asked() {
      const dialog = must(view.querySelector('add-to-setlist-dialog'))
      let tried: TriedSong | undefined
      dialog.open = async song => {
        tried = song
      }
      must(add()).click()
      await until(() => tried, 'the dialog to be asked')
      return must(tried)
    }

    it('goes in the key it is in, with the sections that were changed and no others', async () => {
      await open()
      const first = await asked()
      expect([first.song.uuid, first.spaceId, first.key]).to.deep.equal([uuid, db.spaceId, 'C'])
      expect(first.sections).to.deep.equal({})

      must(view.querySelector<KeySelector>('key-selector')).dispatchEvent(new KeyChangeEvent('A'))
      parts()[1]?.shadowRoot?.querySelector<HTMLElement>('[data-action="show-lyrics"]')?.click()
      await until(() => modes()[1] === 'chords', 'the verse as its lyrics')
      const { key, sections } = await asked()
      expect(key).to.equal('A')
      const kept = { hideMode: 'chords', isCollapsed: false, isHidden: false }
      expect(Object.values(sections)).to.deep.equal([kept])
    })

    it('has no key where it has none, and is offered only with a song open', async () => {
      const chart = must(await db.getChordPro(`chordpro-${uuid}`))
      const content = chart.content.replace('{key: C}\n', '')
      await db.saveChordPro({ ...chart, content, contentHash: `${uuid}-no-key` })
      await open()
      expect((await asked()).key).to.equal(null)
      view.route = { name: 'songs' }
      await until(() => !add(), 'no button over the list')
    })
  })

  describe('the order it is sung in', () => {
    it('is listed beside it, as it is beside a setlist’s song, but not over its lead sheet', async () => {
      await open()
      expect(codes()).to.deep.equal(['Intro', 'V1', 'C'])
      show('sheet')
      await until(() => !list(), 'no list')
      show('both')
      await until(() => list(), 'the list again')
    })

    it('goes when it is turned off, and comes when it is turned on', async () => {
      await open()
      setStructureViewer(false)
      await until(() => !list(), 'no list')
      setStructureViewer(true)
      await until(() => list(), 'the list again')
    })

    it('goes to a section that is tapped', async () => {
      await open()
      const scroller = must(view.querySelector<HTMLElement>('#library-song-content'))
      const asked: ScrollToOptions[] = []
      scroller.scrollBy = ((to: ScrollToOptions) => asked.push(to)) as typeof scroller.scrollBy
      must(list()).dispatchEvent(new StructureJumpEvent(0, 2))
      const display = must(view.querySelector<SongDisplay>('song-display'))
      const from = scroller.getBoundingClientRect().top
      expect(asked).to.deep.equal([
        { top: must(display.sectionAt(2)).getBoundingClientRect().top - from, behavior: 'smooth' },
      ])
      // (one that is not in the chart is nowhere to go)
      must(list()).dispatchEvent(new StructureJumpEvent(0, 9))
      expect(asked).to.have.length(1)
    })

    it('is the new one once it is put right in the song’s details, with what was tried still there', async () => {
      await open()
      show('lyrics')
      await until(() => bar().display === 'lyrics', 'the lyrics')
      await changeSongForm(
        uuid,
        form => {
          const sheet = must(form.structures.sheet)
          return {
            ...form,
            structures: { ...form.structures, sheet: { ...sheet, steps: sheet.steps.slice(-1) } },
          }
        },
        db
      )
      await until(() => codes()?.length === 1, 'the new order')
      await nothingFor()
      expect(bar().display).to.equal('lyrics')
    })
  })
})
