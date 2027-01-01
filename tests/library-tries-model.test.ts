/**
 * Looking through songs in the library, to choose them for a setlist: another key, sections shown another way, edit mode on and off, in any
 * order. All of it is only tried (docs/PERSONAL_LAYER.md), so what must hold, whatever is done:
 * - it stays as it was set for as long as the song is open;
 * - nothing kept on the device is changed by it: not the song, not what is waiting to be sent, not the person's choices;
 * - the song opened again is as it was the first time.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further (docs/TESTING.md, "Property tests").
 */

import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import type { AppHeader } from '../src/components/app-header.ts'
import { KeyChangeEvent, type KeySelector } from '../src/components/key-selector.ts'
import { SongDisplayChangeEvent } from '../src/components/song-bar.ts'
import { SongResetClickEvent } from '../src/components/song-info-dialog.ts'
import { SectionActionEvent, type SongSection } from '../src/components/song-section.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { openDefaultSpace } from '../src/js/spaces/all-spaces.ts'
import { afterPaint } from '../src/js/telemetry/frames.ts'
import { requestResult } from '../src/js/utils/idb.ts'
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
  | { do: 'song'; as: 'lyrics' | 'chords' | 'both' }
  | { do: 'key'; key: string }
  | { do: 'edit' }
  | { do: 'reset' }

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('section' as const),
      at: fc.nat(2),
      action: fc.constantFrom('show-all', 'show-lyrics', 'show-chords', 'show-none', 'collapse'),
    }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('song' as const), as: fc.constantFrom('lyrics' as const, 'chords' as const, 'both' as const) }) }, // biome-ignore format: one line
  { weight: 1, arbitrary: fc.record({ do: fc.constant('key' as const), key: fc.constantFrom('G', 'A') }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('edit' as const) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('reset' as const) }) }
)

describe('a song looked at in the library', () => {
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
  afterEach(() => outlet.remove())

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

  /** Everything the device keeps that this could have touched: the library's stores, and local storage */
  async function kept() {
    const names = ['songs', 'song_index', 'chordpro', 'space_outbox']
    const stores = must(db.db).transaction(names, 'readonly')
    const records = await Promise.all(
      names.map(name => requestResult(stores.objectStore(name).getAll()))
    )
    return JSON.stringify([records, Object.entries(localStorage).sort()])
  }

  it('is as it was set while it is open, changes nothing kept, and opens again as it did', async function () {
    this.timeout(120000)
    await open()
    const opened = states()
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 8 }), async actions => {
        const before = await kept()
        await open()
        expect(states(), 'opened').to.deep.equal(opened)
        let key = 'G'
        const trail: string[] = []
        for (const action of actions) {
          trail.push(JSON.stringify(action))
          let wanted = states()
          if (action.do === 'section') {
            must(sections()[action.at]).dispatchEvent(
              new SectionActionEvent(0, action.at, action.action)
            )
            await afterPaint()
            // (what each action does is the library view's own tests': here, that it is not undone)
            wanted = states()
          } else if (action.do === 'song') {
            must(view.querySelector('song-bar')).dispatchEvent(
              new SongDisplayChangeEvent(action.as)
            )
            await afterPaint()
            wanted = states()
          } else if (action.do === 'key') {
            key = action.key
            must(view.querySelector<KeySelector>('#library-key-selector')).dispatchEvent(
              new KeyChangeEvent(key)
            )
          } else if (action.do === 'reset') {
            key = 'G'
            wanted = opened
            must(view.querySelector('#library-song-info-dialog')).dispatchEvent(
              new SongResetClickEvent()
            )
          } else toggleEditMode()
          // (a person taps no sooner than what they tap has been painted)
          await afterPaint()
          await waitUntil(
            () => drawnIn() === key && JSON.stringify(states()) === JSON.stringify(wanted),
            `${trail.join(' → ')}: the song in ${key}, its sections as they were set`,
            { interval: 5 }
          )
        }
        view.remove()
        expect(await kept(), `${trail.join(' → ')}: what is kept`).to.equal(before)
      }),
      params
    )
  })
})
