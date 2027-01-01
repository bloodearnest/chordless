/**
 * The setlist page through random edits, as a person makes them: a song's key, tempo and capo changed, on the song and in the
 * overview, songs moved and taken out, annotations shared, edit mode left, and a change that another device made arriving in
 * the middle. The page keeps a song in three places (the setlist as it is stored, the page's copy of that, and each song as it is
 * drawn), which is where its bugs have been: one of them left behind by an edit to another.
 *
 * What must hold after every step, whatever came before it:
 * - what is stored is what was asked for, of the songs it was asked of, and nothing else;
 * - what the page shows of each song (its key, tempo, capo, annotations and chart) is what is stored;
 * - each section is as the person has it, wherever the song has gone and however often it was drawn again;
 * - a song shown as its lead sheet is that song still, in the key it is played in, and one with no lead sheet never is;
 * - a page opened now on what is stored would show the same.
 *
 * One song of the setlist may be one this device does not have (a setlist can come before its song does): it has its place in
 * the setlist like any other, and an edit to a song after it is still to that song.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further (docs/TESTING.md, "Property tests").
 */
import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import type { ScoreView } from '../src/components/score-view.ts'
import type { SongDisplay } from '../src/components/song-display.ts'
import type { SongSection } from '../src/components/song-section.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import type { ParsedChart, SharedChartAnnotation } from '../src/js/data-types.ts'
import { setBodyEditMode } from '../src/js/setlist/edit-mode-ui.ts'
import { buildRuntimeSongs } from '../src/js/setlist/runtime-songs.ts'
import { setCapoPreference } from '../src/js/settings/preferences.ts'
import { makeEntry } from './builders.ts'
import { modelParams } from './model-params.ts'
import { sampleRecord } from './score-sample.ts'
import { must, useSetlistPage } from './setlist-page-harness.ts'
import { waitUntil } from './test-helpers.ts'

const { describe, it, before, after } = window

const params = modelParams(20261227)

/** (G is the key the songs start in: a key can be put back to where it was) */
const KEYS = ['G', 'A', 'D', 'Eb']
const TEMPOS = [90, 72, 120]
/** The song this device does not have */
const NOT_HERE = { songId: 'ccli-1234567', songUuid: 'not-on-this-device', title: 'Not Here' }

type Action =
  | { do: 'show'; at: number }
  | { do: 'edit' }
  | { do: 'leave' }
  | { do: 'key'; key: string }
  | { do: 'tempo'; tempo: number }
  | { do: 'capo'; capo: number }
  | { do: 'overview-key'; at: number; key: string }
  | { do: 'annotate'; at: number; text: string }
  | { do: 'move'; from: number; to: number }
  | { do: 'remove'; at: number }
  | { do: 'section'; section: number; action: string }
  | { do: 'song-shown'; as: 'lyrics' | 'chords' | 'both' }
  | { do: 'sheet'; on: boolean }
  | { do: 'elsewhere'; at: number; key: string; tempo: number }

const at = fc.nat(4)
const key = fc.constantFrom(...KEYS)
const tempo = fc.constantFrom(...TEMPOS)
const is = <T extends string>(name: T) => fc.constant(name)
const sectionArb: fc.Arbitrary<Action> = fc.record({
  do: is('section'),
  section: fc.nat(1),
  action: fc.constantFrom('show-all', 'show-lyrics', 'show-chords', 'show-none', 'collapse'),
})
const songShownArb: fc.Arbitrary<Action> = fc.record({
  do: is('song-shown'),
  as: fc.constantFrom('lyrics', 'chords', 'both'),
})
const sheetArb: fc.Arbitrary<Action> = fc.record({ do: is('sheet'), on: fc.boolean() })
/** Mostly what is done to sections, with what draws the song again in between */
const lookArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: sectionArb },
  { weight: 3, arbitrary: songShownArb },
  { weight: 2, arbitrary: sheetArb },
  { weight: 1, arbitrary: fc.record({ do: is('key'), key }) },
  { weight: 1, arbitrary: fc.record({ do: is('capo'), capo: fc.nat(3) }) }
)
/** Songs shown each in its own way, and moved about */
const placeArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: is('show'), at }) },
  { weight: 3, arbitrary: sheetArb },
  { weight: 2, arbitrary: sectionArb },
  { weight: 3, arbitrary: fc.record({ do: is('move'), from: at, to: at }) },
  { weight: 1, arbitrary: fc.record({ do: is('remove'), at }) }
)
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: is('show'), at }) },
  { weight: 2, arbitrary: fc.record({ do: is('edit') }) },
  { weight: 2, arbitrary: fc.record({ do: is('leave') }) },
  { weight: 5, arbitrary: fc.record({ do: is('key'), key }) },
  { weight: 2, arbitrary: fc.record({ do: is('tempo'), tempo }) },
  { weight: 2, arbitrary: fc.record({ do: is('capo'), capo: fc.nat(3) }) },
  { weight: 2, arbitrary: fc.record({ do: is('overview-key'), at, key }) },
  { weight: 2, arbitrary: fc.record({ do: is('annotate'), at, text: fc.constantFrom('', 'Slowly') }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: is('move'), from: at, to: at }) },
  { weight: 1, arbitrary: fc.record({ do: is('remove'), at }) },
  { weight: 4, arbitrary: sectionArb },
  { weight: 2, arbitrary: songShownArb },
  { weight: 3, arbitrary: sheetArb },
  { weight: 1, arbitrary: fc.record({ do: is('elsewhere'), at, key, tempo }) }
)

/** What every song of the library is in, which a song with no key or tempo of its own in the setlist is played at */
const LIBRARY = { key: 'G', tempo: 90 }

/** What a song of the setlist is to be: the model */
interface Wanted {
  songId: string
  /** The setlist's own: null in an older setlist, until one is chosen */
  key: string | null
  tempo: number | null
  capo: number
  annotations: string[]
  /** Whether it is shown as its lead sheet */
  sheet: boolean
  /** How this person has each section: the verse and the chorus of every chart (none, for the song that is not here) */
  sections: Look[]
}

/** A section as it looks: hidden, folded, or what of it is left out */
interface Look {
  hidden: boolean
  folded: boolean
  without: string
}
const WITHOUT: Record<string, string> = {
  'show-all': 'none',
  'show-lyrics': 'chords',
  'show-chords': 'lyrics',
}
const SONG_WITHOUT = { lyrics: 'chords', chords: 'lyrics', both: 'none' }
/** What the action leaves: the rule as a person would say it, apart from the code's (section-rules.ts) */
function lookAfter(look: Look, action: string): Look {
  if (action === 'collapse') return { ...look, folded: !look.folded }
  if (action === 'show-none') return { ...look, hidden: true, folded: false }
  return { hidden: false, folded: false, without: WITHOUT[action] as string }
}
/** (what is left out of a section that cannot be seen says nothing) */
const seen = ({ hidden, folded, without }: Look) =>
  hidden ? 'hidden' : folded ? 'folded' : `without ${without}`

const note = (text: string): SharedChartAnnotation[] =>
  text
    ? [{ id: 'a', anchor: { kind: 'song' }, body: { kind: 'text', text }, modified: '2026-12-27' }]
    : []
const chordsOf = (parsed: ParsedChart) =>
  parsed.sections.flatMap(section =>
    section.lines.flatMap(line => line.segments.map(segment => segment.chord))
  )

describe('the setlist page, through any edits', () => {
  const rig = useSetlistPage()

  // (a section folds and opens over a third of a second: what it comes to is what is asked about here)
  const { animate } = Element.prototype
  /** The songs with a lead sheet: all but the second and the fourth */
  const withSheet = new Set<string>()
  before(async () => {
    for (const song of [rig.songs[0], rig.songs[2]]) {
      await rig.db.saveScore(sampleRecord(must(song).uuid, 'G'))
      withSheet.add(must(song).id)
    }
    Element.prototype.animate = () =>
      ({ finished: Promise.resolve(), cancel: () => undefined }) as unknown as Animation
  })
  after(() => {
    Element.prototype.animate = animate
  })

  /**
   * Start the page on the first songs of the library, the first `older` of them with no key or tempo of their own, and with the one
   * that is not here at `missingAt` (none: undefined)
   */
  async function start(count: number, older = 0, missingAt?: number): Promise<Wanted[]> {
    setBodyEditMode(false)
    setCapoPreference(true)
    const refs: { songId: string; songUuid: string; title?: string }[] = rig.songs
      .slice(0, count)
      .map(song => ({ songId: song.id, songUuid: song.uuid }))
    if (missingAt !== undefined) refs.splice(missingAt, 0, NOT_HERE)
    const own = refs.map((_, order) => (order < older ? { key: null, tempo: null } : LIBRARY))
    await rig.open(count, {
      songs: refs.map((ref, order) => makeEntry({ ...ref, order, ...own[order] })),
    })
    return refs.map(({ songId }, order) => ({
      songId,
      ...(own[order] as (typeof own)[number]),
      capo: 0,
      annotations: [],
      sheet: false,
      // (the chorus of a chart has only words, so its chords are what is left out)
      sections:
        songId === NOT_HERE.songId
          ? []
          : [
              { hidden: false, folded: false, without: 'none' },
              { hidden: false, folded: false, without: 'chords' },
            ],
    }))
  }

  async function step(wanted: Wanted[], action: Action): Promise<void> {
    const { page } = rig
    const place = (n: number) => n % Math.max(1, wanted.length)
    const shown = page.currentSongIndex
    const song = wanted[shown]
    if (action.do === 'show') {
      if (!wanted.length) return
      // (showing a song leaves edit mode and does not wait for what that saves)
      await page.exitEditMode()
      page.showSong(place(action.at), true)
    } else if (action.do === 'edit') setBodyEditMode(true)
    else if (action.do === 'leave') await page.exitEditMode()
    else if (action.do === 'key') {
      await page.handleKeyChange(action.key)
      if (song) song.key = action.key
    } else if (action.do === 'tempo') {
      await page.handleBPMChange(action.tempo)
      // (the tempo it is played at already is no change)
      if (song && (song.tempo ?? LIBRARY.tempo) !== action.tempo) song.tempo = action.tempo
    } else if (action.do === 'capo') {
      await page.handleCapoChange(action.capo)
      if (song) song.capo = action.capo
    } else if (action.do === 'section') {
      const look = song?.sections[action.section]
      if (!song || !look) return
      await page._drawSong(shown)
      await page.sections.act(shown, action.section, action.action)
      song.sections[action.section] = lookAfter(look, action.action)
    } else if (action.do === 'song-shown') {
      const verse = song?.sections[0]
      if (!verse) return
      await page._drawSong(shown)
      await page.sections.setSongDisplay(shown, action.as)
      // (the chorus has only words, which there is no choice to make of; and what is hidden or folded stays so)
      if (!verse.hidden) verse.without = SONG_WITHOUT[action.as]
    } else if (action.do === 'sheet') {
      if (!song) return
      await page.setMelodyMode(shown, action.on)
      song.sheet = action.on && withSheet.has(song.songId)
    } else if (action.do === 'elsewhere') {
      const index = place(action.at)
      const changed = wanted[index]
      if (!changed) return
      await rig.db.updateSetlist(must(page.currentSetlistId), stored => {
        Object.assign(stored.songs[index] as object, { key: action.key, tempo: action.tempo })
      })
      Object.assign(changed, { key: action.key, tempo: action.tempo })
      await page.applyChangedSetlist()
    } else if (action.do === 'move') {
      if (!wanted.length) return
      const [from, to] = [place(action.from), place(action.to)]
      await page.moveSong(from, to)
      wanted.splice(to, 0, ...wanted.splice(from, 1))
    } else {
      const index = place(action.at)
      const changed = wanted[index]
      if (!changed) return
      if (action.do === 'overview-key') {
        await page.changeSongKeyInSetlist(index, action.key)
        changed.key = action.key
      } else if (action.do === 'annotate') {
        await page.setAnnotations(index, note(action.text))
        // (the page gives the controller what it was asked to keep: as the editor does)
        await page.annotations.load()
        changed.annotations = action.text ? [action.text] : []
      } else {
        await page.deleteSongFromSetlist(index)
        wanted.splice(index, 1)
      }
    }
  }

  async function check(wanted: Wanted[], trail: string): Promise<void> {
    const { page } = rig
    const stored = must(await rig.db.getSetlist(must(page.currentSetlistId)))
    const shared = ({ songId, key, tempo, annotations }: Wanted) =>
      ({ songId, key, tempo, annotations }) // biome-ignore format: one line
    expect(
      stored.songs.map(({ songId, key, tempo, annotations = [] }) => ({
        songId,
        key,
        tempo,
        annotations: annotations.map(({ body }) => (body.kind === 'text' ? body.text : '')),
      })),
      `${trail}: what is stored`
    ).to.deep.equal(wanted.map(shared))

    expect(
      page.songs.map((song, index) => ({
        songId: song.songId,
        key: song.currentKey,
        tempo: song.currentBPM,
        capo: song.currentCapo,
        annotations: page.annotations.chartAnnotations(index)?.song.map(({ text }) => text) ?? [],
      })),
      `${trail}: what the page shows`
    ).to.deep.equal(
      wanted.map(({ sections: _sections, sheet: _sheet, ...song }) => ({
        ...song,
        key: song.key ?? LIBRARY.key,
        tempo: song.tempo ?? LIBRARY.tempo,
      }))
    )

    // How the song in view has its sections (once it is drawn)
    const viewed = wanted[page.currentSongIndex]
    const looks = () =>
      [
        ...(rig
          .$(`#song-${page.currentSongIndex} song-display`)
          ?.shadowRoot?.querySelectorAll<SongSection>('song-section') ?? []),
      ].map(({ isHidden, isCollapsed, hideMode }) =>
        seen({
          hidden: isHidden,
          folded: isCollapsed || hideMode === 'collapse',
          without: hideMode,
        })
      )
    if (viewed)
      await waitUntil(
        () => JSON.stringify(looks()) === JSON.stringify(viewed.sections.map(seen)),
        `${trail}: the sections as they were set (${viewed.sections.map(seen)}, not ${looks()})`,
        { interval: 5 }
      )

    // Every song that is drawn, as its lead sheet or as its lyrics, and never as both
    const drawnAs = () =>
      page.songs.map((_, index) => {
        const display = rig.$(`#song-${index} song-display`)
        if (!display) return null
        const sheets = [...rig.$$<ScoreView>(`#song-${index} score-view`)].filter(
          sheet => !sheet.hidden
        )
        return [display.style.display === 'none' ? '' : 'lyrics', ...sheets.map(s => s.songKey)]
      })
    const wantedAs = () =>
      wanted.map((song, index) =>
        page._songDrawn(index) ? (song.sheet ? ['', song.key ?? LIBRARY.key] : ['lyrics']) : null
      )
    await waitUntil(
      () => JSON.stringify(drawnAs()) === JSON.stringify(wantedAs()),
      `${trail}: the lead sheets as they were set (${JSON.stringify(wantedAs())}, not ${JSON.stringify(drawnAs())})`,
      { interval: 5 }
    )
    expect(
      page.songs.map(song => page.isMelodyOn(song)),
      `${trail}: which songs the page has as lead sheets`
    ).to.deep.equal(wanted.map(song => song.sheet))

    // The page's own copies of what is stored
    expect(page.currentSetlist?.songs, `${trail}: the page's setlist`).to.deep.equal(stored.songs)
    expect(
      page.songs.map(song => song._setlistEntry),
      `${trail}: the entry of each song`
    ).to.deep.equal(stored.songs)

    // What a page opened now would show
    const fresh = await buildRuntimeSongs(stored, { db: rig.db, parser: new ChordProParser() })
    for (const [index, song] of page.songs.entries()) {
      const again = must(fresh[index])
      expect(chordsOf(song.parsed), `${trail}: the chart of song ${index}`).to.deep.equal(
        chordsOf(again.parsed)
      )
      expect(song.metadata, `${trail}: what the player is told of song ${index}`).to.deep.equal(
        again.metadata
      )
      const display = page.root.querySelector<SongDisplay>(`#song-${index} song-display`)
      if (!display) continue
      expect(display.parsed, `${trail}: the chart drawn for song ${index}`).to.equal(song.parsed)
      expect(display.capo, `${trail}: the capo drawn for song ${index}`).to.equal(song.currentCapo)
    }
  }

  async function run(wanted: Wanted[], actions: Action[]): Promise<void> {
    const trail = [`${wanted.length} songs`]
    await check(wanted, trail.join())
    for (const action of actions) {
      await step(wanted, action)
      trail.push(JSON.stringify(action))
      await check(wanted, trail.join(' → '))
    }
  }

  it('shows what is stored, and stores what was asked for', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 4 }),
        fc.nat(2),
        fc.array(actionArb, { minLength: 1, maxLength: 12 }),
        async (count, older, actions) => run(await start(count, older), actions)
      ),
      params
    )
  })

  it('does so where a song is not on this device, before, between or after the others', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 3 }),
        fc.nat(3),
        fc.array(actionArb, { minLength: 1, maxLength: 8 }),
        async (count, missingAt, actions) =>
          run(await start(count, 0, Math.min(missingAt, count)), actions)
      ),
      params
    )
  })

  it('has each section as it was set, whatever was folded, hidden and shown another way since', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(lookArb, { minLength: 4, maxLength: 14 }), async actions =>
        run(await start(1), [{ do: 'show', at: 0 }, ...actions])
      ),
      params
    )
  })

  it('has what was set for a song go with it, wherever it is moved', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.array(placeArb, { minLength: 4, maxLength: 14 }),
        // (the first song has a lead sheet, and is shown as it to begin with)
        async actions =>
          run(await start(4), [{ do: 'show', at: 0 }, { do: 'sheet', on: true }, ...actions])
      ),
      params
    )
  })

  // Found by the properties above, each as a person would meet it

  it('draws a song in a key chosen after edit mode has been left once', async () => {
    const wanted = await start(1)
    await run(wanted, [
      { do: 'show', at: 0 },
      { do: 'edit' },
      { do: 'key', key: 'A' },
      { do: 'leave' },
      { do: 'edit' },
      { do: 'key', key: 'D' },
      { do: 'capo', capo: 2 },
    ])
    expect(wanted[0]?.key).to.equal('D')
  })

  it('takes out the song that was asked for, where one before it is not on this device', async () => {
    const wanted = await start(3, 0, 1)
    await run(wanted, [{ do: 'remove', at: 2 }])
    expect(rig.page.songs.map(song => song.title)).to.deep.equal(['Alpha', 'Not Here', 'Charlie'])
    expect(rig.page.songs.map(song => Boolean(song.missing))).to.deep.equal([false, true, false])
  })

  it('writes no key to the setlist when only a tempo is chosen for a song that has none', async () => {
    const wanted = await start(1, 1)
    await run(wanted, [
      { do: 'show', at: 0 },
      { do: 'tempo', tempo: 120 },
    ])
    expect(wanted[0]).to.include({ key: null, tempo: 120 })
  })
})
