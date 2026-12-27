/**
 * The library view with a song open: what its sections do, changing the key, that none of it is saved, and what
 * the reset puts back. (The list, searching, and the view leaving nothing behind are in
 * song-filter.test.ts, view-teardown.test.ts and the Playwright tests.)
 */

import { expect } from '@open-wc/testing'
import type { AppHeader } from '../src/components/app-header.ts'
import { KeyChangeEvent, type KeySelector } from '../src/components/key-selector.ts'
import type { ScoreView } from '../src/components/score-view.ts'
import { type SongInfoDialog, SongRangeChangedEvent } from '../src/components/song-info-dialog.ts'
import { SectionActionEvent, type SongSection } from '../src/components/song-section.ts'
import { openDefaultSpace } from '../src/js/all-spaces.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { setRouter } from '../src/js/navigation.ts'
import { setPitchControlsPreference, setPitchPreference } from '../src/js/preferences.ts'
import { getSongUserPrefs } from '../src/js/song-user-prefs.ts'
import { sampleRecord } from './score-sample.ts'
import '../src/js/views/library-view.ts'
import type { LibraryView } from '../src/js/views/library-view.ts'
import { makeSong } from './builders.ts'
import { must } from './must.ts'
import { nothingFor, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, before, beforeEach, afterEach } = window

suppressConsoleLogs()

const CHART = `{title: Library Test Song}
{key: G}
{tempo: 90}

{comment: Verse 1}
[G]Amazing [C]grace

{comment: Chorus}
[D]How sweet the [G]sound

{comment: Bridge}
[Em]I once was [D]lost`

describe('the library view, with a song open', function () {
  // (a test here opens the song, changes it, waits for the save and opens it again, which is more than
  // mocha's 2 s on a busy CI runner: docs/TESTING.md, "give a test that does a lot a timeout to match")
  this.timeout(10_000)
  let db: ChordlessDB
  let song: { uuid: string; id: string }
  let keyless: { uuid: string; id: string }
  let unrecorded: { uuid: string; id: string }
  let outlet: HTMLElement
  let view: LibraryView

  /** The sections of the open song, in the song display's shadow DOM */
  const sections = () =>
    Array.from(
      view
        .querySelector('song-display')
        ?.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []
    )
  const section = (index: number) => must(sections()[index])
  const control = <T extends HTMLElement>(id: string) => must(view.querySelector<T>(`#${id}`))
  const prefs = () => getSongUserPrefs(song.id, db.spaceId)
  /** The key the open song is drawn in */
  const keyShown = () =>
    view.querySelector<HTMLElement & { parsed: { metadata: { key: string } } }>('song-display')
      ?.parsed.metadata.key

  /**
   * Wait for something the view does a step after the last thing awaited. The timeout is only how long
   * to wait for a step that does not come: it costs nothing when it does, and 1.5 s was too short for
   * a busy CI runner (the save after leaving edit mode timed out on #144's run and on main's)
   */
  const until = (condition: () => unknown, what: string) =>
    waitUntil(condition, what, { interval: 20, timeout: 5000 })

  async function open(uuid = song.uuid, { versions }: { versions?: true } = {}) {
    view = document.createElement('library-view')
    view.route = { name: 'songs', songUuid: uuid, ...(versions ? { versions } : {}) }
    outlet.append(view)
    await until(() => sections().length === 3, 'the song to be shown')
  }

  /** Turn edit mode on or off the way its button does */
  const toggleEditMode = () =>
    control<AppHeader>('library-app-header').dispatchEvent(
      new CustomEvent('app-header:edit-mode-toggle')
    )

  before(async () => {
    db = await openDefaultSpace()
    const id = crypto.randomUUID()
    song = { uuid: `song-${id}`, id: `title-library-view-${id}` }
    await db.saveChordPro({
      id: `chordpro-${id}`,
      content: CHART,
      contentHash: id,
      lastModified: Date.now(),
    })
    await db.saveSong(
      makeSong({
        uuid: song.uuid,
        id: song.id,
        title: 'Library Test Song',
        titleNormalized: 'librarytestsong',
        chordproFileId: `chordpro-${id}`,
        key: 'G',
        originalKey: 'G',
      })
    )
    const keylessId = crypto.randomUUID()
    keyless = { uuid: `song-${keylessId}`, id: `title-library-view-${keylessId}` }
    await db.saveChordPro({
      id: `chordpro-${keylessId}`,
      content:
        '{title: No Key Song}\n\n{comment: Verse}\nJust words\n\n{comment: Chorus}\nMore words\n\n{comment: Bridge}\nLast words',
      contentHash: keylessId,
      lastModified: Date.now(),
    })
    await db.saveSong(
      makeSong({
        uuid: keyless.uuid,
        id: keyless.id,
        title: 'No Key Song',
        titleNormalized: 'nokeysong',
        chordproFileId: `chordpro-${keylessId}`,
        key: '',
        originalKey: '',
      })
    )
    const unrecordedId = crypto.randomUUID()
    unrecorded = { uuid: `song-${unrecordedId}`, id: `title-library-view-${unrecordedId}` }
    await db.saveChordPro({
      id: `chordpro-${unrecordedId}`,
      content: CHART.replace('Library Test Song', 'Unrecorded Key').replace('{key: G}', '{key: D}'),
      contentHash: unrecordedId,
      lastModified: Date.now(),
    })
    await db.saveSong(
      makeSong({
        uuid: unrecorded.uuid,
        id: unrecorded.id,
        title: 'Unrecorded Key',
        titleNormalized: 'unrecordedkey',
        chordproFileId: `chordpro-${unrecordedId}`,
        key: 'D',
        originalKey: '',
      })
    )
  })

  beforeEach(() => {
    // Without a router, goTo() would load a page: and so end the test run
    setRouter({ navigate: async () => true })
    outlet = document.createElement('div')
    document.body.append(outlet)
  })

  afterEach(() => {
    view?.remove()
    outlet.remove()
    setRouter(null)
    localStorage.removeItem(`song-prefs-${db.spaceId}`)
  })

  describe('a section', () => {
    const act = async (index: number, action: string) => {
      section(index).dispatchEvent(new SectionActionEvent(0, index, action))
      await must(view.querySelector('song-display')).updateComplete
    }

    it('offers a deleted chart in edit mode and restores the same song from the library', async () => {
      await open()
      const original = must(await db.getSong(keyless.uuid))
      await db.saveSong({ ...original, variantLabel: '' })
      await db.setSongDeleted(keyless.uuid, true)
      try {
        const restore = () => view.querySelector<HTMLButtonElement>('.deleted-songs button')
        expect(restore()).to.equal(null)
        toggleEditMode()
        await waitUntil(() => restore())
        expect(restore()?.getAttribute('aria-label')).to.equal('Restore No Key Song')
        const real = db.constructor.prototype.setSongDeleted
        db.constructor.prototype.setSongDeleted = async () => {
          throw new Error('disk full')
        }
        try {
          restore()?.click()
          await until(
            () => document.querySelector('app-toast')?._message === 'Could not restore the song',
            'the restore failure to be shown'
          )
          expect((await db.getSong(keyless.uuid))?.deletedAt).to.be.a('string')
        } finally {
          db.constructor.prototype.setSongDeleted = real
          document.querySelector('app-toast')?.remove()
        }
        restore()?.click()
        await waitUntil(async () => !(await db.getSong(keyless.uuid))?.deletedAt)
        await waitUntil(() => !restore())
      } finally {
        await db.setSongDeleted(keyless.uuid, false)
        await db.saveSong(original)
      }
    })

    it('shows chords only, lyrics only, or both, as it is told', async () => {
      await open()

      await act(0, 'show-lyrics')
      expect(section(0).hideMode).to.equal('chords')
      await act(0, 'show-chords')
      expect(section(0).hideMode).to.equal('lyrics')
      await act(0, 'show-all')
      expect(section(0).hideMode).to.equal('none')
      expect(section(1).hideMode, 'the others are left as they were').to.equal('none')
    })

    it('can be hidden outright, which shows it again when it is shown in any way', async () => {
      await open()

      await act(1, 'show-none')
      expect(section(1).isHidden).to.equal(true)
      expect(section(1).hideMode).to.equal('hide')

      await act(1, 'show-lyrics')
      expect(section(1).isHidden).to.equal(false)
      expect(section(1).hideMode).to.equal('chords')
    })

    it('is opened by being shown in any way, as in a setlist', async () => {
      await open()
      await act(2, 'collapse')
      await act(2, 'show-all')
      await section(2).updateComplete
      expect(section(2).isCollapsed).to.equal(false)
      expect(section(2).shadowRoot?.querySelector('details')?.open).to.equal(true)
    })

    it('takes no annotations, as there is no setlist to keep them in', async () => {
      await open()
      toggleEditMode()
      await section(0).updateComplete
      expect(section(0).annotatable).to.equal(false)
      expect(
        section(0).shadowRoot?.querySelector('[data-annotation-target="text"][tabindex]')
      ).to.equal(null)
    })

    it('is collapsed, and opened again, by the collapse action', async () => {
      await open()
      const details = must(section(0).shadowRoot?.querySelector('details'))
      expect(details.open).to.equal(true)

      await act(0, 'collapse')
      await section(0).updateComplete
      expect(section(0).isCollapsed).to.equal(true)
      expect(details.open).to.equal(false)

      await act(0, 'collapse')
      await section(0).updateComplete
      expect(section(0).isCollapsed).to.equal(false)
      expect(details.open).to.equal(true)
    })

    it('is opened again to what it showed before', async () => {
      await open()
      await act(0, 'show-lyrics')
      await act(0, 'collapse')
      await act(0, 'collapse')
      expect(section(0).isCollapsed).to.equal(false)
      expect(section(0).hideMode).to.equal('chords')
    })

    it('is collapsed, and opened again, by its heading', async () => {
      await open()
      const press = async () => {
        must(section(1).shadowRoot?.querySelector('summary')).click()
        await must(view.querySelector('song-display')).updateComplete
      }
      await press()
      expect(section(1).isCollapsed).to.equal(true)
      await press()
      expect(section(1).isCollapsed).to.equal(false)
    })

    it('ignores an action for a section that is not there', async () => {
      await open()
      const before = sections().map(s => [s.hideMode, s.isHidden, s.isCollapsed])

      section(0).dispatchEvent(new SectionActionEvent(0, 9, 'show-none'))
      await must(view.querySelector('song-display')).updateComplete

      expect(sections().map(s => [s.hideMode, s.isHidden, s.isCollapsed])).to.deep.equal(before)
    })
  })

  describe('the key', () => {
    const keyOf = () =>
      view.querySelector<HTMLElement & { parsed: { metadata: { key: string } } }>('song-display')
        ?.parsed.metadata.key

    it('transposes the song to the key chosen', async () => {
      await open()

      control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
      await until(() => keyOf() === 'A', 'the song to be shown in A')

      await until(
        () => control<KeySelector>('library-key-selector').value === 'A',
        'the key selector to show A'
      )
      // The chords moved up a tone: G to A
      const text = JSON.stringify(
        view.querySelector<HTMLElement & { parsed: unknown }>('song-display')?.parsed
      )
      expect(text).to.contain('"A"')
    })

    it('leaves the key picker alone when the song is closed while it is drawn again in the new key', async () => {
      await open()
      const picker = control<KeySelector>('library-key-selector')
      // The redraw in A is held, once it has begun, until the song has been closed
      const { whenDefined } = customElements
      let drawing = false
      let release = () => {}
      const held = new Promise<void>(resolve => {
        release = resolve
      })
      customElements.whenDefined = async (name: string) => {
        drawing = true
        await held
        return whenDefined.call(customElements, name)
      }
      // (anything thrown in a promise nobody waits for would show up here, as the old code made one)
      const lost: unknown[] = []
      const onRejection = (event: PromiseRejectionEvent) => {
        event.preventDefault()
        lost.push(event.reason)
      }
      window.addEventListener('unhandledrejection', onRejection)
      try {
        picker.dispatchEvent(new KeyChangeEvent('A'))
        await until(() => drawing, 'the song to be drawn again')
        view.route = { name: 'songs' }
        await until(() => !view._songOpen, 'the song to be closed')
        release()
        await nothingFor(100)
      } finally {
        release()
        customElements.whenDefined = whenDefined
        window.removeEventListener('unhandledrejection', onRejection)
      }
      expect(lost).to.deep.equal([])
      expect(picker.value).to.equal('G')
    })

    describe('the melody sheet', () => {
      const header = () => control<AppHeader>('library-app-header')
      const toggle = () => header().shadowRoot?.querySelector<HTMLButtonElement>('.melody-toggle')
      const enabled = () => (toggle()?.disabled === false ? toggle() : null)
      const sheet = () => view.querySelector<ScoreView>('score-view')
      const lyrics = () => view.querySelector<HTMLElement>('song-display')
      const visited: { url: string; replace?: boolean }[] = []

      beforeEach(async () => {
        visited.length = 0
        setRouter({
          navigate: async (url: string, options?: { replace?: boolean }) => {
            visited.push({ url, replace: options?.replace })
            return true
          },
        })
        await db.saveScore(sampleRecord(song.uuid, 'G'))
      })
      afterEach(async () => {
        await db.deleteScore(song.uuid)
      })

      it('has a button for a song with a melody, which shows the sheet in place of the lyrics and back', async () => {
        await open()
        await until(() => enabled(), 'the melody button')
        expect(toggle()?.getAttribute('aria-pressed')).to.equal('false')
        expect(sheet()).to.equal(null)

        toggle()?.click()
        await until(() => sheet(), 'the melody sheet')
        expect(sheet()?.hidden).to.equal(false)
        expect(lyrics()?.style.display).to.equal('none')
        expect(visited.at(-1)).to.deep.equal({ url: `/songs/${song.uuid}?melody`, replace: true })
        expect(toggle()?.getAttribute('aria-pressed')).to.equal('true')

        toggle()?.click()
        await until(() => sheet()?.hidden, 'the sheet to be put away')
        expect(lyrics()?.style.display).to.equal('')
        expect(visited.at(-1)).to.deep.equal({ url: `/songs/${song.uuid}`, replace: true })
      })

      it('is shown in the key the song is in, and engraved again for a new one', async () => {
        await open()
        await until(() => enabled(), 'the melody button')
        toggle()?.click()
        await until(() => sheet(), 'the melody sheet')
        expect(sheet()?.songKey).to.equal('G')
        control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
        await until(() => sheet()?.songKey === 'A', 'the sheet in A')
        expect(lyrics()?.style.display).to.equal('none')
      })

      it('is shown at the instrument pitch, and engraved again when the device’s is changed', async () => {
        await open()
        await until(() => enabled(), 'the melody button')
        toggle()?.click()
        await until(() => sheet(), 'the melody sheet')
        expect(sheet()?.songKey).to.equal('G')
        try {
          // (a B♭ instrument reads up a whole step: G is A)
          setPitchControlsPreference(true)
          setPitchPreference('bb')
          await until(() => sheet()?.songKey === 'A', 'the sheet in A')
          // (and a key change moves it from there)
          control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('C'))
          await until(() => sheet()?.songKey === 'D', 'the sheet in D')
          // (with the controls off it is as the song is)
          setPitchControlsPreference(false)
          await until(() => sheet()?.songKey === 'C', 'the sheet in C')
        } finally {
          setPitchControlsPreference(false)
          setPitchPreference('concert')
        }
      })

      it('keeps the sheet, and never shows the lyrics, while the song is drawn again for a new key', async () => {
        await open()
        await until(() => enabled(), 'the melody button')
        toggle()?.click()
        await until(() => sheet(), 'the melody sheet')
        const before = sheet()
        // (looked at every frame, from the key change until the new key is shown)
        let lyricsSeen = false
        let watching = true
        const watch = () => {
          if (lyrics() && lyrics()?.style.display !== 'none') lyricsSeen = true
          if (watching) requestAnimationFrame(watch)
        }
        watch()
        control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
        await until(() => sheet()?.songKey === 'A', 'the sheet in A')
        await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
        watching = false
        expect(
          sheet() === before,
          'the same sheet, which shows the old key until the new is ready'
        ).to.equal(true)
        expect(lyricsSeen, 'the lyrics were shown').to.equal(false)
      })

      it('follows the route: opened as the sheet, and moved to the lyrics and back by a link or Back', async () => {
        view = document.createElement('library-view')
        view.route = { name: 'songs', songUuid: song.uuid, melody: true }
        outlet.append(view)
        await until(() => sheet(), 'the song to open as its sheet')
        expect(toggle()?.getAttribute('aria-pressed')).to.equal('true')
        view.route = { name: 'songs', songUuid: song.uuid }
        await until(() => sheet()?.hidden, 'the lyrics to come back')
        view.route = { name: 'songs', songUuid: song.uuid, melody: true }
        await until(() => sheet() && !sheet()?.hidden, 'the sheet to come back')
      })

      it('has the button greyed out for a song with no melody, and none once the song is closed', async () => {
        await db.deleteScore(song.uuid)
        await open()
        await until(() => toggle(), 'the melody button')
        await nothingFor()
        expect(toggle()?.disabled).to.equal(true)
        await db.saveScore(sampleRecord(song.uuid, 'G'))
        view.route = { name: 'songs' }
        await nothingFor()
        expect(toggle() ?? null).to.equal(null)
      })
    })

    describe('asked for the song’s versions', () => {
      it('opens them, first in the song’s details, and takes that out of the URL', async () => {
        const went: unknown[] = []
        setRouter({
          navigate: async (url, options) => {
            went.push([url, options])
            return true
          },
        })
        await open(song.uuid, { versions: true })
        const details = control<SongInfoDialog>('library-song-info-dialog')
        await until(() => details._modal.value?.hasAttribute('open'), 'the details to open')
        await until(() => details.shadowRoot?.querySelector('song-versions'), 'its versions')
        expect(details._versionsFirst).to.equal(true)
        expect(went).to.deep.equal([[`/songs/${song.uuid}`, { replace: true }]])
      })
    })

    describe('the melody range', () => {
      const infoDialog = () => control('library-song-info-dialog')
      const selector = () => control<KeySelector>('library-key-selector')

      it('is given to the key picker, and the new one when the info dialog sets it', async () => {
        await open()
        expect(selector().range).to.equal(null)
        infoDialog().dispatchEvent(new SongRangeChangedEvent(song.id, 'D4-E5'))
        expect(selector().range).to.deep.equal({ low: 62, high: 76 })
        // (in the chart's key, whatever key the song is shown in)
        expect(selector().rangeKey).to.equal('G')
        infoDialog().dispatchEvent(new SongRangeChangedEvent(song.id, null))
        expect(selector().range).to.equal(null)
      })

      it('comes from the song’s melody when the chart has no range of its own', async () => {
        await db.saveScore(sampleRecord(song.uuid, 'G'))
        try {
          await open()
          await until(() => selector().range, 'the melody’s range')
          expect(selector().range).to.deep.equal({ low: 60, high: 67 })
          expect(selector().rangeKey).to.equal('G')
        } finally {
          await db.deleteScore(song.uuid)
        }
      })

      it('is left alone when it is another song’s, or no song is open', async () => {
        await open()
        infoDialog().dispatchEvent(new SongRangeChangedEvent('title-another-song', 'D4-E5'))
        expect(selector().range).to.equal(null)

        view.remove()
        view = document.createElement('library-view')
        view.route = { name: 'songs' }
        outlet.append(view)
        await view.updateComplete
        infoDialog().dispatchEvent(new SongRangeChangedEvent(song.id, 'D4-E5'))
      })

      it('does not light up a picker for a song with no key to measure from', async () => {
        await open(keyless.uuid)
        infoDialog().dispatchEvent(new SongRangeChangedEvent(keyless.id, 'D4-E5'))
        expect(selector().range).to.equal(null)
      })
    })

    it('keeps the sections as the user has set them', async () => {
      await open()
      toggleEditMode()
      section(1).dispatchEvent(new SectionActionEvent(0, 1, 'show-lyrics'))
      section(2).dispatchEvent(new SectionActionEvent(0, 2, 'show-none'))

      control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
      await until(() => keyOf() === 'A', 'the song to be shown in A')
      await until(() => sections()[2]?.isHidden, 'the sections as they were set')

      expect(sections().map(s => [s.hideMode, s.isHidden])).to.deep.equal([
        ['none', false],
        ['chords', false],
        ['hide', true],
      ])
    })
  })

  describe('edit mode', () => {
    it('is on <body>, and goes when the view does', async () => {
      await open()
      toggleEditMode()
      expect(document.body.classList.contains('edit-mode')).to.equal(true)
      await must(view.querySelector('song-display')).updateComplete
      expect(sections().every(s => s.editMode)).to.equal(true)

      view.remove()
      expect(document.body.classList.contains('edit-mode')).to.equal(false)
    })

    it('leaves the key and the sections as they were set when it is left, and saves neither', async () => {
      await open()
      const before = JSON.stringify(await db.getSong(song.uuid))
      toggleEditMode()
      section(1).dispatchEvent(new SectionActionEvent(0, 1, 'show-lyrics'))
      section(2).dispatchEvent(new SectionActionEvent(0, 2, 'show-none'))
      control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
      await until(() => keyShown() === 'A' && sections()[2]?.isHidden, 'the song in A')

      toggleEditMode()
      await nothingFor()
      expect([keyShown(), section(1).hideMode, section(2).isHidden]).to.deep.equal([
        'A',
        'chords',
        true,
      ])
      expect(JSON.stringify(await db.getSong(song.uuid))).to.equal(before)
      expect(prefs()).to.equal(null)
    })
  })

  describe('reset', () => {
    it('puts the key and the sections back to how the song opened, with nothing to ask', async () => {
      await open()
      toggleEditMode()
      section(1).dispatchEvent(new SectionActionEvent(0, 1, 'show-lyrics'))
      control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent('A'))
      await until(() => keyShown() === 'A' && sections()[1]?.hideMode === 'chords', 'the song in A')

      control('library-reset-button').click()

      await until(() => keyShown() === 'G', 'the song to be shown in G again')
      await until(() => sections()[1]?.hideMode === 'none', 'the section to be shown as it starts')
      // (the selector is drawn from its own update: waiting for the song does not wait for it)
      await until(
        () => control<KeySelector>('library-key-selector').value === 'G',
        'the key selector to show G again'
      )
      expect(section(1).editMode, 'still in edit mode').to.equal(true)
    })
  })

  describe('a song changed in two places', () => {
    it('has a banner over it that leads to the page that chooses, and an ordinary song has none', async () => {
      await db.updateSong(song.uuid, current => {
        current.libraryClash = { kind: 'chart', version: 3, found: '2026-12-11T10:00:00.000Z' }
      })
      try {
        await open()
        await until(() => view.querySelector('song-clash-banner'), 'the banner')
        const banner = must(view.querySelector<HTMLElement & { uuid: string }>('song-clash-banner'))
        expect(banner.uuid).to.equal(song.uuid)
        view.remove()
        await db.updateSong(song.uuid, current => {
          delete current.libraryClash
        })
        await open()
        expect(view.querySelector('song-clash-banner'), 'none once it is chosen over').to.equal(
          null
        )
      } finally {
        await db.updateSong(song.uuid, current => {
          delete current.libraryClash
        })
      }
    })
  })

  describe('corners', () => {
    it('ignores a key change with no key', async () => {
      await open()
      control<KeySelector>('library-key-selector').dispatchEvent(new KeyChangeEvent(''))
      await nothingFor()
      expect(
        view.querySelector<HTMLElement & { parsed: { metadata: { key: string } } }>('song-display')
          ?.parsed.metadata.key
      ).to.equal('G')
    })

    it('shows the song it was last told of, when it was told of another while the first was loading', async () => {
      view = document.createElement('library-view')
      view.route = { name: 'songs', songUuid: song.uuid }
      outlet.append(view)
      // (the first song is being read from the database: that takes longer than this microtask)
      await view.updateComplete
      view.route = { name: 'songs', songUuid: keyless.uuid }
      await until(
        () =>
          view.querySelector('song-display')?.shadowRoot?.querySelectorAll('song-section')
            .length === 3,
        'the second song to be shown'
      )
      await nothingFor()
      expect(view.querySelectorAll('song-display')).to.have.length(1)
      expect(
        view.querySelector<HTMLElement & { parsed: { metadata: { title: string } } }>(
          'song-display'
        )?.parsed.metadata.title
      ).to.equal('No Key Song')
    })

    it('leaves the key picker alone when the page is left while the song is drawn in a new key', async () => {
      await open()
      const selector = control<KeySelector>('library-key-selector')
      const failed: unknown[] = []
      const { getScore } = db.constructor.prototype
      const onFailure = (event: PromiseRejectionEvent) => failed.push(event.reason)
      window.addEventListener('unhandledrejection', onFailure)
      try {
        // (left once it is drawn and its lead sheet is looked for, which is before the picker is told)
        db.constructor.prototype.getScore = function (this: ChordlessDB, uuid: string) {
          view.remove()
          return getScore.call(this, uuid)
        }
        selector.dispatchEvent(new KeyChangeEvent('A'))
        await until(() => !view.isConnected, 'the page to be left')
        await nothingFor()
      } finally {
        db.constructor.prototype.getScore = getScore
        window.removeEventListener('unhandledrejection', onFailure)
      }
      expect(failed).to.deep.equal([])
      expect(selector.value).to.equal('G')
    })

    it('turns edit mode on and off with no song open, when there is none to reset', async () => {
      view = document.createElement('library-view')
      view.route = { name: 'songs' }
      outlet.append(view)
      await view.updateComplete
      toggleEditMode()
      control('library-reset-button').click()
      await nothingFor()
      expect(view.querySelector('song-display')).to.equal(null)
      toggleEditMode()
      expect(document.body.classList.contains('edit-mode')).to.equal(false)
    })

    it('shows and resets a song with no key', async () => {
      await open(keyless.uuid)
      toggleEditMode()
      const drawn = section(0)
      control('library-reset-button').click()
      await until(() => sections().length === 3 && sections()[0] !== drawn, 'the song drawn again')
      expect(keyShown()).to.equal(undefined)
    })

    it('goes back to the chart’s key when the song has none recorded', async () => {
      await open(unrecorded.uuid)
      const selector = control<KeySelector>('library-key-selector')
      expect(selector.originalKey).to.equal('D')
      toggleEditMode()
      selector.dispatchEvent(new KeyChangeEvent('A'))
      await until(() => selector.value === 'A', 'the song in A')
      control('library-reset-button').click()
      await until(() => selector.value === 'D', 'the key to be the original')
    })

    it('leaves the key picker alone when the song is closed while it is being reset', async () => {
      await open()
      toggleEditMode()
      const selector = control<KeySelector>('library-key-selector')
      selector.dispatchEvent(new KeyChangeEvent('A'))
      await until(() => selector.value === 'A', 'the song in A')
      control('library-reset-button').click()
      view.route = { name: 'songs' }
      await until(() => !document.body.classList.contains('edit-mode'), 'the song to be closed')
      await nothingFor()
      expect(selector.value).to.equal('A')
    })
  })
})
