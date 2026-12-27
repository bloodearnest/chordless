/**
 * How a person has each section of a song in the library: shown in full, as its words or its chords, hidden or collapsed, in any
 * order, with the key changed and edit mode left in between. It is theirs for the song, so what must hold is that a song opened
 * again has every section as it was left, whatever it was before that: a section put back to how it starts is a choice like any other.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further (docs/TESTING.md, "Property tests").
 */
import { expect } from '@open-wc/testing'
import fc from 'fast-check'
import type { AppHeader } from '../src/components/app-header.ts'
import { KeyChangeEvent, type KeySelector } from '../src/components/key-selector.ts'
import { SectionActionEvent, type SongSection } from '../src/components/song-section.ts'
import { openDefaultSpace } from '../src/js/all-spaces.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { createLibrarySongModel } from '../src/js/song-model-factory.ts'
import { clearSongUserPrefs } from '../src/js/song-user-prefs.ts'
import { getSongWithContent } from '../src/js/song-utils.ts'
import { afterPaint } from '../src/js/telemetry/frames.ts'
import '../src/js/views/library-view.ts'
import type { LibraryView } from '../src/js/views/library-view.ts'
import { makeSong } from './builders.ts'
import { modelParams } from './model-params.ts'
import { must } from './must.ts'
import { suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, before, beforeEach, afterEach } = window

const params = modelParams(20261228, 25)

const CHART = `{title: Sections}
{key: G}

{comment: Verse 1}
[G]Amazing [C]grace

{comment: Chorus}
[D]How sweet the [G]sound

{comment: Bridge}
[Em]I once was [D]lost`

type Action =
  | { do: 'section'; at: number; action: string }
  | { do: 'key'; key: string }
  | { do: 'leave' }

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('section' as const),
      at: fc.nat(2),
      action: fc.constantFrom('show-all', 'show-lyrics', 'show-chords', 'show-none', 'collapse'),
    }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('key' as const), key: fc.constantFrom('G', 'A') }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('leave' as const) }) }
)

describe('the sections of a song in the library, as a person has them', () => {
  suppressConsoleLogs()
  let db: ChordlessDB
  let song: { uuid: string; id: string }
  let outlet: HTMLElement
  let view: LibraryView

  before(async () => {
    db = await openDefaultSpace()
    const id = crypto.randomUUID()
    song = { uuid: `song-${id}`, id: `title-sections-${id}` }
    await db.saveChordPro({
      id: `chordpro-${id}`,
      content: CHART,
      contentHash: id,
      lastModified: Date.now(),
    })
    await db.saveSong(
      makeSong({
        ...song,
        title: 'Sections',
        titleNormalized: 'sections',
        chordproFileId: `chordpro-${id}`,
        key: 'G',
        originalKey: 'G',
      })
    )
  })
  beforeEach(() => {
    outlet = document.createElement('div')
    document.body.append(outlet)
  })
  afterEach(() => {
    outlet.remove()
    clearSongUserPrefs(song.id, db.spaceId)
  })

  const sections = () => [
    ...(view
      .querySelector('song-display')
      ?.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []),
  ]
  const states = () =>
    sections().map(({ hideMode, isCollapsed, isHidden }) => ({ hideMode, isCollapsed, isHidden }))
  const toggleEditMode = () =>
    must(view.querySelector<AppHeader>('#library-app-header')).dispatchEvent(
      new CustomEvent('app-header:edit-mode-toggle')
    )
  const drawnIn = () =>
    view.querySelector<HTMLElement & { parsed: { metadata: { key: string } } }>('song-display')
      ?.parsed.metadata.key

  async function open() {
    view = document.createElement('library-view')
    view.route = { name: 'songs', songUuid: song.uuid }
    outlet.replaceChildren(view)
    await waitUntil(() => sections().length === 3, 'the song to be shown', { interval: 5 })
  }

  /** Leave edit mode, and wait for what it saves to be what is on the page */
  async function leave(trail: string) {
    const left = states()
    toggleEditMode()
    const saved = () => {
      const model = createLibrarySongModel(content, db, db.spaceId)
      return left.map((_, index) => model.getSectionState(index))
    }
    const content = await getSongWithContent(song.uuid, db)
    const until = Date.now() + 1000
    while (JSON.stringify(saved()) !== JSON.stringify(left) && Date.now() < until)
      await new Promise(resolve => setTimeout(resolve, 5))
    expect(saved(), `${trail}: what was saved`).to.deep.equal(left)
    return left
  }

  it('are as they were left when the song is opened again', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 8 }), async actions => {
        clearSongUserPrefs(song.id, db.spaceId)
        await db.updateSong(song.uuid, stored => {
          stored.key = 'G'
        })
        await open()
        toggleEditMode()
        const trail: string[] = []
        for (const action of actions) {
          trail.push(JSON.stringify(action))
          if (action.do === 'section')
            must(sections()[action.at]).dispatchEvent(
              new SectionActionEvent(0, action.at, action.action)
            )
          else if (action.do === 'key') {
            const was = states()
            must(view.querySelector<KeySelector>('#library-key-selector')).dispatchEvent(
              new KeyChangeEvent(action.key)
            )
            await waitUntil(
              () => drawnIn() === action.key && JSON.stringify(states()) === JSON.stringify(was),
              'the song in its new key, with its sections as they were',
              { interval: 5 }
            )
            // (a person taps no sooner than what they tap has been painted)
            await afterPaint()
          } else {
            await leave(trail.join(' → '))
            toggleEditMode()
          }
        }
        const left = await leave(trail.join(' → '))
        await open()
        await waitUntil(
          () => JSON.stringify(states()) === JSON.stringify(left),
          `${trail.join(' → ')}: the sections as they were left`,
          { interval: 5 }
        )
      }),
      params
    )
  })
})
