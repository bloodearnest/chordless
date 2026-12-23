/**
 * A song of a setlist drawn in its lead sheet's structure (docs/RECONCILE.md, "Structures"; src/js/structure-drawing.ts): the page draws
 * the sheet's own parts, and its keys, sections, annotations and notes go on working on them. What is drawn is in
 * structure-drawing.node.test.ts; the chart's structure in setlist-page-songs.test.ts.
 */
import { expect } from '@open-wc/testing'
import type { SongDisplay } from '../src/components/song-display.ts'
import {
  AnnotationRequestEvent,
  SectionToggleEvent,
  type SongSection,
} from '../src/components/song-section.ts'
import type { ScoreMeasure } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { loadSetlistAnnotations } from '../src/js/setlist/local-state.ts'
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
    ...box('INTRO', ['C', 'G'], ['ooh', 'yeah', 'ooh', 'yeah']),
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
